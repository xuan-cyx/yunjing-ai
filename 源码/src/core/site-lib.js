// 云景提示词站同步：同一网站账号登录后，自动拉取该账号可读的全部修图提示词与分类。
// - 只保存登录令牌，不保存密码；提示词正文缓存到 userData/yunjing-site-library.json
// - 开机 / 打开提示词卡第一时间先联网检查；缓存立即可用，不卡界面
// - 列表未变化只做一次轻量检查；需要逐条取正文时按 130ms 间隔缓慢刷新并上报进度
// - 401 视为登录过期：清掉令牌与缓存里的私有词，保留公开词库供离线浏览
const { app, ipcMain, shell, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const ctx = require('./ctx');

const DEFAULT_BASE = 'https://tool.yunjing0810.xyz';
const CACHE_VERSION = 1;
const AUTO_INTERVAL_MS = 15 * 60 * 1000;
const MIN_REOPEN_CHECK_MS = 15000;
const SLOW_DELAY_MS = 130;

const cachePath = () => path.join(app.getPath('userData'), 'yunjing-site-library.json');

let cacheMem = null;
let cacheLoaded = false;
let syncRunning = false;
let syncQueued = false;
let syncTimer = null;
let lastRunAt = 0;
let lastAuthExpired = false;
let lastProgress = { phase: 'idle', done: 0, total: 0, message: '', updated: false, connected: false, authExpired: false };

function dlog(msg) { try { ctx.dlog('[site-lib] ' + msg); } catch {} }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function sha1(s) { return crypto.createHash('sha1').update(String(s)).digest('hex'); }

function userErr(msg) {
  const e = new Error(msg || '操作失败');
  e.userMessage = true;
  return e;
}

function ensureCfg() {
  if (!ctx.config) return { base: DEFAULT_BASE, token: '', name: '', uid: '', lastCheck: 0 };
  if (!ctx.config.siteLib || typeof ctx.config.siteLib !== 'object') {
    ctx.config.siteLib = { base: DEFAULT_BASE, token: '', name: '', uid: '', lastCheck: 0 };
  }
  const s = ctx.config.siteLib;
  if (typeof s.base !== 'string' || !s.base.trim()) s.base = DEFAULT_BASE;
  if (typeof s.token !== 'string') s.token = '';
  if (typeof s.name !== 'string') s.name = '';
  if (typeof s.uid !== 'string') s.uid = '';
  if (typeof s.lastCheck !== 'number') s.lastCheck = Number(s.lastCheck) || 0;
  return s;
}

function normalizeBase(raw) {
  let s = String(raw || DEFAULT_BASE).trim() || DEFAULT_BASE;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  s = s.replace(/\/+$/, '');
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) return DEFAULT_BASE;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch { return DEFAULT_BASE; }
}

function flushCfg() {
  try {
    if (ctx.flushConfig) ctx.flushConfig();
    else if (ctx.saveConfig) ctx.saveConfig();
  } catch {}
}

// ---------- HTTP（主进程直连，不走渲染层跨域） ----------
function httpJson(urlStr, opts = {}, redirects = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { return reject(userErr('提示词站地址不正确')); }
    if (!/^https?:$/.test(u.protocol)) return reject(userErr('提示词站地址不正确'));
    const mod = u.protocol === 'https:' ? https : http;
    const headers = Object.assign({
      'Accept': 'application/json',
      'User-Agent': 'YunjingAI-Plugin/X1.00',
    }, opts.headers || {});
    let bodyBuf = null;
    if (opts.body !== undefined) {
      bodyBuf = Buffer.from(JSON.stringify(opts.body), 'utf8');
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = String(bodyBuf.length);
    }
    const req = mod.request(u, { method: opts.method || 'GET', headers, timeout: opts.timeout || 25000 }, (res) => {
      const status = res.statusCode || 0;
      const loc = res.headers && res.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && loc && redirects < 3) {
        try { res.resume(); } catch {}
        const next = new URL(loc, u).toString();
        return httpJson(next, Object.assign({}, opts, { method: status === 303 ? 'GET' : (opts.method || 'GET'), body: status === 303 ? undefined : opts.body }), redirects + 1).then(resolve, reject);
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > 24 * 1024 * 1024) { try { req.destroy(new Error('RESP_TOO_LARGE')); } catch {} return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = JSON.parse(text); } catch {}
        resolve({ status, data, text, headers: res.headers });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => { try { req.destroy(Object.assign(new Error('请求超时'), { timeout: true })); } catch {} });
    req.on('error', reject);
    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

function apiErrText(r, fallback) {
  const d = r && r.data;
  let m = '';
  if (d && typeof d === 'object') {
    if (typeof d['错'] === 'string') m = d['错'];
    else if (typeof d.error === 'string') m = d.error;
    else if (typeof d.detail === 'string') m = d.detail;
  }
  if (!m) {
    const st = r && r.status;
    if (st === 401) m = '登录已过期，请重新登录';
    else if (st === 403) m = '账号没有权限读取这项内容';
    else if (st === 429) m = '操作太频繁了，请稍后再试';
    else if (st === 404) m = '提示词站没有找到对应内容';
    else if (st >= 500) m = '提示词站暂时不可用，请稍后再试';
    else m = fallback || '提示词站返回异常';
  }
  return m;
}

function friendlyNet(e) {
  if (e && e.userMessage) return e.message;
  const code = (e && e.code) || '';
  if (e && (e.timeout || code === 'ETIMEDOUT')) return '连接云景提示词站超时，请检查网络后重试';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '找不到云景提示词站，请检查网络连接';
  if (['ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE'].includes(code)) return '暂时连不上云景提示词站，请稍后再试';
  if (e && /RESP_TOO_LARGE/.test(String(e.message || ''))) return '提示词站返回内容过大，已停止同步';
  if (e && /certificate|SSL|TLS/i.test(String(e.message || ''))) return '网站证书校验失败，请检查系统时间或网络';
  if (e && e.message && /[\u4e00-\u9fff]/.test(e.message) && !/[A-Za-z]{4,}/.test(e.message)) return e.message;
  return '连接云景提示词站失败，请稍后重试';
}

// ---------- 缓存 ----------
function loadCache() {
  if (cacheLoaded) return cacheMem;
  cacheLoaded = true;
  try {
    if (fs.existsSync(cachePath())) {
      const j = JSON.parse(fs.readFileSync(cachePath(), 'utf8'));
      if (j && j.version === CACHE_VERSION && Array.isArray(j.prompts) && Array.isArray(j.categories)) cacheMem = j;
    }
  } catch { cacheMem = null; }
  return cacheMem;
}

function saveCache(obj) {
  cacheMem = obj;
  cacheLoaded = true;
  try {
    const p = cachePath();
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p + '.tmp', JSON.stringify(obj), 'utf8');
    fs.renameSync(p + '.tmp', p);
  } catch (e) { dlog('缓存写入失败：' + (e && e.message)); }
}

function clearCache() {
  cacheMem = null;
  cacheLoaded = true;
  try { if (fs.existsSync(cachePath())) fs.unlinkSync(cachePath()); } catch {}
}

// ---------- 数据规整 ----------
function catKey(group, name) { return String(group || '其他').trim() + '::' + String(name || '未分类').trim(); }

function normalizePublic(w, fallback) {
  const group = String((w && w['组']) || (fallback && fallback['组']) || '其他').trim() || '其他';
  const category = String((w && w['分类名']) || (fallback && fallback['分类名']) || '未分类').trim() || '未分类';
  const body = typeof (w && w['正文']) === 'string' ? w['正文'] : '';
  const id = String((w && w.id) || (fallback && fallback.id) || '');
  const name = String((w && w['名称']) || (fallback && fallback['名称']) || '未命名').trim() || '未命名';
  const format = String((w && w['格式']) || (fallback && fallback['格式']) || 'text');
  return {
    id, name, category, group, format,
    key: catKey(group, category),
    chars: body.length || Number((fallback && fallback['字数']) || 0),
    body,
    summary: String((w && w['摘要']) || (fallback && fallback['摘要']) || ''),
    source: String((w && w['来源']) || ''),
    creator: String((w && w['创作者']) || ''),
    private: false,
  };
}

function normalizePrivate(p) {
  const category = String((p && p['分类名']) || '个人提示词').trim() || '个人提示词';
  const body = typeof (p && p['正文']) === 'string' ? p['正文'] : '';
  return {
    id: String((p && p.id) || ''),
    name: String((p && p['名称']) || '未命名').trim() || '未命名',
    category,
    group: '个人',
    key: catKey('个人', category),
    format: String((p && p['格式']) || 'text'),
    chars: body.length || Number((p && p['字数']) || 0),
    body,
    summary: String((p && p['摘要']) || ''),
    source: String((p && p['来源']) || '个人录入 · 仅自己可见'),
    creator: '',
    private: true,
    revision: String((p && p.revision) || ''),
  };
}

function buildCategories(rawCats, prompts) {
  const list = [];
  const seen = new Set();
  for (const c of (rawCats || [])) {
    if (!c) continue;
    const name = String(c.name !== undefined ? c.name : (c['名'] || '')).trim() || '未分类';
    const group = String(c.group !== undefined ? c.group : (c['组'] || '')).trim() || '其他';
    const key = String(c.key || catKey(group, name));
    if (seen.has(key)) continue;
    seen.add(key);
    list.push({ key, name, group, count: 0 });
  }
  for (const p of prompts) {
    if (!seen.has(p.key)) {
      seen.add(p.key);
      list.push({ key: p.key, name: p.category, group: p.group || '其他', count: 0 });
    }
  }
  const counts = Object.create(null);
  for (const p of prompts) counts[p.key] = (counts[p.key] || 0) + 1;
  return list.map((c) => ({ key: c.key, name: c.name, group: c.group, count: counts[c.key] || 0 })).filter((c) => c.count > 0);
}

function emitProgress(p) {
  let connected = false;
  try { connected = !!ensureCfg().token; } catch {}
  lastProgress = Object.assign({
    phase: 'idle', done: 0, total: 0, message: '', updated: false,
    connected, authExpired: lastAuthExpired,
  }, p || {});
  try { if (ctx.broadcast) ctx.broadcast('site-lib-progress', lastProgress); } catch {}
}

function currentView(includePrompts) {
  const s = ensureCfg();
  const c = loadCache();
  const sameAccount = !!(c && (!c.uid || !s.uid || c.uid === s.uid));
  const out = {
    connected: !!s.token,
    authExpired: lastAuthExpired,
    account: { name: s.name || '', uid: s.uid || '' },
    hasCache: !!c,
    siteName: (c && c.siteName) || '云景提示词站',
    siteGeneratedAt: (c && c.siteGeneratedAt) || '',
    syncedAt: (c && c.syncedAt) || 0,
    checkedAt: (c && c.checkedAt) || 0,
    categories: c && sameAccount ? c.categories : [],
    promptCount: c && sameAccount ? c.prompts.length : 0,
    progress: lastProgress,
  };
  if (includePrompts) out.prompts = c && sameAccount ? c.prompts : [];
  return out;
}

// ---------- 缓慢取正文（导出不可用时走这里） ----------
async function fetchPublicSlowly({ base, token, summaries, oldById, emit }) {
  const out = [];
  const total = summaries.length;
  let failed = 0;
  for (let i = 0; i < total; i++) {
    const s = summaries[i];
    const id = String(s.id || '');
    const name = String(s['名称'] || '').trim() || '未命名';
    const category = String(s['分类名'] || '').trim() || '未分类';
    const group = String(s['组'] || '').trim() || '其他';
    const chars = Number(s['字数']) || 0;
    const format = String(s['格式'] || 'text');
    const o = oldById.get(id);
    const reusable = o && o.body && o.name === name && o.category === category && o.group === group && o.chars === chars && o.format === format;
    let body = reusable ? o.body : null;
    let meta = o;
    if (!reusable) {
      try {
        const r = await httpJson(base + '/api/' + encodeURIComponent('词') + '?id=' + encodeURIComponent(id), { headers: { 'X-Token': token }, timeout: 25000 });
        if (r.status === 401) return { authExpired: true };
        if (r.status === 200 && r.data && typeof r.data['正文'] === 'string') {
          body = r.data['正文'];
          meta = r.data;
        } else if (o && o.body) {
          failed++;
        } else {
          failed++;
          dlog('跳过读取失败的词条 ' + id + '：' + apiErrText(r, '没有正文'));
        }
      } catch (e) {
        if (o && o.body) { failed++; } else { failed++; }
      }
      if (i < total - 1) await sleep(SLOW_DELAY_MS);   // 缓慢刷新：逐条间隔，别把网站打满
    }
    if (body != null) {
      out.push(normalizePublic(Object.assign({}, s, meta || {}, { id, '名称': name, '分类名': category, '组': group, '格式': format, '正文': body }), s));
    }
    emit({ phase: 'fetching', done: i + 1, total, message: '正在缓慢刷新 ' + (i + 1) + '/' + total + '…' });
  }
  if (failed && !out.length) throw userErr('提示词正文读取失败，请稍后再试');
  return { prompts: out, failed };
}

function markAuthExpired() {
  const s = ensureCfg();
  s.token = '';
  s.lastCheck = 0;
  flushCfg();
  lastAuthExpired = true;
  // 只保留公开词库；上一个账号的私有词不能留给下一个人看
  const c = loadCache();
  if (c && c.prompts.some((p) => p.private)) {
    c.prompts = c.prompts.filter((p) => !p.private);
    c.privateDigest = '';
    c.categories = buildCategories(c.categories, c.prompts);
    saveCache(c);
  }
  emitProgress({ phase: 'auth', connected: false, authExpired: true, message: '登录已过期，请重新登录' });
  dlog('登录已过期，已清除令牌');
  return { ok: false, authExpired: true, error: '登录已过期，请重新登录' };
}

// ---------- 同步主流程 ----------
async function runSync(reason) {
  const s = ensureCfg();
  if (!s.token) {
    emitProgress({ phase: 'idle', connected: false, message: lastAuthExpired ? '登录已过期，请重新登录' : '登录后自动同步云景提示词站' });
    return { ok: false, error: '请先登录云景提示词站' };
  }
  if (syncRunning) return { ok: true, started: false, running: true };
  syncRunning = true;
  lastRunAt = Date.now();
  const base = normalizeBase(s.base);
  const token = s.token;
  try {
    emitProgress({ phase: 'checking', message: '正在检查网站更新…' });
    const [meR, listR] = await Promise.all([
      httpJson(base + '/api/' + encodeURIComponent('我'), { headers: { 'X-Token': token }, timeout: 20000 }),
      httpJson(base + '/api/' + encodeURIComponent('列表'), { timeout: 20000 }),
    ]);
    if (meR.status === 401) return markAuthExpired();
    if (meR.status !== 200 || !meR.data) throw userErr(apiErrText(meR, '读取账号资料失败'));
    if (listR.status !== 200 || !listR.data) throw userErr(apiErrText(listR, '读取提示词目录失败'));

    const me = meR.data;
    const listData = listR.data;
    const uid = String(me['UID'] || s.uid || '');
    const name = String(me['名'] || s.name || '');
    const categoriesRaw = Array.isArray(listData['分类']) ? listData['分类'] : [];
    const summaries = Array.isArray(listData['词']) ? listData['词'] : [];
    const genAt = String(listData['生成于'] || '');
    const listDigest = sha1(JSON.stringify({
      gen: genAt,
      cats: categoriesRaw.map((c) => [c && c['名'], c && c['组'], c && c['数']]),
      words: summaries.map((w) => [w.id, w['名称'], w['分类名'], w['组'], w['字数'], w['格式'], w['摘要'] || '']),
    }));

    // 账号私有词库清单：接口失败不挡公开词库
    let wsData = null;
    try {
      const wsR = await httpJson(base + '/api/workspace', { headers: { 'X-Token': token }, timeout: 20000 });
      if (wsR.status === 401) return markAuthExpired();
      if (wsR.status === 200 && wsR.data && typeof wsR.data === 'object') wsData = wsR.data;
    } catch (e) { dlog('我的词库清单读取失败（不影响公开词库）：' + friendlyNet(e)); }
    const privateSummaries = wsData && Array.isArray(wsData.private_prompts) ? wsData.private_prompts : null;
    const privateSig = privateSummaries
      ? sha1(JSON.stringify(privateSummaries.map((p) => [p.id, p['名称'], p['分类名'], p['字数'], p.revision])))
      : '';

    const old = loadCache();
    const oldValid = !!(old && old.uid === uid && old.base === base);
    const oldPublic = oldValid ? old.prompts.filter((p) => !p.private && p.body) : [];
    const oldPrivate = oldValid ? old.prompts.filter((p) => p.private && p.body) : [];
    const oldById = new Map(oldPublic.map((p) => [p.id, p]));

    let needPublic = !oldValid || old.listDigest !== listDigest || old.siteGeneratedAt !== genAt || !oldPublic.length;
    if (!needPublic) {
      const have = new Set(oldPublic.map((p) => p.id));
      if (summaries.some((w) => !have.has(String(w.id)))) needPublic = true;
    }

    let publicPrompts = oldPublic;
    let usedExport = false;
    let syncNote = '';
    let expR = null;
    if (needPublic) {
      emitProgress({ phase: 'fetching', total: summaries.length, done: 0, message: '发现网站更新，正在拉取全部分类…' });
      try {
        expR = await httpJson(base + '/api/' + encodeURIComponent('导出'), { headers: { 'X-Token': token }, timeout: 40000 });
      } catch (e) { throw userErr(friendlyNet(e)); }
      if (expR.status === 401) return markAuthExpired();
      if (expR.status === 200 && expR.data && Array.isArray(expR.data['词'])) {
        const byId = new Map(expR.data['词'].map((w) => [String(w.id), w]));
        const out = [];
        for (const sum of summaries) {
          const w = byId.get(String(sum.id));
          if (w) { out.push(normalizePublic(w, sum)); byId.delete(String(sum.id)); }
        }
        for (const w of byId.values()) out.push(normalizePublic(w));
        publicPrompts = out;
        usedExport = true;
      } else if (expR.status === 403) {
        // 没签确认书时导出被禁：改走逐条 /api/词，按 130ms 一条缓慢刷新
        const res = await fetchPublicSlowly({
          base, token, summaries, oldById,
          emit: (p) => emitProgress(p),
        });
        if (res && res.authExpired) return markAuthExpired();
        publicPrompts = res.prompts;
        if (res.failed) syncNote = '（' + res.failed + ' 条暂时读取失败，已保留旧内容）';
      } else {
        throw userErr(apiErrText(expR, '读取提示词正文失败'));
      }
    }

    // 账号自己的私有提示词：逐条带节奏读取
    let privatePrompts = oldPrivate;
    let privateChanged = false;
    if (privateSummaries) {
      const oldPrivById = new Map(oldPrivate.map((p) => [p.id, p]));
      const needPriv = privateSummaries.some((ps) => {
        const o = oldPrivById.get(String(ps.id));
        return !o || o.revision !== String(ps.revision || '') || o.name !== String(ps['名称'] || '').trim()
          || o.category !== String(ps['分类名'] || '').trim() || o.chars !== (Number(ps['字数']) || 0);
      });
      if (privateSig !== (oldValid ? old.privateDigest : '') || needPriv || oldPrivate.length !== privateSummaries.length) {
        const out = [];
        const total = privateSummaries.length;
        for (let i = 0; i < total; i++) {
          const ps = privateSummaries[i];
          const id = String(ps.id || '');
          const o = oldPrivById.get(id);
          let body = o && o.body && o.revision === String(ps.revision || '') ? o.body : null;
          if (body === null) {
            emitProgress({ phase: 'fetching', done: i + 1, total, message: '正在同步我的提示词 ' + (i + 1) + '/' + total + '…' });
            const r = await httpJson(base + '/api/' + encodeURIComponent('词') + '?id=' + encodeURIComponent(id), { headers: { 'X-Token': token }, timeout: 25000 });
            if (r.status === 401) return markAuthExpired();
            if (r.status !== 200 || !r.data || typeof r.data['正文'] !== 'string') throw userErr(apiErrText(r, '读取我的提示词失败'));
            body = r.data['正文'];
            if (i < total - 1) await sleep(SLOW_DELAY_MS);
          }
          out.push(normalizePrivate(Object.assign({}, ps, { '正文': body })));
        }
        privatePrompts = out;
        privateChanged = true;
      }
    } else if (oldValid) {
      privatePrompts = oldPrivate;
    } else {
      privatePrompts = [];
    }

    // 保存前核对账号没被切换/退出（避免旧请求覆盖新账号缓存）
    const cur = ensureCfg();
    if (cur.token !== token) return { ok: false, error: '账号已切换' };

    const prompts = publicPrompts.concat(privatePrompts);
    const categories = buildCategories(categoriesRaw, prompts);
    const changed = !oldValid || needPublic || privateChanged || !old || old.prompts.length !== prompts.length;
    const now = Date.now();
    const siteName = String((expR && expR.data && expR.data['站点名']) || (old && old.siteName) || '云景提示词站');
    let dirtyCfg = false;
    if (cur.lastCheck !== now) { cur.lastCheck = now; dirtyCfg = true; }
    if (name && cur.name !== name) { cur.name = name; dirtyCfg = true; }
    if (uid && cur.uid !== uid) { cur.uid = uid; dirtyCfg = true; }
    if (dirtyCfg && ctx.saveConfig) ctx.saveConfig();

    const nextCache = {
      version: CACHE_VERSION,
      base, uid,
      accountName: name,
      siteName,
      siteGeneratedAt: genAt,
      listDigest,
      privateDigest: privateSummaries ? privateSig : (oldValid ? old.privateDigest || '' : ''),
      syncedAt: changed ? now : ((old && old.syncedAt) || now),
      checkedAt: now,
      categories,
      prompts,
    };
    saveCache(nextCache);
    lastAuthExpired = false;
    const msg = changed
      ? ('已同步 ' + prompts.length + ' 条 · ' + categories.length + ' 个分类' + syncNote)
      : ('已是最新 · ' + prompts.length + ' 条 · ' + categories.length + ' 个分类');
    emitProgress({ phase: 'done', done: prompts.length, total: prompts.length, updated: !!changed, message: msg, checkedAt: now });
    dlog((changed ? '更新完成' : '检查完成（无变化）') + '：' + prompts.length + ' 条 / ' + categories.length + ' 类 / 账号 ' + name + '(' + uid + ') / ' + (usedExport ? '整包导出' : (needPublic ? '逐条刷新' : '本地缓存') ) + ' / 来源 ' + reason);
    return { ok: true, updated: !!changed, count: prompts.length, categories: categories.length };
  } catch (e) {
    const msg = friendlyNet(e);
    dlog('同步失败：' + msg);
    emitProgress({ phase: 'error', message: msg });
    return { ok: false, error: msg };
  } finally {
    syncRunning = false;
    if (syncQueued) {
      syncQueued = false;
      setTimeout(() => {
        try {
          if (ensureCfg().token) void runSync('queued');
          else emitProgress({ phase: 'idle', connected: false, message: '' });
        } catch {}
      }, 900);
    }
  }
}

function requestSync(opts = {}) {
  const s = ensureCfg();
  if (!s.token) return { ok: false, error: '请先登录云景提示词站', connected: false, authExpired: lastAuthExpired };
  if (syncRunning) {
    if (opts.manual) syncQueued = true;
    return { ok: true, started: false, running: true };
  }
  const now = Date.now();
  if (!opts.manual && now - lastRunAt < MIN_REOPEN_CHECK_MS) return { ok: true, started: false, recent: true };
  lastRunAt = now;
  setImmediate(() => { void runSync(opts.reason || (opts.manual ? 'manual' : 'open')); });
  return { ok: true, started: true };
}

async function login(payload) {
  const s = ensureCfg();
  const base = normalizeBase(s.base);
  const account = String((payload && payload.account) || '').trim();
  const password = String((payload && payload.password) || '');
  if (!account) return { ok: false, error: '请输入网站账号或 8 位 UID' };
  if (!password) return { ok: false, error: '请输入网站密码' };
  const loginType = /^\d{8}$/.test(account) ? 'uid' : 'username';
  let r;
  try {
    r = await httpJson(base + '/api/' + encodeURIComponent('登录'), {
      method: 'POST',
      body: { '名': account, '密码': password, '登录方式': loginType },
      timeout: 25000,
    });
  } catch (e) { return { ok: false, error: friendlyNet(e) }; }
  if (r.status !== 200 || !r.data || typeof r.data['令牌'] !== 'string' || !r.data['令牌']) {
    return { ok: false, error: apiErrText(r, '登录失败，请检查账号或密码') };
  }
  const token = r.data['令牌'];
  let meR;
  try {
    meR = await httpJson(base + '/api/' + encodeURIComponent('我'), { headers: { 'X-Token': token }, timeout: 20000 });
  } catch (e) { return { ok: false, error: friendlyNet(e) }; }
  if (meR.status !== 200 || !meR.data) return { ok: false, error: apiErrText(meR, '登录成功但读取账号资料失败') };
  const uid = String(meR.data['UID'] || r.data['UID'] || '');
  const name = String(meR.data['名'] || r.data['名'] || account);
  const prevUid = s.uid || '';
  if (prevUid && uid && prevUid !== uid) clearCache();
  s.base = base;
  s.token = token;
  s.name = name;
  s.uid = uid;
  s.lastCheck = 0;
  flushCfg();
  lastAuthExpired = false;
  lastRunAt = 0;
  dlog('登录成功：' + name + '(' + uid + ')');
  try { if (ctx.siteVaultOnLogin) ctx.siteVaultOnLogin('login'); } catch {}
  if (syncRunning) syncQueued = true;
  else setImmediate(() => { void runSync('login'); });
  return { ok: true, user: { name, uid } };
}

function logout() {
  const s = ensureCfg();
  s.token = '';
  s.name = '';
  s.uid = '';
  s.lastCheck = 0;
  flushCfg();
  lastAuthExpired = false;
  syncQueued = false;
  clearCache();
  emitProgress({ phase: 'idle', connected: false, message: '' });
  try { if (ctx.siteVaultOnLogout) ctx.siteVaultOnLogout(); } catch {}
  dlog('已退出登录并清空词站缓存');
  return { ok: true };
}

// ---------- IPC ----------
ipcMain.handle('site-lib-get', () => currentView(true));
ipcMain.handle('site-lib-status', () => currentView(false));
ipcMain.handle('site-lib-login', (_e, payload) => login(payload || {}));
ipcMain.handle('site-lib-logout', () => logout());
ipcMain.handle('site-lib-sync', (_e, opts) => requestSync(opts || {}));
ipcMain.handle('site-lib-open-site', async () => {
  const s = ensureCfg();
  try { await shell.openExternal(normalizeBase(s.base)); return { ok: true }; } catch (e) { return { ok: false, error: '打不开浏览器' }; }
});
ipcMain.handle('site-lib-open-panel', () => {
  // 提示词库卡点「词库」：把提示词卡翻到站内词库面；重复广播几次，兼顾卡片刚被打开还在加载的情况
  const ping = () => { try { if (ctx.broadcast) ctx.broadcast('site-lib-open-panel', {}); } catch {} };
  setTimeout(ping, 80);
  setTimeout(ping, 650);
  setTimeout(ping, 1350);
  return { ok: true };
});
ipcMain.handle('open-external-url', async (_e, url) => {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return { ok: false, error: '只支持 https 链接' };
    if (!/(^|\.)yunjing0810\.xyz$/i.test(u.hostname)) return { ok: false, error: '只允许打开云景系列网站' };
    await shell.openExternal(u.href);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: '打不开链接' };
  }
});
ipcMain.handle('copy-text', (_e, text) => {
  try { clipboard.writeText(String(text || '')); return { ok: true }; } catch (e) { return { ok: false }; }
});

// 开机后延迟一点先检查一次（等配置和各窗口都就绪），之后每 15 分钟缓慢后台检查
ctx.siteLibAutoStart = () => {
  lastAuthExpired = false;
  setTimeout(() => {
    try {
      const s = ensureCfg();
      if (s.token) { dlog('开机自动联网检查'); void runSync('startup'); }
    } catch {}
  }, 1400);
  if (syncTimer) clearInterval(syncTimer);
  syncTimer = setInterval(() => {
    try {
      const s = ensureCfg();
      if (s.token && !syncRunning) void runSync('auto');
    } catch {}
  }, AUTO_INTERVAL_MS);
  if (syncTimer.unref) syncTimer.unref();
};

ctx.siteLibSyncNow = () => requestSync({ manual: true });

// 给 AI 对话接入提示词站用：同一个登录态、同一套错误提示与 401 过期处理
ctx.siteAuth = () => {
  const s = ensureCfg();
  return { base: normalizeBase(s.base), connected: !!s.token, name: s.name || '', uid: s.uid || '', authExpired: !!lastAuthExpired };
};
ctx.siteApi = async (pathname, opts = {}) => {
  const s = ensureCfg();
  const token = s.token;
  if (!token) return { ok: false, status: 0, authExpired: !!lastAuthExpired, error: '请先登录云景提示词站' };
  const base = normalizeBase(s.base);
  const p = String(pathname || '');
  const url = base + (p.startsWith('/api/') ? p : '/api/' + p.replace(/^\/+/, ''));
  let r;
  try {
    r = await httpJson(url, {
      method: opts.method || 'GET',
      body: opts.body,
      headers: Object.assign({ 'X-Token': token }, opts.headers || {}),
      timeout: opts.timeout || 25000,
    });
  } catch (e) { return { ok: false, status: 0, network: true, error: friendlyNet(e) }; }
  if (r.status === 401) {
    const expired = markAuthExpired();
    return Object.assign({}, expired, { status: 401, data: r.data });
  }
  if (r.status < 200 || r.status >= 300) {
    return { ok: false, status: r.status, data: r.data, error: apiErrText(r, opts.fallback || '云景提示词站返回异常') };
  }
  return { ok: true, status: r.status, data: r.data, text: r.text };
};