// 云景 · 人像精修本地引擎（离线 MediaPipe Face Landmarker + WebGL2 两段式 GPU 着色器）
// 原则：100% 本机算力 · 零 API 费用 · 保毛孔纹理 · 零全局偏色 · 背景自动锁定不拉歪
(function () {
  'use strict';

  const DEFAULT_PARAMS = {
    // 脸型 (Face Shape)
    slimFace: 0,       // 瘦脸 (0..100)
    narrowFace: 0,     // 窄脸 (0..100)
    jawline: 0,        // 收下颌 (0..100)
    cheekbone: 0,      // 颧骨 (0..100)
    chinLength: 0,     // 下巴长短 (-100..100)
    chinSharp: 0,      // 下巴尖度 (0..100)
    forehead: 0,       // 发际线/额头 (-100..100)
    // 五官 (Facial Features)
    eyeSize: 0,        // 大眼 (-50..100)
    eyeDistance: 0,    // 眼距 (-100..100)
    eyeTilt: 0,        // 眼角倾斜 (-100..100)
    noseWing: 0,       // 缩鼻翼 (-50..100)
    noseTip: 0,        // 鼻头 (-50..100)
    noseLength: 0,     // 鼻长 (-100..100)
    mouthSmile: 0,     // 微笑嘴角 (-50..100)
    mouthSize: 0,      // 嘴型大小 (-100..100)
    lipPlump: 0,       // 丰唇 (-100..100)
    // 肤质与细节 (Texture-Preserving, Zero Global Color Shift)
    skinSmooth: 0,     // 质感磨皮 (0..100)
    textureKeep: 70,   // 毛孔保留 (0..100)
    darkCircles: 0,    // 淡黑眼圈 (0..100)
    nasolabial: 0,     // 淡法令纹 (0..100)
    deShine: 0,        // 去油光 (0..100)
    eyeBrighten: 0,    // 亮眼 (0..100)
    teethWhiten: 0,    // 微白牙 (0..100)
  };

  const PARAM_GROUPS = [
    {
      id: 'shape',
      label: '脸型',
      items: [
        { key: 'slimFace', label: '瘦脸', min: 0, max: 100, step: 1 },
        { key: 'narrowFace', label: '窄脸', min: 0, max: 100, step: 1 },
        { key: 'jawline', label: '收下颌', min: 0, max: 100, step: 1 },
        { key: 'cheekbone', label: '收颧骨', min: 0, max: 100, step: 1 },
        { key: 'chinLength', label: '下巴长短', min: -100, max: 100, step: 1 },
        { key: 'chinSharp', label: '尖下巴', min: 0, max: 100, step: 1 },
        { key: 'forehead', label: '发际线高低', min: -100, max: 100, step: 1 },
      ],
    },
    {
      id: 'features',
      label: '五官',
      items: [
        { key: 'eyeSize', label: '大眼', min: -50, max: 100, step: 1 },
        { key: 'eyeDistance', label: '眼距', min: -100, max: 100, step: 1 },
        { key: 'eyeTilt', label: '眼角角度', min: -100, max: 100, step: 1 },
        { key: 'noseWing', label: '缩鼻翼', min: -50, max: 100, step: 1 },
        { key: 'noseTip', label: '收鼻头', min: -50, max: 100, step: 1 },
        { key: 'noseLength', label: '鼻长', min: -100, max: 100, step: 1 },
        { key: 'mouthSmile', label: '微笑嘴角', min: -50, max: 100, step: 1 },
        { key: 'mouthSize', label: '嘴型大小', min: -100, max: 100, step: 1 },
        { key: 'lipPlump', label: '唇部饱满', min: -100, max: 100, step: 1 },
      ],
    },
    {
      id: 'skin',
      label: '肤质细节',
      items: [
        { key: 'skinSmooth', label: '质感磨皮', min: 0, max: 100, step: 1 },
        { key: 'textureKeep', label: '毛孔保留', min: 0, max: 100, step: 1, neutral: 70 },
        { key: 'darkCircles', label: '淡黑眼圈', min: 0, max: 100, step: 1 },
        { key: 'nasolabial', label: '淡法令纹', min: 0, max: 100, step: 1 },
        { key: 'deShine', label: '去油光', min: 0, max: 100, step: 1 },
        { key: 'eyeBrighten', label: '亮眼', min: 0, max: 100, step: 1 },
        { key: 'teethWhiten', label: '微白牙', min: 0, max: 100, step: 1 },
      ],
    },
  ];

  const PARAM_META = {};
  for (const g of PARAM_GROUPS) {
    for (const it of g.items) PARAM_META[it.key] = it;
  }

  function normParams(src) {
    const out = Object.assign({}, DEFAULT_PARAMS);
    if (!src || typeof src !== 'object') return out;
    for (const k of Object.keys(DEFAULT_PARAMS)) {
      if (src[k] == null || Number.isNaN(Number(src[k]))) continue;
      const m = PARAM_META[k];
      let v = Math.round(Number(src[k]));
      if (m) v = Math.max(m.min, Math.min(m.max, v));
      out[k] = v;
    }
    return out;
  }

  function isParamsModified(p) {
    if (!p) return false;
    for (const k of Object.keys(DEFAULT_PARAMS)) {
      if (k === 'textureKeep') continue; // textureKeep alone doesn't modify pixels when skinSmooth === 0
      if (Math.abs(Number(p[k] || 0)) > 0.001) return true;
    }
    return false;
  }

  // ---------- MediaPipe Canonical FaceMesh Indices ----------
  const FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
  const LEFT_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
  const RIGHT_EYE = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398];
  const LEFT_BROW = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
  const RIGHT_BROW = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
  const OUTER_LIPS = [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185];
  const INNER_LIPS = [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191];
  const LEFT_NASOLABIAL = [98, 203, 206, 216, 57];
  const RIGHT_NASOLABIAL = [327, 423, 426, 436, 287];
  const LEFT_UNDER_EYE = [33, 7, 163, 144, 145, 153, 154, 155, 133];
  const RIGHT_UNDER_EYE = [362, 382, 381, 380, 374, 373, 390, 249, 263];

  // ---------- 1. 离线 MediaPipe Face Landmarker ----------
  let detector = null;
  let detectorDelegate = '';
  let initPromise = null;

  async function initDetector(assetBaseUrl) {
    if (detector) return { ok: true, delegate: detectorDelegate };
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const base = String(assetBaseUrl || '').replace(/\/+$/, '');
      if (!base) throw new Error('本地识脸资源地址为空');
      const visionMod = await import(base + '/vision_bundle.mjs');
      const { FilesetResolver, FaceLandmarker } = visionMod;
      if (!FilesetResolver || !FaceLandmarker) throw new Error('识脸引擎模块不完整');
      const vision = await FilesetResolver.forVisionTasks(base + '/wasm');
      const modelUrl = base + '/face_landmarker.task';
      try {
        detector = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'GPU' },
          runningMode: 'IMAGE',
          numFaces: 8,
          minFaceDetectionConfidence: 0.45,
          minFacePresenceConfidence: 0.45,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
        detectorDelegate = 'GPU';
      } catch (eGpu) {
        detector = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 8,
          minFaceDetectionConfidence: 0.45,
          minFacePresenceConfidence: 0.45,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
        detectorDelegate = 'CPU';
      }
      return { ok: true, delegate: detectorDelegate };
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
    return initPromise;
  }

  function dist2(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function analyzeFace(rawLm) {
    const lm = rawLm.map((p) => ({ x: p.x, y: p.y, z: p.z || 0 }));
    let minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (const idx of FACE_OVAL) {
      const p = lm[idx];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const leftEyeCenter = { x: (lm[33].x + lm[133].x) * 0.5, y: (lm[33].y + lm[133].y) * 0.5 };
    const rightEyeCenter = { x: (lm[362].x + lm[263].x) * 0.5, y: (lm[362].y + lm[263].y) * 0.5 };
    const faceWidth = Math.max(0.01, dist2(lm[234], lm[454]));
    const faceHeight = Math.max(0.01, dist2(lm[10], lm[152]));
    const roll = Math.atan2(rightEyeCenter.y - leftEyeCenter.y, rightEyeCenter.x - leftEyeCenter.x);
    return {
      landmarks: lm,
      bbox: { x: minX, y: minY, w: Math.max(0.01, maxX - minX), h: Math.max(0.01, maxY - minY) },
      center: { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 },
      leftEyeCenter,
      rightEyeCenter,
      faceWidth,
      faceHeight,
      roll,
    };
  }

  function detectFaces(imageEl) {
    if (!detector) throw new Error('识脸模型尚未初始化');
    // For very large photos, feed a downscaled canvas (<= 1600px) so detection stays < 150ms
    const natW = imageEl.naturalWidth || imageEl.width;
    const natH = imageEl.naturalHeight || imageEl.height;
    let src = imageEl;
    if (Math.max(natW, natH) > 1600) {
      const s = 1600 / Math.max(natW, natH);
      const c = document.createElement('canvas');
      c.width = Math.max(64, Math.round(natW * s));
      c.height = Math.max(64, Math.round(natH * s));
      c.getContext('2d').drawImage(imageEl, 0, 0, c.width, c.height);
      src = c;
    }
    const res = detector.detect(src);
    const list = (res && res.faceLandmarks) ? res.faceLandmarks.map(analyzeFace) : [];
    list.sort((a, b) => a.center.x - b.center.x);
    return list;
  }

  // ---------- 2. 语义蒙版生成（皮肤 / 黑眼圈 / 法令纹 / 眼部 / 牙齿 / 人脸羽化包络） ----------
  function tracePoly(ctx, lm, indices, w, h) {
    if (!indices.length) return;
    ctx.beginPath();
    ctx.moveTo(lm[indices[0]].x * w, lm[indices[0]].y * h);
    for (let i = 1; i < indices.length; i++) {
      ctx.lineTo(lm[indices[i]].x * w, lm[indices[i]].y * h);
    }
    ctx.closePath();
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function drawMaskEnvelope(ctx, faces, indicesFilter, w, h, expandScale, featherFactor) {
    ctx.clearRect(0, 0, w, h);
    for (let fi = 0; fi < faces.length; fi++) {
      if (indicesFilter && !indicesFilter.has(fi)) continue;
      const f = faces[fi];
      const lm = f.landmarks;
      const cx = f.center.x * w;
      const cy = f.center.y * h;
      const fwPx = f.faceWidth * w;
      const blur = Math.max(2, Math.round(fwPx * featherFactor));
      ctx.save();
      ctx.filter = 'blur(' + blur + 'px)';
      ctx.translate(cx, cy);
      ctx.scale(expandScale, expandScale * 1.06);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = '#ffffff';
      tracePoly(ctx, lm, FACE_OVAL, w, h);
      ctx.fill();
      ctx.restore();
    }
  }

  function buildPhotoMasks(imgW, imgH, faces) {
    const cap = 1024;
    const scale = Math.min(1, cap / Math.max(imgW, imgH));
    const w = Math.max(64, Math.round(imgW * scale));
    const h = Math.max(64, Math.round(imgH * scale));

    const cSkin = makeCanvas(w, h);
    const cUnder = makeCanvas(w, h);
    const cNaso = makeCanvas(w, h);
    const cEnv = makeCanvas(w, h);
    const cEyes = makeCanvas(w, h);
    const cTeeth = makeCanvas(w, h);
    const cLips = makeCanvas(w, h);

    const gSkin = cSkin.getContext('2d');
    const gUnder = cUnder.getContext('2d');
    const gNaso = cNaso.getContext('2d');
    const gEnv = cEnv.getContext('2d');
    const gEyes = cEyes.getContext('2d');
    const gTeeth = cTeeth.getContext('2d');
    const gLips = cLips.getContext('2d');

    for (const f of faces) {
      const lm = f.landmarks;
      const fwPx = Math.max(12, f.faceWidth * w);
      const fhPx = Math.max(12, f.faceHeight * h);
      const skinBlur = Math.max(2, Math.round(fwPx * 0.04));

      // Skin mask: feathered face oval minus eyes, brows, lips
      const tmp = makeCanvas(w, h);
      const gt = tmp.getContext('2d');
      gt.fillStyle = '#ffffff';
      tracePoly(gt, lm, FACE_OVAL, w, h);
      gt.fill();
      gt.globalCompositeOperation = 'destination-out';
      for (const exc of [LEFT_EYE, RIGHT_EYE, LEFT_BROW, RIGHT_BROW, OUTER_LIPS]) {
        tracePoly(gt, lm, exc, w, h);
        gt.fill();
      }
      gSkin.save();
      gSkin.filter = 'blur(' + skinBlur + 'px)';
      gSkin.drawImage(tmp, 0, 0);
      gSkin.restore();

      // Under-eye dark circles: soft crescent strokes directly beneath lower eyelids
      const downX = -Math.sin(f.roll);
      const downY = Math.cos(f.roll);
      const uOff = fwPx * 0.055;
      gUnder.save();
      gUnder.filter = 'blur(' + Math.max(2, Math.round(fwPx * 0.045)) + 'px)';
      gUnder.strokeStyle = '#ffffff';
      gUnder.lineCap = 'round';
      gUnder.lineJoin = 'round';
      gUnder.lineWidth = Math.max(3, fwPx * 0.075);
      for (const chain of [LEFT_UNDER_EYE, RIGHT_UNDER_EYE]) {
        gUnder.beginPath();
        for (let i = 1; i < chain.length - 1; i++) {
          const p = lm[chain[i]];
          const px = p.x * w + downX * uOff;
          const py = p.y * h + downY * uOff;
          if (i === 1) gUnder.moveTo(px, py);
          else gUnder.lineTo(px, py);
        }
        gUnder.stroke();
      }
      gUnder.restore();

      // Nasolabial fold strokes
      gNaso.save();
      gNaso.filter = 'blur(' + Math.max(2, Math.round(fwPx * 0.032)) + 'px)';
      gNaso.strokeStyle = '#ffffff';
      gNaso.lineCap = 'round';
      gNaso.lineJoin = 'round';
      gNaso.lineWidth = Math.max(2, fwPx * 0.055);
      for (const chain of [LEFT_NASOLABIAL, RIGHT_NASOLABIAL]) {
        gNaso.beginPath();
        for (let i = 0; i < chain.length; i++) {
          const p = lm[chain[i]];
          if (i === 0) gNaso.moveTo(p.x * w, p.y * h);
          else gNaso.lineTo(p.x * w, p.y * h);
        }
        gNaso.stroke();
      }
      gNaso.restore();

      // Eyes mask (for brighten)
      gEyes.save();
      gEyes.filter = 'blur(' + Math.max(1, Math.round(fwPx * 0.014)) + 'px)';
      gEyes.fillStyle = '#ffffff';
      tracePoly(gEyes, lm, LEFT_EYE, w, h);
      gEyes.fill();
      tracePoly(gEyes, lm, RIGHT_EYE, w, h);
      gEyes.fill();
      gEyes.restore();

      // Teeth mask: only when mouth is open enough (prevent whitening closed lips)
      const mouthGap = dist2(lm[13], lm[14]) * h;
      if (mouthGap > fhPx * 0.014) {
        gTeeth.save();
        gTeeth.filter = 'blur(' + Math.max(1, Math.round(fwPx * 0.012)) + 'px)';
        gTeeth.fillStyle = '#ffffff';
        tracePoly(gTeeth, lm, INNER_LIPS, w, h);
        gTeeth.fill();
        gTeeth.restore();
      }

      // Outer lips mask
      gLips.save();
      gLips.filter = 'blur(' + Math.max(1, Math.round(fwPx * 0.018)) + 'px)';
      gLips.fillStyle = '#ffffff';
      tracePoly(gLips, lm, OUTER_LIPS, w, h);
      gLips.fill();
      gLips.restore();
    }

    drawMaskEnvelope(gEnv, faces, null, w, h, 1.24, 0.09);

    // Subtract eyes from under-eye mask so eyelids stay untouched
    gUnder.save();
    gUnder.globalCompositeOperation = 'destination-out';
    gUnder.drawImage(cEyes, 0, 0);
    gUnder.restore();

    // Pack into 2 RGBA canvases
    const m1 = makeCanvas(w, h);
    const m2 = makeCanvas(w, h);
    const dSkin = gSkin.getImageData(0, 0, w, h).data;
    const dUnder = gUnder.getImageData(0, 0, w, h).data;
    const dNaso = gNaso.getImageData(0, 0, w, h).data;
    const dEnv = gEnv.getImageData(0, 0, w, h).data;
    const dEyes = gEyes.getImageData(0, 0, w, h).data;
    const dTeeth = gTeeth.getImageData(0, 0, w, h).data;
    const dLips = gLips.getImageData(0, 0, w, h).data;

    const ctx1 = m1.getContext('2d');
    const out1 = ctx1.createImageData(w, h);
    const ctx2 = m2.getContext('2d');
    const out2 = ctx2.createImageData(w, h);
    const p1 = out1.data;
    const p2 = out2.data;
    const len = w * h * 4;
    for (let i = 0; i < len; i += 4) {
      p1[i] = dSkin[i + 3];
      p1[i + 1] = dUnder[i + 3];
      p1[i + 2] = dNaso[i + 3];
      p1[i + 3] = dEnv[i + 3];
      p2[i] = dEyes[i + 3];
      p2[i + 1] = dTeeth[i + 3];
      p2[i + 2] = dLips[i + 3];
      p2[i + 3] = 255;
    }
    ctx1.putImageData(out1, 0, 0);
    ctx2.putImageData(out2, 0, 0);
    return { mask1: m1, mask2: m2, width: w, height: h };
  }

  // Export Photoshop-compatible Layer Mask PNG (white RGB + alpha feathered envelope of edited faces)
  // Renders blur at <=1024 scale for speed, then upscales to EXACT docW×docH so PS placeEvent aligns 1:1 with the document.
  function exportFullResMaskDataUrl(docW, docH, faces, editedFaceIndices) {
    const outCap = 12000;
    const outScale = Math.min(1, outCap / Math.max(docW, docH));
    const mw = Math.max(64, Math.round(docW * outScale));
    const mh = Math.max(64, Math.round(docH * outScale));

    const tmpCap = 1024;
    const tmpScale = Math.min(1, tmpCap / Math.max(mw, mh));
    const tw = Math.max(64, Math.round(mw * tmpScale));
    const th = Math.max(64, Math.round(mh * tmpScale));
    const tmp = makeCanvas(tw, th);
    const tg = tmp.getContext('2d');
    const filter = (editedFaceIndices && editedFaceIndices.size) ? editedFaceIndices : null;
    drawMaskEnvelope(tg, faces, filter, tw, th, 1.32, 0.11);

    if (tw === mw && th === mh) return tmp.toDataURL('image/png');
    const c = makeCanvas(mw, mh);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(tmp, 0, 0, mw, mh);
    return c.toDataURL('image/png');
  }

  // ---------- 3. 液化变形图元编译（保背景不拉歪） ----------
  const MAX_WARPS = 40;

  function buildWarpPrimitives(faces, paramsForFace, imgW, imgH) {
    const aspect = imgW / Math.max(1, imgH);
    const toA = (p) => ({ x: p.x * aspect, y: p.y });
    const warps = [];

    function push(mode, pt, radius, vx, vy) {
      if (warps.length >= MAX_WARPS) return;
      if (Math.abs(vx) < 1e-5 && Math.abs(vy) < 1e-5) return;
      const ap = toA(pt);
      warps.push({ mode, cx: ap.x, cy: ap.y, r: Math.max(0.004, radius), vx, vy });
    }

    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi];
      const p = normParams(paramsForFace(fi));
      const lm = f.landmarks;
      const fw = Math.hypot((lm[454].x - lm[234].x) * aspect, lm[454].y - lm[234].y);
      const fh = Math.hypot((lm[152].x - lm[10].x) * aspect, lm[152].y - lm[10].y);
      const cA = toA(f.center);
      const ux = Math.cos(f.roll), uy = Math.sin(f.roll);       // face right axis
      const vxDown = -Math.sin(f.roll), vyDown = Math.cos(f.roll); // face down axis

      const towardCenter = (pt, strength) => {
        const a = toA(pt);
        const dx = cA.x - a.x, dy = cA.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        return { x: (dx / d) * strength, y: (dy / d) * strength };
      };

      // 1. 瘦脸 (slimFace)
      if (p.slimFace > 0) {
        const k = (p.slimFace / 100) * fw * 0.052;
        const r = fw * 0.36;
        for (const [idx, wgt] of [[58, 0.9], [288, 0.9], [172, 1.0], [397, 1.0], [136, 0.65], [365, 0.65]]) {
          const v = towardCenter(lm[idx], k * wgt);
          push(0, lm[idx], r, v.x, v.y);
        }
      }
      // 2. 窄脸 (narrowFace)
      if (p.narrowFace > 0) {
        const k = (p.narrowFace / 100) * fw * 0.042;
        const r = fw * 0.42;
        push(0, lm[234], r, ux * k, uy * k);
        push(0, lm[454], r, -ux * k, -uy * k);
      }
      // 3. 收下颌 (jawline)
      if (p.jawline > 0) {
        const k = (p.jawline / 100) * fw * 0.046;
        const r = fw * 0.30;
        const vL = towardCenter(lm[150], k);
        const vR = towardCenter(lm[379], k);
        push(0, lm[150], r, vL.x * 0.8 + ux * k * 0.2, vL.y * 0.8 - vyDown * k * 0.25);
        push(0, lm[379], r, vR.x * 0.8 - ux * k * 0.2, vR.y * 0.8 - vyDown * k * 0.25);
      }
      // 4. 收颧骨 (cheekbone)
      if (p.cheekbone > 0) {
        const k = (p.cheekbone / 100) * fw * 0.040;
        const r = fw * 0.30;
        const vL = towardCenter(lm[93], k);
        const vR = towardCenter(lm[323], k);
        push(0, lm[93], r, vL.x, vL.y);
        push(0, lm[323], r, vR.x, vR.y);
      }
      // 5. 下巴长短 (chinLength)
      if (Math.abs(p.chinLength) > 0) {
        const k = (p.chinLength / 100) * fh * 0.045;
        push(0, lm[152], fw * 0.32, vxDown * k, vyDown * k);
      }
      // 6. 尖下巴 (chinSharp)
      if (p.chinSharp > 0) {
        const k = (p.chinSharp / 100) * fw * 0.036;
        push(0, lm[149], fw * 0.20, ux * k, uy * k);
        push(0, lm[378], fw * 0.20, -ux * k, -uy * k);
      }
      // 7. 发际线/额头 (forehead)
      if (Math.abs(p.forehead) > 0) {
        const k = (p.forehead / 100) * fh * 0.045;
        push(0, lm[10], fw * 0.42, vxDown * k, vyDown * k);
      }
      // 8. 大眼 (eyeSize) - mode 1 = radial scale (>0 enlarge, <0 shrink)
      if (Math.abs(p.eyeSize) > 0) {
        const s = (p.eyeSize / 100) * 0.20;
        const er = fw * 0.16;
        push(1, f.leftEyeCenter, er, s, 0);
        push(1, f.rightEyeCenter, er, s, 0);
      }
      // 9. 眼距 (eyeDistance)
      if (Math.abs(p.eyeDistance) > 0) {
        const k = (p.eyeDistance / 100) * fw * 0.025;
        const er = fw * 0.17;
        push(0, f.leftEyeCenter, er, -ux * k, -uy * k);
        push(0, f.rightEyeCenter, er, ux * k, uy * k);
      }
      // 10. 眼角角度 (eyeTilt)
      if (Math.abs(p.eyeTilt) > 0) {
        const k = (p.eyeTilt / 100) * fw * 0.022;
        const er = fw * 0.11;
        push(0, lm[33], er, -vxDown * k, -vyDown * k);
        push(0, lm[263], er, -vxDown * k, -vyDown * k);
      }
      // 11. 缩鼻翼 (noseWing)
      if (Math.abs(p.noseWing) > 0) {
        const k = (p.noseWing / 100) * fw * 0.028;
        const nr = fw * 0.11;
        push(0, lm[129], nr, ux * k, uy * k);
        push(0, lm[358], nr, -ux * k, -uy * k);
      }
      // 12. 收鼻头 (noseTip)
      if (Math.abs(p.noseTip) > 0) {
        const s = -(p.noseTip / 100) * 0.18;
        push(1, lm[1], fw * 0.10, s, 0);
      }
      // 13. 鼻长 (noseLength)
      if (Math.abs(p.noseLength) > 0) {
        const k = (p.noseLength / 100) * fh * 0.026;
        push(0, lm[1], fw * 0.16, vxDown * k, vyDown * k);
      }
      // 14. 微笑嘴角 (mouthSmile)
      if (Math.abs(p.mouthSmile) > 0) {
        const k = (p.mouthSmile / 100) * fw * 0.026;
        const mr = fw * 0.12;
        push(0, lm[61], mr, -vxDown * k - ux * k * 0.25, -vyDown * k - uy * k * 0.25);
        push(0, lm[291], mr, -vxDown * k + ux * k * 0.25, -vyDown * k + uy * k * 0.25);
      }
      // 15. 嘴型大小 (mouthSize)
      if (Math.abs(p.mouthSize) > 0) {
        const mc = { x: (lm[61].x + lm[291].x) * 0.5, y: (lm[0].y + lm[17].y) * 0.5 };
        push(1, mc, fw * 0.20, (p.mouthSize / 100) * 0.18, 0);
      }
      // 16. 丰唇 (lipPlump)
      if (Math.abs(p.lipPlump) > 0) {
        const k = (p.lipPlump / 100) * fh * 0.015;
        const lr = fw * 0.13;
        push(0, lm[0], lr, -vxDown * k, -vyDown * k);
        push(0, lm[17], lr, vxDown * k, vyDown * k);
      }
    }
    return warps;
  }

  // ---------- 4. 两段式 WebGL2 GPU 渲染器 ----------
  const VS_QUAD = `#version 300 es
    in vec2 aPos;
    uniform float uFlipY;
    out vec2 vUv;
    void main() {
      gl_Position = vec4(aPos, 0.0, 1.0);
      float y = uFlipY > 0.5 ? (0.5 - aPos.y * 0.5) : (aPos.y * 0.5 + 0.5);
      vUv = vec2(aPos.x * 0.5 + 0.5, y);
    }
  `;

  // Pass 1: 局部 C2 液化逆映射（背景像素严格零位移）
  const FS_WARP = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uSource;
    uniform float uAspect;
    uniform int uWarpCount;
    uniform vec4 uWarpA[${MAX_WARPS}]; // cx, cy, r, mode(0=push,1=scale)
    uniform vec4 uWarpB[${MAX_WARPS}]; // vx, vy, 0, 0
    out vec4 outColor;

    void main() {
      vec2 p = vec2(vUv.x * uAspect, vUv.y);
      vec2 offset = vec2(0.0);
      for (int i = 0; i < ${MAX_WARPS}; i++) {
        if (i >= uWarpCount) break;
        vec4 wa = uWarpA[i];
        vec4 wb = uWarpB[i];
        vec2 c = wa.xy;
        float r = wa.z;
        vec2 d = p - c;
        float dist2 = dot(d, d);
        float r2 = r * r;
        if (dist2 < r2) {
          float t = 1.0 - dist2 / r2;
          float fall = t * t;
          if (wa.w < 0.5) {
            // push: inverse map shifts sampling opposite to forward push
            offset -= wb.xy * fall;
          } else {
            // radial scale: >0 enlarges (sample closer to center), <0 shrinks
            offset -= d * wb.x * fall;
          }
        }
      }
      vec2 srcUv = vec2((p.x + offset.x) / uAspect, p.y + offset.y);
      srcUv = clamp(srcUv, vec2(0.0), vec2(1.0));
      outColor = texture(uSource, srcUv);
    }
  `;

  // Pass 2: 高低频保毛孔肤质微调（严禁修改全局色温/色调/对比度）
  const FS_RETOUCH = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uWarped;
    uniform sampler2D uMask1;  // R=skin, G=underEye, B=nasolabial, A=faceEnv
    uniform sampler2D uMask2;  // R=eyes, G=teeth, B=lips
    uniform vec2 uTexel;
    uniform float uFaceRadius; // normalized face width for scale-invariant blur
    uniform float uSkinSmooth;
    uniform float uTextureKeep;
    uniform float uDarkCircles;
    uniform float uNasolabial;
    uniform float uDeShine;
    uniform float uEyeBrighten;
    uniform float uTeethWhiten;
    out vec4 outColor;

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec3 bilatRing(vec2 uv, vec3 orig, float radiusUv, float sigmaColor) {
      vec3 sum = orig * 1.4;
      float wsum = 1.4;
      float invS2 = 1.0 / max(1e-5, 2.0 * sigmaColor * sigmaColor);
      float oL = luma(orig);
      const vec2 dirs[12] = vec2[12](
        vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
        vec2(0.707, 0.707), vec2(-0.707, 0.707), vec2(0.707, -0.707), vec2(-0.707, -0.707),
        vec2(0.924, 0.383), vec2(-0.924, 0.383), vec2(0.383, -0.924), vec2(-0.383, -0.924)
      );
      for (int i = 0; i < 12; i++) {
        float sc = (i < 8) ? 1.0 : 0.52;
        vec2 suv = clamp(uv + dirs[i] * radiusUv * sc, vec2(0.0), vec2(1.0));
        vec3 s = texture(uWarped, suv).rgb;
        float dl = luma(s) - oL;
        vec3 dc = s - orig;
        float w = exp(-(dl * dl * 1.6 + dot(dc, dc) * 0.6) * invS2) * (i < 8 ? 0.75 : 1.0);
        sum += s * w;
        wsum += w;
      }
      return sum / wsum;
    }

    void main() {
      vec4 basePx = texture(uWarped, vUv);
      vec3 orig = basePx.rgb;
      vec4 m1 = texture(uMask1, vUv);
      vec4 m2 = texture(uMask2, vUv);

      float skinMask = m1.r;
      float underMask = m1.g;
      float nasoMask = m1.b;
      float eyeMask = m2.r;
      float teethMask = m2.g;

      vec3 col = orig;

      // 1. 高低频保毛孔磨皮 (只匀皮肤局部光影起伏，保真实毛孔，不动全局肤色)
      if (uSkinSmooth > 0.001 && skinMask > 0.004) {
        float rLow = max(uTexel.x * 2.5, uFaceRadius * (0.022 + 0.030 * uSkinSmooth));
        float sigma = 0.055 + 0.095 * uSkinSmooth;
        vec3 lowFreq = bilatRing(vUv, orig, rLow, sigma);
        // Tight fine blur isolates true pore micro-texture
        float rFine = max(uTexel.x * 1.2, uFaceRadius * 0.0065);
        vec3 fine = (
          orig * 2.0 +
          texture(uWarped, clamp(vUv + vec2(rFine, 0.0), vec2(0.0), vec2(1.0))).rgb +
          texture(uWarped, clamp(vUv - vec2(rFine, 0.0), vec2(0.0), vec2(1.0))).rgb +
          texture(uWarped, clamp(vUv + vec2(0.0, rFine), vec2(0.0), vec2(1.0))).rgb +
          texture(uWarped, clamp(vUv - vec2(0.0, rFine), vec2(0.0), vec2(1.0))).rgb
        ) / 6.0;
        vec3 highFreq = orig - fine;
        float texKeep = mix(0.22, 1.05, uTextureKeep);
        vec3 reconstructed = clamp(lowFreq + highFreq * texKeep, vec3(0.0), vec3(1.0));
        // Preserve chroma strongly so original skin hue & grading stay untouched
        float oY = luma(orig);
        float rY = luma(reconstructed);
        vec3 lumMatched = clamp(orig + (rY - oY), vec3(0.0), vec3(1.0));
        vec3 target = mix(lumMatched, reconstructed, 0.28);
        col = mix(col, target, skinMask * uSkinSmooth * 0.88);
      }

      // 2. 淡黑眼圈 (仅抬亮眼下局部暗区阴影，柔化青灰暗沉)
      if (uDarkCircles > 0.001 && underMask > 0.004) {
        float y = luma(col);
        float shadowW = smoothstep(0.76, 0.22, y);
        float lift = uDarkCircles * underMask * shadowW * 0.13;
        vec3 lifted = col + vec3(lift * 1.06, lift * 0.98, lift * 0.86);
        col = clamp(mix(col, lifted, 0.85), vec3(0.0), vec3(1.0));
      }

      // 3. 淡法令纹 (只提亮比周围局部均值更暗的沟壑像素)
      if (uNasolabial > 0.001 && nasoMask > 0.004) {
        float rN = max(uTexel.x * 2.0, uFaceRadius * 0.020);
        vec3 local = bilatRing(vUv, col, rN, 0.18);
        float dip = max(0.0, luma(local) - luma(col));
        float fill = min(0.14, dip * 1.8) * uNasolabial * nasoMask;
        col = clamp(col + vec3(fill), vec3(0.0), vec3(1.0));
      }

      // 4. 去油光 (轻压皮肤高光过曝反光点)
      if (uDeShine > 0.001 && skinMask > 0.004) {
        float y = luma(col);
        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float sat = (maxC - minC) / max(0.001, maxC);
        float glare = smoothstep(0.66, 0.94, y) * smoothstep(0.45, 0.05, sat);
        float pull = glare * uDeShine * skinMask * 0.17;
        col = clamp(col - vec3(pull * 0.92, pull * 1.0, pull * 1.04), vec3(0.0), vec3(1.0));
      }

      // 5. 亮眼 (微锐化眼神与眼白通透)
      if (uEyeBrighten > 0.001 && eyeMask > 0.004) {
        float re = max(uTexel.x, uFaceRadius * 0.005);
        vec3 blurE = (
          texture(uWarped, clamp(vUv + vec2(re, 0.0), vec2(0.0), vec2(1.0))).rgb +
          texture(uWarped, clamp(vUv - vec2(re, 0.0), vec2(0.0), vec2(1.0))).rgb +
          texture(uWarped, clamp(vUv + vec2(0.0, re), vec2(0.0), vec2(1.0))).rgb +
          texture(uWarped, clamp(vUv - vec2(0.0, re), vec2(0.0), vec2(1.0))).rgb
        ) * 0.25;
        vec3 sharp = col + (col - blurE) * (0.75 * uEyeBrighten);
        float bright = 0.045 * uEyeBrighten * smoothstep(0.18, 0.85, luma(col));
        col = mix(col, clamp(sharp + vec3(bright), vec3(0.0), vec3(1.0)), eyeMask);
      }

      // 6. 微白牙 (仅在张嘴检测到牙齿区域减黄提亮)
      if (uTeethWhiten > 0.001 && teethMask > 0.004) {
        float y = luma(col);
        float toothGate = smoothstep(0.28, 0.62, y);
        vec3 neutral = vec3(y);
        vec3 clean = mix(col, neutral, 0.42 * uTeethWhiten) + vec3(0.055 * uTeethWhiten);
        col = mix(col, clamp(clean, vec3(0.0), vec3(1.0)), teethMask * toothGate);
      }

      outColor = vec4(col, basePx.a);
    }
  `;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) || 'shader compile error';
      gl.deleteShader(sh);
      throw new Error(log);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    const pr = gl.createProgram();
    gl.attachShader(pr, vs);
    gl.attachShader(pr, fs);
    gl.bindAttribLocation(pr, 0, 'aPos');
    gl.linkProgram(pr);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(pr) || 'program link error';
      gl.deleteProgram(pr);
      throw new Error(log);
    }
    return pr;
  }

  class PortraitWebGLRenderer {
    constructor(canvas) {
      this.canvas = canvas || document.createElement('canvas');
      const gl = this.canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true,
        premultipliedAlpha: false,
      });
      if (!gl) throw new Error('当前环境不支持 WebGL2 硬件加速');
      this.gl = gl;
      this.maxTexSize = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);

      this.progWarp = createProgram(gl, VS_QUAD, FS_WARP);
      this.progRetouch = createProgram(gl, VS_QUAD, FS_RETOUCH);

      const verts = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);

      this.texSrc = this._mkTex();
      this.texMask1 = this._mkTex();
      this.texMask2 = this._mkTex();
      this.texWarp = this._mkTex();
      this.fboWarp = gl.createFramebuffer();
      this.fboW = 0;
      this.fboH = 0;
      this.srcW = 0;
      this.srcH = 0;
      this._uWarpA = new Float32Array(MAX_WARPS * 4);
      this._uWarpB = new Float32Array(MAX_WARPS * 4);
    }

    _mkTex() {
      const gl = this.gl;
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    }

    _ensureFbo(w, h) {
      if (this.fboW === w && this.fboH === h) return;
      const gl = this.gl;
      gl.bindTexture(gl.TEXTURE_2D, this.texWarp);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboWarp);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texWarp, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.fboW = w;
      this.fboH = h;
    }

    uploadSource(imageEl, mask1Canvas, mask2Canvas, maxEdgeOverride) {
      const gl = this.gl;
      let w = imageEl.naturalWidth || imageEl.width;
      let h = imageEl.naturalHeight || imageEl.height;
      const cap = maxEdgeOverride ? Math.min(this.maxTexSize, maxEdgeOverride) : this.maxTexSize;
      let src = imageEl;
      if (Math.max(w, h) > cap) {
        const s = cap / Math.max(w, h);
        w = Math.round(w * s);
        h = Math.round(h * s);
        const c = makeCanvas(w, h);
        c.getContext('2d').drawImage(imageEl, 0, 0, w, h);
        src = c;
      }
      this.srcW = w;
      this.srcH = h;
      this.canvas.width = w;
      this.canvas.height = h;
      this._ensureFbo(w, h);

      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, this.texSrc);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);

      const empty = makeCanvas(4, 4);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask1Canvas || empty);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask2Canvas || empty);
    }

    render(faces, paramsForFace, options) {
      const gl = this.gl;
      if (!this.srcW || !this.srcH) return;
      const showOriginal = !!(options && options.original);
      const w = this.srcW, h = this.srcH;
      const aspect = w / Math.max(1, h);

      const warps = (!showOriginal && faces && faces.length)
        ? buildWarpPrimitives(faces, paramsForFace, w, h)
        : [];
      this._uWarpA.fill(0);
      this._uWarpB.fill(0);
      for (let i = 0; i < warps.length; i++) {
        const wp = warps[i];
        this._uWarpA[i * 4] = wp.cx;
        this._uWarpA[i * 4 + 1] = wp.cy;
        this._uWarpA[i * 4 + 2] = wp.r;
        this._uWarpA[i * 4 + 3] = wp.mode;
        this._uWarpB[i * 4] = wp.vx;
        this._uWarpB[i * 4 + 1] = wp.vy;
      }

      gl.bindVertexArray(this.vao);

      // Pass 1: warp into FBO (no Y flip)
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboWarp);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.progWarp);
      gl.uniform1f(gl.getUniformLocation(this.progWarp, 'uFlipY'), 0.0);
      gl.uniform1f(gl.getUniformLocation(this.progWarp, 'uAspect'), aspect);
      gl.uniform1i(gl.getUniformLocation(this.progWarp, 'uWarpCount'), warps.length);
      gl.uniform4fv(gl.getUniformLocation(this.progWarp, 'uWarpA'), this._uWarpA);
      gl.uniform4fv(gl.getUniformLocation(this.progWarp, 'uWarpB'), this._uWarpB);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texSrc);
      gl.uniform1i(gl.getUniformLocation(this.progWarp, 'uSource'), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      // Aggregate skin/detail parameters across faces (weighted by average of active faces)
      let avgSmooth = 0, avgKeep = 0, avgDark = 0, avgNaso = 0, avgShine = 0, avgEye = 0, avgTeeth = 0, avgFw = 0.25;
      if (!showOriginal && faces && faces.length) {
        let sumW = 0;
        for (let fi = 0; fi < faces.length; fi++) {
          const p = normParams(paramsForFace(fi));
          avgSmooth += p.skinSmooth;
          avgKeep += p.textureKeep;
          avgDark += p.darkCircles;
          avgNaso += p.nasolabial;
          avgShine += p.deShine;
          avgEye += p.eyeBrighten;
          avgTeeth += p.teethWhiten;
          sumW += faces[fi].faceWidth;
        }
        const n = faces.length;
        avgSmooth /= n; avgKeep /= n; avgDark /= n; avgNaso /= n;
        avgShine /= n; avgEye /= n; avgTeeth /= n; avgFw = sumW / n;
      } else {
        avgKeep = 70;
      }

      // Pass 2: retouch to screen/canvas (flip Y to top-left display orientation)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      gl.useProgram(this.progRetouch);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uFlipY'), 1.0);
      gl.uniform2f(gl.getUniformLocation(this.progRetouch, 'uTexel'), 1.0 / w, 1.0 / h);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uFaceRadius'), Math.max(0.06, avgFw));
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uSkinSmooth'), showOriginal ? 0 : avgSmooth / 100);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uTextureKeep'), avgKeep / 100);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uDarkCircles'), showOriginal ? 0 : avgDark / 100);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uNasolabial'), showOriginal ? 0 : avgNaso / 100);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uDeShine'), showOriginal ? 0 : avgShine / 100);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uEyeBrighten'), showOriginal ? 0 : avgEye / 100);
      gl.uniform1f(gl.getUniformLocation(this.progRetouch, 'uTeethWhiten'), showOriginal ? 0 : avgTeeth / 100);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.texWarp);
      gl.uniform1i(gl.getUniformLocation(this.progRetouch, 'uWarped'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask1);
      gl.uniform1i(gl.getUniformLocation(this.progRetouch, 'uMask1'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask2);
      gl.uniform1i(gl.getUniformLocation(this.progRetouch, 'uMask2'), 2);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
    }

    toDataUrl(mime) {
      return this.canvas.toDataURL(mime || 'image/png');
    }

    dispose() {
      const gl = this.gl;
      if (!gl) return;
      try { gl.deleteTexture(this.texSrc); } catch (e) {}
      try { gl.deleteTexture(this.texMask1); } catch (e) {}
      try { gl.deleteTexture(this.texMask2); } catch (e) {}
      try { gl.deleteTexture(this.texWarp); } catch (e) {}
      try { gl.deleteFramebuffer(this.fboWarp); } catch (e) {}
      try { gl.deleteBuffer(this.vbo); } catch (e) {}
      try { gl.deleteVertexArray(this.vao); } catch (e) {}
      try { gl.deleteProgram(this.progWarp); } catch (e) {}
      try { gl.deleteProgram(this.progRetouch); } catch (e) {}
    }
  }

  function renderFullResolution(imageEl, faces, paramsForFace, masks) {
    const c = document.createElement('canvas');
    const r = new PortraitWebGLRenderer(c);
    try {
      const useMasks = masks || buildPhotoMasks(imageEl.naturalWidth || imageEl.width, imageEl.naturalHeight || imageEl.height, faces);
      r.uploadSource(imageEl, useMasks.mask1, useMasks.mask2);
      r.render(faces, paramsForFace, { original: false });
      return r.toDataUrl('image/png');
    } finally {
      r.dispose();
    }
  }

  window.PortraitEngine = {
    DEFAULT_PARAMS,
    PARAM_GROUPS,
    PARAM_META,
    normParams,
    isParamsModified,
    initDetector,
    detectFaces,
    buildPhotoMasks,
    exportFullResMaskDataUrl,
    buildWarpPrimitives,
    PortraitWebGLRenderer,
    renderFullResolution,
    getDelegate: () => detectorDelegate,
    isReady: () => !!detector,
  };
})();
