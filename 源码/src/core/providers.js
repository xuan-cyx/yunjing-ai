// 渠道与模型价格表（魔改版MODEL_CONFIG移植）+ 余额/模型列表查询
const { ipcMain } = require('electron');
const ctx = require('./ctx');
const { isImageModel, pickImageApi, normalizeEndpoints, prettyModelName } = require('./model-kind');

const config = ctx.config;

// ---------- 预制生图接口（参考云景提示词站「接口服务预设」，只保留生图渠道：官方 / 中转 / 聚合） ----------
// 只要生图的；DeepSeek 等纯语言模型站不列入。GRS/AJI 已是内置渠道，无需重复添加。
const IMAGE_PRESETS = [
  { id: 'momo', label: '墨墨 API', kind: '中转站', base: 'https://api.momoapi.icu', protocol: 'auto', desc: '支持 Nano Banana 3、GPT Image 2.6 / 2.1、Seedream 5.5 等' },
  { id: 'qiaocode', label: '桥码 QiaoCode', kind: '中转站', base: 'https://qiaocode.cc', protocol: 'auto', desc: '提示词站同款中转，自动识别 Gemini / OpenAI 生图模型' },
  { id: '302ai', label: '302.AI', kind: '模型聚合', base: 'https://api.302.ai', protocol: 'auto', desc: '聚合站，OpenAI 兼容生图接口' },
  { id: 'aihubmix', label: 'AIHubMix', kind: '模型聚合', base: 'https://aihubmix.com', protocol: 'auto', desc: '聚合站，支持 GPT Image / Gemini 生图' },
  { id: 'siliconflow', label: '硅基流动', kind: '推理平台', base: 'https://api.siliconflow.cn', protocol: 'openai', apiStyle: 'siliconflow', desc: 'FLUX / Qwen-Image / Kolors 等生图模型（自带去水印请求头）' },
  { id: 'openrouter', label: 'OpenRouter', kind: '模型聚合', base: 'https://openrouter.ai/api', protocol: 'openai', apiStyle: 'openrouter', desc: '聚合站 Image API，支持 Gemini / GPT Image / FLUX / Seedream 等' },
  { id: 'openai', label: 'OpenAI 官方', kind: '官方', base: 'https://api.openai.com', protocol: 'openai', desc: 'GPT Image 2.6 / 2.1 等官方接口' },
  { id: 'gemini', label: 'Gemini 官方', kind: '官方', base: 'https://generativelanguage.googleapis.com', protocol: 'gemini', desc: 'Nano Banana 3 官方 Gemini generateContent 接口' },
];

const PROVIDERS = {
  momo: { label: 'momo', base: 'https://api.momoapi.icu', currency: '¥', dynamicModels: true, models: {} },
  aji: {
    // 0909 新增 gpt-image 三款（AJI /v1/models 实列 gpt-image-2 / -2.5-flare / -2.5-sunburst，supported_endpoint_types 只有 openai）：
    // 走 OpenAI 图片接口（api:'openai'：/v1/images/generations 文生图、/v1/images/edits 多部件传图），不走 generateContent。
    // 价格=AJI /api/pricing 每次 ¥0.07（分辨率同价）。真机：sunburst 1024²/2048x1152、flare 1536x1024、edits 双图 全 200。
    label: 'AJI', base: 'https://ai.ajiai.top', currency: '¥', models: {
      'Banana-pro-A': { name: '香蕉ProA经济', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.06, '2K': 0.08, '4K': 0.10 }, def: '2K', suffix: true },
      'Banana-pro-D': { name: '香蕉ProD', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.1, '2K': 0.1, '4K': 0.1 }, def: '2K', suffix: true },
      'AJbanana3': { name: '香蕉Pro', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.15, '2K': 0.16, '4K': 0.18 }, def: '2K', suffix: true },
      'AJbanana2': { name: '香蕉2', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.1, '2K': 0.1, '4K': 0.1 }, def: '2K', suffix: true },
      'gemini-2.5-flash-image': { name: '香蕉1', sizes: ['1K'], prices: { '1K': 0.04 }, def: '1K', suffix: false },
      'gpt-image-2.5-sunburst': { name: 'gpt-image-2.5-sunburst', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.07, '2K': 0.07, '4K': 0.07 }, def: '1K', suffix: false, api: 'openai' },
      'gpt-image-2.5-flare': { name: 'gpt-image-2.5-flare', sizes: ['1K', '2K', '4K'], prices: { '1K': 0.07, '2K': 0.07, '4K': 0.07 }, def: '1K', suffix: false, api: 'openai' },
      'gpt-image-2': { name: 'gpt-image-2', sizes: ['1K'], prices: { '1K': 0.07 }, def: '1K', suffix: false, api: 'openai' },
    },
    chatModels: {
      // 0908早：AJI 分组下 GPT/Claude 曾全部 503 → 标过 dead。0908晚用户要求放开+实测 /v1/models 已重新列出这 9 个，dead 摘掉；
      // 若再下架，加回 dead:true 即可（对话设置里标灰不可选、不自动挑中）。自动修图识图不受此影响（它只列 gemini）。
      'gpt-6-astra': { name: 'GPT-6 Astra', price: 0.04 },
      'gpt-5.5': { name: 'GPT-5.5', price: 0.02 },
      'gpt-5.5-plus': { name: 'GPT-5.5 Plus', price: 0.025 },
      'gpt-5.6-luna': { name: 'GPT-5.6 Luna', price: 0.03 },
      'gpt-5.6-sol': { name: 'GPT-5.6 Sol', price: 0.03 },
      'gpt-5.6-terra': { name: 'GPT-5.6 Terra', price: 0.03 },
      'claude-fable-5': { name: 'Claude Fable 5', price: 0.05 },
      'claude-opus-4-8': { name: 'Claude Opus 4.8', price: 0.04 },
      'claude-opus-5': { name: 'Claude Opus 5', price: 0.05 },
    },
  },
  grs: {
    // 0909 按 GRS 官网模型页（grsai.com/dashboard/models，29 个模型）整表重写。计费单位=积分（余额接口同单位），
    // 官网口径 ¥ = 积分/20000，cny 字段=每张参考人民币；同一模型各分辨率同价（官网标注）。
    // ⚠0909 用户实锤"新增的全都无法生图"：GRS 的 gpt-image 系与 nano-banana-2-lite/-cl 系**不走 Gemini generateContent**
    //   （gpt-image 直接 HTTP 400；nano-banana-2-lite 有时回文字不回图），官方文档（qmy27nhsd9.apifox.cn）只给 /v1/api/generate
    //   （replyType:'async' + /v1/api/result 轮询，图片回 URL）。表里 api:'grs' 的模型走这条；老 nano-banana-pro/2/fast 仍走
    //   generateContent（真机稳定），其余同样切 grs 接口。真机：sunburst 2048x1152 / gpt-image-2.5 "16:9" / nano-banana-fast 传图 全 succeeded。
    // 官网已不列 nano-banana / nano-banana-pro-vt（网关仍认，老用户选着照跑，只是不显示价格）。
    label: 'GRS', base: 'https://grsai.dakka.com.cn', currency: '积分', models: {
      'nano-banana-2': { name: 'nano-banana-2', sizes: ['1K', '2K', '4K'], prices: { '1K': 1200, '2K': 1200, '4K': 1200 }, cny: 0.06, def: '1K', suffix: false },
      'nano-banana-2-lite': { name: 'nano-banana-2-lite', sizes: ['1K'], prices: { '1K': 440 }, cny: 0.022, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-fast': { name: 'nano-banana-fast', sizes: ['1K'], prices: { '1K': 440 }, cny: 0.022, def: '1K', suffix: false },
      'nano-banana-pro': { name: 'nano-banana-pro', sizes: ['1K', '2K', '4K'], prices: { '1K': 1800, '2K': 1800, '4K': 1800 }, cny: 0.09, def: '1K', suffix: false },
      'gpt-image-2': { name: 'gpt-image-2', sizes: ['1K'], prices: { '1K': 600 }, cny: 0.03, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2-vip': { name: 'gpt-image-2-vip', sizes: ['1K', '2K', '4K'], prices: { '1K': 2000, '2K': 2000, '4K': 2000 }, cny: 0.1, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2.5': { name: 'gpt-image-2.5', sizes: ['1K'], prices: { '1K': 600 }, cny: 0.03, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2.5-sunburst': { name: 'gpt-image-2.5-sunburst', sizes: ['1K', '2K', '4K'], prices: { '1K': 3000, '2K': 3000, '4K': 3000 }, cny: 0.15, def: '1K', suffix: false, api: 'grs' },
      'gpt-image-2.5-flare': { name: 'gpt-image-2.5-flare', sizes: ['1K', '2K', '4K'], prices: { '1K': 3000, '2K': 3000, '4K': 3000 }, cny: 0.15, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-2-cl': { name: 'nano-banana-2-cl', sizes: ['1K'], prices: { '1K': 6000 }, cny: 0.3, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-2-2k-cl': { name: 'nano-banana-2-2k-cl', sizes: ['2K'], prices: { '2K': 9000 }, cny: 0.45, def: '2K', suffix: false, api: 'grs' },
      'nano-banana-2-4k-cl': { name: 'nano-banana-2-4k-cl', sizes: ['4K'], prices: { '4K': 13000 }, cny: 0.65, def: '4K', suffix: false, api: 'grs' },
      'nano-banana-pro-cl': { name: 'nano-banana-pro-cl', sizes: ['1K'], prices: { '1K': 10000 }, cny: 0.5, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-pro-vip': { name: 'nano-banana-pro-vip', sizes: ['1K', '2K'], prices: { '1K': 10000, '2K': 10000 }, cny: 0.5, def: '1K', suffix: false, api: 'grs' },
      'nano-banana-pro-4k-vip': { name: 'nano-banana-pro-4k-vip', sizes: ['4K'], prices: { '4K': 18000 }, cny: 0.9, def: '4K', suffix: false, api: 'grs' },
    },
    // 语言模型（同页 14 个，0909 真机各发一条：gemini 系走 generateContent 200；gpt 系 generateContent 报"not found"→
    // 自动改道 /v1/chat/completions 200，callLLM 本来就是这个顺序）。price=官网输出价 ¥/百万 token（仅参考，界面不展示）
    chatModels: {
      'gemini-3.8-flash': { name: 'Gemini 3.8 Flash', price: 3.5 },
      'gemini-3.7-flash': { name: 'Gemini 3.7 Flash', price: 3.5 },
      'gemini-3.5-flash': { name: 'Gemini 3.5 Flash', price: 10 },
      'gemini-3.5-flash-lite': { name: 'Gemini 3.5 Flash Lite', price: 2.5 },
      'gemini-3.1-pro': { name: 'Gemini 3.1 Pro', price: 7 },
      'gemini-3.1-flash-lite': { name: 'Gemini 3.1 Flash Lite', price: 1.5 },
      'gemini-3-pro': { name: 'Gemini 3 Pro', price: 7 },
      'gemini-3-flash': { name: 'Gemini 3 Flash', price: 3 },
      'gemini-2.5-pro': { name: 'Gemini 2.5 Pro', price: 6.25 },
      'gemini-2.5-flash': { name: 'Gemini 2.5 Flash', price: 2 },
      'gpt-6-astra': { name: 'GPT-6 Astra', price: 20 },
      'gpt-5.6-terra': { name: 'GPT-5.6 Terra', price: 5.2 },
      'gpt-5.6-sol': { name: 'GPT-5.6 Sol', price: 13 },
      'gpt-5.5': { name: 'GPT-5.5', price: 13.5 },
    },
  },
  custom: { label: '自定义', base: '', currency: '', dynamicModels: true, models: {} },
};

// 用户自定义渠道（cus_ 前缀，state.js set-config 里创建）：Gemini兼容中转，行为=内置custom（动态拉模型）
// meta 按需合成，label 取配置里的名字，这样余额/模型/生成三条链都不用为每个自定义渠道单独写分支
function metaOf(prov) {
  if (PROVIDERS[prov]) return PROVIDERS[prov];
  if (/^cus_/.test(prov) && config.providers[prov]) {
    const pc = config.providers[prov];
    return { label: pc.label || prov, base: '', currency: '', dynamicModels: true, models: {}, custom: true, preset: pc.preset || '' };
  }
  return null;
}
// 给UI的完整表：内置四个 + 全部 cus_*（隐藏与否由 conf[k].hidden 决定，UI自己过滤）
function metaTable() {
  const out = Object.assign({}, PROVIDERS);
  for (const k of Object.keys(config.providers)) if (/^cus_/.test(k)) out[k] = metaOf(k);
  return out;
}

// 查余额：全部直查官网（魔改版同款接口）
// AJI: GET /api/usage/token → total_available/500000 = 美元
// GRS: POST /client/openapi/getAPIKeyCredits → credits 积分
ipcMain.handle('ai-balance', async () => {
  const prov = config.provider || 'aji';
  const pc = config.providers[prov] || {};
  const meta = metaOf(prov) || {};
  const base = (pc.base || meta.base || '').replace(/\/+$/, '');
  const key = ctx.cleanKey(pc.key);
  if (!base || !key) return { ok: false, error: '未配置地址/Key' };
  const kerr = ctx.keyIssue(key, meta.label || prov);
  if (kerr) return { ok: false, error: kerr };
  try {
    if (prov === 'aji') {
      const resp = await fetch(base + '/api/usage/token', {
        headers: { 'Authorization': 'Bearer ' + key },
      });
      if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
      const j = await resp.json();
      if (j && j.data && j.data.total_available !== undefined) {
        return { ok: true, usd: j.data.total_available / 500000, currency: '$' };
      }
      return { ok: false, error: '无法解析额度数据' };
    }
    if (prov === 'grs') {
      const resp = await fetch(base + '/client/openapi/getAPIKeyCredits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key }),
      });
      if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
      const j = await resp.json();
      if (j.code === 0 && j.data) return { ok: true, credits: j.data.credits, currency: '积分' };
      return { ok: false, error: j.msg || '积分查询异常' };
    }
    // 预制官方/聚合接口没有统一的余额接口，直接给明确说法，不去打无意义的 404
    const pc0 = config.providers[prov] || {};
    if (['openai', 'gemini', 'openrouter', 'siliconflow', '302ai', 'aihubmix', 'qiaocode'].includes(pc0.preset || '')) {
      return { ok: false, error: '该渠道不提供余额接口，请到官网查看用量' };
    }
    // momo / custom / cus_*（Gemini兼容中转）：不知道对方有没有余额接口，试一次 /api/usage/token，没有就报"不支持"而不是假0
    const resp = await fetch(base + '/api/usage/token/', {
      headers: { 'Authorization': 'Bearer ' + key },
    });
    if (!resp.ok) return { ok: false, error: '该渠道不提供余额接口(HTTP ' + resp.status + ')' };
    const j = await resp.json();
    const d = j.data || j;
    return { ok: true, cny: d.balance_cny, usd: d.balance_usd, unlimited: !!d.unlimited_quota };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

async function fetchJsonT(url, opts, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || 30000);
  try {
    const resp = await fetch(url, Object.assign({}, opts || {}, { signal: ctrl.signal }));
    let j = null; try { j = await resp.json(); } catch {}
    return { resp, j };
  } finally { clearTimeout(timer); }
}
// momo/NewAPI 风格中转站的价格表（没有 /api/pricing 的站直接忽略，不影响拉模型）
async function pullPricingMap(base, key) {
  const map = {};
  try {
    const { resp, j } = await fetchJsonT(base + '/api/pricing', { headers: { 'Authorization': 'Bearer ' + key } }, 15000);
    if (!resp.ok || !j) return map;
    const rows = Array.isArray(j.data) ? j.data : [];
    for (const r of rows) {
      const id = r && (r.model_name || r.id); if (!id) continue;
      const price = Number(r.model_price != null ? r.model_price : (r.price != null ? r.price : NaN));
      const eps = normalizeEndpoints(r.supported_endpoint_types);
      const old = map[id] || {};
      // 同模型多分组时取最低的正价，方便界面显示「¥x/张起」
      const pOk = Number.isFinite(price) && price > 0;
      map[id] = {
        price: pOk ? (old.price != null ? Math.min(old.price, price) : price) : old.price,
        endpoints: eps.length ? eps : (old.endpoints || []),
      };
    }
  } catch {}
  return map;
}
ipcMain.handle('ai-models', async () => {
  // 动态渠道（自定义/momo/cus_*）拉取模型列表 + 元数据（端点类型、参考价、友好名）
  const prov = config.provider;
  const meta = metaOf(prov);
  if (!meta || !meta.dynamicModels) return { ok: false, error: '该渠道模型为内置列表' };
  const pc = config.providers[prov];
  const base = (pc.base || '').replace(/\/+$/, '');
  const key = ctx.cleanKey(pc.key);
  if (!base || !key) return { ok: false, error: '请先填写该渠道的地址和Key' };
  const kerr = ctx.keyIssue(key, (meta && meta.label) || prov);
  if (kerr) return { ok: false, error: kerr };
  try {
    const preset = pc.preset || '';
    const protocol = pc.protocol || 'auto';
    const apiStyle = pc.apiStyle || (preset === 'siliconflow' ? 'siliconflow' : (preset === 'openrouter' ? 'openrouter' : ''));
    let ids = [], total = 0, metaMap = {};

    if (preset === 'gemini' || protocol === 'gemini') {
      // Gemini 官方 /v1beta/models（x-goog-api-key，分页）
      const root = /\/v1beta$/i.test(base) ? base : base + '/v1beta';
      let pageToken = '', pages = 0, all = [];
      do {
        const u = root + '/models?pageSize=1000&key=' + encodeURIComponent(key) + (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '');
        const { resp, j } = await fetchJsonT(u, { headers: { 'x-goog-api-key': key } }, 30000);
        if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status + ((j && j.error && j.error.message) ? ' — ' + String(j.error.message).slice(0, 150) : '') };
        const arr = (j && j.models) || [];
        all = all.concat(arr);
        pageToken = (j && j.nextPageToken) || '';
        pages++;
      } while (pageToken && pages < 6);
      total = all.length;
      for (const m of all) {
        const raw = String((m && m.name) || '').replace(/^models\//, '');
        if (!raw || !isImageModel(raw)) continue;
        const methods = (m && m.supportedGenerationMethods) || [];
        if (Array.isArray(methods) && methods.length && !methods.includes('generateContent')) continue;
        metaMap[raw] = { name: prettyModelName(raw), api: 'gemini', endpoints: ['gemini'], price: null, displayName: (m && m.displayName) || '' };
      }
      ids = Object.keys(metaMap).sort();
    } else if (apiStyle === 'openrouter') {
      // OpenRouter 专用 Image API 目录（只列真正支持生图的 slug）
      const { resp, j } = await fetchJsonT(base + '/v1/images/models', { headers: { 'Authorization': 'Bearer ' + key } }, 30000);
      if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
      const arr = (j && j.data) || [];
      total = arr.length;
      for (const m of arr) {
        const id = m && m.id; if (!id) continue;
        metaMap[id] = { name: m.name || prettyModelName(id), api: 'openrouter', endpoints: ['openrouter'], price: null };
        ids.push(id);
      }
      ids = Array.from(new Set(ids)).sort();
    } else if (apiStyle === 'siliconflow') {
      // 硅基流动：/v1/models?type=image；不支持 query 的代理自动回退 /v1/models 再按生图白名单过滤
      let arr = [];
      let { resp, j } = await fetchJsonT(base + '/v1/models?type=image', { headers: { 'Authorization': 'Bearer ' + key } }, 30000);
      if (resp.ok && j && Array.isArray(j.data)) arr = j.data;
      else {
        ({ resp, j } = await fetchJsonT(base + '/v1/models', { headers: { 'Authorization': 'Bearer ' + key } }, 30000));
        if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status };
        arr = (j && j.data) || [];
        total = arr.length;
      }
      for (const m of arr) {
        const id = typeof m === 'string' ? m : (m && m.id);
        if (!id || !isImageModel(id)) continue;
        metaMap[id] = { name: prettyModelName(id), api: 'siliconflow', endpoints: ['openai'], price: null };
        ids.push(id);
      }
      ids = Array.from(new Set(ids)).sort();
      if (!total) total = ids.length;
    } else {
      // OpenAI 兼容 /v1/models：支持 momo 等带 supported_endpoint_types 的 NewAPI，也兼容只有 data[].id 的站
      const { resp, j } = await fetchJsonT(base + '/v1/models', { headers: { 'Authorization': 'Bearer ' + key } }, 30000);
      if (!resp.ok) return { ok: false, error: 'HTTP ' + resp.status + ((j && j.error && j.error.message) ? ' — ' + String(j.error.message).slice(0, 150) : '') };
      const arr = (j && (j.data || j.models)) || [];
      total = arr.length;
      const rawById = {};
      for (const m of arr) {
        const id = typeof m === 'string' ? m : (m && m.id);
        if (id && isImageModel(id)) rawById[id] = m;
      }
      const priceMap = await pullPricingMap(base, key);
      for (const id of Object.keys(rawById)) {
        const m = rawById[id] || {};
        const pm = priceMap[id] || {};
        let eps = normalizeEndpoints(m.supported_endpoint_types || m.supported_endpoints || m.endpoints);
        if (!eps.length && pm.endpoints) eps = pm.endpoints;
        // 非 NewAPI 的 OpenAI 官方：模型前缀 gpt-image 自动视为 openai 端点
        const api = pickImageApi(id, eps, protocol);
        metaMap[id] = {
          name: prettyModelName(id),
          api,
          endpoints: eps,
          price: pm.price != null ? pm.price : null,
          displayName: m.name || m.display_name || '',
        };
        ids.push(id);
      }
      ids = Array.from(new Set(ids)).sort();
    }

    pc.models = ids;
    pc.modelMeta = metaMap;
    if (pc.model && !ids.includes(pc.model)) pc.model = '';
    ctx.saveConfig();
    return { ok: true, models: ids, meta: metaMap, total, provider: prov };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

// 渠道信息：给UI渲染渠道/模型/价格（meta 含 cus_* 自定义渠道；隐藏与否看 conf[k].hidden）
ipcMain.handle('get-providers', () => ({
  current: config.provider,
  meta: metaTable(),
  conf: config.providers,
  presets: IMAGE_PRESETS,
}));

ctx.PROVIDERS = PROVIDERS;
ctx.providerMeta = metaOf;   // gen.js resolveGen 用：cus_* 也能解析出 base/key/动态模型
