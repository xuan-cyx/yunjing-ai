// 云景 · 人像精修（一期）：类像素蛋糕全屏嵌套批量微调工作台
// 100% 本地算力（离线 MediaPipe Face Landmarker + WebGL2 GPU 着色器），不动原片全局色彩。
// 流程：自动拉取 PS 全部打开文档（或添加本地图片）→ 批量识脸 → 实时滑杆微调/同步/分屏对比
//       → 确认回贴 PS（每张图顶层新建「云景人像微调」智能对象 + 自动人脸羽化蒙版）
const { BrowserWindow, ipcMain, screen, dialog, app, shell } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

const olog = (m, t) => { try { ctx.olog(m, t); } catch (e) {} };
const dlog = (m) => { try { ctx.dlog('[portrait] ' + m); } catch (e) {} };

const IDLE_DESTROY_MS = 60000;
const LAYER_NAME = '云景人像微调';
const IMG_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp'];
const MIME_BY_EXT = {
  '.mjs': 'application/javascript; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.tflite': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
};

const FACTORY_PRESETS = [
  {
    id: 'f_natural',
    name: '自然微调',
    factory: true,
    params: {
      masterStrength: 100,
      slimFace: 24, jawline: 20, eyeSize: 16,
      blemishHeal: 42, blemishSens: 50, skinSmooth: 30, textureKeep: 76, neutralGray: 22, bodySkinSmooth: 20,
      skinClear: 14, skinRosy: 10, skinBodySync: 80,
      darkCircles: 26, nasolabial: 22, deShine: 22, eyeBrighten: 18, redEyeClean: 22,
    },
  },
  {
    id: 'f_refined',
    name: '精修质感',
    factory: true,
    params: {
      masterStrength: 100,
      slimFace: 34, narrowFace: 16, jawline: 30, cheekbone: 22, doubleChin: 20, crownHeight: 16,
      eyeSize: 22, noseWing: 20, noseBridgeWidth: 14, noseBridge: 22,
      blemishHeal: 62, blemishSens: 52, skinSmooth: 46, textureKeep: 74, neutralGray: 34, skinEven: 22, face3D: 22, bodySkinSmooth: 34,
      darkCircles: 42, nasolabial: 36, foreheadLines: 26, neckLines: 28, deShine: 34, eyeBrighten: 24, redEyeClean: 32, teethWhiten: 22,
    },
  },
  {
    id: 'f_slim',
    name: '轻盈瘦脸',
    factory: true,
    params: {
      masterStrength: 100,
      slimFace: 48, narrowFace: 24, jawline: 42, cheekbone: 32, templeFull: 18, doubleChin: 30, faceSymmetry: 32, crownHeight: 24, chinSharp: 22,
      eyeSize: 24, eyeHeight: 16, mouthSmile: 18, philtrum: 18,
      blemishHeal: 36, skinSmooth: 26, textureKeep: 78, smallHead: 16,
    },
  },
  {
    id: 'f_skin_only',
    name: '仅修肤质',
    factory: true,
    params: {
      masterStrength: 100,
      blemishHeal: 68, blemishSens: 52, skinSmooth: 50, textureKeep: 78, neutralGray: 40, skinEven: 28, bodySkinSmooth: 42,
      darkCircles: 46, nasolabial: 40, foreheadLines: 32, neckLines: 32, deShine: 36, eyeBrighten: 22, redEyeClean: 36, teethWhiten: 18,
    },
  },
  {
    id: 'f_porcelain',
    name: '清透冷白',
    factory: true,
    params: {
      masterStrength: 100,
      slimFace: 20, jawline: 16,
      blemishHeal: 48, blemishSens: 50, skinSmooth: 34, textureKeep: 76, neutralGray: 24,
      skinWhiten: 28, skinClear: 34, skinRosy: 14, skinTemp: -16, skinBodySync: 85,
      darkCircles: 30, deShine: 24,
    },
  },
  {
    id: 'f_body_slim',
    name: '全身美型',
    factory: true,
    params: {
      masterStrength: 100,
      slimFace: 28, jawline: 24, crownHeight: 18,
      blemishHeal: 50, skinSmooth: 34, textureKeep: 75, neutralGray: 26, bodySkinSmooth: 30,
      smallHead: 22, longNeck: 24, slimWaist: 38, slimShoulders: 18, slimArms: 28, slimLegs: 30, slimCalf: 28, longLegs: 32,
    },
  },
];

// ---------- 1. 只读本地静态资源服务（仅监听 127.0.0.1:0，供离线 MediaPipe WASM/模型加载） ----------
let assetServer = null;
let assetBaseUrl = '';
let assetServerPromise = null;

function startAssetServer() {
  if (assetBaseUrl && assetServer && assetServer.listening) return Promise.resolve(assetBaseUrl);
  if (assetServerPromise) return assetServerPromise;
  const rootDir = path.resolve(path.join(ctx.SRC, 'vendor', 'mediapipe'));
  assetServerPromise = new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const rawUrl = (req.url || '/').split('?')[0];
        const relPath = decodeURIComponent(rawUrl).replace(/^\/+/, '');
        if (!relPath || relPath.includes('\0')) { res.writeHead(404); res.end('not found'); return; }
        const resolved = path.resolve(rootDir, relPath);
        if (resolved !== rootDir && !resolved.startsWith(rootDir + path.sep)) {
          res.writeHead(403); res.end('forbidden'); return;
        }
        fs.stat(resolved, (err, st) => {
          if (err || !st.isFile()) { res.writeHead(404); res.end('not found'); return; }
          const ext = path.extname(resolved).toLowerCase();
          res.writeHead(200, {
            'Content-Type': MIME_BY_EXT[ext] || 'application/octet-stream',
            'Content-Length': st.size,
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=3600',
          });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(resolved).on('error', () => { try { res.end(); } catch (e) {} }).pipe(res);
        });
      } catch (e) {
        res.writeHead(500); res.end('error');
      }
    });
    srv.on('error', (err) => {
      assetServerPromise = null;
      dlog('静态资源服务启动失败: ' + (err && err.message));
      reject(err);
    });
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      assetServer = srv;
      assetBaseUrl = 'http://127.0.0.1:' + addr.port;
      dlog('离线 MediaPipe 资源服务已启动: ' + assetBaseUrl);
      resolve(assetBaseUrl);
    });
  });
  return assetServerPromise;
}

app.on('will-quit', () => {
  try { if (assetServer) assetServer.close(); } catch (e) {}
  assetServer = null;
  assetBaseUrl = '';
  assetServerPromise = null;
});

// ---------- 2. 预设管理（文档\云景AI\portrait-presets\*.json） ----------
const presetDir = () => path.join(app.getPath('documents'), '云景AI', 'portrait-presets');
const safeName = (s) => String(s || '').trim().replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);

function listPresets() {
  const out = FACTORY_PRESETS.map((p) => ({
    id: p.id, name: p.name, factory: true, params: Object.assign({}, p.params),
  }));
  const dir = presetDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (!j || !j.name || !j.params || typeof j.params !== 'object') continue;
        out.push({
          id: 'u_' + f.replace(/\.json$/, ''),
          name: String(j.name).slice(0, 40),
          factory: false,
          file: f,
          params: Object.assign({}, j.params),
        });
      } catch (e) { dlog('预设解析失败 ' + f + ': ' + (e && e.message)); }
    }
  } catch (e) { dlog('预设夹不可读: ' + (e && e.message)); }
  return out;
}

function savePreset(payload) {
  const name = safeName(payload && payload.name);
  if (!name) return { ok: false, error: '预设名称不能为空' };
  const params = (payload && payload.params && typeof payload.params === 'object') ? payload.params : {};
  const dir = presetDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name + '.json');
  fs.writeFileSync(file, JSON.stringify({ name, params }, null, 2), 'utf8');
  return { ok: true, id: 'u_' + name, presets: listPresets() };
}

function deletePreset(id) {
  const hit = listPresets().find((x) => x.id === id);
  if (!hit) return { ok: false, error: '未找到该预设' };
  if (hit.factory) return { ok: false, error: '出厂预设不能删除' };
  try { fs.unlinkSync(path.join(presetDir(), hit.file)); } catch (e) { return { ok: false, error: '删除预设失败: ' + e.message }; }
  return { ok: true, presets: listPresets() };
}

function sanitizePresetParams(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const n = Number(v);
    if (Number.isFinite(n)) out[k] = n;
  }
  return out;
}

async function exportPresets(payload) {
  const all = listPresets();
  const pickId = payload && payload.id ? String(payload.id) : '';
  let items = [];
  if (pickId) {
    const hit = all.find((x) => x.id === pickId);
    if (hit) items = [hit];
  }
  if (!items.length) {
    const customs = all.filter((x) => !x.factory);
    items = customs.length ? customs : all;
  }
  const parent = (win && !win.isDestroyed()) ? win : undefined;
  const defName = items.length === 1 ? (safeName(items[0].name) + '_预设.json') : '云景人像预设包.json';
  const r = await dialog.showSaveDialog(parent, {
    title: items.length === 1 ? '导出当前人像预设' : '导出云景人像预设包',
    defaultPath: defName,
    filters: [{ name: 'JSON 预设文件', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  const doc = {
    format: 'yunjing-portrait-presets',
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: items.map((p) => ({ name: p.name, params: sanitizePresetParams(p.params) })),
  };
  fs.writeFileSync(r.filePath, JSON.stringify(doc, null, 2), 'utf8');
  return { ok: true, count: items.length, path: r.filePath };
}

async function importPresets() {
  const parent = (win && !win.isDestroyed()) ? win : undefined;
  const r = await dialog.showOpenDialog(parent, {
    title: '导入云景人像预设 (.json)',
    properties: ['openFile'],
    filters: [{ name: 'JSON 预设文件', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
  } catch (e) {
    return { ok: false, error: '预设文件解析失败：' + ((e && e.message) || '格式无效') };
  }
  const list = Array.isArray(raw && raw.presets)
    ? raw.presets
    : (Array.isArray(raw) ? raw : (raw && raw.name && raw.params ? [raw] : []));
  if (!list.length) return { ok: false, error: '文件中未找到有效的人像预设' };
  const dir = presetDir();
  fs.mkdirSync(dir, { recursive: true });
  let imported = 0;
  let lastId = '';
  for (const item of list.slice(0, 100)) {
    if (!item || !item.name || !item.params || typeof item.params !== 'object') continue;
    const name = safeName(item.name);
    if (!name) continue;
    const params = sanitizePresetParams(item.params);
    fs.writeFileSync(path.join(dir, name + '.json'), JSON.stringify({ name, params }, null, 2), 'utf8');
    imported++;
    lastId = 'u_' + name;
  }
  if (!imported) return { ok: false, error: '文件中没有可导入的有效预设项' };
  return { ok: true, imported, lastId, presets: listPresets() };
}

// ---------- 3. 普通可缩放工作台窗口（不强占 screen-saver 置顶，不阻挡截图/切窗） ----------
let win = null;
let idleTimer = null;
let savedHubOpen = false;

function raise() {
  try {
    if (win && !win.isDestroyed() && win.isVisible()) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  } catch (e) {}
}

function destroy() {
  clearTimeout(idleTimer);
  idleTimer = null;
  if (!win || win.isDestroyed()) {
    win = null;
    try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(false); } catch (e) {}
    return;
  }
  try { win.destroy(); } catch (e) {}
  win = null;
  try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(false); } catch (e) {}
}

function ensureWin(disp) {
  const area = disp.workArea || disp.bounds;
  if (win && !win.isDestroyed()) return { w: win, created: false };
  win = new BrowserWindow({
    x: area.x,
    y: area.y,
    width: area.width,
    height: area.height,
    minWidth: 960,
    minHeight: 600,
    frame: false,
    transparent: false,
    backgroundColor: '#262729',
    resizable: true,
    movable: true,
    minimizable: true,
    maximizable: true,
    show: false,
    skipTaskbar: false,
    title: '云景 · 人像精修',
    icon: path.join(ctx.SRC, 'icon-256.png'),
    webPreferences: {
      preload: path.join(ctx.SRC, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win._isPortrait = true;
  win.on('minimize', () => {
    try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(false); } catch (e) {}
  });
  win.on('restore', () => {
    try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(true); } catch (e) {}
  });
  win.on('closed', () => {
    win = null;
    try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(false); } catch (e) {}
    try { if (ctx.broadcastOpenStates) ctx.broadcastOpenStates(); } catch (e) {}
  });
  win.webContents.on('did-finish-load', () => {
    win._ready = true;
    if (win._pendingOpen) {
      const p = win._pendingOpen;
      win._pendingOpen = null;
      try { win.webContents.send('portrait-opened', p); } catch (e) {}
    }
  });
  win.loadFile(path.join(ctx.SRC, 'renderer', 'portrait.html'));
  return { w: win, created: true };
}

function notifyOpenState() {
  try { if (ctx.broadcastOpenStates) ctx.broadcastOpenStates(); } catch (e) {}
}

async function open(opts) {
  clearTimeout(idleTimer);
  idleTimer = null;
  try { await startAssetServer(); } catch (e) { dlog('启动资源服务异常: ' + (e && e.message)); }
  // 顺手清掉 7 天前遗留的人像回贴临时图（含以前失败/中断留下的）
  try {
    const gd = ctx.genDir();
    const now = Date.now();
    for (const f of await fs.promises.readdir(gd)) {
      if (!/^portrait_(mask_)?\d+_[a-z0-9]+\.png$/i.test(f)) continue;
      const fp = path.join(gd, f);
      try { const st = await fs.promises.stat(fp); if (now - st.mtimeMs > 7 * 86400000) await fs.promises.unlink(fp); } catch (e2) {}
    }
  } catch (e3) {}
  const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { w, created } = ensureWin(disp);
  const payload = {
    autoSyncPs: !(opts && opts.autoSyncPs === false),
    accent: (ctx.config && ctx.config.ui && ctx.config.ui.accent) || null,
    ts: Date.now(),
  };
  if (w._ready) {
    try { w.webContents.send('portrait-opened', payload); } catch (e) {}
  } else {
    w._pendingOpen = payload;
  }
  try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(true); } catch (e) {}
  try {
    if (w.isMinimized()) w.restore();
    w.show();
    if (created) w.maximize();
    w.focus();
  } catch (e) {}
  savedHubOpen = true;
  notifyOpenState();
  dlog('打开人像精修工作台 ' + (disp.workArea || disp.bounds).width + 'x' + (disp.workArea || disp.bounds).height);
  return { ok: true };
}

function hide(why) {
  if (!win || win.isDestroyed()) {
    try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(false); } catch (e) {}
    notifyOpenState();
    return;
  }
  const wasVisible = !!win.isVisible();
  try { if (wasVisible) win.hide(); } catch (e) {}
  clearTimeout(idleTimer);
  idleTimer = setTimeout(destroy, IDLE_DESTROY_MS);
  try { if (ctx.suspendFloatingForPortrait) ctx.suspendFloatingForPortrait(false); } catch (e) {}
  savedHubOpen = false;
  notifyOpenState();
  dlog('收起人像精修工作台 · ' + (why || ''));
}

// ---------- 4. 图层回贴（独立智能对象 + 自动人脸羽化蒙版） ----------
const b64Of = (dataUrl) => {
  const s = String(dataUrl || '');
  const idx = s.indexOf(',');
  return idx !== -1 ? s.slice(idx + 1) : s;
};

async function renamePlacedLayer(layerId, baseName, docId, layerName) {
  const targets = [];
  if (layerId && docId) targets.push([{ _ref: 'layer', _id: layerId }, { _ref: 'document', _id: docId }]);
  if (layerId) targets.push([{ _ref: 'layer', _id: layerId }]);
  if (baseName && docId) targets.push([{ _ref: 'layer', _name: baseName }, { _ref: 'document', _id: docId }]);
  if (baseName) targets.push([{ _ref: 'layer', _name: baseName }]);
  for (const tgt of targets) {
    const br = await ctx.sendToPSAwait({
      action: 'batchPlay',
      params: {
        commandName: '云景人像微调：重命名图层',
        descriptors: [{ _obj: 'set', _target: tgt, to: { _obj: 'layer', name: layerName } }],
      },
    }, 30000);
    if (br && br.ok) return br;
  }
  return { ok: false, error: '重命名图层未生效' };
}

async function applyOne(payload) {
  const imgB64 = b64Of(payload && payload.imageDataUrl);
  const maskB64 = b64Of(payload && payload.maskDataUrl);
  if (!imgB64) return { ok: false, error: '精修图像数据为空' };
  const docId = (payload && payload.docId) || null;
  const docName = (payload && payload.docName) || (docId ? '文档 ' + docId : '当前文档');
  const selection = (payload && payload.selection) || null;
  const layerName = (payload && payload.layerName) || LAYER_NAME;

  const dir = ctx.genDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const stamp = Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  const baseName = 'portrait_' + stamp;
  const imgFile = path.join(dir, baseName + '.png');
  await fs.promises.writeFile(imgFile, Buffer.from(imgB64, 'base64'));

  let maskFile = null;
  if (maskB64) {
    maskFile = path.join(dir, 'portrait_mask_' + stamp + '.png');
    await fs.promises.writeFile(maskFile, Buffer.from(maskB64, 'base64'));
  }

  const placeParams = {
    path: imgFile,
    docId,
    selection,
    antiMode: 0,
    maskPath: maskFile || null,
    irregular: !!maskFile,
    pasteExpand: 0,
    feather: 0,
  };
  const pr = await ctx.placeWithRetry('placeImage', placeParams, 180000);
  if (!pr || !pr.ok) {
    const err = (pr && pr.error) || '回贴 PS 失败';
    olog('[人像精修] 回贴「' + docName + '」失败: ' + err, 'err');
    return { ok: false, error: err };
  }
  const layerIds = (pr.result && pr.result.layerIds) || [];
  const layerId = layerIds.length ? layerIds[layerIds.length - 1] : null;
  const rn = await renamePlacedLayer(layerId, baseName, docId, layerName);
  const hasMask = !!maskFile;
  // 回贴成功即删临时 PNG（8192px 的大图一张几十 MB，长期堆积会白占 Gen 目录）
  try { await fs.promises.unlink(imgFile); } catch (e) {}
  if (maskFile) { try { await fs.promises.unlink(maskFile); } catch (e) {} }
  olog('✓ [人像精修] 已回贴「' + docName + '」→ 图层「' + layerName + '」' + (hasMask ? '（含人脸羽化蒙版）' : ''), 'ok');
  return {
    ok: true,
    layerId,
    layerName: rn && rn.ok ? layerName : baseName,
    note: (pr.result && pr.result.note) || '',
    warn: rn && rn.ok ? '' : '已置入但自动重命名未生效',
  };
}

// ---------- 5. 本地图片读取与导出（异步读写：大图不卡主进程/界面） ----------
async function fileToDataUrl(filePath) {
  const buf = await fs.promises.readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_BY_EXT[ext] || 'image/jpeg';
  return 'data:' + mime + ';base64,' + buf.toString('base64');
}

async function pickLocalFiles() {
  const parent = (win && !win.isDestroyed()) ? win : undefined;
  const r = await dialog.showOpenDialog(parent, {
    title: '选择要精修的本地图片',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: '图片文件', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }],
  });
  if (r.canceled || !r.filePaths.length) return { ok: true, files: [] };
  const files = [];
  for (const fp of r.filePaths) {
    try {
      files.push({ path: fp, name: path.basename(fp), dataUrl: await fileToDataUrl(fp) });
    } catch (e) { dlog('读取本地图失败 ' + fp + ': ' + (e && e.message)); }
  }
  return { ok: true, files };
}

async function readLocalFile(payload) {
  const fp = payload && payload.filePath;
  if (!fp || typeof fp !== 'string') return { ok: false, error: '文件路径无效' };
  const ext = path.extname(fp).toLowerCase();
  if (!IMG_EXTS.includes(ext)) return { ok: false, error: '不支持的图片格式' };
  try {
    return { ok: true, path: fp, name: path.basename(fp), dataUrl: await fileToDataUrl(fp) };
  } catch (e) {
    return { ok: false, error: '读取图片失败: ' + (e && e.message) };
  }
}

async function pickExportDir() {
  const parent = (win && !win.isDestroyed()) ? win : undefined;
  const r = await dialog.showOpenDialog(parent, {
    title: '选择精修成品导出文件夹',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
  return { ok: true, dir: r.filePaths[0] };
}

async function exportLocal(payload) {
  const dir = payload && payload.dir;
  const name = safeName((payload && payload.name) || 'portrait');
  const b64 = b64Of(payload && payload.imageDataUrl);
  if (!dir || !b64) return { ok: false, error: '导出参数不完整' };
  try {
    await fs.promises.mkdir(dir, { recursive: true });
    const stem = name.replace(/\.(jpg|jpeg|png|webp|bmp)$/i, '');
    let outPath = path.join(dir, stem + '_云景精修.png');
    if (fs.existsSync(outPath)) {
      outPath = path.join(dir, stem + '_云景精修_' + Date.now() + '.png');
    }
    await fs.promises.writeFile(outPath, Buffer.from(b64, 'base64'));
    return { ok: true, path: outPath };
  } catch (e) {
    return { ok: false, error: '导出失败: ' + (e && e.message) };
  }
}

// ---------- 6. IPC 通道 ----------
ipcMain.handle('portrait-open', () => open({ autoSyncPs: true }));
ipcMain.on('portrait-close', (_e, reason) => hide(reason || '页面关闭'));

ipcMain.handle('portrait', async (_e, msg) => {
  const op = msg && msg.op;
  const payload = (msg && msg.payload) || {};
  try {
    switch (op) {
      case 'init': {
        const url = await startAssetServer();
        const psConnected = await (ctx.sendToPSAwait ? Promise.resolve(true) : Promise.resolve(false));
        const lr = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 6000);
        return {
          ok: true,
          assetBaseUrl: url,
          psConnected: !!(lr && lr.ok),
          docs: (lr && lr.ok && lr.result && Array.isArray(lr.result.docs)) ? lr.result.docs : [],
          presets: listPresets(),
          accent: (ctx.config && ctx.config.ui && ctx.config.ui.accent) || null,
          maximized: !!(win && !win.isDestroyed() && win.isMaximized()),
          _psCheck: psConnected,
        };
      }
      case 'win-minimize': {
        if (win && !win.isDestroyed()) win.minimize();
        return { ok: true };
      }
      case 'win-toggle-max': {
        if (!win || win.isDestroyed()) return { ok: false, error: '窗口已关闭' };
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
        return { ok: true, maximized: win.isMaximized() };
      }
      case 'list-ps-docs': {
        const r = await ctx.sendToPSAwait({ action: 'listDocs', params: {} }, 15000);
        if (!r || !r.ok) return { ok: false, error: (r && r.error) || 'PS 未连接，请先打开 Photoshop' };
        const docs = (r.result && Array.isArray(r.result.docs)) ? r.result.docs : [];
        return { ok: true, docs };
      }
      case 'capture-ps-doc': {
        const docId = payload.docId;
        const maxEdge = Math.max(512, Math.min(16384, Number(payload.maxEdge) || 12000));
        const r = await ctx.sendToPSAwait({
          action: 'captureInput',
          params: { docId, antiMode: 0, fullIfNoSel: true, ignoreSelection: true, maxEdge },
        }, 90000);
        if (!r || !r.ok) return { ok: false, error: (r && r.error) || '读取 PS 文档失败' };
        const res = r.result || {};
        if (!res.image) return { ok: false, error: res.note || '未获取到文档画面' };
        return {
          ok: true,
          docId: res.docId || docId,
          selection: res.selection || null,
          fullMode: !!res.fullMode,
          image: res.image,
          mime: res.mime || 'image/jpeg',
          note: res.note || '',
        };
      }
      case 'switch-ps-doc': {
        if (!payload.docId) return { ok: false, error: '文档 ID 缺失' };
        return await ctx.sendToPSAwait({ action: 'switchDocument', params: { docId: payload.docId } }, 15000);
      }
      case 'apply-one':
        return await applyOne(payload);
      case 'pick-local-files':
        return await pickLocalFiles();
      case 'read-local-file':
        return readLocalFile(payload);
      case 'pick-export-dir':
        return await pickExportDir();
      case 'export-local':
        return exportLocal(payload);
      case 'open-dir':
        if (payload.dir) shell.openPath(payload.dir);
        return { ok: true };
      case 'presets':
        return { ok: true, presets: listPresets() };
      case 'preset-save':
        return savePreset(payload);
      case 'preset-delete':
        return deletePreset(payload.id);
      case 'preset-export':
        return await exportPresets(payload);
      case 'preset-import':
        return await importPresets();
      case 'open-presets-folder': {
        const d = presetDir();
        fs.mkdirSync(d, { recursive: true });
        shell.openPath(d);
        return { ok: true };
      }
      default:
        return { ok: false, error: '未知操作：' + op };
    }
  } catch (e) {
    dlog(op + ' 异常: ' + (e && e.stack || e));
    return { ok: false, error: (e && e.message) || String(e) };
  }
});

// 暴露给 windows.js 的层序与状态接口
ctx.portraitOpen = open;
ctx.portraitClose = hide;
ctx.portraitIsOpen = () => !!(win && !win.isDestroyed() && win.isVisible());
ctx.portraitOnTop = raise;
ctx.portraitAssetUrl = () => startAssetServer();
