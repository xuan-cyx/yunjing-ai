// 参考图增强 & 截屏模块：剪贴板粘贴（截图/浏览器复制图/链接/本地文件）、浏览器拖拽 URL、本地文件规范导入、全分辨率框选截屏、一键送入 AI 对话识图
const { BrowserWindow, ipcMain, screen, clipboard, desktopCapturer, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');
const ctx = require('./ctx');

const MAX_REF_BYTES = 25 * 1024 * 1024;
const MAX_LOCAL_FILE_BYTES = 40 * 1024 * 1024;
const MAX_REF_EDGE = 2560;
const IMG_EXT_RE = /\.(png|jpe?g|webp|bmp|gif)$/i;
const URL_FETCH_TIMEOUT_MS = 15000;
const MAX_IMPORT_BATCH = 10;

let snipWin = null;
let snipState = null; // { resolve, tempPath, fullImg, sf, pw, ph, hidWins, mode, done }
let gdiNat = null;

function genDirSafe() {
  const dir = ctx.genDir ? ctx.genDir() : path.join(os.tmpdir(), 'yunjing-ai');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function uniqRef() {
  return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

function detectImageExt(buf, mimeHint) {
  if (Buffer.isBuffer(buf) && buf.length >= 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return '.png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return '.gif';
    if (buf[0] === 0x42 && buf[1] === 0x4d) return '.bmp';
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return '.webp';
  }
  const m = String(mimeHint || '').toLowerCase();
  if (m.includes('png')) return '.png';
  if (m.includes('webp')) return '.webp';
  if (m.includes('gif')) return '.gif';
  if (m.includes('bmp')) return '.bmp';
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  return null;
}

function saveNativeImage(img, opts) {
  if (!img || img.isEmpty()) return { ok: false, error: '图片内容为空' };
  const maxEdge = (opts && opts.maxEdge) || MAX_REF_EDGE;
  const quality = (opts && opts.quality) || 92;
  const size = img.getSize();
  let outImg = img;
  if (size.width > maxEdge || size.height > maxEdge) {
    const k = maxEdge / Math.max(size.width, size.height);
    outImg = img.resize({
      width: Math.max(1, Math.round(size.width * k)),
      height: Math.max(1, Math.round(size.height * k)),
      quality: 'best',
    });
  }
  const jpg = outImg.toJPEG(quality);
  if (!jpg || !jpg.length) return { ok: false, error: '图片编码失败' };
  const dir = genDirSafe();
  const file = path.join(dir, 'ref_' + uniqRef() + '.jpg');
  fs.writeFileSync(file, jpg);
  return { ok: true, file, w: outImg.getSize().width, h: outImg.getSize().height };
}

function saveBufferAsRef(buf, mimeHint) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return { ok: false, error: '图片数据为空' };
  if (buf.length > MAX_REF_BYTES) return { ok: false, error: '图片超过 25MB 上限' };
  const magicExt = detectImageExt(buf, mimeHint);
  // 优先用 nativeImage 解码转 JPG（统一尺寸与兼容性）
  try {
    const img = nativeImage.createFromBuffer(buf);
    if (img && !img.isEmpty()) return saveNativeImage(img);
  } catch {}
  // 回退：WebP / 动图 GIF 等 nativeImage 无法解码但 magic bytes 合法，直接原样落盘
  if (magicExt) {
    const dir = genDirSafe();
    const file = path.join(dir, 'ref_' + uniqRef() + magicExt);
    fs.writeFileSync(file, buf);
    return { ok: true, file };
  }
  return { ok: false, error: '不支持或损坏的图片格式' };
}

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function extractImageUrlsFromHtml(html) {
  const src = String(html || '');
  if (!src) return [];
  const out = [];
  const seen = new Set();
  const re = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>`]+))/gi;
  let m;
  while ((m = re.exec(src)) !== null) {
    const raw = decodeHtmlEntities((m[1] || m[2] || m[3] || '').trim());
    if (!raw) continue;
    if (/^(?:https?:\/\/|data:image\/)/i.test(raw) && !seen.has(raw)) {
      seen.add(raw);
      out.push(raw);
    }
  }
  return out;
}

function decodeDataUrlToBuffer(dataUrl) {
  const s = String(dataUrl || '').trim();
  const m = /^data:(image\/[a-z0-9.+-]+)(?:;[a-z0-9=+-]+)*;base64,([\s\S]+)$/i.exec(s);
  if (!m) return null;
  try {
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    if (!buf.length) return null;
    return { buf, mime: m[1].toLowerCase() };
  } catch {
    return null;
  }
}

async function fetchImageUrlToRef(rawUrl) {
  const urlStr = String(rawUrl || '').trim();
  if (!urlStr) return { ok: false, error: '图片链接为空' };

  if (/^data:image\//i.test(urlStr)) {
    const dec = decodeDataUrlToBuffer(urlStr);
    if (!dec) return { ok: false, error: '无效的 Base64 图片数据' };
    return saveBufferAsRef(dec.buf, dec.mime);
  }

  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { ok: false, error: '无效的图片链接' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅支持 http/https 图片链接' };
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), URL_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(parsed.href, {
      method: 'GET',
      redirect: 'follow',
      signal: ac.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        Referer: parsed.origin + '/',
      },
    });
    if (!res.ok) return { ok: false, error: '下载图片失败（HTTP ' + res.status + '）' };
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    const cl = Number(res.headers.get('content-length') || 0);
    if (cl > MAX_REF_BYTES) return { ok: false, error: '图片超过 25MB 上限' };

    const chunks = [];
    let total = 0;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        total += chunk.length;
        if (total > MAX_REF_BYTES) {
          try { await reader.cancel(); } catch {}
          return { ok: false, error: '图片超过 25MB 上限' };
        }
        chunks.push(chunk);
      }
    } else {
      const ab = await res.arrayBuffer();
      const b = Buffer.from(ab);
      if (b.length > MAX_REF_BYTES) return { ok: false, error: '图片超过 25MB 上限' };
      chunks.push(b);
    }

    const buf = Buffer.concat(chunks);
    const magicExt = detectImageExt(buf, ct);
    if (!ct.startsWith('image/') && !magicExt) {
      return { ok: false, error: '该链接返回的不是有效图片' };
    }
    return saveBufferAsRef(buf, ct);
  } catch (e) {
    if (e && e.name === 'AbortError') return { ok: false, error: '下载图片超时（15 秒）' };
    return { ok: false, error: '下载图片失败：' + ((e && e.message) || String(e)) };
  } finally {
    clearTimeout(timer);
  }
}

function readLocalFileToRef(fp) {
  const clean = String(fp || '').trim().replace(/^"(.*)"$/, '$1');
  if (!clean) return null;
  if (!IMG_EXT_RE.test(clean)) return { ok: false, error: '不支持的图片格式：' + path.basename(clean) };
  let st;
  try { st = fs.statSync(clean); } catch { return { ok: false, error: '文件不存在：' + path.basename(clean) }; }
  if (!st.isFile()) return { ok: false, error: '不是有效文件' };
  if (st.size <= 0 || st.size > MAX_LOCAL_FILE_BYTES) return { ok: false, error: '文件超过 40MB 上限：' + path.basename(clean) };
  try {
    const img = nativeImage.createFromPath(clean);
    if (img && !img.isEmpty()) return saveNativeImage(img);
    const buf = fs.readFileSync(clean);
    return saveBufferAsRef(buf, path.extname(clean));
  } catch (e) {
    return { ok: false, error: (e && e.message) || String(e) };
  }
}

function importLocalPaths(paths) {
  const list = (Array.isArray(paths) ? paths : []).slice(0, MAX_IMPORT_BATCH);
  const files = [];
  const errors = [];
  for (const p of list) {
    const r = readLocalFileToRef(p);
    if (r && r.ok && r.file) files.push(r.file);
    else if (r && r.error) errors.push(r.error);
  }
  if (!files.length) return { ok: false, files: [], error: errors[0] || '没有可导入的有效图片' };
  return { ok: true, files, source: 'file', skipped: errors.length };
}

function parseFileNameW(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 2) return '';
  let s = buf.toString('utf16le');
  const z = s.indexOf('\0');
  if (z >= 0) s = s.slice(0, z);
  return s.trim();
}

function readClipboardFilesViaPowerShell() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([]);
    const script = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $f=Get-Clipboard -Format FileDropList -ErrorAction SilentlyContinue; if($f){ $f | ForEach-Object { $_.FullName } }';
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { timeout: 1500, windowsHide: true, encoding: 'utf8', maxBuffer: 512 * 1024 },
      (err, stdout) => {
        if (err || !stdout) return resolve([]);
        const lines = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && IMG_EXT_RE.test(l) && fs.existsSync(l));
        resolve(lines);
      }
    );
  });
}

async function readClipboardFilePaths() {
  let formats = [];
  try { formats = clipboard.availableFormats() || []; } catch {}
  const hasFileHint = formats.some((f) => /filenamew|cf_hdrop|filedrop|text\/uri-list/i.test(String(f || '')));
  if (hasFileHint) {
    // 先试 PowerShell 拿完整多文件列表；失败或空再回退 FileNameW 单文件
    if (process.platform === 'win32') {
      const psFiles = await readClipboardFilesViaPowerShell();
      if (psFiles.length) return psFiles;
    }
    try {
      const single = parseFileNameW(clipboard.readBuffer('FileNameW'));
      if (single && IMG_EXT_RE.test(single) && fs.existsSync(single)) return [single];
    } catch {}
  }
  return [];
}

function normalizeUrlCandidate(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (/^file:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      let p = decodeURIComponent(u.pathname || '');
      if (process.platform === 'win32' && /^\/[a-zA-Z]:/.test(p)) p = p.slice(1);
      return p;
    } catch { return ''; }
  }
  return s;
}

// ---------- IPC：参考图粘贴 / 拖入链接 / 本地导入 / DataURL ----------
ipcMain.handle('ref-paste', async () => {
  try {
    // 1. 剪贴板位图（Win+Shift+S / 微信截图 / QQ 截图 / 浏览器「复制图片」）
    try {
      const img = clipboard.readImage();
      if (img && !img.isEmpty()) {
        const r = saveNativeImage(img);
        if (r.ok) return { ok: true, files: [r.file], source: 'clipboard-image' };
      }
    } catch {}

    // 2. 资源管理器复制的本地图片文件（支持多文件）
    const filePaths = await readClipboardFilePaths();
    if (filePaths.length) {
      const r = importLocalPaths(filePaths);
      if (r.ok) return Object.assign({}, r, { source: 'clipboard-file' });
    }

    // 3. 部分浏览器/网页复制图片仅写 HTML <img src="...">
    try {
      const html = clipboard.readHTML();
      const urls = extractImageUrlsFromHtml(html);
      for (const u of urls.slice(0, 3)) {
        const r = await fetchImageUrlToRef(u);
        if (r.ok) return { ok: true, files: [r.file], source: 'clipboard-html' };
      }
    } catch {}

    // 4. 剪贴板文本：data:image / http(s) 图片链接 / 本机图片路径
    try {
      const txt = String(clipboard.readText() || '').trim();
      if (txt) {
        if (/^data:image\//i.test(txt) || /^https?:\/\/\S+$/i.test(txt)) {
          const r = await fetchImageUrlToRef(txt);
          if (r.ok) return { ok: true, files: [r.file], source: 'clipboard-url' };
          return { ok: false, files: [], error: r.error || '无法从剪贴板链接下载图片' };
        }
        const cleaned = normalizeUrlCandidate(txt.replace(/^"(.*)"$/, '$1'));
        if (cleaned && IMG_EXT_RE.test(cleaned) && fs.existsSync(cleaned)) {
          const r = readLocalFileToRef(cleaned);
          if (r && r.ok) return { ok: true, files: [r.file], source: 'clipboard-path' };
        }
      }
    } catch {}

    return { ok: false, files: [], error: '剪贴板里没有图片或图片链接（可先在浏览器右键「复制图片」或截图后再点粘贴）' };
  } catch (e) {
    return { ok: false, files: [], error: (e && e.message) || String(e) };
  }
});

ipcMain.handle('ref-import-url', async (_e, { url, html } = {}) => {
  const candidates = [];
  const rawUrl = String(url || '').trim();
  if (rawUrl) {
    for (const line of rawUrl.split(/\r?\n/)) {
      const t = line.trim();
      if (t && !t.startsWith('#')) candidates.push(t);
    }
  }
  for (const hu of extractImageUrlsFromHtml(html)) {
    if (!candidates.includes(hu)) candidates.push(hu);
  }
  if (!candidates.length) return { ok: false, files: [], error: '未识别到有效的图片链接' };

  let lastErr = '';
  for (const c of candidates.slice(0, 4)) {
    const norm = normalizeUrlCandidate(c);
    if (!norm) continue;
    if (/^(?:https?:\/\/|data:image\/)/i.test(norm)) {
      const r = await fetchImageUrlToRef(norm);
      if (r.ok) return { ok: true, files: [r.file], source: 'url' };
      lastErr = r.error || lastErr;
    } else if (IMG_EXT_RE.test(norm) && fs.existsSync(norm)) {
      const r = readLocalFileToRef(norm);
      if (r && r.ok) return { ok: true, files: [r.file], source: 'file' };
      lastErr = (r && r.error) || lastErr;
    }
  }
  return { ok: false, files: [], error: lastErr || '无法导入该网页图片' };
});

ipcMain.handle('ref-import-files', async (_e, { paths } = {}) => importLocalPaths(paths));

ipcMain.handle('ref-import-dataurl', async (_e, { dataUrl } = {}) => {
  const dec = decodeDataUrlToBuffer(dataUrl);
  if (!dec) return { ok: false, files: [], error: '无效的图片数据' };
  const r = saveBufferAsRef(dec.buf, dec.mime);
  if (!r.ok) return { ok: false, files: [], error: r.error };
  return { ok: true, files: [r.file], source: 'dataurl' };
});

// ---------- 一键送图到 AI 对话识图 / 反推提示词 ----------
function sendFileToChat(file, chip) {
  if (!file) return { ok: false, error: '没有图片文件' };
  const payload = { file: String(file), chip: chip || null };
  let win = ctx.openCard ? ctx.openCard('chat', null, true) : null;
  if (!win && ctx.cardWins && ctx.cardWins.chat) win = ctx.cardWins.chat;
  if (!win || win.isDestroyed()) return { ok: false, error: '无法打开 AI 对话卡' };

  const emit = () => {
    if (!win || win.isDestroyed()) return;
    try { win.show(); win.focus(); } catch {}
    try { win.webContents.send('chat-attach-file', payload); } catch {}
  };
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', () => setTimeout(emit, 120));
  } else {
    setTimeout(emit, 40);
  }
  return { ok: true };
}

ipcMain.handle('ref-send-to-chat', (_e, { file, chip } = {}) => sendFileToChat(file, chip));

// ---------- 全屏框选截屏（GDI 全物理分辨率 BitBlt + desktopCapturer 回退） ----------
// 使用独立 koffi 结构体名，避免与 core/viewer.js 的 YUNJING_BIH/BMI 重复注册冲突
function loadSnipGdi() {
  if (gdiNat) return gdiNat;
  const koffi = require('koffi');
  const u = koffi.load('user32.dll');
  const g = koffi.load('gdi32.dll');
  const BIH = koffi.struct('YUNJING_SNIP_BIH', {
    biSize: 'uint32', biWidth: 'int32', biHeight: 'int32', biPlanes: 'uint16', biBitCount: 'uint16',
    biCompression: 'uint32', biSizeImage: 'uint32', biXPelsPerMeter: 'int32', biYPelsPerMeter: 'int32',
    biClrUsed: 'uint32', biClrImportant: 'uint32',
  });
  koffi.struct('YUNJING_SNIP_BMI', { bmiHeader: BIH, bmiColors: koffi.array('uint32', 1) });
  gdiNat = {
    koffi,
    GetDC: u.func('void* __stdcall GetDC(void* h)'),
    ReleaseDC: u.func('int __stdcall ReleaseDC(void* h, void* dc)'),
    CreateCompatibleDC: g.func('void* __stdcall CreateCompatibleDC(void* dc)'),
    CreateDIBSection: g.func('void* __stdcall CreateDIBSection(void* dc, YUNJING_SNIP_BMI* bmi, uint32 usage, _Out_ void** bits, void* hSection, uint32 off)'),
    SelectObject: g.func('void* __stdcall SelectObject(void* dc, void* obj)'),
    BitBlt: g.func('bool __stdcall BitBlt(void* dst, int x, int y, int w, int h, void* src, int sx, int sy, uint32 rop)'),
    DeleteObject: g.func('bool __stdcall DeleteObject(void* o)'),
    DeleteDC: g.func('bool __stdcall DeleteDC(void* dc)'),
  };
  return gdiNat;
}

function captureScreenGdi(disp) {
  const n = loadSnipGdi();
  const sf = disp.scaleFactor || 1;
  const origin = screen.dipToScreenPoint
    ? screen.dipToScreenPoint({ x: disp.bounds.x, y: disp.bounds.y })
    : { x: Math.round(disp.bounds.x * sf), y: Math.round(disp.bounds.y * sf) };
  const pw = Math.max(1, Math.round(disp.bounds.width * sf));
  const ph = Math.max(1, Math.round(disp.bounds.height * sf));
  const sdc = n.GetDC(null);
  const mdc = n.CreateCompatibleDC(sdc);
  let hbm = null, old = null, buf = null;
  try {
    const bmi = {
      bmiHeader: {
        biSize: 40, biWidth: pw, biHeight: -ph, biPlanes: 1, biBitCount: 32,
        biCompression: 0, biSizeImage: 0, biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0,
      },
      bmiColors: [0],
    };
    const bits = [null];
    hbm = n.CreateDIBSection(sdc, bmi, 0, bits, null, 0);
    if (!hbm || !bits[0]) throw new Error('CreateDIBSection 失败');
    old = n.SelectObject(mdc, hbm);
    const ok = n.BitBlt(mdc, 0, 0, pw, ph, sdc, origin.x, origin.y, 0x00CC0020);
    if (!ok) throw new Error('BitBlt 失败');
    buf = Buffer.from(n.koffi.decode(bits[0], n.koffi.array('uint8', pw * ph * 4, 'Typed')));
  } finally {
    try { if (old) n.SelectObject(mdc, old); } catch {}
    try { if (hbm) n.DeleteObject(hbm); } catch {}
    try { n.DeleteDC(mdc); } catch {}
    try { n.ReleaseDC(null, sdc); } catch {}
  }
  for (let p = 3; p < buf.length; p += 4) buf[p] = 255;
  const img = nativeImage.createFromBitmap(buf, { width: pw, height: ph });
  return { img, pw, ph, sf };
}

async function captureScreenFull(disp) {
  try {
    return captureScreenGdi(disp);
  } catch (e) {
    try { ctx.dlog && ctx.dlog('[snip] GDI 失败，回退 desktopCapturer: ' + (e && e.message)); } catch {}
  }
  const sf = disp.scaleFactor || 1;
  const pw = Math.max(1, Math.round(disp.bounds.width * sf));
  const ph = Math.max(1, Math.round(disp.bounds.height * sf));
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: pw, height: ph } });
  const src = sources.find((s) => s.display_id === String(disp.id)) || sources[0];
  if (!src || !src.thumbnail || src.thumbnail.isEmpty()) return null;
  const sz = src.thumbnail.getSize();
  return { img: src.thumbnail, pw: sz.width, ph: sz.height, sf: sz.width / Math.max(1, disp.bounds.width) };
}

function cleanupSnipSession(result) {
  const st = snipState;
  if (!st || st.done) return;
  st.done = true;
  snipState = null;

  const w = snipWin;
  snipWin = null;
  if (w && !w.isDestroyed()) {
    try { w.destroy(); } catch {}
  }
  if (st.tempPath) {
    try { fs.unlinkSync(st.tempPath); } catch {}
  }
  for (const hw of (st.hidWins || [])) {
    try { if (hw && !hw.isDestroyed()) hw.showInactive(); } catch {}
  }
  // 坑 61：全屏置顶窗销毁会剥离其他悬浮卡置顶带，无条件现场重申
  try { if (ctx.assertTopmost) ctx.assertTopmost('截图收起'); } catch {}
  try { if (ctx.fgwatchLayerFix) ctx.fgwatchLayerFix('截图收起'); } catch {}
  if (st.resolve) st.resolve(result || { ok: false, canceled: true });
}

ipcMain.on('snip-finish', (_e, payload = {}) => {
  const st = snipState;
  if (!st || st.done) return;
  const action = String(payload.action || 'cancel');
  const rect = payload.rect;
  if (action === 'cancel' || !rect || !(rect.w >= 4 && rect.h >= 4)) {
    cleanupSnipSession({ ok: false, canceled: true });
    return;
  }
  try {
    const x = Math.max(0, Math.min(st.pw - 1, Math.round(rect.x * st.sf)));
    const y = Math.max(0, Math.min(st.ph - 1, Math.round(rect.y * st.sf)));
    const w = Math.max(1, Math.min(st.pw - x, Math.round(rect.w * st.sf)));
    const h = Math.max(1, Math.min(st.ph - y, Math.round(rect.h * st.sf)));
    const cropped = st.fullImg.crop({ x, y, width: w, height: h });
    const saved = saveNativeImage(cropped, { quality: 92 });
    if (!saved.ok) {
      cleanupSnipSession({ ok: false, error: saved.error || '裁剪截图失败' });
      return;
    }
    const mode = st.mode;
    const autoAppend = !!st.autoAppend;
    if (autoAppend && action === 'ref' && ctx.config && ctx.config.gen) {
      const list = Array.isArray(ctx.config.gen.refs) ? ctx.config.gen.refs.slice() : [];
      if (list.length < 10 && !list.includes(saved.file)) {
        list.push(saved.file);
        ctx.config.gen.refs = list;
        try { if (ctx.saveConfig) ctx.saveConfig(); } catch {}
        try { if (ctx.broadcast) ctx.broadcast('gen-vars', ctx.config.gen); } catch {}
        try { if (ctx.olog) ctx.olog('📷 已将截屏加入参考图（共 ' + list.length + ' 张）'); } catch {}
      }
    }
    cleanupSnipSession({ ok: true, file: saved.file, action, w: saved.w, h: saved.h });
    if (action === 'read' || action === 'prompt' || (action === 'chat' && mode !== 'chat')) {
      const chip = (action === 'read' || action === 'prompt') ? action : null;
      if (mode !== 'chat' || chip) sendFileToChat(saved.file, chip);
    }
  } catch (e) {
    cleanupSnipSession({ ok: false, error: (e && e.message) || String(e) });
  }
});

ipcMain.handle('screen-snip', async (e, opts = {}) => {
  if (snipState && !snipState.done) {
    cleanupSnipSession({ ok: false, canceled: true });
  }
  const mode = opts && opts.mode === 'chat' ? 'chat' : 'ref';
  const autoAppend = !!(opts && opts.autoAppend);
  const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const hidWins = [];
  try {
    const senderWin = BrowserWindow.fromWebContents(e.sender);
    if (senderWin && !senderWin.isDestroyed() && senderWin.isVisible()) {
      hidWins.push(senderWin);
      senderWin.hide();
    }
  } catch {}

  await new Promise((r) => setTimeout(r, 70));
  const cap = await captureScreenFull(disp);
  if (!cap || !cap.img || cap.img.isEmpty()) {
    for (const hw of hidWins) {
      try { if (hw && !hw.isDestroyed()) hw.showInactive(); } catch {}
    }
    return { ok: false, error: '屏幕截图失败，请稍后重试' };
  }

  let tempPath = '';
  try {
    tempPath = path.join(os.tmpdir(), 'yunjing-snip-' + uniqRef() + '.jpg');
    fs.writeFileSync(tempPath, cap.img.toJPEG(95));
  } catch {
    tempPath = '';
  }

  return new Promise((resolve) => {
    snipState = {
      resolve, tempPath, fullImg: cap.img,
      sf: cap.sf || 1, pw: cap.pw, ph: cap.ph,
      hidWins, mode, autoAppend, done: false,
    };

    const w = new BrowserWindow({
      x: disp.bounds.x,
      y: disp.bounds.y,
      width: disp.bounds.width,
      height: disp.bounds.height,
      frame: false,
      transparent: false,
      backgroundColor: '#000000',
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      hasShadow: false,
      show: false,
      icon: path.join(ctx.SRC, 'icon-256.png'),
      webPreferences: {
        preload: path.join(ctx.SRC, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    snipWin = w;
    w.setAlwaysOnTop(true, 'screen-saver');
    w.on('closed', () => {
      if (snipWin === w) snipWin = null;
      cleanupSnipSession({ ok: false, canceled: true });
    });
    w.webContents.on('did-finish-load', () => {
      if (!snipWin || snipWin !== w || w.isDestroyed()) return;
      const imgUrl = tempPath
        ? ('file:///' + tempPath.replace(/\\/g, '/'))
        : ('data:image/jpeg;base64,' + cap.img.toJPEG(90).toString('base64'));
      const accent = (ctx.config && ctx.config.ui && ctx.config.ui.accent) || '#38bdf8';
      w.webContents.send('snip-init', {
        imgUrl,
        mode,
        w: disp.bounds.width,
        h: disp.bounds.height,
        sf: cap.sf || 1,
        accent,
      });
      w.show();
      w.focus();
    });
    w.loadFile(path.join(ctx.SRC, 'renderer', 'snip.html'));
  });
});

// 导出纯函数供单测验证
module.exports = {
  extractImageUrlsFromHtml,
  decodeDataUrlToBuffer,
  detectImageExt,
  fetchImageUrlToRef,
  parseFileNameW,
};
