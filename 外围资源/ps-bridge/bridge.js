// 云景桥接件：连接云景AI插件的本地WS，收到命令 -> batchPlay执行 -> 回执
// manifest里 host.data.loadEvent="startup" = PS开机就加载本插件（Adobe第一方插件同款字段，
// 实测第三方manifest v6也认，PS2026冷启动14秒握手）；没有它UXP只在面板被打开时才跑JS
const photoshop = require('photoshop');
const { app, core, action } = photoshop;

const WS_URL = 'ws://127.0.0.1:40125';
const statusEl = document.getElementById('status');
let ws = null;
let retryTimer = null;

function setStatus(connected) {
  statusEl.textContent = connected ? '● 已连接云景AI插件' : '● 未连接云景AI插件（自动重连中…）';
  statusEl.className = connected ? 'on' : 'off';
}

// ---------- 选区读取（两条路：DOM API优先，batchPlay后备；数值兼容裸数字/{_value}两种格式） ----------
const uv = (x) => (x && x._value !== undefined) ? x._value : x;

function readSelectionDOM() {
  try {
    const b = app.activeDocument.selection && app.activeDocument.selection.bounds;
    if (b && typeof b.left === 'number') {
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom };
    }
  } catch (e) {}
  return null;
}

async function readSelectionBP() {
  try {
    const r = await action.batchPlay([{
      _obj: 'get',
      _target: [{ _property: 'selection' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }],
    }], {});
    const s = r && r[0] && r[0].selection;
    if (s && s.left !== undefined) {   // 注意不能用 if(s.top)——top=0是合法值
      const sel = { left: uv(s.left), top: uv(s.top), right: uv(s.right), bottom: uv(s.bottom) };
      if ([sel.left, sel.top, sel.right, sel.bottom].every((n) => typeof n === 'number' && !isNaN(n))) return sel;
    }
  } catch (e) {}
  return null;
}

async function readSelection() {
  return readSelectionDOM() || (await readSelectionBP());
}

// ---------- 贴回对位（1010 定案：【逐轴精确配准】，零裁切零位移） ----------
// 目标：图上任意一点，贴回后必须落在它原本的位置——不是"差不多居中"，是精确配准。
// 做法：kx = sw/lw、ky = sh/lh 各轴独立，transform 锚 QCSCorner0（左上角不动），
//   再把图层左上角 move 到选区左上角。两步都是精确值 → 映射成立方图恒等，误差 0px。
//
// ⚠两次翻车的完整账（别再走回头路）：
//   ①旧写法 kx/ky 独立系数、但**从不 move**：placeEvent 是把图层居中放下的，左上角本来就不在选区左上角，
//     缩放锚在图层自身左上角 → 那个初始偏移被原样留下，图上越靠右下错得越多（用户报"轻度位移"根因之一）。
//   ②0910 改成 k=max(sw/lw,sh/lh) 等比盖满 + 居中裁剪：不再变形了，但**位移没消失只是换了形状**——
//     真机实测画布 6336×9504（r=0.66667）、渠道回 1696×2528（r=0.67089）差 0.633%，
//     k=3.75949 → 宽 6376 对画布 6336，左右各裁 20px：中心不动，但边缘物体整体挪了约 20px。
//     用户第二次报"还是会出现位移"，就是这 20px。
//   结论：**裁剪治不了位移，只有逐轴精确配准能**。0.633% 的非等比拉伸人眼不可见，
//   20px 的边缘位移肉眼可见——宁可 0.63% 的形变，不要 20px 的错位（用户 1010 裁定）。
async function fitLayerToSel(layer, sel, notes) {
  const T = [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }];
  const sw = sel.right - sel.left, sh = sel.bottom - sel.top;
  if (!(sw > 0 && sh > 0)) return;
  await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: layer.id }], makeVisible: false }], {});
  // 读"不含效果"的边界：图层若带投影/描边，bounds 会外扩，拿它配准必然偏
  const readB = async (prop) => {
    try {
      const r = await action.batchPlay([{ _obj: 'get', _target: [{ _property: prop }, ...T] }], {});
      const b = r && r[0] && r[0][prop];
      if (b && b.left !== undefined) {
        const o = { left: uv(b.left), top: uv(b.top), right: uv(b.right), bottom: uv(b.bottom) };
        if ([o.left, o.top, o.right, o.bottom].every((n) => typeof n === 'number' && !isNaN(n))) return o;
      }
    } catch (e) {}
    const d = layer.bounds;
    return { left: d.left, top: d.top, right: d.right, bottom: d.bottom };
  };
  // 收敛判据：尺寸 = 选区（容差 1px 吸收百分比取整）+ 左上角 = 选区左上角（容差 1px）
  const converged = (b) => {
    const lw = b.right - b.left, lh = b.bottom - b.top;
    if (!(lw > 0 && lh > 0)) return true;
    return Math.abs(lw - sw) < 1 && Math.abs(lh - sh) < 1
      && Math.abs(b.left - sel.left) < 1 && Math.abs(b.top - sel.top) < 1;
  };
  let b = await readB('boundsNoEffects');
  for (let pass = 0; pass < 3; pass++) {
    if (converged(b)) break;
    const lw = b.right - b.left, lh = b.bottom - b.top;
    if (!(lw > 0 && lh > 0)) break;
    // 各轴独立系数（>1=放大，<1=缩小）；QCSCorner0 使左上角在缩放中保持不动，下一步只需平移
    const kx = sw / lw, ky = sh / lh;
    if (Math.abs(kx - 1) > 0.0005 || Math.abs(ky - 1) > 0.0005) {
      await action.batchPlay([{
        _obj: 'transform', _target: T,
        freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSCorner0' },
        width: { _unit: 'percentUnit', _value: kx * 100 },
        height: { _unit: 'percentUnit', _value: ky * 100 },
        interfaceIconFrameDimmed: { _enum: 'interpolationType', _value: 'bicubicAutomatic' },
      }], {});
      b = await readB('boundsNoEffects');
    }
    // 配准：把图层左上角精确挪到选区左上角（不是"居中对齐"——居中只在比例相同时才等价于配准）
    const mx = sel.left - b.left, my = sel.top - b.top;
    if (Math.abs(mx) > 0.5 || Math.abs(my) > 0.5) {
      await action.batchPlay([{
        _obj: 'move', _target: T,
        to: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: Math.round(mx) }, vertical: { _unit: 'pixelsUnit', _value: Math.round(my) } },
      }], {});
      b = await readB('boundsNoEffects');
    }
  }
  if (!converged(b)) {
    const lw = b.right - b.left, lh = b.bottom - b.top;
    notes.push('对位残差 宽' + Math.round(lw) + '/' + Math.round(sw) + ' 高' + Math.round(lh) + '/' + Math.round(sh)
      + ' 偏移' + Math.round(b.left - sel.left) + ',' + Math.round(b.top - sel.top));
  }
}

// ---------- 不规则选区保形（v68）：套索/魔棒轮廓→外扩上下文采集→羽化蒙版 PNG ----------
function _sampleMaskBilinear(mask, w, h, comp, gx, gy) {
  const x = gx - 0.5, y = gy - 0.5;
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const g = (xi, yi) => (xi < 0 || yi < 0 || xi >= w || yi >= h) ? 0 : mask[(yi * w + xi) * comp];
  return (g(x0, y0) * (1 - fx) + g(x0 + 1, y0) * fx) * (1 - fy)
       + (g(x0, y0 + 1) * (1 - fx) + g(x0 + 1, y0 + 1) * fx) * fy;
}
// 整块都是 255 = 矩形选区（保持老逻辑）；采样里出现 ≥1% 的 <128 像素 = 不规则轮廓
function _isIrregularSelectionMask(mask, w, h, comp) {
  if (!mask || w < 2 || h < 2) return false;
  const total = w * h;
  if (mask.length < total * comp) return false;
  const stepX = Math.max(1, Math.floor(w / 64));
  const stepY = Math.max(1, Math.floor(h / 64));
  let n = 0, zero = 0, edgeZero = 0, edgeN = 0;
  for (let y = 0; y < h; y += stepY) {
    for (let x = 0; x < w; x += stepX) {
      const v = mask[(y * w + x) * comp];
      n++;
      if (v < 128) zero++;
      if (x === 0 || y === 0 || x >= w - stepX || y >= h - stepY) { edgeN++; if (v < 128) edgeZero++; }
    }
  }
  if (!n || zero === 0) return false;
  return (zero / n) > 0.01 || (edgeN > 0 && edgeZero / edgeN > 0.08);
}
function _boxBlurMask(a, w, h, r) {
  if (r <= 0) return a;
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
  const win = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0; const row = y * w;
    for (let x = -r; x <= r; x++) sum += a[row + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      const add = a[row + Math.min(w - 1, x + r + 1)];
      const sub = a[row + Math.max(0, x - r)];
      sum += add - sub;
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -r; y <= r; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      const add = tmp[Math.min(h - 1, y + r + 1) * w + x];
      const sub = tmp[Math.max(0, y - r) * w + x];
      sum += add - sub;
    }
  }
  return out;
}
function _dilateMask(a, w, h, r) {
  if (r <= 0) return a;
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = 0;
      const x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
      for (let k = x0; k <= x1; k++) { const v = a[row + k]; if (v > m) m = v; }
      tmp[row + x] = m;
    }
  }
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      let m = 0;
      const y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (let k = y0; k <= y1; k++) { const v = tmp[k * w + x]; if (v > m) m = v; }
      out[y * w + x] = m;
    }
  }
  return out;
}
// 纯 JS base64（UXP 环境不保证有 btoa/Buffer）
const _B64CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function _b64FromBytes(u8) {
  const parts = [];
  let chunk = '';
  for (let i = 0; i < u8.length; i += 3) {
    const b0 = u8[i], b1 = i + 1 < u8.length ? u8[i + 1] : 0, b2 = i + 2 < u8.length ? u8[i + 2] : 0;
    chunk += _B64CH[b0 >> 2] + _B64CH[((b0 & 3) << 4) | (b1 >> 4)]
      + (i + 1 < u8.length ? _B64CH[((b1 & 15) << 2) | (b2 >> 6)] : '=')
      + (i + 2 < u8.length ? _B64CH[b2 & 63] : '=');
    if (chunk.length >= 8192) { parts.push(chunk); chunk = ''; }
  }
  if (chunk) parts.push(chunk);
  return parts.join('');
}
// UXP batchPlay 的坑：动作被 PS 拒绝时不会抛异常，而是在返回数组里塞一条 {_obj:'error'}。
// 关键步骤一律用 bp 包一层：检出 error 就抛，避免"嘴上贴了2层、实际一层没贴"的假成功。
async function bp(cmds, label) {
  const res = await action.batchPlay(cmds, {});
  const arr = Array.isArray(res) ? res : [res];
  const bad = arr.find((x) => x && x._obj === 'error');
  if (bad) throw new Error((label || 'PS操作') + '：' + (bad.message || '被拒绝') + (bad.result != null ? ' (' + bad.result + ')' : ''));
  return res;
}

// 返回 { w, h, data: 灰度 alpha 的 base64 }（失败返回 null，调用方降级回旧矩形逻辑）
// 为什么不在 UXP 里编 PNG：PS 2026 的 imaging.encodeImageData 带 alpha 时会强行按 jpeg 编码报错
// （实测"Image data with alpha cannot be encoded as jpeg"）；改由主进程用 Node zlib 落成真 PNG
let _lastMaskErr = '';
async function _makeContourMaskData(mask, mw, mh, mcomp, ctxSel, selBounds, expandPx, featherPx) {
  _lastMaskErr = '';
  try {
    const ctxW = ctxSel.right - ctxSel.left, ctxH = ctxSel.bottom - ctxSel.top;
    const selW = Math.max(1, selBounds.right - selBounds.left), selH = Math.max(1, selBounds.bottom - selBounds.top);
    if (!(ctxW > 0 && ctxH > 0)) return '';
    const sc = Math.min(1, 1024 / Math.max(ctxW, ctxH));
    const ow = Math.max(1, Math.round(ctxW * sc)), oh = Math.max(1, Math.round(ctxH * sc));
    let a = new Float32Array(ow * oh);
    for (let y = 0; y < oh; y++) {
      const my = (((y + 0.5) / sc + ctxSel.top - selBounds.top) / selH) * mh;
      for (let x = 0; x < ow; x++) {
        const mx = (((x + 0.5) / sc + ctxSel.left - selBounds.left) / selW) * mw;
        const v = _sampleMaskBilinear(mask, mw, mh, mcomp, mx, my);
        a[y * ow + x] = v >= 128 ? 255 : 0;
      }
    }
    const rd = Math.max(0, Math.round((expandPx || 0) * sc));
    if (rd > 0) a = _dilateMask(a, ow, oh, rd);
    const rf = Math.max(1, Math.round((featherPx != null ? featherPx : 36) * sc));
    if (featherPx > 0) { a = _boxBlurMask(a, ow, oh, rf); a = _boxBlurMask(a, ow, oh, rf); a = _boxBlurMask(a, ow, oh, rf); }
    const alpha = new Uint8Array(ow * oh);
    for (let i = 0; i < ow * oh; i++) alpha[i] = Math.max(0, Math.min(255, Math.round(a[i])));
    return { w: ow, h: oh, data: _b64FromBytes(alpha) };
  } catch (e) {
    _lastMaskErr = 'build: ' + (e.message || e);
    return null;
  }
}

// 置入单个本地文件为最前图层（轮廓蒙版 PNG 用；沿用 placeBatch 的 placeEvent + 临时文档兜底）
async function _placeEntryFront(entry, notes, offsetPx) {
  const lfs2 = require('uxp').storage.localFileSystem;
  let token = entry;
  try { token = lfs2.createSessionToken(entry); } catch (eTok) {}
  const off = offsetPx || { h: 0, v: 0 };
  const offDesc = { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: Math.round(off.h || 0) }, vertical: { _unit: 'pixelsUnit', _value: Math.round(off.v || 0) } };
  try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {}); } catch (e) {}
  let prevId = null;
  try { prevId = app.activeDocument.activeLayers[0].id; } catch (e) {}
  let placeErr = '';
  try {
    await action.batchPlay([{
      _obj: 'placeEvent',
      null: { _path: token, _kind: 'local' },
      freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
      offset: offDesc,
      _options: { dialogOptions: 'dontDisplay' },
    }], {});
  } catch (ePlace) { placeErr = ePlace.message || String(ePlace); }
  let layer = app.activeDocument.activeLayers[0];
  if (!layer || layer.id === prevId) {
    const targetId = app.activeDocument.id;
    const tmpDoc = await app.open(entry);
    await action.batchPlay([{ _obj: 'duplicate', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'document', _id: targetId } }], {});
    await tmpDoc.closeWithoutSaving();
    await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: targetId }] }], {});
    try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {}); } catch (e2) {}
    layer = app.activeDocument.activeLayers[0];
    if (!layer || layer.id === prevId) throw new Error('蒙版图层置入失败：' + (placeErr || '无返回信息'));
    if (off.h || off.v) {
      try { await action.batchPlay([{ _obj: 'move', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: offDesc }], {}); } catch (eMv) {}
    }
  }
  return layer;
}

// ---------- 命令执行器：后续所有模块（校色/特效/放大）都注册到这里 ----------
const handlers = {
  // demo命令：新建图层
  async createLayer(params) {
    if (!app.activeDocument) throw new Error('没有打开的文档');
    let layerName = null;
    await core.executeAsModal(async () => {
      const layer = await app.activeDocument.createLayer({ name: params.name || '云景图层' });
      layerName = layer.name;
    }, { commandName: '云景：新建图层' });
    return { layerName };
  },

  // 读取生成上下文：当前文档ID + 选区坐标 + 选区内容截图(base64, img2img输入)
  // 无选区时只返回文档ID（纯文生图）
  // 列出PS当前打开的全部文档（批处理用）
  async listDocs() {
    let aid = null;
    try { aid = app.activeDocument ? app.activeDocument.id : null; } catch (e) {}
    return {
      docs: app.documents.map((d) => {
        let w = 0, h = 0;
        try { w = Math.round(d.width || 0); h = Math.round(d.height || 0); } catch (e2) {}
        return { id: d.id, name: d.title || ('文档' + d.id), active: d.id === aid, w, h };
      }),
    };
  },

  // 只读：整个图层栈（含组内，带深度与父名）。1013 加给"色卡曲线剪贴到哪层"这类排查用
  // —— 只用 DOM 只读属性，不改任何东西。
  async listLayerStack() {
    const doc = app.activeDocument;
    if (!doc) return { ok: false, error: '没有打开的文档' };
    const out = [];
    const walk = (layers, depth, parent) => {
      for (const L of layers) {
        let kind = '';
        try { kind = String(L.kind); } catch (e) {}
        out.push({ id: L.id, name: L.name || '', kind: kind, depth: depth, parent: parent, clipped: !!L.isClippingMask });
        try { if (L.layers && L.layers.length) walk(L.layers, depth + 1, L.name || ''); } catch (e) {}
      }
    };
    walk(doc.layers, 0, '');
    return { ok: true, docId: doc.id, count: out.length, layers: out };
  },

  // 只读：当前选中层在**它自己所在父集合**里的下一层（=剪贴/蒙版目标）。
  // 色卡结算靠 groupEvent 把曲线剪贴到选中层；打组贴回时图在组里，必须按同一父集合找兄弟。
  async chartDebugClip() {
    const doc = app.activeDocument;
    if (!doc) return { ok: false, error: '没有打开的文档' };
    let cur = null;
    try { cur = (doc.activeLayers && doc.activeLayers.length) ? doc.activeLayers[0] : null; } catch (e) {}
    if (!cur) return { ok: false, error: '没有选中层' };
    let sib = null, where = '';
    try {
      const par = cur.parent;
      if (par && par.layers && par.layers.length) { sib = par.layers; where = '组的子层'; }
      else { sib = doc.layers; where = '文档顶层'; }
    } catch (e) { sib = doc.layers; where = '文档顶层(取parent失败)'; }
    let next = null;
    for (let i = 0; i < sib.length; i++) {
      if (sib[i].id === cur.id) { next = sib[i + 1] || null; break; }
    }
    return { ok: true, where: where, cur: { id: cur.id, name: cur.name || '' },
      next: next ? { id: next.id, name: next.name || '', kind: String(next.kind || '') } : null,
      clipTargetIsImage: !!(next && String(next.kind || '') === 'pixel') };
  },

  // 自动对齐：选中图层(上=返图)与其下一层(下=原图)跑PS官方「自动对齐图层」内容引擎；
  // 下层锁定=对齐参考基准（PS规则：锁定层不动,其余向它对齐）,只有上层被位移/缩放/透视校正
  async alignLayers() {
    let msg = '';
    await core.executeAsModal(async () => {
      const doc = app.activeDocument;
      if (!doc) throw new Error('没有打开的文档');
      const tops = [];
      for (const l of doc.layers) tops.push(l);
      if (tops.length < 2) throw new Error('至少需要两个图层（上=返图，下=原图）');
      // 选中层可能在组里（生成贴回默认打组）——一路上溯到它所属的顶层条目
      let cur = (doc.activeLayers && doc.activeLayers.length) ? doc.activeLayers[0] : null;
      let upper = null;
      while (cur) {
        for (const t of tops) { if (t.id === cur.id) { upper = t; break; } }
        if (upper) break;
        const p = cur.parent;
        cur = (p && p !== doc && typeof p.id === 'number') ? p : null;
      }
      if (!upper) upper = tops[0];
      let idx = -1;
      for (let i = 0; i < tops.length; i++) { if (tops[i].id === upper.id) { idx = i; break; } }
      const lower = (idx >= 0 && idx + 1 < tops.length) ? tops[idx + 1] : null;
      if (!lower) throw new Error('选中的已是最底层——请选中上面的返图图层再点对齐');
      const uid = upper.id, lid = lower.id;
      if (typeof uid !== 'number' || typeof lid !== 'number') {
        throw new Error('图层id读取异常（上=' + upper.name + '/' + uid + ' 下=' + lower.name + '/' + lid + '）');
      }
      // 锁定走applyLocking真通道——DOM的allLocked赋值在代理对象上静默无效（假成功），
      // 锁没锁上=对齐自由发挥连下层一起挪（下层是组时表现为"全动了"）
      const prevLock = !!lower.allLocked;
      const lockLower = (on) => action.batchPlay([
        { _obj: 'select', _target: [{ _ref: 'layer', _id: lid }], makeVisible: false },
        { _obj: 'applyLocking', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], layerLocking: on ? { _obj: 'layerLocking', protectAll: true } : { _obj: 'layerLocking', protectNone: true } },
      ], {});
      await lockLower(true);
      try {
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: uid }], makeVisible: false }], {});
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: lid }], selectionModifier: { _enum: 'selectionModifierType', _value: 'addToSelection' }, makeVisible: false }], {});
        await action.batchPlay([{
          _obj: 'align',
          _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }],
          using: { _enum: 'alignDistributeSelector', _value: 'ADSContent' },
          apply: { _enum: 'projection', _value: 'auto' },
        }], {});
      } finally {
        if (!prevLock) { try { await lockLower(false); } catch (e) {} }
      }
      try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: uid }], makeVisible: false }], {}); } catch (e) {}
      msg = '已把「' + upper.name + '」对齐到「' + lower.name + '」';
    }, { commandName: '云景：自动对齐' });
    return { msg };
  },

  // 读PS界面明暗档位（「跟随PS」主题用）：四档灰度枚举，只读不改
  async getUIPrefs() {
    const r = await action.batchPlay([{
      _obj: 'get',
      _target: [{ _property: 'interfacePrefs' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }],
    }], {});
    const ip = r && r[0] && r[0].interfacePrefs;
    let lvl = ip && ip.kuiBrightnessLevel;
    if (lvl && lvl._value) lvl = lvl._value;
    return { brightness: String(lvl || '') };
  },

  async captureInput(params) {
    if (!app.activeDocument && !(params && params.docId)) throw new Error('没有打开的文档');
    // 用户点生成那一刻看着的文档=采集目标（命令已串行化，此刻没有我们自己的模态在切文档）
    let doc = app.activeDocument;
    let sel = null;
    let image = null;
    let note = '';
    // ⚠必须声明在 executeAsModal 回调外面：v56 把它写在回调里、return 却在外面引用 → 每次 captureInput 都抛
    //   "fullMode is not defined"，有没有选区都采不到（0912 用户实报"识别不到选区、重启也没用"，v5.18.39~42 全中招）
    let fullMode = false;
    let irregular = false, maskData = '', maskW = 0, maskH = 0, pasteExpand = 0, feather = 0;
    await core.executeAsModal(async () => {
      // 批处理：先激活指定文档再读它的选区。v54：切换失败改成报错——原来只记 note 继续在当前文档上采集，
      // 返回的 docId 也是当前文档的 → 两张图的任务都记成同一个文档，回图全贴进一张图（批处理错位根因之一）
      if (params && params.docId) {
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        doc = app.activeDocument;
        if (!doc || doc.id !== params.docId) throw new Error('切换到文档 ' + params.docId + ' 失败（当前=' + (doc ? doc.id : '无') + '）');
      } else if (doc && app.activeDocument && app.activeDocument.id !== doc.id) {
        // 选区/像素都从"当前文档"读，必须与 doc 同一张
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: doc.id }] }], {});
      }
      if (!doc) { note = note || '没有打开的文档'; return; }
      if (params && params.ignoreSelection) {
        sel = { left: 0, top: 0, right: Math.round(doc.width), bottom: Math.round(doc.height) };
        fullMode = true;
        note = '忽略选区，按全图输入';
      } else {
        sel = await readSelection();
      }
      // 全图比例兜底（0911 用户裁定）：没框选区就按**整幅画布的比例**跑（防蠢设计）——
      // 原来只把选区当全图、比例仍走 Auto（交给渠道自定），横版画布常被网关出成竖版或者反过来，
      // 贴回端是"非等比拉伸填满全图"，回来就是变形。这里直接带上整幅画布的宽高，软件端按它吸附到受支持比例。
      if (!sel) {
        note = '未检测到选区';
        // fullMode 回给软件端：这张是"没框选区、按整幅画布跑"的图 → 软件端把比例锁成原图比例（不受卡上比例影响）
        if (params && params.fullIfNoSel) {
          sel = { left: 0, top: 0, right: Math.round(doc.width), bottom: Math.round(doc.height) };
          fullMode = true;
          note = '无选区，按全图输入';
        }
      }

      if (sel) {
        const imaging = require('photoshop').imaging;
        // 不规则选区保形（v68）：只有调用方显式 smartSel 才探测；矩形选区完全走老逻辑
        if (params && params.smartSel && !fullMode) {
          try {
            const selBounds = { left: Math.round(sel.left), top: Math.round(sel.top), right: Math.round(sel.right), bottom: Math.round(sel.bottom) };
            if (selBounds.right - selBounds.left >= 2 && selBounds.bottom - selBounds.top >= 2) {
              const spd = await imaging.getSelection({ documentID: doc.id, sourceBounds: selBounds, componentSize: 8 });
              const simg = spd.imageData || spd;
              const sraw = (typeof simg.getData === 'function') ? await simg.getData({}) : simg.data;
              const smask = (sraw instanceof Uint8Array) ? sraw : new Uint8Array(sraw);
              const smw = simg.width || (selBounds.right - selBounds.left);
              const smh = simg.height || (selBounds.bottom - selBounds.top);
              const smcomp = simg.components || Math.max(1, Math.round(smask.length / Math.max(1, smw * smh)));
              try { if (simg.dispose) simg.dispose(); } catch (eD) {}
              if (_isIrregularSelectionMask(smask, smw, smh, smcomp)) {
                const pad = Math.max(0, Math.round(Number(params.selContext) || 128));
                const dw = Math.round(doc.width), dh = Math.round(doc.height);
                const ctxSel = {
                  left: Math.max(0, selBounds.left - pad), top: Math.max(0, selBounds.top - pad),
                  right: Math.min(dw, selBounds.right + pad), bottom: Math.min(dh, selBounds.bottom + pad),
                };
                const pe = params.selPasteExpand != null ? Number(params.selPasteExpand) : 4;
                const fe = params.selFeather != null ? Number(params.selFeather) : 36;
                const md = await _makeContourMaskData(smask, smw, smh, smcomp, ctxSel, selBounds, pe, fe);
                if (md && md.data) {
                  irregular = true; maskData = md.data; maskW = md.w; maskH = md.h; pasteExpand = pe; feather = fe;
                  sel = ctxSel;
                  note = (note ? note + ' · ' : '') + '不规则选区保形(外扩' + (ctxSel.right - ctxSel.left - (selBounds.right - selBounds.left)) + 'px+羽化' + fe + 'px)';
                } else note = (note ? note + ' · ' : '') + '不规则选区蒙版生成失败，已回退矩形' + (_lastMaskErr ? '[' + _lastMaskErr + ']' : '');
              }
            }
          } catch (eSel) { note = (note ? note + ' · ' : '') + '不规则选区探测失败(回退矩形): ' + (eSel.message || eSel); }
        }
        const sw = sel.right - sel.left, sh = sel.bottom - sel.top;
        // 长边压到多少：默认 1568（控制云端生图的请求体积，老插件同思路）。
        // 0916 用户报"镜头色散清晰度很低"——辉光是**纯本地处理、根本不发网络**，这个上限对它纯属白丢画质
        //（实测辉光/色散层都是 1568×882，贴回 6000×4000 的 RAW 被拉 3.8 倍）。所以开成可传参：
        // 调用方给 params.maxEdge（辉光传大值），不给就还是 1568，生图那条链一点不受影响。
        const cap = (params && Number(params.maxEdge) > 0) ? Number(params.maxEdge) : 1568;
        const scale = Math.min(1, cap / Math.max(sw, sh));
        const opts = {
          documentID: doc.id,
          sourceBounds: { left: sel.left, top: sel.top, right: sel.right, bottom: sel.bottom },
          applyAlpha: !irregular,
        };
        if (scale < 1) opts.targetSize = { width: Math.round(sw * scale), height: Math.round(sh * scale) };
        // 16/32位文档必须转8位取像素——JPEG只吃8位（Only 8 bit image data can be encoded as jpeg）；
        // 个别PS版本不认componentSize选项→去掉重试（校色模块同款兜底）
        opts.componentSize = 8;
        try {
          let px;
          try { px = await imaging.getPixels(opts); }
          catch (e8) { delete opts.componentSize; px = await imaging.getPixels(opts); }
          const antiMode = (params && params.antiMode) || 0;
          // 取出来的像素可能是 4 通道（RGBA）——JPEG 编码器会直接报 "Image data with alpha cannot be encoded as jpeg"。
          // 这里统一把 RGBA 按白底压平成 3 通道 RGB 再编码（透明文档/带透明背景选区都走这条）。
          let encBuf = null, encW = 0, encH = 0, encComp = 0, encColor = 'RGB';
          try {
            if (antiMode > 0) {
              // 抗截断三模式：1=纯上下翻转 2=纯色相反转180° 3=色相+翻转；回图时反向还原
              // 变换失败不丢图：自动降级为原图直发（note记录原因）
              const src = px.imageData;
              const w = src.width, h = src.height, comp = src.components;
              const buf = await src.getData({});
              if (antiMode === 2 || antiMode === 3) {
                const cl = (v) => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
                for (let i = 0; i < w * h; i++) {
                  const o = i * comp;
                  const r = buf[o], g = buf[o + 1], b = buf[o + 2];
                  buf[o]     = cl(-0.574 * r + 1.430 * g + 0.144 * b);   // hueRotate(180)标准色彩矩阵
                  buf[o + 1] = cl(0.426 * r + 0.430 * g + 0.144 * b);
                  buf[o + 2] = cl(0.426 * r + 1.430 * g - 0.856 * b);
                }
              }
              if (antiMode === 1 || antiMode === 3) {
                const rowBytes = w * comp;
                const tmp = new Uint8Array(rowBytes);
                for (let y = 0; y < (h >> 1); y++) {
                  const a = y * rowBytes, b2 = (h - 1 - y) * rowBytes;
                  tmp.set(buf.subarray(a, a + rowBytes));
                  buf.copyWithin(a, b2, b2 + rowBytes);
                  buf.set(tmp, b2);
                }
              }
              encBuf = buf; encW = w; encH = h; encComp = comp; encColor = src.colorSpace || 'RGB';
            } else if (px.imageData && px.sourceBounds && (px.imageData.width < (scale < 1 ? Math.round(sw * scale) : Math.round(sw)) || px.imageData.height < (scale < 1 ? Math.round(sh * scale) : Math.round(sh)))) {
              // PS UXP getPixels 会裁掉文档透明外边导致尺寸缩小（常见于无背景锁定的图层），这里按 sourceBounds 补齐回白底完整画布
              const expW = scale < 1 ? Math.round(sw * scale) : Math.round(sw);
              const expH = scale < 1 ? Math.round(sh * scale) : Math.round(sh);
              const src = px.imageData;
              const rw = src.width, rh = src.height, rc = src.components;
              const sbuf = await src.getData({});
              const rgb = new Uint8Array(expW * expH * 3);
              rgb.fill(255);
              const ox = Math.max(0, Math.round((px.sourceBounds.left - sel.left) * scale));
              const oy = Math.max(0, Math.round((px.sourceBounds.top - sel.top) * scale));
              const copyW = Math.min(rw, Math.max(0, expW - ox));
              const copyH = Math.min(rh, Math.max(0, expH - oy));
              for (let y = 0; y < copyH; y++) {
                const dstRow = (oy + y) * expW * 3;
                const srcRow = y * rw * rc;
                for (let x = 0; x < copyW; x++) {
                  const so = srcRow + x * rc;
                  const doff = dstRow + (ox + x) * 3;
                  if (rc === 4) {
                    const a = sbuf[so + 3] / 255;
                    rgb[doff]     = Math.round(sbuf[so]     * a + 255 * (1 - a));
                    rgb[doff + 1] = Math.round(sbuf[so + 1] * a + 255 * (1 - a));
                    rgb[doff + 2] = Math.round(sbuf[so + 2] * a + 255 * (1 - a));
                  } else if (rc >= 3) {
                    rgb[doff]     = sbuf[so];
                    rgb[doff + 1] = sbuf[so + 1];
                    rgb[doff + 2] = sbuf[so + 2];
                  } else {
                    const v = sbuf[so];
                    rgb[doff] = v; rgb[doff + 1] = v; rgb[doff + 2] = v;
                  }
                }
              }
              encBuf = rgb; encW = expW; encH = expH; encComp = 3; encColor = 'RGB';
              note = (note ? note + ' · ' : '') + '已补齐透明边(' + rw + '×' + rh + '→' + expW + '×' + expH + ')';
            } else if (px.imageData.components === 4) {
              encBuf = await px.imageData.getData({});
              encW = px.imageData.width; encH = px.imageData.height; encComp = 4;
              encColor = px.imageData.colorSpace || 'RGB';
            }
            if (encBuf) {
              if (encComp === 4) {
                const n = encW * encH, rgb = new Uint8Array(n * 3);
                for (let i = 0; i < n; i++) {
                  const o = i * 4, a = encBuf[o + 3] / 255;
                  rgb[i * 3] = Math.round(encBuf[o] * a + 255 * (1 - a));
                  rgb[i * 3 + 1] = Math.round(encBuf[o + 1] * a + 255 * (1 - a));
                  rgb[i * 3 + 2] = Math.round(encBuf[o + 2] * a + 255 * (1 - a));
                }
                encBuf = rgb; encComp = 3;
              }
              const nd = await imaging.createImageDataFromBuffer(encBuf, {
                width: encW, height: encH, components: encComp, componentSize: 8, colorSpace: encColor,
              });
              image = await imaging.encodeImageData({ imageData: nd, base64: true });
              try { nd.dispose(); } catch (e) {}
            } else {
              image = await imaging.encodeImageData({ imageData: px.imageData, base64: true });
            }
          } catch (eT) {
            note = '图像编码变换失败: ' + (eT.message || eT);
          }
          try { px.imageData.dispose(); } catch (e) {}
        } catch (e) {
          note = '截取选区像素失败: ' + (e.message || e);
        }
      }
    }, { commandName: '云景：读取选区' });
    return { docId: doc ? doc.id : null, selection: sel, fullMode, image, mime: 'image/jpeg', note, irregular, maskData, maskW, maskH, pasteExpand, feather };
  },

  // 复原选区：在原文档里重建当初生成时的矩形选区
  async restoreSelection(params) {
    await core.executeAsModal(async () => {
      if (params.docId) {
        const targetDoc = app.documents.find((d) => d.id === params.docId);
        if (targetDoc) {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
        }
      }
      if (!app.activeDocument) throw new Error('没有打开的文档');
      const s = params.selection;
      if (!s) throw new Error('该任务没有记录选区');
      await action.batchPlay([{
        _obj: 'set',
        _target: [{ _ref: 'channel', _property: 'selection' }],
        to: {
          _obj: 'rectangle',
          top: { _unit: 'pixelsUnit', _value: s.top },
          left: { _unit: 'pixelsUnit', _value: s.left },
          bottom: { _unit: 'pixelsUnit', _value: s.bottom },
          right: { _unit: 'pixelsUnit', _value: s.right },
        },
      }], {});
    }, { commandName: '云景：复原选区' });
    return {};
  },

  // 批量回图（魔改版逻辑移植）：整批依次贴入原文档原选区（间隔60ms）。
  // params.group=true（自动回传整批）→ 打进"云景 生成组"（标红/移顶/组上白蒙版/展开）；
  // 不带group（进度卡手动单张贴回）→ 免打组，每张图层独立+各自白蒙版（用户裁定）
  async placeBatch(params) {
    const notes = [];
    const lfs = require('uxp').storage.localFileSystem;
    const layerIds = [];
    let groupId = null;
    let post = null;
    // 用户此刻正看着的文档：贴完切回去（v54）。原来贴完就停在目标文档——用户在 B 图上框选时 A 图跑完把 PS 切到 A，
    // 用户没察觉继续点生成 = 采到 A 的选区/像素，"A 的图跑到 B、B 的跑到 A"就是这么串的
    const origId = app.activeDocument ? app.activeDocument.id : null;
    await core.executeAsModal(async () => {
      // 切到目标文档（发起时记录的docId）。⚠找不到（用户已把原图关了/换了文档）时原来悄悄落到"当前文档"——
      // 图就贴进另一张图的同坐标处=用户看到的"没放在原先框选的地方"（0909）。自动回传（group）改成明确报错、任务留在进度卡；
      // 进度卡手动点图（不带group）=用户明知故贴，允许落当前文档但 note 说明
      if (params.docId) {
        const targetDoc = app.documents.find((d) => d.id === params.docId);
        if (targetDoc) {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
          if (!app.activeDocument || app.activeDocument.id !== params.docId) throw new Error('切换到文档 ' + params.docId + ' 失败，未贴回（图已保留在进度卡）');
        } else if (params.group) {
          throw new Error('发起生成时的文档已关闭或找不到（id=' + params.docId + '），未贴回——重新打开原图后在进度卡点图手动贴回');
        } else {
          notes.push('原文档已关闭，已按原选区坐标贴到当前文档');
        }
      }
      if (!app.activeDocument) throw new Error('没有打开的文档');

      let sel = params.selection || null;
      if (!sel) sel = await readSelection();

      for (const p of (params.paths || [])) {
        try {
          const entry = await lfs.getEntryWithUrl('file:' + p.replace(/\\/g, '/'));
          const token = lfs.createSessionToken(entry);
          // 退出编组上下文再置入
          try {
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {});
          } catch (e) {}
          // 老插件同款守卫：记下置入前的活动图层id——placeEvent 在部分PS版本会静默失败且不新建图层，
          // 不校验的话后面的缩放/位移会直接打在用户原图层上（毁伤性拉伸）
          let prevId = null;
          try { prevId = app.activeDocument.activeLayers[0].id; } catch (e) {}
          let placeErr = '';
          try {
            await action.batchPlay([{
              _obj: 'placeEvent',
              null: { _path: token, _kind: 'local' },
              freeTransformCenterState: { _enum: 'quadCenterState', _value: 'QCSAverage' },
              offset: { _obj: 'offset', horizontal: { _unit: 'pixelsUnit', _value: 0 }, vertical: { _unit: 'pixelsUnit', _value: 0 } },
              _options: { dialogOptions: 'dontDisplay' },
            }], {});
          } catch (ePlace) { placeErr = ePlace.message || String(ePlace); }
          let layer = app.activeDocument.activeLayers[0];
          if (!layer || layer.id === prevId) {
            // 降级（老插件同款）：临时打开该文件→把图层复制进目标文档→关临时文档→切回目标文档
            const targetId = app.activeDocument.id;
            const tmpDoc = await app.open(entry);
            await action.batchPlay([{ _obj: 'duplicate', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'document', _id: targetId } }], {});
            await tmpDoc.closeWithoutSaving();
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: targetId }] }], {});
            await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'front' }], makeVisible: false }], {});
            layer = app.activeDocument.activeLayers[0];
            if (!layer || layer.id === prevId) throw new Error('置入失败：placeEvent 与临时文档法均未新建图层（' + (placeErr || '无返回信息') + '）');
            notes.push('placeEvent未新建图层(' + (placeErr || '静默') + ')，已走临时文档复制法');
          }
          if (sel && layer) {
            try { await fitLayerToSel(layer, sel, notes); }
            catch (eFit) {
              // 描述符路径被拒（个别版本不认 transform 字段）→ 退回两步 DOM 法。
              // 1010：同样改【逐轴精确配准】（与主路径同口径）。
              //   DOM 的 scale 锚点不由我们控制，所以缩放后**重读 bounds 再按左上角平移**——
              //   不依赖锚点在哪，配准结果一样精确。
              notes.push('transform对位失败，退回两步法: ' + (eFit.message || eFit));
              try {
                const b = layer.bounds;
                const lw = b.right - b.left, lh = b.bottom - b.top;
                const sw = sel.right - sel.left, sh = sel.bottom - sel.top;
                if (lw > 0 && lh > 0 && sw > 0 && sh > 0) {
                  await layer.scale((sw / lw) * 100, (sh / lh) * 100);
                  const b2 = layer.bounds;
                  const dx = sel.left - b2.left, dy = sel.top - b2.top;
                  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) await layer.translate(dx, dy);
                }
              } catch (e2) { notes.push('两步法也失败: ' + (e2.message || e2)); }
            }
          }
          if (layer) {
            // 贴回图层一律转成「内嵌式智能对象」（=右键「转换为智能对象」那个操作）。
            // ⚠0916 用户实报：双击贴回的图打开的是 Camera Raw 滤镜而不是新窗口。根因=placeEvent 置入的是
            //   **文件外链式**智能对象（内容指向硬盘那个 jpg），PS 对 JPEG 的默认处理交给 Camera Raw 时双击就进 ACR。
            //   原来这段转换被关在 `params.antiMode > 0` 分支里，抗截断默认关着 → 正常贴回从来不转换 → 病根回来。
            //   现在栅格化+newPlacedLayer **无条件执行**：内容以 PSB 内嵌进文档，双击永远开新窗口，与 ACR 无关。
            // 抗截断还原（1=翻转 2=色相 3=色相+翻转）仍只在 antiMode>0 时做变换；0905修的两条不变：
            //   层id直选防targetEnum漂移；转智能对象无论前面成败都执行+重试一次（漏转=栅格层双击打不开，实测冤案）
            const lid = layer.id;
            const selById = async () => {
              await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: lid }], makeVisible: false }], {});
            };
            try {
              await selById();
              await action.batchPlay([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], {});
              if (params.antiMode === 1 || params.antiMode === 3) {
                await action.batchPlay([{ _obj: 'flip', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], axis: { _enum: 'orientation', _value: 'vertical' } }], {});
              }
              if (params.antiMode === 2 || params.antiMode === 3) {
                await action.batchPlay([{ _obj: 'hueSaturation', adjustment: [{ _obj: 'hueSatAdjustmentV2', hue: 180, saturation: 0, lightness: 0 }], colorize: false }], {});
              }
            } catch (e) { notes.push('栅格化' + (params.antiMode > 0 ? '/抗截断还原' : '') + '失败: ' + (e.message || e)); }
            let soOk = false;
            for (let tryN = 0; tryN < 2 && !soOk; tryN++) {
              try {
                await selById();
                await action.batchPlay([{ _obj: 'newPlacedLayer' }], {});
                soOk = true;
              } catch (e2) {
                if (tryN) notes.push('转成智能对象失败(该层双击将打不开): ' + (e2.message || e2));
                else await new Promise((r) => setTimeout(r, 120));
              }
            }
            const al = app.activeDocument.activeLayers[0];
            layerIds.push(al ? al.id : layer.id);
          }
        } catch (e) {
          notes.push('贴图失败: ' + (e.message || e));
        }
        await new Promise((r) => setTimeout(r, 60));
      }

      // 每张置入图层各自加蒙版（v68：有轮廓羽化蒙版 PNG 时优先按原轮廓贴；失败/没有时退白蒙版）
      // 先逐层加，再打组；打完组在组上也加一张（0908第16轮用户裁定：图层与文件夹两级都要白蒙版）
      const maskedIds = new Set();
      if (params.maskPath && layerIds.length) {
        let tmpMaskId = null;
        try {
          const mEntry = await lfs.getEntryWithUrl('file:' + String(params.maskPath).replace(/\\/g, '/'));
          // 蒙版 PNG 像素尺寸 = 上下文选区尺寸：按“全图中心”对位到选区中心，绝不拿透明像素的可见包围盒去缩放（会错位/放大）
          const offMask = sel ? {
            h: Math.round((sel.left + sel.right) / 2 - Math.round(app.activeDocument.width) / 2),
            v: Math.round((sel.top + sel.bottom) / 2 - Math.round(app.activeDocument.height) / 2),
          } : { h: 0, v: 0 };
          const ml = await _placeEntryFront(mEntry, notes, offMask);
          tmpMaskId = ml.id;
          await bp([{ _obj: 'select', _target: [{ _ref: 'layer', _id: ml.id }], makeVisible: false }], '选中蒙版层');
          await bp([{ _obj: 'rasterizeLayer', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], '栅格化蒙版层');
          // 逐层建轮廓蒙版：**每层都重新载入一次透明选区**（实测 PS 建完一层蒙版后会把选区清掉，
          // 只载入一次的话第二层开始就报“建立不可用”→假成功降级成全白蒙版）。临时蒙版层全程保留到循环结束。
          let applied = 0;
          for (const id of layerIds) {
            await bp([{ _obj: 'select', _target: [{ _ref: 'layer', _id: tmpMaskId }], makeVisible: false }], '选回临时蒙版层');
            await bp([{ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _ref: 'channel', _enum: 'channel', _value: 'transparencyEnum' } }], '载入蒙版透明选区');
            // 关键：载入透明选区后活动通道停在“透明”，必须先切回 RGB，否则一换图层选区就被清掉
            await bp([{ _obj: 'select', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'RGB' }] }], '切回RGB通道');
            await bp([{ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], makeVisible: false }], '选中生成层' + id);
            await bp([{ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealSelection' } }], '建轮廓蒙版' + id);
            maskedIds.add(id); applied++;
          }
          // 再选中并删除临时蒙版层（此时选区已用完）
          try { await bp([{ _obj: 'select', _target: [{ _ref: 'channel', _enum: 'channel', _value: 'RGB' }] }], '切回RGB通道'); } catch (eRgb) {}
          await bp([{ _obj: 'select', _target: [{ _ref: 'layer', _id: tmpMaskId }], makeVisible: false }], '选中临时蒙版层');
          await bp([{ _obj: 'delete', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], '删除临时蒙版层');
          tmpMaskId = null;
          try { await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'none' } }], {}); } catch (eDs) {}
          if (applied === layerIds.length) notes.push('轮廓羽化蒙版已贴 ' + applied + ' 层(外扩' + (params.pasteExpand || 0) + 'px/羽化' + (params.feather || 0) + 'px)');
          else notes.push('轮廓蒙版仅贴 ' + applied + '/' + layerIds.length + ' 层，其余补白蒙版');
        } catch (eMask) {
          notes.push('轮廓蒙版失败，降级白蒙版: ' + (eMask.message || eMask));
          try { await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'none' } }], {}); } catch (eDs2) {}
          if (tmpMaskId != null) {
            try {
              await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: tmpMaskId }], makeVisible: false }], {});
              await action.batchPlay([{ _obj: 'delete', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }] }], {});
            } catch (eDel) {}
          }
        }
      }
      for (const id of layerIds) {
        if (maskedIds.has(id)) continue;
        try {
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: id }], makeVisible: false }], {});
          await action.batchPlay([{ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } }], {});
        } catch (e) {
          notes.push('加蒙版失败: ' + (e.message || e));
        }
      }
      if (layerIds.length && params.group) {
        // 自动回传整批：打组（老插件createGroupAndMask移植：组名用顶层name参数，坑12）
        try {
          const targets = layerIds.map((id) => ({ _ref: 'layer', _id: id }));
          await action.batchPlay([{ _obj: 'select', _target: targets, selectionModifier: { _enum: 'selectionModifierType', _value: 'replaceSelection' }, makeVisible: false }], {});
          // 组名：顶层 name 在 PS27/UXP 下不生效（0908 真机读回"组 1"），using.layerSection.name 生效；两种都带兼容老版本
          await action.batchPlay([{ _obj: 'make', _target: [{ _ref: 'layerSection' }], from: { _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }, using: { _obj: 'layerSection', name: '云景 生成组' }, name: '云景 生成组' }], {});
          try { const gl = app.activeDocument.activeLayers[0]; if (gl) groupId = gl.id; } catch (eGid) {}
          await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', color: { _enum: 'color', _value: 'red' } } }], {});
          await action.batchPlay([{ _obj: 'move', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _ref: 'layer', _enum: 'ordinal', _value: 'front' } }], {});
          await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], makeVisible: false }], {});
          // 组上白蒙版（第16轮）：与组内每层的蒙版并存
          try {
            await action.batchPlay([{ _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } }], {});
          } catch (eGm) { notes.push('组蒙版失败: ' + (eGm.message || eGm)); }
          await action.batchPlay([{ _obj: 'set', _target: [{ _ref: 'layer', _enum: 'ordinal', _value: 'targetEnum' }], to: { _obj: 'layer', layerSectionExpanded: true } }], {});
        } catch (e) {
          notes.push('打组失败: ' + (e.message || e));
          groupId = null;
        }
      }
      // 回图后自动对齐/校色（v68，可选）：group:true 路径带 autoPost 时留在目标文档，把最终组/图层与下方基准层报给主进程
      const wantPost = !!(params.autoPost && (params.autoPost.align || params.autoPost.color));
      post = null;
      const outId = groupId || layerIds[layerIds.length - 1] || null;
      if (outId != null) {
        try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: outId }], makeVisible: false }], {}); } catch (eOut) {}
      }
      if (wantPost && layerIds.length) {
        const targets = [];
        try {
          const tops = app.activeDocument.layers || [];
          if (groupId != null) {
            const gi = tops.findIndex((x) => x.id === groupId);
            if (gi >= 0 && gi + 1 < tops.length) {
              const refId = tops[gi + 1].id;
              for (const lid of layerIds) targets.push({ layerId: lid, refLayerId: refId });
            }
          } else {
            for (const lid of layerIds) {
              const li = tops.findIndex((x) => x.id === lid);
              if (li >= 0 && li + 1 < tops.length) targets.push({ layerId: lid, refLayerId: tops[li + 1].id });
            }
          }
        } catch (eP) { notes.push('自动回图后处理取基准层失败: ' + (eP.message || eP)); }
        post = {
          targetDocId: app.activeDocument.id,
          origDocId: origId || null,
          groupLayerId: groupId || null,
          targets,
          bounds: sel ? { left: Math.round(sel.left), top: Math.round(sel.top), right: Math.round(sel.right), bottom: Math.round(sel.bottom) } : null,
        };
        if (!targets.length) notes.push('自动回图后处理：下方没有可对齐/校色的基准图层');
      }
      // 自动回传（group）贴完切回用户发起时正看着的文档（v54）；要自动后处理则等主进程串行做完再切回
      // 进度卡手动点图=用户想看结果，停在目标文档；原文档已关则不切
      if (!wantPost && params.group && origId && params.docId && origId !== params.docId && app.documents.find((d) => d.id === origId)) {
        try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: origId }] }], {}); }
        catch (e) { notes.push('切回原文档失败: ' + (e.message || e)); }
      }
    }, { commandName: '云景：批量回图' });
    return { placed: layerIds.length, note: notes.join(' | '), layerIds, groupLayerId: groupId, post };
  },

  // 单张置入=单元素批量（点进度卡的图重贴时用，同样是 图片+蒙版 免打组）
  async placeImage(params) {
    return handlers.placeBatch({
      paths: [params.path], docId: params.docId, selection: params.selection, antiMode: params.antiMode || 0,
      maskPath: params.maskPath || null, irregular: !!params.irregular, pasteExpand: params.pasteExpand || 0, feather: params.feather || 0,
    });
  },

  // 自动回图后处理收尾：切回用户原来看着的文档
  async switchDocument(params) {
    if (!params || !params.docId) return { switched: false };
    const d = app.documents.find((x) => x.id === params.docId);
    if (!d) return { switched: false };
    await core.executeAsModal(async () => {
      await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'document', _id: params.docId }] }], {});
    }, { commandName: '云景：切回文档' });
    return { switched: true };
  },

  // 导入选框工具预设（老插件同款机制，跨PS版本稳定）：插件内 presets/marquee.tpl 里预存
  // "云景预设_<比例>"16个固定比例工具预设，set toolPreset append:true 追加进PS（不覆盖用户已有）。
  // ⚠桌面版此前从未移植这一步（只有"选用手录预设"），所以用户全走描述符直设=各版PS表现不一(1:0.001)。
  // 幂等：重复导入只是同名预设再追加一份，PS按名select取第一份，无害；软件端每次连桥接只调一次。
  async importMarqueePresets() {
    const lfs = require('uxp').storage.localFileSystem;
    let tplFile = null;
    try {
      const pluginFolder = await lfs.getPluginFolder();
      const dir = await pluginFolder.getEntry('presets');
      tplFile = await dir.getEntry('marquee.tpl');
    } catch (e) { return { ok: false, error: '插件内未找到 presets/marquee.tpl: ' + (e.message || e) }; }
    const token = await lfs.createSessionToken(tplFile);
    let result = null;
    await core.executeAsModal(async () => {
      result = await action.batchPlay([{
        _obj: 'set',
        _target: [
          { _property: 'toolPreset', _ref: 'property' },
          { _enum: 'ordinal', _ref: 'application', _value: 'targetEnum' },
        ],
        append: true,
        to: { _kind: 'local', _path: token },
      }], { synchronousExecution: true });
    }, { commandName: '云景：导入选框工具预设' });
    const err = Array.isArray(result) && result.find((x) => x && x._obj === 'error');
    if (err) return { ok: false, error: err.message || '导入失败' };
    return { ok: true, imported: true };
  },

  // 比例联动PS矩形选框工具：
  // 1) 激活选框工具 → 2) 按名选工具预设（先"云景预设_<比例>"=tpl自带，再"云景选框_<比例>"=用户手录）
  // 3) 都没有才走描述符直设（自发现键名→set→读回验证；无单位比例值优先）→ 4) 保底直接画该比例选区
  // 每步结果进diag随结果返回（软件端落glass日志），失败也不抛错不阻塞生成
  async syncMarqueeAspect(params) {
    const aspect = params && params.aspect;
    if (!aspect) throw new Error('比例为空');
    // tpl 内预设名用老插件前缀；2.35:1 的 tpl 等价名是 21:9 之外没有，落到直设/保底
    const presetNames = ['云景预设_' + aspect, '云景选框_' + aspect];
    const diag = { readKeys: null, tried: [], verified: false };

    await core.executeAsModal(async () => {
      const run = (cmds) => action.batchPlay(cmds, { synchronousExecution: true });
      const APP_TGT = [{ _property: 'currentToolOptions' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }];
      const readOpts = () => {
        try {
          const r = run([{ _obj: 'get', _target: APP_TGT }]);
          const d = Array.isArray(r) ? r[0] : null;
          return (d && (d.currentToolOptions || d)) || {};
        } catch (e) { return {}; }
      };

      // 1) 激活矩形选框工具（不激活时 select toolPreset 报"命令'选择'当前不可用"，老插件实证）
      run([{ _obj: 'select', _target: [{ _ref: 'marqueeRectTool' }] }]);

      // 2) 工具预设优先（PS原生机制，跨版本稳定）：tpl自带名 → 用户手录名
      if (aspect !== 'Auto') {
        for (const presetName of presetNames) {
          try {
            const pr = run([{ _obj: 'select', _target: [{ _name: presetName, _ref: 'toolPreset' }] }]);
            const err = Array.isArray(pr) && pr.find((x) => x && x._obj === 'error');
            if (!err) { diag.verified = 'preset:' + presetName; return; }
            diag.tried.push('preset缺:' + presetName);
          } catch (e) { diag.tried.push('preset抛:' + presetName); }
        }
      }

      // 3) 读真实工具选项 → 自发现键名（样式枚举键/宽高键）
      const opts = readOpts();
      const dump = {};
      for (const k in opts) {
        const v = opts[k];
        if (v && typeof v === 'object' && v._enum) dump[k] = v._enum + ':' + v._value;
        else if (typeof v === 'number') dump[k] = v;
        else if (v && typeof v === 'object' && v._unit) dump[k] = v._unit + ':' + v._value;
      }
      diag.readKeys = dump;
      let styleKey = null, styleEnum = 'marqueeStyle';
      for (const k in opts) {
        const v = opts[k];
        if (v && typeof v === 'object' && v._enum
            && /style|constrain|marquee|geometr/i.test(k + ' ' + v._enum + ' ' + String(v._value))) {
          styleKey = k; styleEnum = v._enum; break;
        }
      }
      let widthKey = null, heightKey = null;
      for (const k in opts) {
        if (!widthKey && /width/i.test(k)) widthKey = k;
        if (!heightKey && /height/i.test(k)) heightKey = k;
      }

      const ratioWH = (a) => {
        if (a === '2.35:1') return [47, 20];   // 2.35整数等价47:20
        const m = String(a).split(':').map(Number);
        return (m.length === 2 && m[0] > 0 && m[1] > 0) ? [m[0], m[1]] : [1, 1];
      };
      const [aw, ah] = ratioWH(aspect);
      const mirror = (sample, n) => (sample && typeof sample === 'object' && sample._unit)
        ? { _unit: sample._unit, _value: n } : n;

      // 4) 实测定稿(诊断得知)：样式键=selectionEnum整数(0=正常选框)；宽高键在样式开启前不出现在描述符里
      //    流程：设selectionEnum→读回验证→样式开启后再读(宽高键现形)→逐族尝试宽高键
      // 写入双路径：application属性路径 + 工具类直接目标（UXP里brush族实证后者才生效）
      const SET_TGTS = [APP_TGT, [{ _ref: 'marqueeRectTool' }]];
      const setAndRead = (patch, label, tgtIdx) => {
        try { run([{ _obj: 'set', _target: SET_TGTS[tgtIdx || 0], to: Object.assign({ _obj: 'currentToolOptions' }, patch) }]); }
        catch (e) { diag.tried.push(label + ':throw'); return null; }
        return readOpts();
      };
      const fullDump = (o) => {
        const d = {};
        for (const k in o) {
          const v = o[k];
          if (v == null) d[k] = String(v);
          else if (typeof v !== 'object') d[k] = typeof v === 'number' ? v : String(v);
          else if (v._unit) d[k] = v._unit + ':' + v._value;
          else if (v._enum) d[k] = v._enum + ':' + v._value;
          else d[k] = fullDump(v);   // 嵌套对象展开（$MrqI这种套娃就是靠这个现形的）
        }
        return d;
      };

      if (aspect === 'Auto') {
        // Auto=恢复正常选框。先试预设（tpl自带"云景预设_Auto"→用户手录"云景选框_Auto"）
        for (const pn of ['云景预设_Auto', '云景选框_Auto']) {
          try {
            const pr = run([{ _obj: 'select', _target: [{ _name: pn, _ref: 'toolPreset' }] }]);
            const err = Array.isArray(pr) && pr.find((x) => x && x._obj === 'error');
            if (!err) { diag.verified = 'preset:' + pn; break; }
          } catch (e) {}
        }
        if (!diag.verified) {
          // 直写selectionEnum=0：⚠两条路径都强制写、不因读回"已是0"早退——
          // application路径的读回不可信(报0但真实工具没动),工具直连(t1)才是真生效路径
          for (const t of [1, 0]) {
            const back = setAndRead({ selectionEnum: 0 }, 'auto0@t' + t, t);
            diag.tried.push('t' + t + ':selectionEnum=0→' + (back ? back.selectionEnum : '?'));
          }
          diag.verified = 'selectionEnum:0-forced';
        }
      } else {
        // 约束比例：selectionEnum先试1再试2 × 双写入路径（PS选框样式下拉=正常/固定比例/固定大小）
        styleLoop:
        for (let t = 0; t < SET_TGTS.length; t++) {
          for (const sv of [1, 2]) {
            const back = setAndRead({ selectionEnum: sv }, 'style' + sv + '@t' + t, t);
            diag.tried.push('t' + t + ':selectionEnum=' + sv + '→' + (back ? back.selectionEnum : '?'));
            if (!back || back.selectionEnum !== sv) continue;
            // 样式已开启：重读描述符，宽高键此时应已现形
            diag.afterStyle = fullDump(back);
            let wk = null, hk = null;
            for (const k in back) {
              if (/F$|feather/i.test(k)) continue;   // $MrqF=羽化，排除
              if (!wk && /width|W$|Wdth/i.test(k)) wk = k;
              if (!hk && /height|H$|Hght/i.test(k)) hk = k;
            }
            const families = [];
            const deffered = [];   // 带单位的克隆/直设字段：放最后兜底（PS比例字段要无单位，见下）
            // 实测定稿：宽高住在$MrqI嵌套对象里——克隆原对象、只换宽高字段整体写回（首选）
            const inner = back.$MrqI;
            if (inner && typeof inner === 'object' && !inner._unit && !inner._enum) {
              const clone = {};
              for (const k in inner) clone[k] = inner[k];
              let iwk = null, ihk = null;
              for (const k in inner) {
                if (/F$|feather/i.test(k)) continue;
                if (!iwk && /width|W$|Wdth/i.test(k)) iwk = k;
                if (!ihk && /height|H$|Hght/i.test(k)) ihk = k;
              }
              if (!iwk || !ihk) {   // 模式认不出就取前两个数值字段当宽高
                const nums = Object.keys(inner).filter((k) => typeof inner[k] === 'number' || (inner[k] && inner[k]._unit));
                if (nums.length >= 2) { iwk = nums[0]; ihk = nums[1]; }
              }
              if (iwk && ihk) {
                clone[iwk] = mirror(inner[iwk], aw);
                clone[ihk] = mirror(inner[ihk], ah);
                // 带单位的放最后兜底（$MrqI克隆自原描述符，可能保留pixelsUnit）
                deffered.push({ $MrqI: clone });
                diag.mrqiKeys = iwk + '/' + ihk;
              }
            }
            if (wk && hk) deffered.push({ [wk]: mirror(back[wk], aw), [hk]: mirror(back[hk], ah) });
            // ⚠无单位比例值必须优先于带单位的：PS"固定比例"选框的宽高字段是无单位比例值(分子/分母)，
            // 若喂带pixelsUnit的值被PS当像素解读→比例错乱(实测1:0.001/1:0.0001)。$MrqW/$MrqH与width/height都是纯数字。
            families.push({ $MrqW: aw, $MrqH: ah });
            families.push({ width: aw, height: ah });
            families.push(...deffered);
            for (const fam of families) {
              const b2 = setAndRead(fam, 'wh:' + Object.keys(fam).join('/'), t);
              if (!b2) continue;
              diag.tried.push('wh(' + Object.keys(fam).join('/') + ')→' + JSON.stringify(fullDump(b2)).slice(0, 300));
              const kk = Object.keys(fam)[0];
              let rv = b2[kk];
              // $MrqI套娃：验证要钻进去比里面的宽字段
              if (kk === '$MrqI' && rv && typeof rv === 'object' && diag.mrqiKeys) {
                rv = rv[diag.mrqiKeys.split('/')[0]];
              }
              const rvNum = (rv && typeof rv === 'object') ? rv._value : rv;
              if (rvNum === aw) { diag.verified = 'selectionEnum:' + sv + '+' + kk + '@t' + t; break; }
            }
            if (!diag.verified) diag.verified = 'style-only:' + sv + '@t' + t;
            break styleLoop;
          }
        }
        // 保底硬招：工具约束写不进去→直接在文档中央生成该比例的选区（用户可移动/变换后直接跑图）
        if (!diag.verified && app.activeDocument) {
          try {
            const doc = app.activeDocument;
            const dw = Number(doc.width), dh = Number(doc.height);
            let sw = dw * 0.7, sh = sw * ah / aw;
            if (sh > dh * 0.7) { sh = dh * 0.7; sw = sh * aw / ah; }
            const L = Math.round((dw - sw) / 2), T = Math.round((dh - sh) / 2);
            run([{
              _obj: 'set',
              _target: [{ _property: 'selection' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }],
              to: {
                _obj: 'rectangle',
                top: { _unit: 'pixelsUnit', _value: T },
                left: { _unit: 'pixelsUnit', _value: L },
                bottom: { _unit: 'pixelsUnit', _value: T + Math.round(sh) },
                right: { _unit: 'pixelsUnit', _value: L + Math.round(sw) },
              },
            }]);
            diag.verified = 'fallback-selection';
          } catch (e) { diag.tried.push('fallbackSel:' + (e.message || 'throw')); }
        }
      }
    }, { commandName: '同步选框比例 ' + aspect });

    return {
      synced: aspect,
      note: diag.verified ? ('联动生效(' + diag.verified + ')') : '直设未生效(见diag)',
      diag,
    };
  },

  // 通用batchPlay通道：软件端可直接下发descriptor数组（迁移老模块时用）
  async batchPlay(params) {
    let result = null;
    await core.executeAsModal(async () => {
      result = await action.batchPlay(params.descriptors, {});
    }, { commandName: params.commandName || '云景：批处理' });
    return { result };
  },

  // 开机自装选框预设的状态（软件端握手时若还是pending，稍后主动来问；推送在PS开机阶段丢过）
  async presetImportState() { return { state: presetImportState }; },
};

// ---------- 老插件host模块加载（校色三工具原样移植） ----------
let hostRegistry = {};
let hostLoadErr = '';
try {
  const HostShim = require('./host-api.js');
  require('./colorcal.host.js');
  hostRegistry = HostShim._registry;
} catch (e) {
  hostLoadErr = e.message || String(e);
  console.error('校色host模块加载失败:', e);
}
// 老模块的ctx.sendToPanel → 推流消息(无id)发回软件端
const hostCtx = {
  sendToPanel(channel, data) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ push: channel, data }));
  },
  // ⚠1013 补：colorcal.host.js 里有 6 处 ctx.logToPanel(...)，但 hostCtx **从来没提供过它** →
  //   每次都抛 TypeError，被外层的 try{}catch{} 吞掉，一个字都没进日志（"LUT烘焙开始/完成"
  //   "贴卡完成"这些进程信息全是哑的，排查时完全看不见）。接到 logToPanel 推流通道上修好。
  logToPanel(msg, type) {
    try {
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ push: 'logToPanel', data: { message: String(msg), type: type || 'info' } }));
    } catch (e) {}
  },
};

// 文档级命令串行队列（v54）：软件端多个批次并发（用户连点 A/B/C 三张图生成），采集/贴回在这里会交错——
// captureInput 在进模态前读 activeDocument、placeBatch 在模态里切文档，两条链交错 = 采到别人的文档/贴进别人的文档。
// 只读命令（listDocs/ping/getUIPrefs/presetImportState）不排队，其余全部一个接一个跑。
const SERIAL_SKIP = new Set(['listDocs', 'getUIPrefs', 'presetImportState', 'importMarqueePresets', 'syncMarqueeAspect']);
let serialChain = Promise.resolve();
// 单个命令最长占链 10 分钟（v55）：某条命令在 PS 里卡死（弹着对话框不回）时不至于把后面所有命令永远堵住；
// 10 分钟远大于最大批量贴回耗时，正常命令不会被提前放行
function runSerial(fn) {
  const p = serialChain.then(fn, fn);
  const guard = new Promise((res) => setTimeout(res, 600000));
  serialChain = Promise.race([p, guard]).then(() => {}, () => {});
  return p;
}

async function handleMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch { return; }
  const { id, action: act, params } = msg;
  const reply = { id, ok: false };
  try {
    const fn = handlers[act];
    let job;
    if (fn) {
      job = async () => { reply.result = await fn(params || {}); };
    } else if (hostRegistry[act]) {
      job = async () => { const r = await hostRegistry[act](params || {}, hostCtx); reply.result = r || {}; };   // 结果细节走push通道，同时把返回值透传给主进程（v68）
    } else {
      throw new Error('未知命令: ' + act);
    }
    if (SERIAL_SKIP.has(act)) await job(); else await runSerial(job);
    reply.ok = true;
  } catch (e) {
    reply.error = e.message || String(e);
  }
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(reply));
}

// ---------- 连接管理：断线自动重连 ----------
function connect() {
  try { ws = new WebSocket(WS_URL); } catch { scheduleRetry(); return; }

  ws.onopen = () => {
    setStatus(true);
    // 版本握手：软件端据此判断桥接件是否为旧版（提醒Reload）
    try {
      ws.send(JSON.stringify({
        hello: true, version: 70,
        presetImport: presetImportState,
        colorcal: Object.keys(hostRegistry).join(','),
        hostErr: hostLoadErr || undefined,
      }));
    } catch (e) {}
  };
  ws.onmessage = (e) => handleMessage(e.data);
  ws.onclose = () => { setStatus(false); scheduleRetry(); };
  ws.onerror = () => { /* onclose会跟着触发 */ };
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, 3000);
}

// ---------- 开机自装选框工具预设（0908用户裁定"装上就有"，不再等切比例）----------
// loadEvent=startup 让本插件随PS开机加载 → 这里查一眼PS现有工具预设里有没有"云景预设_Auto"，
// 没有才导入 presets/marquee.tpl（有=跳过，杜绝每次开机追加一份重复）。老插件和软件端的"切比例时导"仍保留作兜底。
// PS刚开机时executeAsModal可能还不可用 → 失败按 4s/15s/40s 三次重试；结果记在 presetImportState，握手时带给软件端。
let presetImportState = 'pending';
async function hasYunjingPresets() {
  const r = await action.batchPlay([{
    _obj: 'get',
    _target: [{ _property: 'presetManager' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }],
  }], { synchronousExecution: true });
  const pm = r && r[0] && r[0].presetManager;
  if (!Array.isArray(pm)) throw new Error('presetManager 不可读');
  return pm.some((k) => k && Array.isArray(k.name) && k.name.indexOf('云景预设_Auto') !== -1);
}
async function ensureMarqueePresets(attempt) {
  try {
    if (await hasYunjingPresets()) presetImportState = 'exists';   // ⚠不能提前return：终态同样要通知软件端（实证漏发）
    else {
      const r = await handlers.importMarqueePresets();
      presetImportState = r.ok ? 'imported' : ('err:' + (r.error || ''));
    }
  } catch (e) {
    presetImportState = 'err:' + (e.message || e);
  }
  if (presetImportState.indexOf('err:') === 0 && attempt < 2) {
    setTimeout(() => ensureMarqueePresets(attempt + 1), [15000, 40000][attempt]);
    return;
  }
  // 终态通知软件端（连着才发；没连上则握手时随hello带过去）
  try { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ presetImport: presetImportState })); } catch (e) {}
}
setTimeout(() => ensureMarqueePresets(0), 4000);

setStatus(false);
connect();
