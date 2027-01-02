// 云景提示词站 · AI 对话配置双向同步
// 网站侧：GET/PUT /api/workspace/vault（账号加密保存的「模型服务配置」：base/key/model/protocol/system）
// 插件侧：chatProviders.cc_yunjing + config.chat.model（只同步云景文本接口，绝不碰生图渠道）
//
// 规则：
// 1. 插件里改了「云景提示词站 · AI 对话」的地址/Key/协议或选中模型 → 本地立即落盘并标记 dirty，
//    防抖后自动 PUT 到网站（保留网站侧 system 提示词，不覆盖）；失败保留 dirty，自动重试/手动重试。
// 2. 网站里改了模型服务配置 → 插件启动、聊天卡打开、登录后、定时轮询或手动点「立即同步」时拉回，
//    更新本地 cc_yunjing 的地址/Key/协议/模型（模型同步到当前默认模型和角色专属设置）。
// 3. 同一账号靠 revision 做并发保护（409 自动重读重试）；切换账号/退出登录不会把旧账号 Key 推给新账号。
const { ipcMain } = require('electron');
const ctx = require('./ctx');

const CC_ID = 'cc_yunjing';
const POLL_MS = 60000;   // 用户裁定：一分钟软查一次（原来是 20 秒）
const SOFT_MIN_MS = 12000;
const PUSH_DEBOUNCE_MS = 900;

let running = false;
let queued = false;
let queuedOpts = null;
let pushTimer = null;
let pollTimer = null;
let lastRunAt = 0;
let localEditSeq = 0;

let lastErr = '';
let lastEnabled = true;
let lastChanged = false;
let lastChangedAt = 0;
let lastEmptySite = false;

function dlog(msg) { try { ctx.dlog('[vault-sync] ' + msg); } catch {} }
function cfg() { return ctx.config || null; }

function prefs() {
  const c = cfg();
  if (!c) return { uid: '', revision: 0, dirty: false, lastSync: 0, lastDirection: '' };
  if (!c.siteVault || typeof c.siteVault !== 'object') {
    c.siteVault = { uid: '', revision: 0, dirty: false, lastSync: 0, lastDirection: '' };
  }
  const p = c.siteVault;
  if (typeof p.uid !== 'string') p.uid = '';
  p.revision = Number(p.revision) || 0;
  p.dirty = !!p.dirty;
  p.lastSync = Number(p.lastSync) || 0;
  if (p.lastDirection !== 'push' && p.lastDirection !== 'pull') p.lastDirection = '';
  return p;
}

function accountUid() {
  const c = cfg();
  return String((c && c.siteLib && c.siteLib.uid) || '');
}

function normBase(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) return '';
  s = s.replace(/\/+$/, '');
  s = s.replace(/\/v1(?:beta)?$/i, '');
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password || u.search || u.hash) return '';
    return (u.origin + u.pathname.replace(/\/+$/, '')).replace(/\/+$/, '');
  } catch { return ''; }
}

function normKey(raw) {
  if (ctx.cleanKey) return ctx.cleanKey(raw);
  return String(raw == null ? '' : raw).replace(/[\s\u200B-\u200D\uFEFF]/g, '');
}

function validKey(k) {
  return typeof k === 'string' && k.length >= 1 && k.length <= 2048 && /^[\x21-\x7e]+$/.test(k);
}

function normModel(raw) {
  return String(raw == null ? '' : raw).trim().slice(0, 240);
}

function normProto(raw) {
  return raw === 'gemini' ? 'gemini' : 'openai';
}

function localModel() {
  const c = cfg();
  if (!c || !c.chat || !c.chatProviders) return '';
  const cp = c.chatProviders[CC_ID] || {};
  if (c.chat.provider === CC_ID && c.chat.model) return normModel(c.chat.model);
  if (cp.siteModel) return normModel(cp.siteModel);
  const arr = Array.isArray(cp.models) ? cp.models : [];
  return normModel(arr.find((x) => String(x || '').trim()) || '');
}

function localSnap() {
  const c = cfg();
  const cp = (c && c.chatProviders && c.chatProviders[CC_ID]) || {};
  const rawProto = cp.protocol === 'gemini' ? 'gemini' : (cp.protocol === 'openai' ? 'openai' : 'auto');
  return {
    base: normBase(cp.base),
    key: normKey(cp.key),
    model: localModel(),
    protocol: rawProto === 'gemini' ? 'gemini' : 'openai',
    rawProto,
  };
}

function siteSnap(raw) {
  const s = raw || {};
  return {
    base: normBase(s.base),
    key: normKey(s.key),
    model: normModel(s.model),
    protocol: normProto(s.protocol),
    system: typeof s.system === 'string' ? s.system : '',
  };
}

function sameFields(a, b) {
  return a.base === b.base && a.key === b.key && a.model === b.model && a.protocol === b.protocol;
}

function siteAuth() {
  try { return ctx.siteAuth ? ctx.siteAuth() : { connected: false }; } catch { return { connected: false }; }
}

function pub() {
  const a = siteAuth();
  const p = prefs();
  return {
    connected: !!a.connected,
    account: a.name || '',
    uid: a.uid || '',
    syncing: running,
    synced: !!a.connected && !lastErr && !p.dirty && p.lastSync > 0,
    enabled: lastEnabled,
    error: lastErr,
    revision: p.revision,
    lastSync: p.lastSync,
    lastDirection: p.lastDirection,
    dirty: p.dirty,
    changed: lastChanged,
    changedAt: lastChangedAt,
    emptySite: lastEmptySite,
  };
}

function emit() {
  try { if (ctx.broadcast) ctx.broadcast('site-vault-status', pub()); } catch {}
}

function friendly(e) {
  if (!e) return '同步失败';
  const code = e.code || '';
  if (e.timeout || code === 'ETIMEDOUT') return '连接云景提示词站超时，请检查网络后重试';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '找不到云景提示词站，请检查网络连接';
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].includes(code)) return '暂时连不上云景提示词站，请稍后再试';
  if (e.message && /[\u4e00-\u9fff]/.test(e.message) && !/[A-Za-z]{4,}/.test(e.message)) return e.message;
  return '同步出错，请稍后再试';
}

function validateLocal(local) {
  if (!local.base) return '插件里的接口地址不是有效的 https 地址，未保存到网站';
  if (!local.key) return '插件里还没填 AI 对话 Key，未保存到网站';
  if (!validKey(local.key)) return '插件里的 AI 对话 Key 含有中文/全角字符或格式不对，网站无法保存';
  if (!local.model) return '插件里还没有可用的 AI 对话模型，未保存到网站';
  return '';
}

// 把网站配置应用到本地（只在字段有变化时落盘并通知界面）
function applySiteToLocal(site) {
  const c = cfg();
  const cp = c && c.chatProviders && c.chatProviders[CC_ID];
  if (!cp) return false;
  const before = localSnap();
  const oldModels = JSON.stringify(Array.isArray(cp.models) ? cp.models : []);
  let changed = false;
  let saveNeeded = false;
  if (normBase(cp.base) !== site.base) { cp.base = site.base; changed = true; }
  if (normKey(cp.key) !== site.key) { cp.key = site.key; changed = true; }
  if (normProto(cp.protocol) !== site.protocol) { cp.protocol = site.protocol; changed = true; }
  if (cp.siteModel !== site.model) { cp.siteModel = site.model; saveNeeded = true; }
  const nextModels = [site.model];
  if (oldModels !== JSON.stringify(nextModels)) { cp.models = nextModels; changed = true; }
  if (c.chat.provider === CC_ID && c.chat.model !== site.model) { c.chat.model = site.model; changed = true; }
  if (c.chat.roleModels && typeof c.chat.roleModels === 'object') {
    for (const rk of Object.keys(c.chat.roleModels)) {
      const rm = c.chat.roleModels[rk];
      if (rm && rm.provider === CC_ID && rm.model !== site.model) { rm.model = site.model; changed = true; }
    }
  }
  if (before.base !== site.base || before.key !== site.key || before.model !== site.model || before.protocol !== site.protocol) changed = true;
  if (changed || saveNeeded) ctx.saveConfig();
  if (changed) {
    try { ctx.broadcast('chat-vars', c.chat); } catch {}
  }
  return changed;
}

async function pullFromSite(reason) {
  const r = await ctx.siteApi('/workspace/vault', { method: 'GET' });
  if (!r.ok) return { ok: false, error: r.error || '读取网站模型配置失败', authExpired: !!r.authExpired };
  const d = r.data || {};
  if (d.enabled === false) {
    lastEnabled = false;
    return { ok: false, enabled: false, error: d.error || '网站暂未启用模型配置加密保存，请稍后再试' };
  }
  lastEnabled = true;
  const rev = Number(d.revision) || 0;
  const uid = accountUid();
  const p = prefs();
  if (p.uid !== uid) { p.uid = uid; p.revision = rev; p.dirty = false; }
  if (p.dirty) return pushToSite(reason, { fromPull: true });
  if (!d.config) {
    const local = localSnap();
    if (!validateLocal(local)) { lastEmptySite = false; return pushToSite('init-site'); }
    lastEmptySite = true;
    p.uid = uid; p.revision = rev; p.dirty = false; p.lastSync = 0; p.lastDirection = 'pull';
    ctx.saveConfig();
    return { ok: true, changed: false, direction: 'pull', revision: rev, emptySite: true };
  }
  lastEmptySite = false;
  const site = siteSnap(d.config);
  if (!site.base || !site.model || !validKey(site.key)) {
    return { ok: false, error: '网站里的模型配置不完整，请到网站「模型服务配置」重新保存一次' };
  }
  const changed = applySiteToLocal(site);
  p.uid = uid; p.revision = rev; p.dirty = false; p.lastSync = Date.now(); p.lastDirection = 'pull';
  ctx.saveConfig();
  return { ok: true, changed, direction: 'pull', revision: rev };
}

async function pushToSite(reason, opts = {}) {
  const seqAtStart = localEditSeq;
  const local = localSnap();
  const preErr = validateLocal(local);
  if (preErr) return { ok: false, error: preErr, localInvalid: true };
  const uid = accountUid();
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await ctx.siteApi('/workspace/vault', { method: 'GET' });
    if (!r.ok) return { ok: false, error: r.error || '读取网站模型配置失败', authExpired: !!r.authExpired };
    const d = r.data || {};
    if (d.enabled === false) {
      lastEnabled = false;
      return { ok: false, enabled: false, error: d.error || '网站暂未启用模型配置加密保存，请稍后再试' };
    }
    lastEnabled = true;
    const rev = Number(d.revision) || 0;
    const sc = d.config || null;
    const siteProtocol = sc ? normProto(sc.protocol) : 'openai';
    const protocol = local.rawProto === 'auto' ? siteProtocol : local.protocol;
    const payload = {
      base: local.base,
      key: local.key,
      model: local.model,
      protocol,
      // 关键：网站侧的系统提示词原样保留，插件只同步接口/Key/模型
      system: sc && typeof sc.system === 'string' ? sc.system : '',
    };
    if (sc) {
      const site = siteSnap(sc);
      if (sameFields(site, payload)) {
        lastEmptySite = false;
        const p = prefs();
        p.uid = uid; p.revision = rev; p.lastSync = Date.now(); p.lastDirection = 'push';
        if (localEditSeq === seqAtStart) p.dirty = false;
        ctx.saveConfig();
        return { ok: true, changed: false, direction: 'push', revision: rev, stillDirty: p.dirty };
      }
    }
    const w = await ctx.siteApi('/workspace/vault', { method: 'PUT', body: { expected_revision: rev, config: payload } });
    if (w.ok) {
      lastEmptySite = false;
      const newRev = Number(w.data && w.data.revision) || rev + 1;
      const c = cfg();
      const cp = c && c.chatProviders && c.chatProviders[CC_ID];
      if (cp) {
        // 本地记录这次确定下来的模型，供切换渠道后再切回来时兜底（不覆盖用户抓到的模型列表）
        if (cp.siteModel !== payload.model) { cp.siteModel = payload.model; }
        if (cp.protocol === 'auto') cp.protocol = protocol;   // 网站只认 openai/gemini，把 auto 明确掉
      }
      const p = prefs();
      p.uid = uid; p.revision = newRev; p.lastSync = Date.now(); p.lastDirection = 'push';
      p.dirty = localEditSeq !== seqAtStart;
      ctx.saveConfig();
      return { ok: true, changed: true, direction: 'push', revision: newRev, stillDirty: p.dirty };
    }
    if (w.status === 409) continue;
    return { ok: false, error: w.error || '保存到网站失败', authExpired: !!w.authExpired };
  }
  return { ok: false, error: '网站配置刚被其他页面更新，自动重试 3 次仍未保存成功，请再点一次立即同步' };
}

async function syncNow(opts = {}) {
  const manual = !!opts.manual;
  const soft = !!opts.soft;
  const a = siteAuth();
  if (!a.connected) {
    lastErr = '';
    lastChanged = false;
    emit();
    return { ok: false, connected: false, error: '请先登录云景提示词站', status: pub() };
  }
  if (running) {
    if (manual || prefs().dirty) {
      queued = true;
      if (manual) queuedOpts = { reason: 'manual', manual: true };
    }
    return { ok: true, started: false, running: true, status: pub() };
  }
  const now = Date.now();
  if (soft && !prefs().dirty && now - lastRunAt < SOFT_MIN_MS) return { ok: true, recent: true, status: pub() };
  lastRunAt = now;
  running = true;
  lastErr = '';
  lastChanged = false;
  emit();
  let res;
  try {
    const p = prefs();
    const uid = accountUid();
    if (p.uid !== uid) {
      p.uid = uid; p.revision = 0; p.dirty = false; p.lastSync = 0; p.lastDirection = '';
      ctx.saveConfig();
    }
    if (p.dirty) res = await pushToSite(opts.reason || 'local');
    else res = await pullFromSite(opts.reason || 'pull');
  } catch (e) {
    res = { ok: false, error: friendly(e) };
  }
  running = false;
  if (res && res.ok) {
    lastErr = '';
    lastChanged = !!res.changed;
    if (res.changed) lastChangedAt = Date.now();
    dlog((res.direction === 'push' ? '已保存到网站' : '已从网站读取') + '：' + (res.changed ? '有更新' : '已是最新') + (opts.reason ? ' / ' + opts.reason : ''));
  } else {
    lastErr = (res && res.error) || '同步失败';
    lastChanged = false;
    dlog('同步失败：' + lastErr + (opts.reason ? ' / ' + opts.reason : ''));
  }
  ctx.saveConfig();
  emit();
  const out = {
    ok: !!(res && res.ok),
    changed: !!(res && res.changed),
    direction: (res && res.direction) || '',
    revision: prefs().revision,
    error: lastErr,
    stillDirty: prefs().dirty,
    status: pub(),
  };
  if (queued) {
    queued = false;
    const qo = queuedOpts || { reason: 'queued' };
    queuedOpts = null;
    setTimeout(() => { void syncNow(qo); }, 350);
  }
  return out;
}

// set-config 写入后调用：只有真正改了云景渠道的地址/Key/协议，或把默认模型切到云景渠道时才入队
function onLocalChange(patch) {
  const c = cfg();
  if (!c) return;
  if (!siteAuth().connected) { emit(); return; }
  let relevant = false;
  if (patch && patch.chatProviders && typeof patch.chatProviders === 'object') {
    const v = patch.chatProviders[CC_ID];
    if (v && typeof v === 'object') {
      relevant = ['base', 'key', 'protocol'].some((k) => Object.prototype.hasOwnProperty.call(v, k));
    }
  }
  if (!relevant && patch && patch.chat && typeof patch.chat === 'object' && Object.prototype.hasOwnProperty.call(patch.chat, 'model')) {
    relevant = c.chat && c.chat.provider === CC_ID;
  }
  if (!relevant) return;
  const p = prefs();
  const uid = accountUid();
  if (p.uid !== uid) { p.uid = uid; p.revision = 0; p.dirty = false; }
  p.dirty = true;
  lastErr = '';
  lastChanged = false;
  localEditSeq++;
  ctx.saveConfig();
  emit();
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void syncNow({ reason: 'local-change' });
  }, PUSH_DEBOUNCE_MS);
  if (pushTimer.unref) pushTimer.unref();
}

function onLogin(reason) {
  lastRunAt = 0;
  lastErr = '';
  lastChanged = false;
  emit();
  setTimeout(() => { void syncNow({ reason: reason || 'login' }); }, 80);
}

function onLogout() {
  const p = prefs();
  p.uid = ''; p.revision = 0; p.dirty = false; p.lastSync = 0; p.lastDirection = '';
  ctx.saveConfig();
  lastErr = '';
  lastChanged = false;
  emit();
}

ctx.siteVaultOnLocalChange = onLocalChange;
ctx.siteVaultOnLogin = onLogin;
ctx.siteVaultOnLogout = onLogout;
ctx.siteVaultSyncNow = (opts = {}) => syncNow(Object.assign({}, opts, { manual: true }));
ctx.siteVaultStatus = pub;

ipcMain.handle('site-vault-status', () => pub());
ipcMain.handle('site-vault-sync', (_e, opts) => {
  const o = opts || {};
  if (o.manual) return syncNow({ reason: 'manual', manual: true });
  return syncNow({ reason: o.reason || 'ipc', soft: !!o.soft });
});

ctx.siteVaultAutoStart = () => {
  setTimeout(() => {
    try { if (siteAuth().connected) void syncNow({ reason: 'startup' }); else emit(); } catch {}
  }, 1700);
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    try {
      if (!siteAuth().connected) return;
      const p = prefs();
      if (p.dirty) void syncNow({ reason: 'auto-retry' });
      else void syncNow({ reason: 'auto', soft: true });
    } catch {}
  }, POLL_MS);
  if (pollTimer.unref) pollTimer.unref();
};