// AI对话：复用生图渠道，纯文本调用generateContent
// 历史存文档目录独立文件（卸载重装不丢）——不进config，防"聊天越多config越肥"重蹈refImages撑爆webview_storage的覆辙
const { app, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');
const { isChatModel } = require('./model-kind');   // 0908：拉取模型只留语言模型

const config = ctx.config;

const STORE_CAP = 500;   // 落盘保留上限（显示用）
const CTX_CAP = 40;      // 每次请求带给模型的最近消息数（20轮，控token）

const chatHistPath = () => path.join(app.getPath('documents'), '云景AI', 'chat-history.json');
let histCache = null;

// 聊天/识图统一请求器（0907#6/#8根治）：先走Gemini兼容端点，被拒/报错自动改道OpenAI端点。
// ⚠body必须Buffer.from(JSON.stringify(...),'utf8')——JSON.stringify默认不转义中文，
// 裸字符串含非ASCII字符(如"在"=22312)会被某些fetch当ByteString转换抛"Cannot convert argument
// to a ByteString"（0907用户实测batch修图识图预检失败正是这条）。
// 两套body格式按端点切换：Gemini=contents[{role,parts:[{text}|{inlineData}]}]；
// 思考过程剥离（0909用户裁定：只要结果，不要思考）。三种来路一起挡：
//   Gemini parts 里 thought:true 的段 / OpenAI 风格正文里的 <think>…</think>（含 <thinking>）/ 只剩收尾标签的残片
// reasoning_content 这类独立字段本来就不取。剥完为空=走"模型返回空正文"报错路径（思考烧光额度）
const { cleanModelText } = require('./llm-text');
ctx.cleanModelText = cleanModelText;   // autofix 识图同用

// OpenAI=messages[{role,content:字符串或[{type,text|image_url}]}]。contents输入统一Gemini结构。
async function callLLM({ base, key, model, contents, genCfg, image, protocol }, timeoutMs) {
  if (!base || !key) return { ok: false, error: '未配置渠道地址/Key' };
  if (!model) return { ok: false, error: '未选择模型' };
  const kerr = ctx.keyIssue(key);
  if (kerr) return { ok: false, error: kerr };   // 对话/识图共用入口：Key含中文字符在这一并拦下
  const cfg = Object.assign({ temperature: 0.9, topP: 0.95, maxOutputTokens: 8192 }, genCfg || {});
  const baseUrl = base.replace(/\/+$/, '');
  const post = async (url, bodyObj, pick) => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 120000);
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Authorization': 'Bearer ' + key },
        body: Buffer.from(JSON.stringify(bodyObj), 'utf8'),
        signal: ctrl.signal,
      });
      if (!resp.ok) {
        let detail = '';
        try { const j = await resp.json(); detail = (j.error && (j.error.message || j.error.type)) || j.message || ''; } catch {}
        return { ok: false, status: resp.status, error: `HTTP ${resp.status}${detail ? ' — ' + String(detail).slice(0, 160) : ''}` };
      }
      const data = await resp.json();
      if (data.promptFeedback && data.promptFeedback.blockReason) return { ok: false, error: '安全过滤: ' + data.promptFeedback.blockReason };
      const txt = pick(data);
      if (typeof txt === 'string' && txt.trim()) return { ok: true, text: txt };
      // 空正文要说清楚为什么（0908）：思考型模型把输出额度烧在思考上时，网关照样 200 + 空 content，
      // 只报"未返回有效内容"用户无从下手；把 finish 原因与思考 token 数带出来
      const ch0 = data.choices && data.choices[0];
      const cand0 = data.candidates && data.candidates[0];
      const fin = (ch0 && ch0.finish_reason) || (cand0 && cand0.finishReason) || '';
      const u = data.usage || {};
      const think = (u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens)
        || (data.usageMetadata && data.usageMetadata.thoughtsTokenCount) || 0;
      return { ok: false, error: '模型返回空正文' + (fin ? '(finish=' + fin + ')' : '') + (think ? '，思考已耗 ' + think + ' token，输出上限 ' + cfg.maxOutputTokens : '') };
    } catch (e) {
      return { ok: false, error: e.name === 'AbortError' ? '请求超时' : (e.message || String(e)) };
    } finally { clearTimeout(timer); }
  };
  const pickGemini = (data) => {
    const cand = data.candidates && data.candidates[0];
    if (cand && cand.finishReason === 'SAFETY') return '';
    const parts = (cand && cand.content && cand.content.parts) || [];
    // 跳过 thought:true 的思考段，其余文本段拼起来（原来只取 parts[0]：思考段排第一时正文被丢/思考被当回复）
    return cleanModelText(parts.filter((p) => p && p.text != null && !p.thought).map((p) => p.text).join(''));
  };
  // 与提示词站「模型服务配置」保持同一种协议选择：openai 只走 OpenAI 端点，gemini 只走 Gemini 端点，auto 才两端自动重试
  const proto = String(protocol || 'auto').toLowerCase();
  const tryGemini = () => post(baseUrl + '/v1beta/models/' + model + ':generateContent', { contents, generationConfig: cfg }, pickGemini);
  const buildOpenAIMessages = () => {
    const messages = [];
    for (const c of contents) {
      const role = c.role === 'model' ? 'assistant' : 'user';
      const parts = c.parts || [];
      let content;
      if (parts.length === 1 && parts[0].text != null) content = parts[0].text;
      else {
        content = [];
        for (const p of parts) {
          if (p.inlineData && p.inlineData.data) {
            // 用 inlineData 里真实的 mime + 已编码的 base64（v1.1.10 修：老代码把文件路径当 base64 拼进去，OpenAI 协议渠道的图会坏）
            content.push({ type: 'image_url', image_url: { url: 'data:' + ((p.inlineData && p.inlineData.mimeType) || 'image/jpeg') + ';base64,' + p.inlineData.data } });
            if (p.text) content.push({ type: 'text', text: p.text });
          } else if (p.text != null) content.push({ type: 'text', text: p.text });
        }
      }
      messages.push({ role, content });
    }
    return messages;
  };
  const pickOpenAI = (data) => {
    const c = data.choices && data.choices[0];
    const t = c && c.message && c.message.content;
    return cleanModelText(Array.isArray(t) ? t.map((x) => x.text || '').join('') : t);
  };
  const tryOpenAI = () => {
    const body = { model, messages: buildOpenAIMessages() };
    // 明确选 OpenAI 协议时按提示词站的发法只带 model/messages/stream，避免某些推理模型拒收 temperature/top_p/max_tokens
    if (proto === 'openai') body.stream = false;
    else Object.assign(body, { temperature: cfg.temperature, top_p: cfg.topP, max_tokens: cfg.maxOutputTokens });
    return post(baseUrl + '/v1/chat/completions', body, pickOpenAI);
  };
  if (proto === 'openai') return tryOpenAI();
  if (proto === 'gemini') return tryGemini();
  // auto：Gemini端点（首试），GPT/Claude系或Gemini被拒改道OpenAI风格（坑75：AJI的GPT/Claude只认这个端点）
  const g = await tryGemini();
  if (g.ok) return g;
  const o = await tryOpenAI();
  if (o.ok) return o;
  return { ok: false, status: o.status || g.status, error: g.error + '；改道OpenAI端点也失败: ' + (o.error || '') };
}

// ---------- 对话渠道解析（0908 与生图彻底解耦）----------
// 对话只认 config.chatProviders（内置 aji/grs 各自的 Key + 用户自定义 cc_*），绝不碰 config.providers（生图渠道）。
// 模型目录：内置渠道=providers.js 的 chatModels 静态表（dead 的不列）；cc_*=拉取后存进 models。
// 角色专属模型：config.chat.roleModels[角色id或名]={provider,model}；没设或渠道/模型已不存在→回落全局 chat.provider/model。
function chatModelList(prov) {
  const cp = config.chatProviders[prov];
  if (!cp) return [];
  const meta = ctx.PROVIDERS && ctx.PROVIDERS[prov];
  if (meta && meta.chatModels && Object.keys(meta.chatModels).length) {
    return Object.keys(meta.chatModels).map((id) => ({ id, name: meta.chatModels[id].name || id, dead: !!meta.chatModels[id].dead }));
  }
  return (cp.models || []).map((id) => ({ id, name: id, dead: false }));
}
function chatProvidersTable() {
  const out = {};
  for (const k of Object.keys(config.chatProviders)) {
    const c = config.chatProviders[k];
    const key = c.key || '';
    // keyMask：给设置面显示"已存了哪把 Key"（首3+尾4），不回传明文
    const keyMask = key ? (key.length > 10 ? key.slice(0, 3) + '••••••' + key.slice(-4) : '••••' + key.slice(-2)) : '';
    out[k] = { label: c.label || k, base: c.base || '', hasKey: !!key, keyMask, builtin: !/^cc_/.test(k), protocol: c.protocol || 'auto', siteChat: !!c.siteChat, models: chatModelList(k) };
  }
  return out;
}
// role: 角色 id（内置 b_*）或自定义角色名；不传=当前角色
function resolveChat(role) {
  const r = role !== undefined ? role : (config.chat.currentPreset || '');
  const rm = (config.chat.roleModels || {})[r];
  let prov = (rm && rm.provider) || config.chat.provider || 'grs';
  let model = (rm && rm.model) || '';
  let perRole = !!(rm && rm.provider && config.chatProviders[rm.provider]);   // 角色指定的渠道还在才算"专属"生效
  if (!config.chatProviders[prov]) { prov = config.chat.provider || 'grs'; model = ''; perRole = false; }
  if (!config.chatProviders[prov]) prov = 'grs';
  const cp = config.chatProviders[prov] || {};
  const list = chatModelList(prov);
  const alive = list.filter((m) => !m.dead).map((m) => m.id);
  if (!model || !alive.includes(model)) model = (config.chat.model && alive.includes(config.chat.model)) ? config.chat.model : (rm && rm.model && !list.length ? rm.model : '');
  if (!model && !list.length) model = config.chat.model || '';   // cc_* 没拉过列表也允许手填
  return { prov, label: cp.label || prov, base: (cp.base || '').replace(/\/+$/, ''), key: ctx.cleanKey(cp.key), model, protocol: cp.protocol || 'auto', siteChat: !!cp.siteChat, perRole };
}
ctx.chatResolve = resolveChat;   // autofix 识图等直调（它们有自己的 det.provider/model 时只借 base/key）
ctx.chatProvidersTable = chatProvidersTable;
ipcMain.handle('chat-providers', () => ({ conf: chatProvidersTable(), current: config.chat.provider, roleModels: config.chat.roleModels || {} }));
// 自定义对话渠道拉模型：用该渠道自己的 base/key 请求 /v1/models，结果存进 chatProviders[prov].models
ipcMain.handle('chat-models-fetch', async (_e, { prov }) => {
  const cp = config.chatProviders[prov];
  if (!cp) return { ok: false, error: '渠道不存在' };
  const base = (cp.base || '').replace(/\/+$/, ''), key = ctx.cleanKey(cp.key);
  if (!base || !key) return { ok: false, error: '请先填该渠道的地址和Key' };
  const kerr = ctx.keyIssue(key, cp.label || prov);
  if (kerr) return { ok: false, error: kerr };
  try {
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 20000);
    const resp = await fetch(base + '/v1/models', { headers: { 'Authorization': 'Bearer ' + key }, signal: ctrl.signal });
    clearTimeout(t);
    if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
    const data = await resp.json();
    // 0908用户裁定：对话卡只列语言模型——生图/音频/视频/向量等非对话模型一律排除（黑名单判定见 model-kind.js）
    const all = (data.data || data.models || []).map((m) => m.id || m.name).filter(Boolean).map((s) => String(s).replace(/^models\//, ''));
    const ids = all.filter(isChatModel).sort();
    cp.models = ids;
    ctx.saveConfig();
    ctx.broadcast('chat-vars', config.chat);
    return { ok: true, models: ids, total: all.length };
  } catch (e) { return { ok: false, error: e.name === 'AbortError' ? '请求超时' : (e.message || String(e)) }; }
});
function histLoad() {
  if (histCache) return histCache;
  try { histCache = JSON.parse(fs.readFileSync(chatHistPath(), 'utf8')); }
  catch { histCache = null; }
  if (!Array.isArray(histCache)) histCache = [];
  // 一次性迁移：老版本历史存在config.chat.history里，搬进独立文件后从config清除
  if (!histCache.length && Array.isArray(config.chat.history) && config.chat.history.length) {
    histCache = config.chat.history.slice(-STORE_CAP);
    config.chat.history = [];
    ctx.saveConfig();
    histSave();
  }
  return histCache;
}
let histTimer = null;
function histSave() {
  clearTimeout(histTimer);
  histTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(chatHistPath()), { recursive: true });
      fs.writeFileSync(chatHistPath(), JSON.stringify(histCache, null, 2));
    } catch (e) {
      try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [chat] 历史写入失败: ' + (e && e.message) + '\n'); } catch {}
    }
  }, 300);
}

// ================= 多会话 + 云景提示词站同步（X1.00） =================
// 会话落盘：Documents/云景AI/chat-sessions.json；与网站 /api/workspace/personal 的 data.chats 双向合并。
// 结构对齐网站：最多 40 个会话、每个会话最多 200 条消息；只同步当前登录账号的会话，其他账号归档在本机不混传。
const SESSION_CAP = 40;
const MSG_CAP = 200;
const CHAT_SITE_MIN_MS = 12000;
const sessionsPath = () => path.join(app.getPath('documents'), '云景AI', 'chat-sessions.json');
let storeCache = null;
let storeTimer = null;
let chatSyncPromise = null;
let chatSyncQueued = false;
let chatSyncLastAt = 0;
let chatSyncLastResult = { ok: false, count: 0 };
let chatSiteState = { connected: false, syncing: false, lastSync: 0, error: '', account: { name: '', uid: '' } };

function chatLog(msg) { try { if (ctx.dlog) ctx.dlog('[chat] ' + msg); } catch {} }
function newChatId(prefix) { return (prefix || 'm') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function cleanChatTitle(t, fallback) {
  return String(t || fallback || '新对话').replace(/\s+/g, ' ').trim().slice(0, 80) || '新对话';
}
function normalizeLocalMsg(m, sid, idx) {
  if (!m || typeof m !== 'object') return null;
  const role = m.role === 'user' ? 'user' : 'assistant';
  const content = String(m.content != null ? m.content : (m.text != null ? m.text : ''));
  if (!content && !m.img) return null;
  const out = {
    id: String(m.id || ('m' + String(sid || 'x') + '_' + idx + '_' + Math.random().toString(36).slice(2, 6))),
    role, content, ts: Number(m.ts) || Date.now(),
  };
  if (m.img) out.img = String(m.img);
  if (Array.isArray(m.imgs) && m.imgs.length) {   // v1.1.10：附图缩略图（几十 KB 级）随消息落盘，重开软件后仍能显示
    const tt = m.imgs.filter((x) => x && typeof x.thumb === 'string' && /^data:image\//.test(x.thumb)).slice(0, 4).map((x) => ({ thumb: x.thumb, w: Number(x.w) || 0, h: Number(x.h) || 0, name: String(x.name || '').slice(0, 80) }));
    if (tt.length) out.imgs = tt;
  }
  if (m.error) out.error = true;
  if (m.siteRaw && typeof m.siteRaw === 'object') out.siteRaw = m.siteRaw;
  return out;
}
function normalizeLocalSession(s) {
  if (!s || typeof s !== 'object') return null;
  const now = Date.now();
  const sess = {
    id: String(s.id || newChatId('p')),
    title: cleanChatTitle(s.title || s['标题']),
    ts: Number(s.ts || s['时间']) || now,
    updatedAt: Number(s.updatedAt || s.last_activity_at) || Number(s.ts || s['时间']) || now,
    messages: [], uid: typeof s.uid === 'string' ? s.uid : '',
  };
  if (s.synced) sess.synced = true;
  if (s.siteRaw && typeof s.siteRaw === 'object') sess.siteRaw = s.siteRaw;
  const rawMsgs = Array.isArray(s.messages) ? s.messages : [];
  sess.messages = rawMsgs.map((m, i) => normalizeLocalMsg(m, sess.id, i)).filter(Boolean);
  if (sess.messages.length) sess.updatedAt = Math.max(sess.updatedAt, ...sess.messages.map((m) => m.ts || 0));
  return sess;
}
function legacyToSession(items) {
  const list = (Array.isArray(items) ? items : []).map((h, i) => normalizeLocalMsg({
    role: h && h.role === 'user' ? 'user' : 'assistant',
    content: h && h.content != null ? h.content : '',
    ts: h && h.ts, img: h && h.img, id: h && h.id,
  }, 'legacy', i)).filter(Boolean);
  if (!list.length) return null;
  const ts = list[0].ts || Date.now();
  const firstUser = list.find((m) => m.role === 'user');
  return {
    id: newChatId('p'),
    title: cleanChatTitle(firstUser ? firstUser.content.slice(0, 18) : '旧对话记录'),
    ts, updatedAt: list[list.length - 1].ts || ts, messages: list.slice(-MSG_CAP), uid: '',
  };
}
function storeLoad() {
  if (storeCache) return storeCache;
  let st = null;
  let migrated = false;
  try { st = JSON.parse(fs.readFileSync(sessionsPath(), 'utf8')); } catch {}
  if (!st || typeof st !== 'object' || !Array.isArray(st.sessions)) {
    const legacy = legacyToSession(histLoad());
    st = { version: 1, currentId: legacy ? legacy.id : '', sessions: legacy ? [legacy] : [] };
    migrated = !!legacy;
  }
  st.version = 1;
  st.sessions = st.sessions.map(normalizeLocalSession).filter(Boolean);
  st.currentId = typeof st.currentId === 'string' ? st.currentId : '';
  if (st.currentId && !st.sessions.some((s) => s.id === st.currentId)) st.currentId = st.sessions[0] ? st.sessions[0].id : '';
  storeCache = st;
  if (migrated) storeSave();
  return st;
}
function flushStore() {
  clearTimeout(storeTimer); storeTimer = null;
  if (!storeCache) return;
  try {
    fs.mkdirSync(path.dirname(sessionsPath()), { recursive: true });
    fs.writeFileSync(sessionsPath(), JSON.stringify(storeCache, null, 2));
  } catch (e) { chatLog('会话写入失败: ' + (e && e.message)); }
}
function storeSave() {
  clearTimeout(storeTimer);
  storeTimer = setTimeout(flushStore, 260);
}
ctx.flushChatStore = flushStore;
function findSession(id) { return storeLoad().sessions.find((s) => s.id === id) || null; }
function currentSession() {
  const st = storeLoad();
  if (!st.currentId) return null;
  const s = findSession(st.currentId);
  if (!s) return null;
  const auth = ctx.siteAuth ? ctx.siteAuth() : null;
  if (s.uid && auth && auth.connected && auth.uid && s.uid !== auth.uid) return null;
  return s;
}
function sessionMeta(s) {
  const msgs = s.messages || [];
  const last = msgs[msgs.length - 1];
  return {
    id: s.id, title: s.title, ts: s.ts, updatedAt: s.updatedAt, count: msgs.length,
    preview: last ? String(last.content || '').replace(/\s+/g, ' ').slice(0, 60) : '',
    uid: s.uid || '', synced: !!s.synced, pinned: !!((s.siteRaw || {}).pinned),
  };
}
function sessionPayload(s) {
  return s ? { id: s.id, title: s.title, ts: s.ts, updatedAt: s.updatedAt, uid: s.uid || '', synced: !!s.synced, pinned: !!((s.siteRaw || {}).pinned), messages: s.messages || [] } : null;
}
function sortedSessionMetas(st) {
  return st.sessions.slice().sort((a, b) => (Number((b.siteRaw || {}).pinned ? 1 : 0) - Number((a.siteRaw || {}).pinned ? 1 : 0)) || ((b.updatedAt || 0) - (a.updatedAt || 0))).map(sessionMeta);
}
// 切换账号时：其他账号已同步的对话归档在本机、不在当前账号列表露出；本机未归属账号的仍显示
function visibleSessions(st) {
  const auth = ctx.siteAuth ? ctx.siteAuth() : null;
  const uid = (auth && auth.connected && auth.uid) ? auth.uid : '';
  if (!uid) return st.sessions.slice();
  return st.sessions.filter((s) => !s.uid || s.uid === uid);
}
function sortedVisibleSessionMetas(st) { return sortedSessionMetas({ sessions: visibleSessions(st) }); }

// ---------- 网站个人空间 chats 结构 <-> 插件本地会话 ----------
const SITE_CHAT_KEYS = ['id', '标题', '时间', '消息', 'last_activity_at'];
function fromSiteChat(c, uid) {
  if (!c || typeof c !== 'object' || !c.id) return null;
  const now = Date.now();
  const msgs = [];
  for (const m of (Array.isArray(c['消息']) ? c['消息'] : [])) {
    if (!m || m['忙']) continue;
    const role = m['角色'] === 'user' ? 'user' : 'assistant';
    const raw = {};
    for (const k of Object.keys(m)) {
      if (['角色', '文本', 'timestamp', '错'].includes(k)) continue;
      raw[k] = m[k];
    }
    const content = String(m['文本'] || '');
    if (!content && !raw.attachment_ids && !raw['引用']) continue;
    const out = { id: 'r' + String(c.id) + '_' + msgs.length, role, content, ts: Number(m['timestamp']) || Number(c['时间']) || now };
    if (m['错']) out.error = true;
    if (Object.keys(raw).length) out.siteRaw = raw;
    msgs.push(out);
  }
  const extras = {};
  for (const k of Object.keys(c)) { if (!SITE_CHAT_KEYS.includes(k)) extras[k] = c[k]; }
  const ts = Number(c['时间']) || (msgs[0] && msgs[0].ts) || now;
  const updatedAt = Math.max(Number(c.last_activity_at) || 0, ts, ...msgs.map((x) => x.ts || 0));
  return { id: String(c.id), title: cleanChatTitle(c['标题']), ts, updatedAt, messages: msgs.slice(-MSG_CAP), uid, synced: true, siteRaw: extras };
}
function siteMsgOut(m) {
  const out = Object.assign({}, m.siteRaw || {});
  out['角色'] = m.role === 'user' ? 'user' : 'ai';
  out['文本'] = String(m.content || '');
  if (m.role === 'user') {
    if (!out['送给'] && out['文本']) out['送给'] = out['文本'];
    delete out['错'];
  } else if (m.error) out['错'] = true; else delete out['错'];
  if (m.ts) out['timestamp'] = m.ts;
  return out;
}
function toSiteChat(s) {
  const extras = Object.assign({}, s.siteRaw || {});
  delete extras['标题']; delete extras['时间']; delete extras['消息']; delete extras['last_activity_at'];
  const msgs = (s.messages || []).slice(-MSG_CAP).map(siteMsgOut);
  return Object.assign({
    pinned: !!extras.pinned, retention: extras.retention || 'default',
    reference_collections: Array.isArray(extras.reference_collections) ? extras.reference_collections : [],
    reference_enabled: !!extras.reference_enabled,
  }, extras, {
    id: s.id, '标题': cleanChatTitle(s.title), '时间': Number(s.ts) || Date.now(),
    last_activity_at: Number(s.updatedAt) || Number(s.ts) || Date.now(), '消息': msgs,
  });
}
function mergeSessionsForUid(localSessions, remoteChats, uid) {
  const remote = (Array.isArray(remoteChats) ? remoteChats : []).map((c) => fromSiteChat(c, uid)).filter(Boolean);
  const remoteById = new Map(remote.map((s) => [s.id, s]));
  const out = new Map();
  for (const r of remote) out.set(r.id, r);
  for (const raw of localSessions) {
    if (!raw || (raw.uid && raw.uid !== uid)) continue;
    const l = Object.assign({}, raw);
    if (!l.uid) l.uid = uid;
    const r = remoteById.get(l.id);
    if (r) {
      if ((l.updatedAt || 0) > (r.updatedAt || 0)) {
        l.siteRaw = Object.assign({}, r.siteRaw || {}, l.siteRaw || {});
        out.set(l.id, l);
      }
    } else if (!l.synced) {
      out.set(l.id, l);   // 本地新建、还没上过网站 → 推上去
    }
    // 已同步过的会话不在网站列表里 = 网站已删除/移入回收站 → 本地跟着不显示
  }
  const list = [...out.values()];
  list.sort((a, b) => (Number((b.siteRaw || {}).pinned ? 1 : 0) - Number((a.siteRaw || {}).pinned ? 1 : 0)) || ((b.updatedAt || 0) - (a.updatedAt || 0)));
  return list.slice(0, SESSION_CAP).map((s) => { s.synced = true; s.uid = uid; return s; });
}

function chatSiteSnapshot() {
  const a = ctx.siteAuth ? ctx.siteAuth() : { connected: false, name: '', uid: '', authExpired: false };
  return {
    connected: !!(a && a.connected), authExpired: !!(a && a.authExpired),
    account: { name: (a && a.name) || '', uid: (a && a.uid) || '' },
    syncing: !!chatSyncPromise, lastSync: chatSyncLastAt || 0,
    error: chatSiteState.error || '', count: chatSyncLastResult.count || 0,
  };
}
function setChatSiteState(patch) {
  chatSiteState = Object.assign({}, chatSiteState, patch);
  try { if (ctx.broadcast) ctx.broadcast('chat-site-status', chatSiteSnapshot()); } catch {}
}

async function syncChatSite(opts = {}) {
  const auth = ctx.siteAuth ? ctx.siteAuth() : null;
  if (!auth || !auth.connected) {
    setChatSiteState({ connected: false, syncing: false, error: '' });
    return { ok: false, error: '请先登录云景提示词站', connected: false, state: chatSiteSnapshot() };
  }
  if (chatSyncPromise) {
    if (opts.manual) chatSyncQueued = true;
    return chatSyncPromise;
  }
  if (!opts.manual && Date.now() - chatSyncLastAt < CHAT_SITE_MIN_MS) {
    return { ok: true, recent: true, lastSync: chatSyncLastAt, state: chatSiteSnapshot() };
  }
  chatSyncPromise = (async () => {
    setChatSiteState({ connected: true, account: { name: auth.name, uid: auth.uid }, syncing: true, error: '' });
    let lastErr = '';
    let lastAuthExpired = false;
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 450 + attempt * 500));
        const got = await ctx.siteApi('/api/workspace/personal', { method: 'GET', timeout: 25000 });
        if (!got.ok) {
          lastErr = got.error || '读取网站对话失败'; lastAuthExpired = !!got.authExpired;
          if (lastAuthExpired || !got.status || got.status >= 500) break;
          continue;
        }
        const doc = got.data && typeof got.data === 'object' ? got.data : {};
        const revision = doc.revision;
        const data = doc.data && typeof doc.data === 'object' ? doc.data : {};
        const remoteChats = Array.isArray(data.chats) ? data.chats : [];
        const st = storeLoad();
        const merged = mergeSessionsForUid(st.sessions, remoteChats, auth.uid);
        const snapshot = Object.assign({}, data, { chats: merged.map(toSiteChat) });
        const put = await ctx.siteApi('/api/workspace/personal', {
          method: 'PUT', body: { expected_revision: revision, data: snapshot }, timeout: 30000,
        });
        if (!put.ok) {
          lastErr = put.error || '保存网站对话失败'; lastAuthExpired = !!put.authExpired;
          if (put.status === 409 || /冲突|revision|已更新|同时|变化/i.test(lastErr)) continue;
          break;
        }
        const others = st.sessions.filter((s) => s.uid && s.uid !== auth.uid);
        st.sessions = others.concat(merged);
        const visNow = visibleSessions(st);
        if (!st.currentId || !visNow.some((s) => s.id === st.currentId)) st.currentId = sortedSessionMetas({ sessions: visNow })[0] ? sortedSessionMetas({ sessions: visNow })[0].id : '';
        storeSave(); flushStore();
        chatSyncLastAt = Date.now();
        chatSyncLastResult = { ok: true, count: merged.length, revision: put.data && put.data.revision };
        setChatSiteState({ connected: true, account: { name: auth.name, uid: auth.uid }, syncing: false, lastSync: chatSyncLastAt, error: '', count: merged.length });
        try { if (ctx.broadcast) ctx.broadcast('chat-sessions-changed', { source: 'site', currentId: st.currentId }); } catch {}
        return { ok: true, sessions: merged.length, lastSync: chatSyncLastAt, currentId: st.currentId || '', state: chatSiteSnapshot() };
      }
      chatSyncLastResult = { ok: false };
      setChatSiteState({ connected: !lastAuthExpired, syncing: false, error: lastErr || '同步失败', authExpired: lastAuthExpired });
      return { ok: false, error: lastErr || '同步失败', authExpired: lastAuthExpired, state: chatSiteSnapshot() };
    } catch (e) {
      const msg = (e && e.message) || '同步失败';
      setChatSiteState({ syncing: false, error: msg });
      return { ok: false, error: msg, state: chatSiteSnapshot() };
    } finally {
      chatSyncPromise = null;
      if (chatSyncQueued) {
        chatSyncQueued = false;
        setTimeout(() => { void syncChatSite({ manual: true, reason: 'queued' }); }, 180);
      }
    }
  })();
  return chatSyncPromise;
}
let chatPushTimer = null;
function scheduleChatSiteSync() {
  const a = ctx.siteAuth ? ctx.siteAuth() : null;
  if (!a || !a.connected) return;
  clearTimeout(chatPushTimer);
  chatPushTimer = setTimeout(() => { void syncChatSite({ manual: true, reason: 'message' }); }, 1200);
}
ctx.chatSiteSyncNow = (opts) => syncChatSite(Object.assign({ manual: true, reason: 'api' }, opts || {}));
ctx.chatSiteAutoStart = () => {
  setTimeout(() => {
    try { const a = ctx.siteAuth && ctx.siteAuth(); if (a && a.connected) void syncChatSite({ manual: false, reason: 'startup' }); } catch {}
  }, 2600);
};

// 内置角色：src/roles/下随软件分发（云景=默认人格；云景语料（阉割版）=提示词工法,hidden=界面不可见）
const BUILTIN_ROLES = [
  { id: 'b_yunjing', name: '云景', file: 'yunjing.txt' },
  { id: 'b_corpus', name: '云景语料（阉割版）', file: 'corpus-20260726.txt', hidden: true },
];
let rolesCache = null;
// 本轮带图时追加到系统提示词的「看图规则」：先看图再说、文字逐字认、五层理解、修图五步拆解（v1.1.10）
const VISION_GUIDE = [
  '【看图规则（本轮用户带了图片）】',
  '1. 先仔细看图再回答：只写图中真实可见的内容；看不清、拿不准的直说，不要脑补。',
  '2. 图里有文字/数字/符号/水印/界面文案时，先逐字认出来（保持原文，不翻译、不改正、不补全），再解释含义。',
  '3. 理解一张图按五层说清：主体与场景 → 构图与视角（景别、机位、留白、视线）→ 光线与色彩（光源方向、明暗、色调、饱和度）→ 画质/细节/瑕疵（清晰度、噪点、穿帮、液化痕迹、肤色、边缘）→ 风格判断（写实 / cos / 古风 / 胶片 等）。',
  '4. 用户要修图、改图、出方案或写提示词时，按五步拆：① 复述目标（有歧义先说明你的理解）② 现状问题与可提升点 ③ 2-3 个可选方案（写清各自效果和取舍）④ 推荐方案的步骤清单 ⑤ 可直接复制的提示词（放代码块）。',
  '5. 用简洁中文分点回答，术语说人话；提示词要说清「对图里哪些特征做了什么改动」，不要堆空泛形容词；写 AI 修图/生图提示词时优先给 JSON 结构（含中英文提示词与负面词）。',
].join('\n');
function loadBuiltinRoles() {
  if (rolesCache) return rolesCache;
  rolesCache = BUILTIN_ROLES.map((r) => {
    let prompt = '';
    try { prompt = fs.readFileSync(path.join(ctx.SRC, 'roles', r.file), 'utf8'); } catch (e) {}
    return { id: r.id, name: r.name, hidden: !!r.hidden, prompt };
  });
  return rolesCache;
}
// hidden角色的文本永不出主进程：IPC只发空串,系统提示词在chat-send时主进程内部解析
ipcMain.handle('chat-builtin-roles', () => loadBuiltinRoles().map((r) => ({
  id: r.id, name: r.name, hidden: r.hidden, prompt: r.hidden ? '' : r.prompt,
})));

ipcMain.handle('chat-send', async (_e, { message, image, images, sessionId }) => {
  const hasImages = (Array.isArray(images) && images.length > 0) || !!image;
  if ((!message || !message.trim()) && !hasImages) return { ok: false, error: '消息不能为空' };

  // 0908 对话渠道独立：按当前角色解析（角色专属模型优先，否则全局对话渠道/模型），与生图渠道零关系
  const { base, key, model, label, protocol, siteChat } = resolveChat();
  if (!base || !key) return { ok: false, error: siteChat
    ? '请先在「对话设置」给「' + label + '」填文本对话 Key（和生图渠道分开，不要填生图 Key）'
    : '请先在「对话设置」给渠道「' + label + '」填 Key' };
  if (!model) return { ok: false, error: '请先在「对话设置」选择模型' };

  const st = storeLoad();
  let sess = sessionId ? findSession(sessionId) : null;
  if (!sess) sess = currentSession();
  if (sess && sess.messages.filter((m) => !m.error).length > MSG_CAP - 2) {
    return { ok: false, error: '当前对话已满（最多 200 条），请新建对话再继续' };
  }
  const isNew = !sess;
  if (!sess) {
    const now0 = Date.now();
    sess = { id: newChatId('p'), title: '新对话', ts: now0, updatedAt: now0, messages: [], uid: '' };
    st.sessions.unshift(sess);
  }
  if (!st.currentId || !st.sessions.some((s) => s.id === st.currentId)) st.currentId = sess.id;

  // 构建对话历史（只带最近CTX_CAP条给模型，落盘历史可以更长）
  const contents = [];
  // 系统提示词解析（全在主进程,hidden语料文本不经过渲染进程）：
  // 当前角色=内置id→读内置文件；=自定义名→读presets；否则用手填systemPrompt；全空→默认云景
  let sys = '';
  const cp = config.chat.currentPreset || '';
  const bi = loadBuiltinRoles().find((r) => r.id === cp);
  if (bi) sys = bi.prompt;
  else {
    const cu = (config.chat.presets || []).find((p) => p.name === cp);
    sys = cu ? (cu.prompt || '') : (config.chat.systemPrompt || '');
  }
  sys = sys.trim();
  if (!sys) sys = ((loadBuiltinRoles()[0] || {}).prompt || '').trim();
  // 一次性清理：老版本曾把内置角色文本镜像进config.chat.systemPrompt（语料全文躺配置文件里），擦掉
  if (bi && config.chat.systemPrompt) { config.chat.systemPrompt = ''; ctx.saveConfig(); }
  // 本轮图片（v1.1.10）：images=[{dataUrl,thumb,w,h,name}] 多图（渲染端已把长边压到 ≤2048）；老参数 image=文件路径 兼容
  const imgList = [];
  if (Array.isArray(images)) {
    for (const it of images.slice(0, 4)) {
      const du = it && typeof it.dataUrl === 'string' ? it.dataUrl : '';
      const m = du.match(/^data:(image\/[\w.+-]+);base64,([\s\S]+)$/);
      if (!m || m[2].length < 64 || m[2].length > 4500000) continue;
      imgList.push({ mime: m[1], data: m[2], thumb: (typeof it.thumb === 'string' && /^data:image\//.test(it.thumb)) ? it.thumb : '', w: Math.max(0, it.w | 0), h: Math.max(0, it.h | 0), name: String(it.name || '').slice(0, 80) });
    }
  } else if (image) {
    try {
      const buf = fs.readFileSync(image);
      const ext = path.extname(image).toLowerCase();
      const mime = (ext === '.png') ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg');
      imgList.push({ mime, data: buf.toString('base64'), thumb: '', w: 0, h: 0, name: path.basename(image) });
    } catch (e) {}
  }
  // 本轮带图：系统提示词追加「看图规则」+ 图片张数与原始尺寸（让模型知道是原图多大、已被压到长边 2048）
  if (imgList.length) {
    const sizes = imgList.map((im, i) => '图' + (i + 1) + (im.w && im.h ? ' ' + im.w + '×' + im.h : '')).join('；');
    sys = (sys ? sys + '\n\n' : '') + VISION_GUIDE + '\n本轮图片：' + imgList.length + ' 张（' + sizes + '；发送前已等比压缩到长边 ≤2048 像素）';
  }
  if (sys) {
    contents.push({ role: 'user', parts: [{ text: sys }] });
    contents.push({ role: 'model', parts: [{ text: '好的，我明白了。' }] });
  }
  for (const h of sess.messages.filter((m) => !m.error).slice(-CTX_CAP)) {
    contents.push({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: h.content }] });
  }
  // 本轮用户消息：文字 + 图片（v1.1.10：最多 4 张）；历史里的旧图不重发（控token）
  const userParts = [];
  const msgText = (message || '').trim();
  if (msgText) userParts.push({ text: msgText });
  for (const im of imgList) userParts.push({ inlineData: { mimeType: im.mime, data: im.data } });
  if (!userParts.length) return { ok: false, error: '消息不能为空' };
  contents.push({ role: 'user', parts: userParts });

  // 先把用户消息落进当前会话（失败也能在历史里看到）
  const uts = Date.now();
  const userMsg = { id: newChatId('m'), role: 'user', content: msgText || (imgList.length > 1 ? '[图片×' + imgList.length + ']' : '[图片]'), ts: uts };
  if (image) userMsg.img = image;   // 老路径（PS 选区文件）保留引用
  if (imgList.length && !image) {
    const thumbs = imgList.map((im) => ({ thumb: im.thumb, w: im.w, h: im.h, name: im.name })).filter((x) => x.thumb);
    if (thumbs.length) userMsg.imgs = thumbs;   // 只存缩略图（几十 KB 级），不把整张 base64 塞进聊天记录
  }
  if (isNew || !sess.title || sess.title === '新对话') {
    sess.title = cleanChatTitle(msgText ? msgText.slice(0, 18) : '图片对话');
    if (isNew) sess.ts = uts;
  }
  sess.messages.push(userMsg);
  sess.updatedAt = uts;
  storeSave();
  try { if (ctx.broadcast) ctx.broadcast('chat-sessions-changed', { source: 'send', sessionId: sess.id, title: sess.title }); } catch {}

  // v1.1.11：插件内的 Agent 工具调用已彻底移除，这里只走普通对话 / 看图对话
  let r = await callLLM({ base, key, model, contents, protocol }, 120000);
  if (!r.ok && r.status === 401) {
    const tip = siteChat
      ? '提示词站 AI 对话 Key 无效或已失效（HTTP 401），请在提示词站「模型服务配置」重新创建，并在本插件「对话设置 → 云景提示词站 · AI 对话」里更新 Key'
      : '对话接口 Key 无效或已失效（HTTP 401），请在「对话设置」更新这个对话渠道的 Key';
    r = Object.assign({}, r, { error: tip + '（' + (r.error || '') + '）' });
  }
  if (!r.ok) {
    const ets = Date.now();
    const errorMsg = { id: newChatId('m'), role: 'assistant', content: r.error || '发送失败', ts: ets, error: true };
    sess.messages.push(errorMsg);
    sess.updatedAt = ets;
    storeSave(); scheduleChatSiteSync();
    try { if (ctx.broadcast) ctx.broadcast('chat-message', { sessionId: sess.id, role: 'assistant', content: errorMsg.content, ts: ets, id: errorMsg.id, error: true }); } catch {}
    return { ok: false, error: r.error, sessionId: sess.id, title: sess.title, updatedAt: sess.updatedAt, userMsg, errorMsg };
  }
  const reply = r.text;
  const rts = Date.now();
  const msgId = newChatId('m');
  sess.messages.push({ id: msgId, role: 'assistant', content: reply, ts: rts });
  sess.updatedAt = rts;
  if (sess.messages.length > MSG_CAP) sess.messages = sess.messages.slice(-MSG_CAP);
  storeSave(); flushStore(); scheduleChatSiteSync();

  // 广播新消息到所有chat窗口（带id，发起窗口按id去重）
  try { if (ctx.broadcast) ctx.broadcast('chat-message', { sessionId: sess.id, role: 'assistant', content: reply, ts: rts, id: msgId }); } catch {}
  try { if (ctx.broadcast) ctx.broadcast('chat-sessions-changed', { source: 'send', sessionId: sess.id, title: sess.title }); } catch {}
  return { ok: true, reply, ts: rts, id: msgId, sessionId: sess.id, title: sess.title, updatedAt: sess.updatedAt, userMsg };
});

// 自然语→JSON提示词转换（AI生图卡「转JSON」钮）：聊天渠道模型+内置语料工法，一次性调用不进聊天历史
ipcMain.handle('chat-to-json', async (_e, { text }) => {
  const t = (text || '').trim();
  if (!t) return { ok: false, error: '内容为空' };
  // 0908 对话渠道独立：转JSON走全局对话渠道/模型（不按角色）
  const { base, key, model, label, protocol } = resolveChat('');
  if (!base || !key) return { ok: false, error: '请先在AI对话设置里给渠道「' + label + '」填 Key' };
  if (!model) return { ok: false, error: '请先在AI对话设置里选择模型' };
  const corpus = loadBuiltinRoles().find((r) => r.id === 'b_corpus');
  const contents = [];
  if (corpus && corpus.prompt) {
    contents.push({ role: 'user', parts: [{ text: corpus.prompt }] });
    contents.push({ role: 'model', parts: [{ text: '好的，我明白了。' }] });
  }
  contents.push({ role: 'user', parts: [{ text:
    '将下面的自然语言需求直接转换为完整JSON格式提示词。本次为一键转换：不要提问，信息不足处按推荐默认直接决定（你看着办）。只输出提示词正文（放在```代码块中），不加任何其他说明：\n\n' + t }] });
  const r = await callLLM({ base, key, model, contents, genCfg: { temperature: 0.7, topP: 0.95, maxOutputTokens: 8192 }, protocol }, 180000);
  if (!r.ok) return { ok: false, error: r.error };
  // 提取代码块正文；没有代码块就用全文
  const m = r.text.match(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/);
  return { ok: true, prompt: (m ? m[1] : r.text).trim() };
});

// 通用一次性问答（半合成"IP植入物生成"等功能用）：聊天渠道模型，不进聊天历史
// 可选imageBase64（jpeg裸base64，如PS选区截图）→ 多模态构图分析
ipcMain.handle('chat-ask', async (_e, { prompt, imageBase64 }) => {
  const t = (prompt || '').trim();
  if (!t) return { ok: false, error: '内容为空' };
  // 0908 对话渠道独立：一次性问答走全局对话渠道/模型
  const { base, key, model, label, protocol } = resolveChat('');
  if (!base || !key) return { ok: false, error: '请先在AI对话设置里给渠道「' + label + '」填 Key' };
  if (!model) return { ok: false, error: '请先在AI对话设置里选择模型' };
  const parts = [{ text: t }];
  if (imageBase64) parts.push({ inlineData: { mimeType: 'image/jpeg', data: imageBase64 } });
  // 输出上限与对话卡同为 8192（0908 由 2048 抬高）：半合成的 IP 清单提示词长且带图，思考型模型
  // （用户自定义渠道的 gemini-3.7-flash-high 等）思考 token 计入输出额度——实测一个 30 字小问题就烧 606 个，
  // 2048 被思考吃光→正文为空→"未返回有效内容"（对话卡用 8192 所以正常，半合成独报错正是这条）
  const r = await callLLM({ base, key, model, contents: [{ role: 'user', parts }], genCfg: { temperature: 0.8, topP: 0.95, maxOutputTokens: 8192 }, image: imageBase64, protocol }, 120000);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, text: r.text.trim() };
});

// ---------- 会话管理 + 提示词站接入 ----------
ipcMain.handle('chat-sessions-get', () => {
  const st = storeLoad();
  const vis = visibleSessions(st);
  const cur = (st.currentId && vis.some((s) => s.id === st.currentId)) ? findSession(st.currentId) : null;
  return { ok: true, sessions: sortedSessionMetas({ sessions: vis }), currentId: cur ? st.currentId : '', current: sessionPayload(cur), site: chatSiteSnapshot() };
});
ipcMain.handle('chat-session-new', () => {
  const st = storeLoad();
  st.currentId = '';
  storeSave();
  return { ok: true, currentId: '', current: null, sessions: sortedVisibleSessionMetas(st), site: chatSiteSnapshot() };
});
ipcMain.handle('chat-session-select', (_e, { id } = {}) => {
  const st = storeLoad();
  const s = findSession(id);
  if (!s) return { ok: false, error: '对话不存在' };
  const auth = ctx.siteAuth ? ctx.siteAuth() : null;
  if (s.uid && auth && auth.connected && auth.uid && s.uid !== auth.uid) {
    return { ok: false, error: '这条对话属于其他云景提示词站账号，请先切回原账号再打开' };
  }
  st.currentId = s.id;
  storeSave();
  return { ok: true, currentId: s.id, current: sessionPayload(s) };
});
ipcMain.handle('chat-session-rename', (_e, { id, title } = {}) => {
  const s = findSession(id);
  if (!s) return { ok: false, error: '对话不存在' };
  const t = String(title || '').trim().slice(0, 80);
  if (!t) return { ok: false, error: '标题不能为空' };
  s.title = cleanChatTitle(t);
  s.updatedAt = Date.now();
  storeSave(); flushStore(); scheduleChatSiteSync();
  return { ok: true, session: sessionMeta(s) };
});
ipcMain.handle('chat-session-clear', (_e, p = {}) => {
  const s = p && p.id ? findSession(p.id) : currentSession();
  if (!s) return { ok: true };
  s.messages = [];
  s.title = '新对话';
  s.siteRaw = Object.assign({}, s.siteRaw || {}, { pinned: false });
  const now = Date.now();
  s.ts = now; s.updatedAt = now;
  storeSave(); flushStore(); scheduleChatSiteSync();
  return { ok: true, session: sessionPayload(s) };
});
ipcMain.handle('chat-session-delete', async (_e, { id } = {}) => {
  const st = storeLoad();
  const s = findSession(id);
  if (!s) return { ok: false, error: '对话不存在' };
  const auth = ctx.siteAuth ? ctx.siteAuth() : null;
  if (s.synced && s.uid) {
    if (!auth || !auth.connected || auth.uid !== s.uid) {
      return { ok: false, error: '这条对话已同步到云景提示词站，请先登录同一个账号再删除（会同步移入网站回收站）' };
    }
    try {
      // 策略和当前会话数据互不依赖，并发取回，少等一整轮网络往返
      const [life, got] = await Promise.all([
        ctx.siteApi('/api/chat/lifecycle', { method: 'GET', timeout: 12000 }),
        ctx.siteApi('/api/workspace/personal', { method: 'GET', timeout: 15000 }),
      ]);
      if (!life.ok) return { ok: false, error: life.error || '读取网站对话策略失败', authExpired: !!life.authExpired };
      if (!got.ok) return { ok: false, error: got.error || '读取网站对话失败', authExpired: !!got.authExpired };
      const pol = life.data && typeof life.data === 'object' ? life.data : {};
      const tr = await ctx.siteApi('/api/chat/conversations/batch', {
        method: 'POST', timeout: 18000,
        body: { expected_revision: got.data && got.data.revision, ids: [id], action: 'trash', policy_enabled: !!pol.enabled, trash_days: Number(pol.trash_days) || 0 },
      });
      if (!tr.ok && tr.status !== 404) return { ok: false, error: tr.error || '网站对话删除失败', authExpired: !!tr.authExpired };
    } catch (e) { return { ok: false, error: (e && e.message) || '网站对话删除失败' }; }
  }
  const latest = storeLoad();
  latest.sessions = latest.sessions.filter((x) => x.id !== id);
  if (latest.currentId === id) {
    const next = sortedVisibleSessionMetas(latest)[0];
    latest.currentId = next ? next.id : '';
  }
  storeSave(); flushStore();
  if (s.synced && s.uid) chatSyncLastAt = 0;
  return { ok: true, currentId: latest.currentId || '', sessions: sortedVisibleSessionMetas(latest) };
});
ipcMain.handle('chat-clear', () => {
  const s = currentSession();
  if (s) {
    s.messages = [];
    s.title = '新对话';
    const now = Date.now(); s.ts = now; s.updatedAt = now;
    storeSave(); flushStore(); scheduleChatSiteSync();
  }
  if (Array.isArray(config.chat.history) && config.chat.history.length) {
    config.chat.history = [];
    ctx.saveConfig();
  }
  histCache = [];
  histSave();
  return { ok: true };
});
ipcMain.handle('chat-get-history', () => {
  const s = currentSession();
  if (!s) return [];
  return s.messages.map((m) => Object.assign({ role: m.role, content: m.content, ts: m.ts, id: m.id }, m.img ? { img: m.img } : {}, m.error ? { error: true } : {}));
});

// AI 对话接入云景提示词站：会话同步 + 保存到个人词库 + 提交社区审核
ipcMain.handle('chat-site-sync', async (_e, opts = {}) => {
  const r = await syncChatSite(Object.assign({}, opts || {}, { manual: !opts || opts.manual !== false }));
  return Object.assign({}, r, { state: chatSiteSnapshot() });
});
ipcMain.handle('chat-site-status', () => chatSiteSnapshot());
ipcMain.handle('chat-site-collections', async () => {
  const r = await ctx.siteApi('/api/workspace', { method: 'GET', timeout: 20000 });
  if (!r.ok) return { ok: false, error: r.error, authExpired: !!r.authExpired };
  const cols = Array.isArray(r.data && r.data.collections) ? r.data.collections : [];
  return { ok: true, collections: cols.map((c) => ({ id: String(c.id || ''), name: String(c.name || '未命名合集'), count: Array.isArray(c.ids) ? c.ids.length : 0 })).filter((c) => c.id) };
});
function promptSiteFormat(body) {
  try { const v = JSON.parse(body); if (v && typeof v === 'object') return 'json'; } catch {}
  return 'text';
}
ipcMain.handle('chat-site-save', async (_e, p = {}) => {
  const dest = p.destination === 'community' ? 'community' : 'private';
  const name = String(p.name || '').trim().slice(0, 160);
  const category = String(p.category || '').trim().slice(0, 80) || '摄影与修图';
  const body = String(p.body || '').trim();
  if (!name) return { ok: false, error: '请填写提示词名称' };
  if (!body) return { ok: false, error: '提示词正文不能为空' };
  if (body.length > 100000) return { ok: false, error: '提示词正文最多 100000 字' };
  const item = { name, category, body, format: promptSiteFormat(body) };
  let pathname = '';
  let payload = null;
  if (dest === 'community') {
    if (!p.contentLicense || !p.retentionLicense) return { ok: false, error: '请分别确认两项投稿授权' };
    pathname = '/api/workspace/submissions/batch';
    payload = { items: [item], content_license: true, retention_license: true };
  } else {
    const colId = p.collectionId ? String(p.collectionId) : null;
    const colName = String(p.collectionName || '').trim().slice(0, 80) || '我的输入';
    pathname = '/api/workspace/private-prompts/import';
    payload = { items: [item], collection_id: colId, collection_name: colName };
  }
  const r = await ctx.siteApi(pathname, { method: 'POST', body: payload, timeout: 30000 });
  if (!r.ok) return { ok: false, error: r.error || '保存失败', authExpired: !!r.authExpired };
  if (dest === 'private') {
    try { if (ctx.siteLibSyncNow) ctx.siteLibSyncNow(); } catch {}
    return { ok: true, destination: dest, message: '已保存到我的词库', data: r.data };
  }
  return { ok: true, destination: dest, message: '已提交社区审核，可在提示词站通知中心查看处理结果', data: r.data };
});

// 把本机图片（PS 选区临时文件等）转成压缩后的 dataURL（长边 ≤ maxEdge，JPEG 90），供对话附件用（v1.1.10）
ipcMain.handle('image-to-dataurl', async (_e, { path: filePath, maxEdge } = {}) => {
  try {
    const { nativeImage } = require('electron');
    if (!filePath) return { ok: false, error: '没有图片路径' };
    const img = nativeImage.createFromPath(String(filePath));
    if (img.isEmpty()) return { ok: false, error: '读不到这张图片' };
    const size = img.getSize();
    let im = img;
    const me = Math.max(256, Math.min(4096, Number(maxEdge) || 2048));
    if (Math.max(size.width, size.height) > me) {
      const k = me / Math.max(size.width, size.height);
      im = img.resize({ width: Math.max(1, Math.round(size.width * k)), height: Math.max(1, Math.round(size.height * k)), quality: 'best' });
    }
    const jpg = im.toJPEG(90);
    return { ok: true, dataUrl: 'data:image/jpeg;base64,' + jpg.toString('base64'), w: size.width, h: size.height };
  } catch (e) { return { ok: false, error: (e && e.message) || String(e) }; }
});
