// 云景 · 人像精修本地引擎（细化版：离线 MediaPipe 人脸+骨骼+语义分割 + WebGL2 两段式 GPU 着色器）
// 原则：100% 本机算力 · 零 API 费用 · 保毛孔纹理 · 护发丝护背景 · 零全局偏色
(function () {
  'use strict';

  const DEFAULT_PARAMS = {
    // 全局总强度
    masterStrength: 100, // 整体强度 (0..100, neutral 100)

    // 脸型 · 轮廓线条
    slimFace: 0,       // 瘦脸 (0..100)
    narrowFace: 0,     // 窄脸 (0..100)
    jawline: 0,        // 收下颌 (0..100)
    cheekbone: 0,      // 收颧骨 (0..100)
    templeFull: 0,     // 丰太阳穴 (-100..100)
    faceSymmetry: 0,   // 脸型对称 (0..100)
    // 脸型 · 三庭比例
    crownHeight: 0,    // 颅顶增高 (0..100)
    forehead: 0,       // 发际线高低 (-100..100)
    chinLength: 0,     // 下巴长短 (-100..100)
    chinSharp: 0,      // 尖下巴 (0..100)
    doubleChin: 0,     // 去双下巴 (0..100)

    // 五官 · 眼部精修
    eyeSize: 0,        // 大眼 (-50..100)
    eyeBalance: 0,     // 大小眼平衡 (-100..100)
    eyeHeight: 0,      // 眼高/圆眼 (-50..100)
    eyePosition: 0,    // 眼位高低 (-100..100)
    eyeDistance: 0,    // 眼距 (-100..100)
    eyeTilt: 0,        // 眼角角度 (-100..100)
    innerEyeCorner: 0, // 开内眼角 (0..100)
    // 五官 · 眉部微调
    browHeight: 0,     // 眉位高低 (-100..100)
    browTilt: 0,       // 眉尾角度 (-100..100)
    // 五官 · 鼻部塑形
    noseWing: 0,       // 缩鼻翼 (-50..100)
    noseTip: 0,        // 收鼻头 (-50..100)
    noseLength: 0,     // 鼻长 (-100..100)
    noseBridgeWidth: 0,// 缩鼻梁 (-50..100)
    noseBridge: 0,     // 立体鼻梁光影 (0..100)
    // 五官 · 唇部与人中
    mouthSmile: 0,     // 微笑嘴角 (-50..100)
    mouthSize: 0,      // 嘴型宽窄 (-100..100)
    lipPlump: 0,       // 唇部饱满 (-100..100)
    upperLip: 0,       // 上唇厚薄 (-100..100)
    lowerLip: 0,       // 下唇厚薄 (-100..100)
    philtrum: 0,       // 人中缩短 (-100..100)

    // 肤质细节 · 瑕疵清理
    blemishHeal: 0,    // 自动祛痘祛斑 (0..100)
    blemishSens: 50,   // 瑕疵灵敏度 (0..100, neutral 50)
    // 肤质细节 · 质感磨皮与光影
    skinSmooth: 0,     // 面部质感磨皮 (0..100)
    textureKeep: 72,   // 毛孔保留 (0..100, neutral 72)
    neutralGray: 0,    // 中性灰匀光影 (0..100)
    skinEven: 0,       // 局部肤色匀净 (0..100)
    face3D: 0,         // 3D 立体光影 (0..100)
    bodySkinSmooth: 0, // 身体磨皮 (0..100)
    deShine: 0,        // 去油光 (0..100)
    // 肤质细节 · 皮肤肤色（严格限定皮肤蒙版内生效，零背景偏色）
    skinWhiten: 0,     // 皮肤美白 (0..100)
    skinClear: 0,      // 去黄提透 (0..100)
    skinRosy: 0,       // 气色红润 (0..100)
    skinTemp: 0,       // 肤色冷暖 (-100..100)
    skinBodySync: 80,  // 身体肤色联动 (0..100, neutral 80)
    // 肤质细节 · 祛纹与五官提亮
    darkCircles: 0,    // 淡黑眼圈 (0..100)
    nasolabial: 0,     // 淡法令纹 (0..100)
    foreheadLines: 0,  // 淡抬头纹 (0..100)
    neckLines: 0,      // 淡颈纹 (0..100)
    eyeBrighten: 0,    // 亮眼提神 (0..100)
    redEyeClean: 0,    // 去眼白红血丝 (0..100)
    teethWhiten: 0,    // 微白牙 (0..100)

    // 美体 · 头肩颈臂
    bgProtect: 65,     // 背景防畸变保护 (0..100, neutral 65)
    smallHead: 0,      // 小头 (0..100)
    longNeck: 0,       // 天鹅颈 (0..100)
    slimShoulders: 0,  // 窄肩 (0..100)
    slimArms: 0,       // 瘦手臂 (0..100)
    // 美体 · 腰胯腿型
    slimWaist: 0,      // 瘦腰 (0..100)
    hipCurve: 0,       // 胯部线条 (-50..100)
    slimLegs: 0,       // 瘦腿 (0..100)
    slimCalf: 0,       // 瘦小腿 (0..100)
    longLegs: 0,       // 拉长腿 (0..100)
  };

  const NEUTRAL_KEYS = { masterStrength: 100, textureKeep: 72, blemishSens: 50, bgProtect: 65, skinBodySync: 80 };

  const PARAM_GROUPS = [
    {
      id: 'shape',
      label: '脸型',
      sections: [
        {
          id: 'shape_contour',
          label: '轮廓线条',
          items: [
            { key: 'slimFace', label: '瘦脸', min: 0, max: 100, step: 1 },
            { key: 'narrowFace', label: '窄脸', min: 0, max: 100, step: 1 },
            { key: 'jawline', label: '收下颌', min: 0, max: 100, step: 1 },
            { key: 'cheekbone', label: '收颧骨', min: 0, max: 100, step: 1 },
            { key: 'templeFull', label: '丰太阳穴', min: -100, max: 100, step: 1 },
            { key: 'doubleChin', label: '去双下巴', min: 0, max: 100, step: 1 },
            { key: 'faceSymmetry', label: '脸型对称', min: 0, max: 100, step: 1 },
          ],
        },
        {
          id: 'shape_ratio',
          label: '三庭比例',
          items: [
            { key: 'crownHeight', label: '颅顶增高', min: 0, max: 100, step: 1 },
            { key: 'forehead', label: '发际线高低', min: -100, max: 100, step: 1 },
            { key: 'chinLength', label: '下巴长短', min: -100, max: 100, step: 1 },
            { key: 'chinSharp', label: '尖下巴', min: 0, max: 100, step: 1 },
          ],
        },
      ],
    },
    {
      id: 'features',
      label: '五官',
      sections: [
        {
          id: 'feat_eye',
          label: '眼部精修',
          items: [
            { key: 'eyeSize', label: '大眼', min: -50, max: 100, step: 1 },
            { key: 'eyeBalance', label: '大小眼平衡', min: -100, max: 100, step: 1 },
            { key: 'eyeHeight', label: '眼高/圆眼', min: -50, max: 100, step: 1 },
            { key: 'eyePosition', label: '眼位高低', min: -100, max: 100, step: 1 },
            { key: 'eyeDistance', label: '眼距', min: -100, max: 100, step: 1 },
            { key: 'eyeTilt', label: '眼角角度', min: -100, max: 100, step: 1 },
            { key: 'innerEyeCorner', label: '开内眼角', min: 0, max: 100, step: 1 },
          ],
        },
        {
          id: 'feat_brow',
          label: '眉部微调',
          items: [
            { key: 'browHeight', label: '眉位高低', min: -100, max: 100, step: 1 },
            { key: 'browTilt', label: '眉尾角度', min: -100, max: 100, step: 1 },
          ],
        },
        {
          id: 'feat_nose',
          label: '鼻部塑形',
          items: [
            { key: 'noseWing', label: '缩鼻翼', min: -50, max: 100, step: 1 },
            { key: 'noseTip', label: '收鼻头', min: -50, max: 100, step: 1 },
            { key: 'noseLength', label: '鼻长', min: -100, max: 100, step: 1 },
            { key: 'noseBridgeWidth', label: '缩鼻梁', min: -50, max: 100, step: 1 },
            { key: 'noseBridge', label: '立体鼻梁光影', min: 0, max: 100, step: 1 },
          ],
        },
        {
          id: 'feat_mouth',
          label: '唇部与人中',
          items: [
            { key: 'mouthSmile', label: '微笑嘴角', min: -50, max: 100, step: 1 },
            { key: 'mouthSize', label: '嘴型宽窄', min: -100, max: 100, step: 1 },
            { key: 'lipPlump', label: '唇部饱满', min: -100, max: 100, step: 1 },
            { key: 'upperLip', label: '上唇厚薄', min: -100, max: 100, step: 1 },
            { key: 'lowerLip', label: '下唇厚薄', min: -100, max: 100, step: 1 },
            { key: 'philtrum', label: '人中缩短', min: -100, max: 100, step: 1 },
          ],
        },
      ],
    },
    {
      id: 'skin',
      label: '肤质细节',
      sections: [
        {
          id: 'skin_blemish',
          label: '瑕疵清理',
          items: [
            { key: 'blemishHeal', label: '自动祛痘祛斑', min: 0, max: 100, step: 1 },
            { key: 'blemishSens', label: '瑕疵灵敏度', min: 0, max: 100, step: 1, neutral: 50 },
          ],
        },
        {
          id: 'skin_smooth',
          label: '质感磨皮与光影',
          items: [
            { key: 'skinSmooth', label: '面部磨皮', min: 0, max: 100, step: 1 },
            { key: 'textureKeep', label: '毛孔保留', min: 0, max: 100, step: 1, neutral: 72 },
            { key: 'neutralGray', label: '中性灰匀光影', min: 0, max: 100, step: 1 },
            { key: 'skinEven', label: '局部肤色匀净', min: 0, max: 100, step: 1 },
            { key: 'face3D', label: '3D 立体光影', min: 0, max: 100, step: 1 },
            { key: 'bodySkinSmooth', label: '身体磨皮(颈/肩/臂)', min: 0, max: 100, step: 1 },
            { key: 'deShine', label: '去油光', min: 0, max: 100, step: 1 },
          ],
        },
        {
          id: 'skin_tone',
          label: '皮肤肤色',
          items: [
            { key: 'skinWhiten', label: '皮肤美白', min: 0, max: 100, step: 1 },
            { key: 'skinClear', label: '去黄提透', min: 0, max: 100, step: 1 },
            { key: 'skinRosy', label: '气色红润', min: 0, max: 100, step: 1 },
            { key: 'skinTemp', label: '肤色冷暖', min: -100, max: 100, step: 1 },
            { key: 'skinBodySync', label: '身体肤色联动', min: 0, max: 100, step: 1, neutral: 80 },
          ],
        },
        {
          id: 'skin_lines',
          label: '祛纹与五官提亮',
          items: [
            { key: 'darkCircles', label: '淡黑眼圈', min: 0, max: 100, step: 1 },
            { key: 'nasolabial', label: '淡法令纹', min: 0, max: 100, step: 1 },
            { key: 'foreheadLines', label: '淡抬头纹', min: 0, max: 100, step: 1 },
            { key: 'neckLines', label: '淡颈纹', min: 0, max: 100, step: 1 },
            { key: 'eyeBrighten', label: '亮眼提神', min: 0, max: 100, step: 1 },
            { key: 'redEyeClean', label: '去眼白红血丝', min: 0, max: 100, step: 1 },
            { key: 'teethWhiten', label: '微白牙', min: 0, max: 100, step: 1 },
          ],
        },
      ],
    },
    {
      id: 'body',
      label: '美体',
      sections: [
        {
          id: 'body_upper',
          label: '头肩颈臂',
          items: [
            { key: 'bgProtect', label: '背景防畸变保护', min: 0, max: 100, step: 1, neutral: 65 },
            { key: 'smallHead', label: '小头', min: 0, max: 100, step: 1 },
            { key: 'longNeck', label: '天鹅颈', min: 0, max: 100, step: 1 },
            { key: 'slimShoulders', label: '窄肩', min: 0, max: 100, step: 1 },
            { key: 'slimArms', label: '瘦手臂', min: 0, max: 100, step: 1 },
          ],
        },
        {
          id: 'body_lower',
          label: '腰胯腿型',
          items: [
            { key: 'slimWaist', label: '瘦腰', min: 0, max: 100, step: 1 },
            { key: 'hipCurve', label: '胯部线条', min: -50, max: 100, step: 1 },
            { key: 'slimLegs', label: '瘦腿', min: 0, max: 100, step: 1 },
            { key: 'slimCalf', label: '瘦小腿', min: 0, max: 100, step: 1 },
            { key: 'longLegs', label: '拉长腿', min: 0, max: 100, step: 1 },
          ],
        },
      ],
    },
  ];

  // Attach flat items array on each group for backward compatibility
  const PARAM_META = {};
  for (const g of PARAM_GROUPS) {
    g.items = [];
    for (const sec of g.sections) {
      for (const it of sec.items) {
        g.items.push(it);
        PARAM_META[it.key] = it;
      }
    }
  }

  function warpCurve(v) {
    const t = Math.max(-1, Math.min(1, Number(v || 0) / 100));
    const a = Math.abs(t);
    return Math.sign(t) * (0.42 * a + 0.58 * Math.pow(a, 1.55));
  }

  function skinCurve(v) {
    const t = Math.max(0, Math.min(1, Number(v || 0) / 100));
    return 0.48 * t + 0.52 * Math.pow(t, 1.4);
  }

  function normParams(src) {
    const out = Object.assign({}, DEFAULT_PARAMS);
    if (!src || typeof src !== 'object') return out;
    for (const k of Object.keys(DEFAULT_PARAMS)) {
      if (src[k] == null || Number.isNaN(Number(src[k]))) continue;
      const m = PARAM_META[k];
      let v = Math.round(Number(src[k]) * 2) / 2;
      if (k === 'masterStrength') v = Math.max(0, Math.min(100, v));
      else if (m) v = Math.max(m.min, Math.min(m.max, v));
      out[k] = v;
    }
    return out;
  }

  function isParamsModified(p) {
    if (!p) return false;
    for (const k of Object.keys(DEFAULT_PARAMS)) {
      if (Object.prototype.hasOwnProperty.call(NEUTRAL_KEYS, k)) continue;
      if (Math.abs(Number(p[k] || 0)) > 0.001) return true;
    }
    return false;
  }

  function hasBodyOrFullEdits(p) {
    if (!p) return false;
    return (
      Number(p.smallHead || 0) > 0 ||
      Number(p.longNeck || 0) > 0 ||
      Number(p.slimWaist || 0) > 0 ||
      Number(p.slimShoulders || 0) > 0 ||
      Number(p.slimArms || 0) > 0 ||
      Math.abs(Number(p.hipCurve || 0)) > 0 ||
      Number(p.slimLegs || 0) > 0 ||
      Number(p.slimCalf || 0) > 0 ||
      Number(p.longLegs || 0) > 0 ||
      Number(p.bodySkinSmooth || 0) > 0 ||
      Number(p.neckLines || 0) > 0 ||
      (Number(p.skinBodySync == null ? 80 : p.skinBodySync) > 0 && (
        Number(p.skinWhiten || 0) > 0 ||
        Number(p.skinClear || 0) > 0 ||
        Number(p.skinRosy || 0) > 0 ||
        Math.abs(Number(p.skinTemp || 0)) > 0
      ))
    );
  }

  // Filter candidate blemishes according to live sensitivity slider (0..100)
  function filterActiveSpots(blemishes, blemishSens) {
    if (!blemishes || !blemishes.length) return [];
    const sens = blemishSens == null ? 50 : Math.max(0, Math.min(100, Number(blemishSens)));
    const cutoff = 30.0 - (sens / 100.0) * 16.0;
    const out = [];
    for (const sp of blemishes) {
      if (!sp.enabled) continue;
      if (sp.manual || sp.score >= cutoff) out.push(sp);
    }
    return out;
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
  const NOSE_AREA = [168, 197, 5, 4, 1, 2, 98, 97, 129, 48, 64, 327, 326, 358, 278, 294];
  const NOSE_RIDGE = [168, 6, 197, 195, 5, 4];
  const NOSE_SIDE_L = [193, 122, 196, 3, 51, 48];
  const NOSE_SIDE_R = [417, 351, 419, 248, 281, 278];
  const FOREHEAD_POLY = [103, 67, 109, 10, 338, 297, 332, 296, 336, 9, 107, 66];

  // ---------- 1. 离线 MediaPipe (Face + Pose + Multiclass Segmenter) ----------
  let detector = null;
  let sensitiveDetector = null;
  let sensitivePromise = null;
  let visionCached = null;
  let faceModelCached = '';
  let poseDetector = null;
  let segDetector = null;
  let detectorDelegate = '';
  let poseReady = false;
  let segReady = false;
  let initDone = false;
  let initPromise = null;

  async function initDetector(assetBaseUrl) {
    if (initDone && detector) return { ok: true, delegate: detectorDelegate, poseReady, segReady };
    if (initPromise) return initPromise;
    initPromise = (async () => {
      const base = String(assetBaseUrl || '').replace(/\/+$/, '');
      if (!base) throw new Error('本地识脸资源地址为空');
      const visionMod = await import(base + '/vision_bundle.mjs');
      const { FilesetResolver, FaceLandmarker, PoseLandmarker, ImageSegmenter } = visionMod;
      if (!FilesetResolver || !FaceLandmarker) throw new Error('识脸引擎模块不完整');
      const vision = await FilesetResolver.forVisionTasks(base + '/wasm');
      visionCached = vision;
      visionCached._FaceLandmarker = FaceLandmarker;

      const faceModel = base + '/face_landmarker.task';
      faceModelCached = faceModel;
      try {
        detector = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: faceModel, delegate: 'GPU' },
          runningMode: 'IMAGE',
          numFaces: 8,
          minFaceDetectionConfidence: 0.35,
          minFacePresenceConfidence: 0.35,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
        detectorDelegate = 'GPU';
      } catch (eGpu) {
        detector = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: faceModel, delegate: 'CPU' },
          runningMode: 'IMAGE',
          numFaces: 8,
          minFaceDetectionConfidence: 0.35,
          minFacePresenceConfidence: 0.35,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
        detectorDelegate = 'CPU';
      }

      if (PoseLandmarker) {
        const poseModel = base + '/pose_landmarker_lite.task';
        try {
          try {
            poseDetector = await PoseLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetPath: poseModel, delegate: 'GPU' },
              runningMode: 'IMAGE',
              numPoses: 4,
              minPoseDetectionConfidence: 0.45,
              minPosePresenceConfidence: 0.45,
            });
          } catch (ePg) {
            poseDetector = await PoseLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetPath: poseModel, delegate: 'CPU' },
              runningMode: 'IMAGE',
              numPoses: 4,
              minPoseDetectionConfidence: 0.45,
              minPosePresenceConfidence: 0.45,
            });
          }
          poseReady = true;
        } catch (ePose) {
          console.warn('[portrait] PoseLandmarker init skipped:', ePose && ePose.message || ePose);
          poseReady = false;
        }
      }

      if (ImageSegmenter) {
        const segModel = base + '/selfie_multiclass_256x256.tflite';
        try {
          try {
            segDetector = await ImageSegmenter.createFromOptions(vision, {
              baseOptions: { modelAssetPath: segModel, delegate: 'GPU' },
              runningMode: 'IMAGE',
              outputCategoryMask: true,
              outputConfidenceMasks: false,
            });
          } catch (eSg) {
            segDetector = await ImageSegmenter.createFromOptions(vision, {
              baseOptions: { modelAssetPath: segModel, delegate: 'CPU' },
              runningMode: 'IMAGE',
              outputCategoryMask: true,
              outputConfidenceMasks: false,
            });
          }
          segReady = true;
        } catch (eSeg) {
          console.warn('[portrait] ImageSegmenter init skipped:', eSeg && eSeg.message || eSeg);
          segReady = false;
        }
      }

      initDone = true;
      return { ok: true, delegate: detectorDelegate, poseReady, segReady };
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
    return initPromise;
  }

  function downscaleForDetect(imageEl, maxEdge) {
    const natW = imageEl.naturalWidth || imageEl.width;
    const natH = imageEl.naturalHeight || imageEl.height;
    if (Math.max(natW, natH) <= maxEdge) return imageEl;
    const s = maxEdge / Math.max(natW, natH);
    const c = document.createElement('canvas');
    c.width = Math.max(64, Math.round(natW * s));
    c.height = Math.max(64, Math.round(natH * s));
    c.getContext('2d').drawImage(imageEl, 0, 0, c.width, c.height);
    return c;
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

  async function ensureSensitiveDetector() {
    if (sensitiveDetector) return sensitiveDetector;
    if (sensitivePromise) return sensitivePromise;
    if (!visionCached || !visionCached._FaceLandmarker || !faceModelCached) return detector;
    const FaceLandmarker = visionCached._FaceLandmarker;
    sensitivePromise = (async () => {
      try {
        sensitiveDetector = await FaceLandmarker.createFromOptions(visionCached, {
          baseOptions: { modelAssetPath: faceModelCached, delegate: 'GPU' },
          runningMode: 'IMAGE',
          numFaces: 4,
          minFaceDetectionConfidence: 0.18,
          minFacePresenceConfidence: 0.18,
          outputFaceBlendshapes: false,
          outputFacialTransformationMatrixes: false,
        });
      } catch (eGpu) {
        try {
          sensitiveDetector = await FaceLandmarker.createFromOptions(visionCached, {
            baseOptions: { modelAssetPath: faceModelCached, delegate: 'CPU' },
            runningMode: 'IMAGE',
            numFaces: 4,
            minFaceDetectionConfidence: 0.18,
            minFacePresenceConfidence: 0.18,
            outputFaceBlendshapes: false,
            outputFacialTransformationMatrixes: false,
          });
        } catch (eCpu) {
          console.warn('[portrait] sensitiveDetector init skipped:', eCpu && eCpu.message || eCpu);
          sensitiveDetector = null;
        }
      }
      return sensitiveDetector || detector;
    })();
    return sensitivePromise;
  }

  function faceIoU(a, b) {
    if (!a || !b || !a.bbox || !b.bbox) return 0;
    const ab = a.bbox, bb = b.bbox;
    const ix0 = Math.max(ab.x, bb.x);
    const iy0 = Math.max(ab.y, bb.y);
    const ix1 = Math.min(ab.x + ab.w, bb.x + bb.w);
    const iy1 = Math.min(ab.y + ab.h, bb.y + bb.h);
    const iw = Math.max(0, ix1 - ix0);
    const ih = Math.max(0, iy1 - iy0);
    const inter = iw * ih;
    if (inter <= 0) return 0;
    const union = ab.w * ab.h + bb.w * bb.h - inter;
    return union > 0 ? inter / union : 0;
  }

  function dedupeFaces(list) {
    const out = [];
    const sorted = (list || []).slice().sort((a, b) => {
      const ra = a._refined ? 1 : 0, rb = b._refined ? 1 : 0;
      if (ra !== rb) return rb - ra;
      return (b._cropScale || 0) - (a._cropScale || 0);
    });
    for (const f of sorted) {
      if (!f || !f.bbox) continue;
      let dup = false;
      for (const ex of out) {
        const iou = faceIoU(f, ex);
        const cd = Math.hypot(f.center.x - ex.center.x, f.center.y - ex.center.y);
        const minFw = Math.min(f.faceWidth || 0.05, ex.faceWidth || 0.05);
        if (iou > 0.35 || cd < minFw * 0.38) { dup = true; break; }
      }
      if (!dup) out.push(f);
    }
    return out;
  }

  // MediaPipe 的检测结果对象持有 WASM/GPU 内存，用完必须 close，否则批量识别到一半内存爆掉
  function releaseDetectRes(r) {
    try { if (r && typeof r.close === 'function') r.close(); } catch (e) {}
  }
  function detectOnCrop(det, imageEl, normX, normY, normW, normH, rotDeg) {
    if (!det || !imageEl) return [];
    const natW = imageEl.naturalWidth || imageEl.width;
    const natH = imageEl.naturalHeight || imageEl.height;
    const x0 = Math.max(0, Math.min(1, normX));
    const y0 = Math.max(0, Math.min(1, normY));
    const x1 = Math.max(x0, Math.min(1, normX + normW));
    const y1 = Math.max(y0, Math.min(1, normY + normH));
    const sx = Math.floor(x0 * natW);
    const sy = Math.floor(y0 * natH);
    const sw = Math.max(16, Math.round((x1 - x0) * natW));
    const sh = Math.max(16, Math.round((y1 - y0) * natH));
    const maxEdge = Math.max(sw, sh);
    const targetEdge = Math.max(320, Math.min(1100, maxEdge));
    const scale = targetEdge / maxEdge;
    const cw = Math.max(64, Math.round(sw * scale));
    const ch = Math.max(64, Math.round(sh * scale));

    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    let res = null;
    try {
      const g = c.getContext('2d');
      const deg = Number(rotDeg) || 0;
      const rad = deg * Math.PI / 180;
      if (Math.abs(deg) > 0.01) {
        g.fillStyle = '#262729';
        g.fillRect(0, 0, cw, ch);
        g.save();
        g.translate(cw * 0.5, ch * 0.5);
        g.rotate(rad);
        g.drawImage(imageEl, sx, sy, sw, sh, -cw * 0.5, -ch * 0.5, cw, ch);
        g.restore();
      } else {
        g.drawImage(imageEl, sx, sy, sw, sh, 0, 0, cw, ch);
      }
      try { res = det.detect(c); } catch (e) { return []; }
      const rawList = (res && res.faceLandmarks) ? res.faceLandmarks : [];
      const cosR = Math.cos(rad);
      const sinR = Math.sin(rad);
      const out = [];
      for (const rawLm of rawList) {
        const mapped = rawLm.map((p) => {
          let lx = p.x;
          let ly = p.y;
          if (Math.abs(deg) > 0.01) {
            const px = (lx - 0.5) * cw;
            const py = (ly - 0.5) * ch;
            const ux = px * cosR + py * sinR;
            const uy = -px * sinR + py * cosR;
            lx = ux / cw + 0.5;
            ly = uy / ch + 0.5;
          }
          return {
            x: Math.max(0, Math.min(1, (sx + lx * sw) / natW)),
            y: Math.max(0, Math.min(1, (sy + ly * sh) / natH)),
            z: p.z || 0,
          };
        });
        const f = analyzeFace(mapped);
        if (f.bbox.w < 0.008 || f.bbox.h < 0.008) continue;
        if (f.center.x <= 0.002 || f.center.x >= 0.998 || f.center.y <= 0.002 || f.center.y >= 0.998) continue;
        f._cropScale = cw / sw;
        out.push(f);
      }
      return out;
    } finally {
      releaseDetectRes(res);
      c.width = 0; c.height = 0;
    }
  }

  function detectOnRotated(det, imageEl, deg) {
    if (!det || !imageEl) return [];
    const natW = imageEl.naturalWidth || imageEl.width;
    const natH = imageEl.naturalHeight || imageEl.height;
    const maxEdge = 1600;
    const s = Math.min(1, maxEdge / Math.max(natW, natH));
    const bw = Math.max(32, Math.round(natW * s));
    const bh = Math.max(32, Math.round(natH * s));
    const rad = (Number(deg) || 0) * Math.PI / 180;
    const cosR = Math.cos(rad), sinR = Math.sin(rad);
    const outW = Math.round(Math.abs(cosR) * bw + Math.abs(sinR) * bh);
    const outH = Math.round(Math.abs(sinR) * bw + Math.abs(cosR) * bh);
    const c = document.createElement('canvas');
    c.width = outW; c.height = outH;
    let res = null;
    try {
      const g = c.getContext('2d');
      g.fillStyle = '#262729';
      g.fillRect(0, 0, outW, outH);
      g.save();
      g.translate(outW * 0.5, outH * 0.5);
      g.rotate(rad);
      g.drawImage(imageEl, -bw * 0.5, -bh * 0.5, bw, bh);
      g.restore();
      try { res = det.detect(c); } catch (e) { return []; }
      const rawList = (res && res.faceLandmarks) ? res.faceLandmarks : [];
      const out = [];
      for (const rawLm of rawList) {
        const mapped = rawLm.map((p) => {
          const rx = (p.x - 0.5) * outW;
          const ry = (p.y - 0.5) * outH;
          // 逆向旋转回原图（缩放后）坐标
          const ox = rx * cosR + ry * sinR;
          const oy = -rx * sinR + ry * cosR;
          return {
            x: Math.max(0, Math.min(1, ox / bw + 0.5)),
            y: Math.max(0, Math.min(1, oy / bh + 0.5)),
            z: p.z || 0,
          };
        });
        const f = analyzeFace(mapped);
        if (f.bbox.w < 0.008 || f.bbox.h < 0.008) continue;
        out.push(f);
      }
      return out;
    } finally {
      releaseDetectRes(res);
      c.width = 0; c.height = 0;
    }
  }

  async function detectFaces(imageEl, poses) {
    if (!detector) throw new Error('识脸模型尚未初始化');
    const natW = imageEl.naturalWidth || imageEl.width;
    const natH = imageEl.naturalHeight || imageEl.height;

    // Stage 1: 全图检测（长边 1920：比原来 1600 更能抓到合影/远景里的小脸）
    const src = downscaleForDetect(imageEl, 1920);
    const stage1Scale = (src.width || natW) / Math.max(1, natW);
    const res1 = detector.detect(src);
    let faces = (res1 && res1.faceLandmarks)
      ? res1.faceLandmarks.map((lms) => { const f = analyzeFace(lms); f._cropScale = stage1Scale; return f; })
      : [];
    releaseDetectRes(res1);
    if (src !== imageEl) { src.width = 0; src.height = 0; }

    // Stage 2: Pose-guided head crops for small/distant/side-profile people missed in Stage 1
    if (Array.isArray(poses) && poses.length) {
      for (const pose of poses) {
        const pl = pose && pose.landmarks;
        if (!pl || pl.length < 13) continue;
        const headIdx = [0, 2, 5, 7, 8];
        let hx = 0, hy = 0, hcnt = 0;
        for (const hi of headIdx) {
          if (pl[hi] && pl[hi].v >= 0.25) { hx += pl[hi].x; hy += pl[hi].y; hcnt++; }
        }
        const sL = pl[11], sR = pl[12];
        const shoulderW = (sL && sR && sL.v >= 0.25 && sR.v >= 0.25)
          ? Math.hypot(sL.x - sR.x, sL.y - sR.y) : 0;
        if (hcnt > 0) { hx /= hcnt; hy /= hcnt; }
        else if (shoulderW > 0.02) {
          hx = (sL.x + sR.x) * 0.5;
          hy = Math.max(0.05, (sL.y + sR.y) * 0.5 - shoulderW * 0.55);
        } else continue;

        const earDist = (pl[7] && pl[8] && pl[7].v >= 0.2 && pl[8].v >= 0.2)
          ? Math.hypot(pl[7].x - pl[8].x, pl[7].y - pl[8].y) : 0;
        const boxSz = Math.max(shoulderW * 1.25, earDist * 3.4, 0.14);
        const aspect = natW / Math.max(1, natH);
        const bw = aspect >= 1 ? boxSz / aspect : boxSz;
        const bh = aspect >= 1 ? boxSz : boxSz * aspect;
        const headBox = { x: hx - bw * 0.5, y: hy - bh * 0.5, w: bw, h: bh };
        const covered = faces.some((f) => {
          const cd = Math.hypot(f.center.x - hx, f.center.y - hy);
          return cd < Math.max(bw, bh) * 0.45 || faceIoU(f, { bbox: headBox }) > 0.15;
        });
        if (covered) continue;

        let found = detectOnCrop(detector, imageEl, headBox.x, headBox.y, headBox.w, headBox.h, 0);
        if (!found.length) {
          const sDet = await ensureSensitiveDetector();
          if (sDet && sDet !== detector) {
            found = detectOnCrop(sDet, imageEl, headBox.x, headBox.y, headBox.w, headBox.h, 0);
          }
        }
        if (found.length) faces = faces.concat(found);
      }
    }

    // Stage 3: Multi-scale overlapping tile fallback when still 0 faces
    if (!faces.length) {
      const tiles = [
        [0, 0, 0.62, 0.65],
        [0.38, 0, 0.62, 0.65],
        [0.18, 0.12, 0.64, 0.72],
      ];
      for (const [tx, ty, tw, th] of tiles) {
        const found = detectOnCrop(detector, imageEl, tx, ty, tw, th, 0);
        if (found.length) faces = faces.concat(found);
      }
      if (!faces.length) {
        const sDet = await ensureSensitiveDetector();
        if (sDet) {
          faces = faces.concat(detectOnCrop(sDet, imageEl, 0, 0, 1, 1, 0));
          if (!faces.length) faces = faces.concat(detectOnCrop(sDet, imageEl, 0.18, 0.08, 0.64, 0.68, 0));
        }
      }
    }

    let merged = dedupeFaces(faces);

    // Stage 3b: 已检出但都是小脸（多为人像合影/远景）→ 2×2 重叠分块补扫，找回漏掉的小脸
    if (merged.length) {
      let minFw = 1;
      for (const f of merged) minFw = Math.min(minFw, f.faceWidth || 1);
      if (minFw < 0.10) {
        const tiles2 = [
          [0, 0, 0.56, 0.56],
          [0.44, 0, 0.56, 0.56],
          [0, 0.44, 0.56, 0.56],
          [0.44, 0.44, 0.56, 0.56],
        ];
        for (const [tx, ty, tw, th] of tiles2) {
          const found = detectOnCrop(detector, imageEl, tx, ty, tw, th, 0);
          if (found.length) merged = merged.concat(found);
        }
        merged = dedupeFaces(merged);
      }
    }

    // Stage 3c: 仍然 0 张 → 照片可能被横躺/倒着保存（EXIF 没校正），整图旋 ±90° 再试
    if (!merged.length) {
      for (const deg of [-90, 90]) {
        let found = detectOnRotated(detector, imageEl, deg);
        if (!found.length) {
          const sDet = await ensureSensitiveDetector();
          if (sDet && sDet !== detector) found = detectOnRotated(sDet, imageEl, deg);
        }
        if (found.length) { merged = dedupeFaces(found); break; }
      }
    }

    // Stage 4: High-res landmark refinement for small faces (faceWidth < 0.16)
    const refinedList = [];
    for (const f of merged) {
      if (f.faceWidth < 0.16) {
        const pad = 0.55;
        const bx = f.bbox.x - f.bbox.w * pad;
        const by = f.bbox.y - f.bbox.h * pad;
        const bw = f.bbox.w * (1 + pad * 2);
        const bh = f.bbox.h * (1 + pad * 2);
        const cands = detectOnCrop(detector, imageEl, bx, by, bw, bh, 0);
        let best = null, bestIou = 0.35;
        for (const c of cands) {
          const iou = faceIoU(f, c);
          if (iou > bestIou) { bestIou = iou; best = c; }
        }
        if (best) { best._refined = true; refinedList.push(best); continue; }
      }
      refinedList.push(f);
    }

    const finalList = dedupeFaces(refinedList);
    finalList.sort((a, b) => a.center.x - b.center.x);
    return finalList;
  }
  async function detectFaceInBox(imageEl, normBox) {
    if (!detector) throw new Error('识脸模型尚未初始化');
    if (!imageEl || !normBox) return { ok: false, error: '选区参数无效' };
    const x0 = Math.max(0, Math.min(1, Number(normBox.x) || 0));
    const y0 = Math.max(0, Math.min(1, Number(normBox.y) || 0));
    const w = Math.max(0, Math.min(1 - x0, Number(normBox.w) || 0));
    const h = Math.max(0, Math.min(1 - y0, Number(normBox.h) || 0));
    if (w < 0.015 || h < 0.015) return { ok: false, error: '选框过小，请拉大框选范围包含完整人脸' };

    const cx = x0 + w * 0.5;
    const cy = y0 + h * 0.5;
    const maxDist = 0.85 * Math.max(w, h);

    const pickClosest = (cands) => {
      let best = null, bestD = maxDist;
      for (const f of (cands || [])) {
        const d = Math.hypot(f.center.x - cx, f.center.y - cy);
        if (d < bestD) { bestD = d; best = f; }
      }
      return best;
    };

    const tryPass = (det, pad, rotDeg) => {
      const bx = x0 - w * pad;
      const by = y0 - h * pad;
      const bw = w * (1 + pad * 2);
      const bh = h * (1 + pad * 2);
      const cands = detectOnCrop(det, imageEl, bx, by, bw, bh, rotDeg || 0);
      return pickClosest(cands);
    };

    let hit = tryPass(detector, 0.45, 0) || tryPass(detector, 0.85, 0);
    if (!hit) {
      const sDet = await ensureSensitiveDetector();
      if (sDet) {
        hit = tryPass(sDet, 0.45, 0)
          || tryPass(sDet, 0.85, 0)
          || tryPass(sDet, 0.65, -20)
          || tryPass(sDet, 0.65, 20);
      }
    }
    if (!hit) {
      return { ok: false, error: '选区内未检出清晰人脸，可稍扩大选框包含完整头颈再试' };
    }
    hit._refined = true;
    return { ok: true, face: hit };
  }

  function detectPoses(imageEl) {
    if (!poseDetector) return [];
    let src = null, res = null;
    try {
      src = downscaleForDetect(imageEl, 1280);
      res = poseDetector.detect(src);
      const raw = (res && res.landmarks) ? res.landmarks : [];
      return raw.map((lms) => {
        const pts = lms.map((p) => ({ x: p.x, y: p.y, z: p.z || 0, v: p.visibility != null ? p.visibility : 1 }));
        const hasTorso = pts[11].v >= 0.4 && pts[12].v >= 0.4 && pts[23].v >= 0.35 && pts[24].v >= 0.35;
        const hasLegs = hasTorso && (pts[25].v >= 0.35 || pts[26].v >= 0.35) && (pts[27].v >= 0.3 || pts[28].v >= 0.3);
        return { landmarks: pts, hasTorso, hasLegs };
      });
    } catch (e) {
      console.warn('[portrait] detectPoses error:', e && e.message || e);
      return [];
    } finally {
      releaseDetectRes(res);
      try { if (src && src !== imageEl) { src.width = 0; src.height = 0; } } catch (e2) {}
    }
  }

  function segmentPortrait(imageEl) {
    if (!segDetector) return null;
    let res = null, src = null;
    try {
      src = downscaleForDetect(imageEl, 512);
      res = segDetector.segment(src);
      const cm = res && res.categoryMask;
      if (!cm) return null;
      const w = cm.width;
      const h = cm.height;
      const copied = new Uint8Array(cm.getAsUint8Array());
      try { if (typeof cm.close === 'function') cm.close(); } catch (eC) {}
      return { width: w, height: h, classes: copied };
    } catch (e) {
      console.warn('[portrait] segmentPortrait error:', e && e.message || e);
      return null;
    } finally {
      try { if (res && typeof res.close === 'function') res.close(); } catch (e) {}
      try { if (src && src !== imageEl) { src.width = 0; src.height = 0; } } catch (e2) {}
    }
  }

  // ---------- 2. 候选痘痘/斑点检测（灵敏度实时过滤） ----------
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function tracePoly(ctx, lm, indices, w, h) {
    if (!indices.length) return;
    ctx.beginPath();
    ctx.moveTo(lm[indices[0]].x * w, lm[indices[0]].y * h);
    for (let i = 1; i < indices.length; i++) {
      ctx.lineTo(lm[indices[i]].x * w, lm[indices[i]].y * h);
    }
    ctx.closePath();
  }

  function boxBlurFloat(src, w, h, radius) {
    const tmp = new Float32Array(w * h);
    const dst = new Float32Array(w * h);
    const r = Math.max(1, radius | 0);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0, cnt = 0;
      for (let x = 0; x <= Math.min(w - 1, r); x++) { sum += src[row + x]; cnt++; }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum / cnt;
        const addX = x + r + 1;
        if (addX < w) { sum += src[row + addX]; cnt++; }
        const remX = x - r;
        if (remX >= 0) { sum -= src[row + remX]; cnt--; }
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let y = 0; y <= Math.min(h - 1, r); y++) { sum += tmp[y * w + x]; cnt++; }
      for (let y = 0; y < h; y++) {
        dst[y * w + x] = sum / cnt;
        const addY = y + r + 1;
        if (addY < h) { sum += tmp[addY * w + x]; cnt++; }
        const remY = y - r;
        if (remY >= 0) { sum -= tmp[remY * w + x]; cnt--; }
      }
    }
    return dst;
  }

  function detectBlemishes(imageEl, faces, seg) {
    if (!faces || !faces.length) return [];
    const natW = imageEl.naturalWidth || imageEl.width;
    const natH = imageEl.naturalHeight || imageEl.height;
    const allSpots = [];
    let seq = 1;

    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi];
      const lm = f.landmarks;
      const pad = 0.04;
      const x0 = Math.max(0, Math.floor((f.bbox.x - f.bbox.w * pad) * natW));
      const y0 = Math.max(0, Math.floor((f.bbox.y - f.bbox.h * pad) * natH));
      const x1 = Math.min(natW, Math.ceil((f.bbox.x + f.bbox.w * (1 + pad)) * natW));
      const y1 = Math.min(natH, Math.ceil((f.bbox.y + f.bbox.h * (1 + pad)) * natH));
      const cropW = Math.max(16, x1 - x0);
      const cropH = Math.max(16, y1 - y0);
      const s = Math.min(1, 360 / Math.max(cropW, cropH));
      const cw = Math.max(32, Math.round(cropW * s));
      const ch = Math.max(32, Math.round(cropH * s));

      const imgC = makeCanvas(cw, ch);
      const ig = imgC.getContext('2d');
      ig.drawImage(imageEl, x0, y0, cropW, cropH, 0, 0, cw, ch);
      const rgba = ig.getImageData(0, 0, cw, ch).data;

      const mC = makeCanvas(cw, ch);
      const mg = mC.getContext('2d');
      const mapPt = (p) => ({
        x: ((p.x * natW) - x0) / cropW * cw,
        y: ((p.y * natH) - y0) / cropH * ch,
      });
      const poly = (indices) => {
        mg.beginPath();
        const p0 = mapPt(lm[indices[0]]);
        mg.moveTo(p0.x, p0.y);
        for (let i = 1; i < indices.length; i++) {
          const p = mapPt(lm[indices[i]]);
          mg.lineTo(p.x, p.y);
        }
        mg.closePath();
      };
      mg.fillStyle = '#fff';
      poly(FACE_OVAL);
      mg.fill();
      mg.globalCompositeOperation = 'destination-out';
      mg.lineJoin = 'round';
      mg.lineCap = 'round';
      const excPad = Math.max(5, Math.round(cw * 0.065));
      mg.strokeStyle = '#fff';
      for (const exc of [LEFT_EYE, RIGHT_EYE, LEFT_BROW, RIGHT_BROW, OUTER_LIPS]) {
        poly(exc);
        mg.fill();
        mg.lineWidth = excPad;
        mg.stroke();
      }
      mg.lineWidth = Math.max(7, Math.round(cw * 0.075));
      poly(NOSE_AREA);
      mg.fill();
      mg.stroke();

      const maskAlpha = mg.getImageData(0, 0, cw, ch).data;
      const valid = new Uint8Array(cw * ch);
      let facePxCount = 0;
      for (let y = 3; y < ch - 3; y++) {
        for (let x = 3; x < cw - 3; x++) {
          const i = y * cw + x;
          if (maskAlpha[i * 4 + 3] < 200) continue;
          if (seg) {
            const nx = (x0 + (x / cw) * cropW) / natW;
            const ny = (y0 + (y / ch) * cropH) / natH;
            const sx = Math.max(0, Math.min(seg.width - 1, Math.floor(nx * seg.width)));
            const sy = Math.max(0, Math.min(seg.height - 1, Math.floor(ny * seg.height)));
            const cls = seg.classes[sy * seg.width + sx];
            if (cls === 0 || cls === 1 || cls === 4) continue;
          }
          if (maskAlpha[((y - 3) * cw + x) * 4 + 3] < 200 ||
              maskAlpha[((y + 3) * cw + x) * 4 + 3] < 200 ||
              maskAlpha[(y * cw + (x - 3)) * 4 + 3] < 200 ||
              maskAlpha[(y * cw + (x + 3)) * 4 + 3] < 200) continue;
          valid[i] = 1;
          facePxCount++;
        }
      }
      if (facePxCount < 200) continue;

      const luma = new Float32Array(cw * ch);
      const redEx = new Float32Array(cw * ch);
      for (let i = 0; i < cw * ch; i++) {
        const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
        luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
        redEx[i] = r - 0.5 * (g + b);
      }
      const blurR = Math.max(4, Math.round(cw * 0.045));
      const lBg = boxBlurFloat(luma, cw, ch, blurR);
      const rBg = boxBlurFloat(redEx, cw, ch, blurR);

      const scoreMap = new Float32Array(cw * ch);
      const hit = new Uint8Array(cw * ch);
      const THRESH = 14.0; // collect candidates; filtered live by blemishSens
      for (let i = 0; i < cw * ch; i++) {
        if (!valid[i]) continue;
        const dL = Math.max(0, lBg[i] - luma[i]);
        const dR = Math.max(0, redEx[i] - rBg[i]);
        const sc = dL * 1.15 + dR * 1.45;
        if (sc > THRESH) {
          hit[i] = 1;
          scoreMap[i] = sc;
        }
      }

      const vis = new Uint8Array(cw * ch);
      const minArea = Math.max(4, Math.round(facePxCount * 0.00005));
      const maxArea = Math.max(30, Math.round(facePxCount * 0.0055));
      const faceSpots = [];
      const stack = [];

      for (let y = 3; y < ch - 3; y++) {
        for (let x = 3; x < cw - 3; x++) {
          const start = y * cw + x;
          if (!hit[start] || vis[start]) continue;
          stack.length = 0;
          stack.push(start);
          vis[start] = 1;
          let area = 0, sumX = 0, sumY = 0, minX = x, maxX = x, minY = y, maxY = y, peak = 0;
          while (stack.length) {
            const cur = stack.pop();
            const cy = (cur / cw) | 0;
            const cx = cur - cy * cw;
            area++;
            sumX += cx;
            sumY += cy;
            if (cx < minX) minX = cx;
            if (cx > maxX) maxX = cx;
            if (cy < minY) minY = cy;
            if (cy > maxY) maxY = cy;
            if (scoreMap[cur] > peak) peak = scoreMap[cur];
            const nbs = [cur - 1, cur + 1, cur - cw, cur + cw];
            for (let k = 0; k < 4; k++) {
              const ni = nbs[k];
              if (ni >= 0 && ni < cw * ch && hit[ni] && !vis[ni]) {
                vis[ni] = 1;
                stack.push(ni);
              }
            }
          }
          if (area < minArea || area > maxArea) continue;
          const bw = maxX - minX + 1;
          const bh = maxY - minY + 1;
          if (Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)) > 3.2) continue;
          const mx = sumX / area;
          const my = sumY / area;
          const nx = (x0 + (mx / cw) * cropW) / natW;
          const ny = (y0 + (my / ch) * cropH) / natH;
          const radPx = Math.max(Math.sqrt(area / Math.PI) * 1.45, Math.max(bw, bh) * 0.65);
          const normR = Math.max(0.0035, Math.min(0.028, (radPx / cw) * (cropW / natW)));
          faceSpots.push({
            id: 'auto_' + (seq++),
            x: nx,
            y: ny,
            r: normR,
            score: Math.round(peak * 10) / 10,
            enabled: true,
            manual: false,
            faceIdx: fi,
          });
        }
      }

      faceSpots.sort((a, b) => b.score - a.score);
      const merged = [];
      for (const sp of faceSpots) {
        if (merged.length >= 36) break;
        const dup = merged.some((m) => Math.hypot((m.x - sp.x) * (natW / natH), m.y - sp.y) < Math.max(m.r, sp.r) * 1.15);
        if (!dup) merged.push(sp);
      }
      for (const sp of merged) allSpots.push(sp);
    }

    allSpots.sort((a, b) => b.score - a.score);
    return allSpots.slice(0, 48);
  }

  // ---------- 3. 三组语义蒙版（含 3D 高光/修容 + 抬头纹 + 颈纹 + 护发丝） ----------
  function segClassCanvas(seg, matchFn, outW, outH, featherPx) {
    const sw = seg.width, sh = seg.height;
    const raw = makeCanvas(sw, sh);
    const rg = raw.getContext('2d');
    const id = rg.createImageData(sw, sh);
    const d = id.data;
    const cls = seg.classes;
    for (let i = 0; i < sw * sh; i++) {
      const on = matchFn(cls[i]);
      d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255;
      d[i * 4 + 3] = on ? 255 : 0;
    }
    rg.putImageData(id, 0, 0);

    const out = makeCanvas(outW, outH);
    const og = out.getContext('2d');
    og.save();
    if (featherPx > 0) og.filter = 'blur(' + featherPx + 'px)';
    og.imageSmoothingEnabled = true;
    og.imageSmoothingQuality = 'high';
    og.drawImage(raw, 0, 0, outW, outH);
    og.restore();
    return out;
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

  function strokeChain(ctx, lm, indices, w, h, width, blur) {
    ctx.save();
    ctx.filter = 'blur(' + Math.max(1, Math.round(blur)) + 'px)';
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, width);
    ctx.beginPath();
    for (let i = 0; i < indices.length; i++) {
      const p = lm[indices[i]];
      if (i === 0) ctx.moveTo(p.x * w, p.y * h);
      else ctx.lineTo(p.x * w, p.y * h);
    }
    ctx.stroke();
    ctx.restore();
  }

  function buildPhotoMasks(imgW, imgH, faces, seg) {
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
    const cHi = makeCanvas(w, h);
    const cCo = makeCanvas(w, h);
    const cForehead = makeCanvas(w, h);
    const cNeck = makeCanvas(w, h);

    const gSkin = cSkin.getContext('2d', { willReadFrequently: true });
    const gUnder = cUnder.getContext('2d', { willReadFrequently: true });
    const gNaso = cNaso.getContext('2d', { willReadFrequently: true });
    const gEnv = cEnv.getContext('2d', { willReadFrequently: true });
    const gEyes = cEyes.getContext('2d', { willReadFrequently: true });
    const gTeeth = cTeeth.getContext('2d', { willReadFrequently: true });
    const gHi = cHi.getContext('2d', { willReadFrequently: true });
    const gCo = cCo.getContext('2d', { willReadFrequently: true });
    const gForehead = cForehead.getContext('2d', { willReadFrequently: true });
    const gNeck = cNeck.getContext('2d', { willReadFrequently: true });

    for (const f of (faces || [])) {
      const lm = f.landmarks;
      const fwPx = Math.max(12, f.faceWidth * w);
      const fhPx = Math.max(12, f.faceHeight * h);
      const skinBlur = Math.max(2, Math.round(fwPx * 0.04));

      // Skin mask (face oval minus eyes/brows/lips)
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

      // Under-eye dark circles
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
      strokeChain(gNaso, lm, LEFT_NASOLABIAL, w, h, fwPx * 0.055, fwPx * 0.032);
      strokeChain(gNaso, lm, RIGHT_NASOLABIAL, w, h, fwPx * 0.055, fwPx * 0.032);

      // Eyes mask
      gEyes.save();
      gEyes.filter = 'blur(' + Math.max(1, Math.round(fwPx * 0.014)) + 'px)';
      gEyes.fillStyle = '#ffffff';
      tracePoly(gEyes, lm, LEFT_EYE, w, h);
      gEyes.fill();
      tracePoly(gEyes, lm, RIGHT_EYE, w, h);
      gEyes.fill();
      gEyes.restore();

      // Teeth mask (only when mouth open)
      const mouthGap = dist2(lm[13], lm[14]) * h;
      if (mouthGap > fhPx * 0.014) {
        gTeeth.save();
        gTeeth.filter = 'blur(' + Math.max(1, Math.round(fwPx * 0.012)) + 'px)';
        gTeeth.fillStyle = '#ffffff';
        tracePoly(gTeeth, lm, INNER_LIPS, w, h);
        gTeeth.fill();
        gTeeth.restore();
      }

      // 3D Highlight (nose bridge + forehead center + cheek apexes + chin tip)
      strokeChain(gHi, lm, NOSE_RIDGE, w, h, fwPx * 0.055, fwPx * 0.035);
      gHi.save();
      gHi.filter = 'blur(' + Math.max(3, Math.round(fwPx * 0.07)) + 'px)';
      gHi.fillStyle = '#ffffff';
      // Forehead center glow
      gHi.beginPath();
      gHi.ellipse((lm[151].x + lm[9].x) * 0.5 * w, (lm[151].y + lm[9].y) * 0.5 * h, fwPx * 0.16, fhPx * 0.09, f.roll, 0, Math.PI * 2);
      gHi.fill();
      // Cheekbone apexes
      gHi.beginPath();
      gHi.ellipse(lm[117].x * w, lm[117].y * h, fwPx * 0.10, fhPx * 0.05, f.roll, 0, Math.PI * 2);
      gHi.fill();
      gHi.beginPath();
      gHi.ellipse(lm[346].x * w, lm[346].y * h, fwPx * 0.10, fhPx * 0.05, f.roll, 0, Math.PI * 2);
      gHi.fill();
      // Chin tip
      gHi.beginPath();
      gHi.ellipse(lm[199].x * w, lm[199].y * h, fwPx * 0.08, fhPx * 0.045, f.roll, 0, Math.PI * 2);
      gHi.fill();
      gHi.restore();

      // 3D Contour (nose bridge sides + jawline contour)
      strokeChain(gCo, lm, NOSE_SIDE_L, w, h, fwPx * 0.048, fwPx * 0.032);
      strokeChain(gCo, lm, NOSE_SIDE_R, w, h, fwPx * 0.048, fwPx * 0.032);
      strokeChain(gCo, lm, [58, 172, 136, 150], w, h, fwPx * 0.085, fwPx * 0.055);
      strokeChain(gCo, lm, [288, 397, 365, 379], w, h, fwPx * 0.085, fwPx * 0.055);

      // Forehead lines zone
      gForehead.save();
      gForehead.filter = 'blur(' + Math.max(2, Math.round(fwPx * 0.04)) + 'px)';
      gForehead.fillStyle = '#ffffff';
      tracePoly(gForehead, lm, FOREHEAD_POLY, w, h);
      gForehead.fill();
      gForehead.restore();

      // Neck zone (below chin down 0.85 * faceHeight)
      gNeck.save();
      gNeck.filter = 'blur(' + Math.max(3, Math.round(fwPx * 0.06)) + 'px)';
      gNeck.fillStyle = '#ffffff';
      const neckCx = (lm[152].x * w) + downX * fhPx * 0.34;
      const neckCy = (lm[152].y * h) + downY * fhPx * 0.34;
      gNeck.beginPath();
      gNeck.ellipse(neckCx, neckCy, fwPx * 0.36, fhPx * 0.36, f.roll, 0, Math.PI * 2);
      gNeck.fill();
      gNeck.restore();
    }

    drawMaskEnvelope(gEnv, faces || [], null, w, h, 1.24, 0.09);

    let cBodySkin = null;
    let cPerson = null;
    if (seg) {
      const cHair = segClassCanvas(seg, (c) => c === 1, w, h, Math.max(1, Math.round(w * 0.004)));
      gSkin.save();
      gSkin.globalCompositeOperation = 'destination-out';
      gSkin.drawImage(cHair, 0, 0);
      gSkin.restore();

      // Protect hair bangs from forehead-line softening too
      gForehead.save();
      gForehead.globalCompositeOperation = 'destination-out';
      gForehead.drawImage(cHair, 0, 0);
      gForehead.restore();

      cBodySkin = segClassCanvas(seg, (c) => c === 2, w, h, Math.max(2, Math.round(w * 0.006)));
      cPerson = segClassCanvas(seg, (c) => c >= 1, w, h, Math.max(3, Math.round(w * 0.012)));

      // Intersect neck zone strictly with bodySkin (class 2) so necklaces/collars stay crisp
      gNeck.save();
      gNeck.globalCompositeOperation = 'destination-in';
      gNeck.drawImage(cBodySkin, 0, 0);
      gNeck.restore();
    }

    gUnder.save();
    gUnder.globalCompositeOperation = 'destination-out';
    gUnder.drawImage(cEyes, 0, 0);
    gUnder.restore();

    const m1 = makeCanvas(w, h);
    const m2 = makeCanvas(w, h);
    const m3 = makeCanvas(w, h);
    const dSkin = gSkin.getImageData(0, 0, w, h).data;
    const dUnder = gUnder.getImageData(0, 0, w, h).data;
    const dNaso = gNaso.getImageData(0, 0, w, h).data;
    const dEnv = gEnv.getImageData(0, 0, w, h).data;
    const dEyes = gEyes.getImageData(0, 0, w, h).data;
    const dTeeth = gTeeth.getImageData(0, 0, w, h).data;
    const dBody = cBodySkin ? cBodySkin.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data : null;
    const dPerson = cPerson ? cPerson.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data : null;
    const dHi = gHi.getImageData(0, 0, w, h).data;
    const dCo = gCo.getImageData(0, 0, w, h).data;
    const dFh = gForehead.getImageData(0, 0, w, h).data;
    const dNk = gNeck.getImageData(0, 0, w, h).data;

    const ctx1 = m1.getContext('2d');
    const out1 = ctx1.createImageData(w, h);
    const ctx2 = m2.getContext('2d');
    const out2 = ctx2.createImageData(w, h);
    const ctx3 = m3.getContext('2d');
    const out3 = ctx3.createImageData(w, h);
    const p1 = out1.data, p2 = out2.data, p3 = out3.data;
    const len = w * h * 4;
    for (let i = 0; i < len; i += 4) {
      p1[i] = dSkin[i + 3];
      p1[i + 1] = dUnder[i + 3];
      p1[i + 2] = dNaso[i + 3];
      p1[i + 3] = dEnv[i + 3];
      p2[i] = dEyes[i + 3];
      p2[i + 1] = dTeeth[i + 3];
      p2[i + 2] = dBody ? dBody[i + 3] : 0;
      p2[i + 3] = dPerson ? dPerson[i + 3] : dEnv[i + 3];
      p3[i] = dHi[i + 3];
      p3[i + 1] = dCo[i + 3];
      p3[i + 2] = dFh[i + 3];
      p3[i + 3] = dNk[i + 3];
    }
    ctx1.putImageData(out1, 0, 0);
    ctx2.putImageData(out2, 0, 0);
    ctx3.putImageData(out3, 0, 0);
    // Explicitly release transient mask canvases immediately (avoid ~60MB GC lag)
    for (const tc of [cSkin, cUnder, cNaso, cEnv, cEyes, cTeeth, cHi, cCo, cForehead, cNeck, cBodySkin, cPerson]) {
      if (tc) { tc.width = 0; tc.height = 0; }
    }
    return { mask1: m1, mask2: m2, mask3: m3, width: w, height: h };
  }

  function buildRestoreMaskCanvas(imgW, imgH, restoreDabs) {
    if (!restoreDabs || !restoreDabs.length) return null;
    const cap = 1024;
    const s = Math.min(1, cap / Math.max(1, Math.max(imgW, imgH)));
    const w = Math.max(16, Math.round(imgW * s));
    const h = Math.max(16, Math.round(imgH * s));
    const c = makeCanvas(w, h);
    const g = c.getContext('2d');
    g.clearRect(0, 0, w, h);
    for (const dab of restoreDabs) {
      if (!dab) continue;
      const cx = dab.x * w;
      const cy = dab.y * h;
      const rr = Math.max(4, (dab.r || 0.05) * h);
      const amt = Math.max(0.05, Math.min(1, dab.strength == null ? 0.85 : Number(dab.strength)));
      const grd = g.createRadialGradient(cx, cy, rr * 0.18, cx, cy, rr);
      grd.addColorStop(0, `rgba(255,255,255,${amt.toFixed(3)})`);
      grd.addColorStop(0.55, `rgba(255,255,255,${(amt * 0.55).toFixed(3)})`);
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(cx, cy, rr, 0, Math.PI * 2);
      g.fill();
    }
    return c;
  }

  function renderMaskEnvelopeToCanvas(tw, th, faces, editedFaceIndices, seg, bodyActive, legStretch, poses, manualWarps, restoreDabs) {
    const tmp = makeCanvas(tw, th);
    const tg = tmp.getContext('2d');
    const filter = (!bodyActive && editedFaceIndices && editedFaceIndices.size) ? editedFaceIndices : null;

    if (faces && faces.length) {
      drawMaskEnvelope(tg, faces, filter, tw, th, bodyActive ? 1.48 : 1.32, bodyActive ? 0.14 : 0.11);
    }
    if (bodyActive) {
      if (seg) {
        const cFg = segClassCanvas(seg, (c) => c >= 1, tw, th, Math.max(8, Math.round(tw * 0.032)));
        tg.drawImage(cFg, 0, 0);
        tg.globalAlpha = 0.85;
        tg.drawImage(cFg, 0, 0);
        tg.globalAlpha = 1.0;
        cFg.width = 0; cFg.height = 0;
      }
      if (poses && poses.length) {
        tg.save();
        tg.filter = 'blur(' + Math.max(10, Math.round(tw * 0.030)) + 'px)';
        tg.strokeStyle = '#ffffff';
        tg.fillStyle = '#ffffff';
        tg.lineCap = 'round';
        tg.lineJoin = 'round';
        for (const pose of poses) {
          const pl = pose.landmarks;
          const sL = pl[11], sR = pl[12], hL = pl[23], hR = pl[24];
          if (sL.v >= 0.3 && sR.v >= 0.3) {
            const sW = Math.max(20, Math.hypot((sL.x - sR.x) * tw, (sL.y - sR.y) * th));
            if (hL.v >= 0.3 && hR.v >= 0.3) {
              tg.beginPath();
              tg.moveTo(sL.x * tw, sL.y * th);
              tg.lineTo(sR.x * tw, sR.y * th);
              tg.lineTo(hR.x * tw, hR.y * th);
              tg.lineTo(hL.x * tw, hL.y * th);
              tg.closePath();
              tg.lineWidth = sW * 0.85;
              tg.stroke();
              tg.fill();
            }
            const pairs = [[11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]];
            tg.lineWidth = sW * 0.65;
            for (const [a, b] of pairs) {
              if (pl[a].v >= 0.3 && pl[b].v >= 0.3) {
                tg.beginPath();
                tg.moveTo(pl[a].x * tw, pl[a].y * th);
                tg.lineTo(pl[b].x * tw, pl[b].y * th);
                tg.stroke();
              }
            }
            const headTop = pl[0];
            if (headTop && headTop.v >= 0.25) {
              tg.beginPath();
              tg.arc(headTop.x * tw, headTop.y * th, sW * 0.65, 0, Math.PI * 2);
              tg.fill();
            }
          }
        }
        tg.restore();
      } else if (!seg) {
        tg.fillStyle = '#ffffff';
        tg.fillRect(0, 0, tw, th);
      }
      if (legStretch && legStretch.active) {
        const y0 = Math.max(0, Math.round((legStretch.yTop - 0.04) * th));
        const y1 = Math.min(th, Math.round((legStretch.yTop + 0.06) * th));
        const grad = tg.createLinearGradient(0, y0, 0, y1);
        grad.addColorStop(0, 'rgba(255,255,255,0)');
        grad.addColorStop(1, 'rgba(255,255,255,1)');
        tg.fillStyle = grad;
        tg.fillRect(0, y0, tw, y1 - y0);
        tg.fillStyle = '#ffffff';
        tg.fillRect(0, y1, tw, th - y1);
      }
    }
    if (manualWarps && manualWarps.length) {
      for (const mw of manualWarps) {
        const cx = mw.x * tw;
        const cy = mw.y * th;
        const rr = Math.max(6, (mw.r || 0.06) * th * 1.35);
        const grd = tg.createRadialGradient(cx, cy, rr * 0.25, cx, cy, rr);
        grd.addColorStop(0, 'rgba(255,255,255,1)');
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        tg.fillStyle = grd;
        tg.beginPath();
        tg.arc(cx, cy, rr, 0, Math.PI * 2);
        tg.fill();
      }
    }
    if (restoreDabs && restoreDabs.length) {
      const restC = buildRestoreMaskCanvas(tw, th, restoreDabs);
      if (restC) {
        tg.save();
        tg.globalCompositeOperation = 'destination-out';
        tg.drawImage(restC, 0, 0, tw, th);
        tg.restore();
        restC.width = 0; restC.height = 0;
      }
    }
    return tmp;
  }

  function exportFullResMaskDataUrl(docW, docH, faces, editedFaceIndices, seg, bodyActive, legStretch, poses, manualWarps, restoreDabs) {
    const outCap = 16384;
    const outScale = Math.min(1, outCap / Math.max(docW, docH));
    const mw = Math.max(64, Math.round(docW * outScale));
    const mh = Math.max(64, Math.round(docH * outScale));
    const tmpCap = 1024;
    const tmpScale = Math.min(1, tmpCap / Math.max(mw, mh));
    const tw = Math.max(64, Math.round(mw * tmpScale));
    const th = Math.max(64, Math.round(mh * tmpScale));
    const tmp = renderMaskEnvelopeToCanvas(tw, th, faces, editedFaceIndices, seg, bodyActive, legStretch, poses, manualWarps, restoreDabs);
    if (tw === mw && th === mh) {
      const url = tmp.toDataURL('image/png');
      tmp.width = 0; tmp.height = 0;
      return url;
    }
    const c = makeCanvas(mw, mh);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(tmp, 0, 0, mw, mh);
    tmp.width = 0; tmp.height = 0;
    const url = c.toDataURL('image/png');
    c.width = 0; c.height = 0;
    return url;
  }

  // Ruby-red quick-mask preview overlay (shows exact region that will be placed back into PS)
  function buildMaskPreviewDataUrl(imgW, imgH, faces, editedFaceIndices, seg, bodyActive, legStretch, poses, manualWarps, restoreDabs) {
    const cap = 768;
    const s = Math.min(1, cap / Math.max(imgW, imgH));
    const tw = Math.max(64, Math.round(imgW * s));
    const th = Math.max(64, Math.round(imgH * s));
    const env = renderMaskEnvelopeToCanvas(tw, th, faces, editedFaceIndices, seg, bodyActive, legStretch, poses, manualWarps, restoreDabs);
    const out = makeCanvas(tw, th);
    const og = out.getContext('2d');
    // Subtle red tint over UNMASKED area (classic Photoshop Quick Mask)
    og.fillStyle = 'rgba(220, 48, 68, 0.42)';
    og.fillRect(0, 0, tw, th);
    og.globalCompositeOperation = 'destination-out';
    og.drawImage(env, 0, 0);
    env.width = 0; env.height = 0;
    const url = out.toDataURL('image/png');
    out.width = 0; out.height = 0;
    return url;
  }

  // ---------- 4. 精细液化变形图元编译 ----------
  const MAX_WARPS = 200;
  const MAX_SPOTS = 48;

  function buildWarpPrimitives(faces, paramsForFace, imgW, imgH, poses, bodyParams, manualWarps) {
    const aspect = imgW / Math.max(1, imgH);
    const toA = (p) => ({ x: p.x * aspect, y: p.y });
    const warps = [];
    const validManual = Array.isArray(manualWarps) ? manualWarps.slice(-128) : [];
    const autoCap = Math.max(0, MAX_WARPS - validManual.length);
    // 美体参数统一来自「全局参数」：选着某张人脸时美体滑杆也写全局，以下在脸部循环前先取出来
    const bp = normParams(bodyParams || {});
    const bodyMaster = Math.max(0, Math.min(1, (bp.masterStrength != null ? bp.masterStrength : 100) / 100));

    function push(mode, pt, radius, vx, vy, isManual) {
      const cap = isManual ? MAX_WARPS : autoCap;
      if (warps.length >= cap) return;
      if (Math.abs(vx) < 1e-5 && Math.abs(vy) < 1e-5) return;
      const ap = toA(pt);
      warps.push({ mode, cx: ap.x, cy: ap.y, r: Math.max(0.004, radius), vx, vy, manual: isManual ? 1 : 0 });
    }

    for (let fi = 0; fi < (faces || []).length; fi++) {
      const f = faces[fi];
      const p = normParams(paramsForFace(fi));
      const master = Math.max(0, Math.min(1, (p.masterStrength != null ? p.masterStrength : 100) / 100));
      if (master <= 0.0001) continue;
      const lm = f.landmarks;
      const fw = Math.hypot((lm[454].x - lm[234].x) * aspect, lm[454].y - lm[234].y);
      const fh = Math.hypot((lm[152].x - lm[10].x) * aspect, lm[152].y - lm[10].y);
      const cA = toA(f.center);
      const ux = Math.cos(f.roll), uy = Math.sin(f.roll);
      const vxDown = -Math.sin(f.roll), vyDown = Math.cos(f.roll);

      const towardCenter = (pt, strength) => {
        const a = toA(pt);
        const dx = cA.x - a.x, dy = cA.y - a.y;
        const d = Math.hypot(dx, dy) || 1;
        return { x: (dx / d) * strength, y: (dy / d) * strength };
      };

      if (p.slimFace > 0) {
        const k = warpCurve(p.slimFace) * master * fw * 0.028;
        const r = fw * 0.34;
        for (const [idx, wgt] of [[58, 0.9], [288, 0.9], [172, 1.0], [397, 1.0], [136, 0.65], [365, 0.65]]) {
          const v = towardCenter(lm[idx], k * wgt);
          push(0, lm[idx], r, v.x, v.y);
        }
      }
      if (p.narrowFace > 0) {
        const k = warpCurve(p.narrowFace) * master * fw * 0.024;
        const r = fw * 0.38;
        push(0, lm[234], r, ux * k, uy * k);
        push(0, lm[454], r, -ux * k, -uy * k);
      }
      if (p.jawline > 0) {
        const k = warpCurve(p.jawline) * master * fw * 0.026;
        const r = fw * 0.28;
        const vL = towardCenter(lm[150], k);
        const vR = towardCenter(lm[379], k);
        push(0, lm[150], r, vL.x * 0.8 + ux * k * 0.2, vL.y * 0.8 - vyDown * k * 0.25);
        push(0, lm[379], r, vR.x * 0.8 - ux * k * 0.2, vR.y * 0.8 - vyDown * k * 0.25);
      }
      if (p.cheekbone > 0) {
        const k = warpCurve(p.cheekbone) * master * fw * 0.023;
        const r = fw * 0.27;
        const vL = towardCenter(lm[93], k);
        const vR = towardCenter(lm[323], k);
        push(0, lm[93], r, vL.x, vL.y);
        push(0, lm[323], r, vR.x, vR.y);
      }
      // 丰太阳穴 (>0 outward, <0 inward)
      if (Math.abs(p.templeFull) > 0) {
        const k = warpCurve(p.templeFull) * master * fw * 0.021;
        const r = fw * 0.23;
        push(0, lm[127], r, -ux * k, -uy * k);
        push(0, lm[356], r, ux * k, uy * k);
      }
      // 脸型对称 (pulls the wider cheek/jaw side toward midline)
      if (p.faceSymmetry > 0) {
        const midPt = toA(lm[168]);
        const pairs = [[58, 288], [172, 397], [136, 365]];
        const symAmt = warpCurve(p.faceSymmetry) * master;
        for (const [li, ri] of pairs) {
          const lp = toA(lm[li]), rp = toA(lm[ri]);
          const dL = Math.abs((lp.x - midPt.x) * ux + (lp.y - midPt.y) * uy);
          const dR = Math.abs((rp.x - midPt.x) * ux + (rp.y - midPt.y) * uy);
          const diff = dL - dR;
          if (Math.abs(diff) > fw * 0.006) {
            const pull = Math.min(fw * 0.028, Math.abs(diff) * 0.52 * symAmt);
            if (diff > 0) push(0, lm[li], fw * 0.26, ux * pull, uy * pull);
            else push(0, lm[ri], fw * 0.26, -ux * pull, -uy * pull);
          }
        }
      }
      // 颅顶增高
      if (p.crownHeight > 0) {
        const k = warpCurve(p.crownHeight) * master * fh * 0.048;
        const topPt = { x: lm[10].x - vxDown * (fh * 0.14) / aspect, y: lm[10].y - vyDown * fh * 0.14 };
        push(0, topPt, fw * 0.68, -vxDown * k, -vyDown * k);
      }
      if (Math.abs(p.forehead) > 0) {
        const k = warpCurve(p.forehead) * master * fh * 0.026;
        push(0, lm[10], fw * 0.40, vxDown * k, vyDown * k);
      }
      if (Math.abs(p.chinLength) > 0) {
        const k = warpCurve(p.chinLength) * master * fh * 0.026;
        push(0, lm[152], fw * 0.30, vxDown * k, vyDown * k);
      }
      if (p.chinSharp > 0) {
        const k = warpCurve(p.chinSharp) * master * fw * 0.021;
        push(0, lm[149], fw * 0.19, ux * k, uy * k);
        push(0, lm[378], fw * 0.19, -ux * k, -uy * k);
      }
      // 去双下巴 (gentle upward lift along face axis on sub-chin contour)
      if (p.doubleChin > 0) {
        const k = warpCurve(p.doubleChin) * master * fh * 0.026;
        const liftPt = (idx, scale, radMul) => {
          const pt = { x: lm[idx].x + (vxDown * fh * 0.062) / aspect, y: lm[idx].y + vyDown * fh * 0.062 };
          push(0, pt, fw * radMul, -vxDown * k * scale, -vyDown * k * scale);
        };
        liftPt(152, 1.0, 0.26);
        liftPt(148, 0.72, 0.20);
        liftPt(377, 0.72, 0.20);
      }

      // 五官
      if (Math.abs(p.eyeSize) > 0 || Math.abs(p.eyeBalance) > 0) {
        const s = warpCurve(p.eyeSize) * master * 0.115;
        const bal = warpCurve(p.eyeBalance) * master * 0.075;
        const er = fw * 0.145;
        const sL = bal >= 0 ? (s - bal * 0.35) : (s + Math.abs(bal));
        const sR = bal >= 0 ? (s + bal) : (s - Math.abs(bal) * 0.35);
        push(1, f.leftEyeCenter, er, sL, 0);
        push(1, f.rightEyeCenter, er, sR, 0);
      }
      if (Math.abs(p.eyeHeight) > 0) {
        const k = warpCurve(p.eyeHeight) * master * fw * 0.0115;
        const er = fw * 0.088;
        push(0, lm[159], er, -vxDown * k, -vyDown * k);
        push(0, lm[145], er, vxDown * k, vyDown * k);
        push(0, lm[386], er, -vxDown * k, -vyDown * k);
        push(0, lm[374], er, vxDown * k, vyDown * k);
      }
      if (Math.abs(p.eyePosition) > 0) {
        const k = warpCurve(p.eyePosition) * master * fh * 0.013;
        const er = fw * 0.155;
        push(0, f.leftEyeCenter, er, -vxDown * k, -vyDown * k);
        push(0, f.rightEyeCenter, er, -vxDown * k, -vyDown * k);
      }
      if (Math.abs(p.eyeDistance) > 0) {
        const k = warpCurve(p.eyeDistance) * master * fw * 0.015;
        const er = fw * 0.155;
        push(0, f.leftEyeCenter, er, -ux * k, -uy * k);
        push(0, f.rightEyeCenter, er, ux * k, uy * k);
      }
      if (Math.abs(p.eyeTilt) > 0) {
        const k = warpCurve(p.eyeTilt) * master * fw * 0.013;
        const er = fw * 0.10;
        push(0, lm[33], er, -vxDown * k, -vyDown * k);
        push(0, lm[263], er, -vxDown * k, -vyDown * k);
      }
      if (p.innerEyeCorner > 0) {
        const k = warpCurve(p.innerEyeCorner) * master * fw * 0.010;
        const er = fw * 0.072;
        push(0, lm[133], er, ux * k + vxDown * k * 0.25, uy * k + vyDown * k * 0.25);
        push(0, lm[362], er, -ux * k + vxDown * k * 0.25, -uy * k + vyDown * k * 0.25);
      }
      if (Math.abs(p.browHeight) > 0) {
        const k = warpCurve(p.browHeight) * master * fh * 0.015;
        const br = fw * 0.165;
        push(0, lm[105], br, -vxDown * k, -vyDown * k);
        push(0, lm[334], br, -vxDown * k, -vyDown * k);
      }
      if (Math.abs(p.browTilt) > 0) {
        const k = warpCurve(p.browTilt) * master * fh * 0.013;
        const br = fw * 0.12;
        push(0, lm[70], br, -vxDown * k, -vyDown * k);
        push(0, lm[300], br, -vxDown * k, -vyDown * k);
      }
      if (Math.abs(p.noseWing) > 0) {
        const k = warpCurve(p.noseWing) * master * fw * 0.0165;
        const nr = fw * 0.102;
        push(0, lm[129], nr, ux * k, uy * k);
        push(0, lm[358], nr, -ux * k, -uy * k);
      }
      if (Math.abs(p.noseTip) > 0) {
        push(1, lm[1], fw * 0.092, -warpCurve(p.noseTip) * master * 0.095, 0);
      }
      if (Math.abs(p.noseLength) > 0) {
        const k = warpCurve(p.noseLength) * master * fh * 0.016;
        push(0, lm[1], fw * 0.15, vxDown * k, vyDown * k);
      }
      if (Math.abs(p.noseBridgeWidth) > 0) {
        const k = warpCurve(p.noseBridgeWidth) * master * fw * 0.013;
        const nr = fw * 0.085;
        push(0, lm[193], nr, ux * k, uy * k);
        push(0, lm[196], nr, ux * k, uy * k);
        push(0, lm[417], nr, -ux * k, -uy * k);
        push(0, lm[419], nr, -ux * k, -uy * k);
      }
      if (Math.abs(p.mouthSmile) > 0) {
        const k = warpCurve(p.mouthSmile) * master * fw * 0.0145;
        const mr = fw * 0.11;
        push(0, lm[61], mr, -vxDown * k - ux * k * 0.25, -vyDown * k - uy * k * 0.25);
        push(0, lm[291], mr, -vxDown * k + ux * k * 0.25, -vyDown * k + uy * k * 0.25);
      }
      if (Math.abs(p.mouthSize) > 0) {
        const mc = { x: (lm[61].x + lm[291].x) * 0.5, y: (lm[0].y + lm[17].y) * 0.5 };
        push(1, mc, fw * 0.18, warpCurve(p.mouthSize) * master * 0.105, 0);
      }
      if (Math.abs(p.lipPlump) > 0) {
        const k = warpCurve(p.lipPlump) * master * fh * 0.010;
        const lr = fw * 0.12;
        push(0, lm[0], lr, -vxDown * k, -vyDown * k);
        push(0, lm[17], lr, vxDown * k, vyDown * k);
      }
      if (Math.abs(p.upperLip) > 0) {
        const k = warpCurve(p.upperLip) * master * fh * 0.0095;
        const lr = fw * 0.095;
        push(0, lm[0], lr, -vxDown * k, -vyDown * k);
        push(0, lm[37], lr, -vxDown * k * 0.65, -vyDown * k * 0.65);
        push(0, lm[267], lr, -vxDown * k * 0.65, -vyDown * k * 0.65);
      }
      if (Math.abs(p.lowerLip) > 0) {
        const k = warpCurve(p.lowerLip) * master * fh * 0.0095;
        const lr = fw * 0.095;
        push(0, lm[17], lr, vxDown * k, vyDown * k);
        push(0, lm[84], lr, vxDown * k * 0.65, vyDown * k * 0.65);
        push(0, lm[314], lr, vxDown * k * 0.65, vyDown * k * 0.65);
      }
      // 人中缩短 (>0 lifts upper lip closer to nose base)
      if (Math.abs(p.philtrum) > 0) {
        const k = warpCurve(p.philtrum) * master * fh * 0.0125;
        push(0, lm[0], fw * 0.165, -vxDown * k, -vyDown * k);
        push(0, lm[17], fw * 0.145, -vxDown * k * 0.55, -vyDown * k * 0.55);
      }
      if (bp.smallHead > 0) {
        const headCenter = { x: f.center.x, y: f.center.y - f.faceHeight * 0.12 };
        push(1, headCenter, Math.max(fw, fh) * 0.88, -warpCurve(bp.smallHead) * bodyMaster * 0.085, 0);
      }
    }

    // Body warps from MediaPipe Pose
    let legStretch = { yTop: 0.5, yBot: 0.95, strength: 0, active: 0 };

    if (bodyMaster > 0.0001 && poses && poses.length && (bp.slimWaist > 0 || bp.slimShoulders > 0 || bp.slimArms > 0 || bp.longNeck > 0 || Math.abs(bp.hipCurve) > 0 || bp.slimLegs > 0 || bp.slimCalf > 0 || bp.longLegs > 0)) {
      for (const pose of poses) {
        const pl = pose.landmarks;
        const sL = pl[11], sR = pl[12], hL = pl[23], hR = pl[24];
        const eL = pl[13], eR = pl[14], kL = pl[25], kR = pl[26], aL = pl[27], aR = pl[28];

        if (sL.v >= 0.35 && sR.v >= 0.35) {
          const sW = Math.hypot((sL.x - sR.x) * aspect, sL.y - sR.y);
          const sMid = { x: (sL.x + sR.x) * 0.5, y: (sL.y + sR.y) * 0.5 };
          const dirX = ((sR.x - sL.x) * aspect) / (sW || 1);
          const dirY = (sR.y - sL.y) / (sW || 1);

          // 天鹅颈 (gently drop shoulders slightly relative to head)
          if (bp.longNeck > 0) {
            const k = warpCurve(bp.longNeck) * bodyMaster * sW * 0.042;
            push(0, sL, sW * 0.45, 0, k);
            push(0, sR, sW * 0.45, 0, k);
          }
          if (bp.slimShoulders > 0) {
            const k = warpCurve(bp.slimShoulders) * bodyMaster * sW * 0.052;
            const r = sW * 0.42;
            push(0, sL, r, dirX * k, dirY * k);
            push(0, sR, r, -dirX * k, -dirY * k);
          }
          if (bp.slimArms > 0) {
            const r = sW * 0.26;
            const k = warpCurve(bp.slimArms) * bodyMaster * 0.088;
            if (eL.v >= 0.3) push(1, { x: (sL.x + eL.x) * 0.5, y: (sL.y + eL.y) * 0.5 }, r, -k, 0);
            if (eR.v >= 0.3) push(1, { x: (sR.x + eR.x) * 0.5, y: (sR.y + eR.y) * 0.5 }, r, -k, 0);
          }
          if (hL.v >= 0.3 && hR.v >= 0.3) {
            const hMid = { x: (hL.x + hR.x) * 0.5, y: (hL.y + hR.y) * 0.5 };
            const hW = Math.hypot((hL.x - hR.x) * aspect, hL.y - hR.y);
            const torsoW = Math.max(sW, hW) * 0.85;
            if (bp.slimWaist > 0) {
              const wMid = { x: sMid.x * 0.42 + hMid.x * 0.58, y: sMid.y * 0.42 + hMid.y * 0.58 };
              const k = warpCurve(bp.slimWaist) * bodyMaster * torsoW * 0.076;
              const r = torsoW * 0.58;
              const wL = { x: wMid.x - (dirX * torsoW * 0.42) / aspect, y: wMid.y - dirY * torsoW * 0.42 };
              const wR = { x: wMid.x + (dirX * torsoW * 0.42) / aspect, y: wMid.y + dirY * torsoW * 0.42 };
              push(0, wL, r, dirX * k, dirY * k);
              push(0, wR, r, -dirX * k, -dirY * k);
            }
            if (Math.abs(bp.hipCurve) > 0) {
              const k = warpCurve(bp.hipCurve) * bodyMaster * hW * 0.058;
              const r = hW * 0.56;
              push(0, hL, r, -dirX * k, -dirY * k);
              push(0, hR, r, dirX * k, dirY * k);
            }
            if (bp.slimLegs > 0) {
              const k = warpCurve(bp.slimLegs) * bodyMaster * 0.088;
              const rThigh = Math.max(0.05, hW * 0.58);
              if (kL.v >= 0.3) push(1, { x: (hL.x + kL.x) * 0.5, y: (hL.y + kL.y) * 0.5 }, rThigh, -k, 0);
              if (kR.v >= 0.3) push(1, { x: (hR.x + kR.x) * 0.5, y: (hR.y + kR.y) * 0.5 }, rThigh, -k, 0);
            }
            if (bp.slimCalf > 0) {
              const k = warpCurve(bp.slimCalf) * bodyMaster * 0.095;
              const rCalf = Math.max(0.04, hW * 0.46);
              if (kL.v >= 0.3 && aL.v >= 0.3) push(1, { x: (kL.x + aL.x) * 0.5, y: (kL.y + aL.y) * 0.5 }, rCalf, -k, 0);
              if (kR.v >= 0.3 && aR.v >= 0.3) push(1, { x: (kR.x + aR.x) * 0.5, y: (kR.y + aR.y) * 0.5 }, rCalf, -k, 0);
            }
            if (bp.longLegs > 0 && pose.hasLegs && !legStretch.active) {
              const hipY = (hL.y + hR.y) * 0.5;
              const ankleY = Math.max(aL.v >= 0.3 ? aL.y : 0, aR.v >= 0.3 ? aR.y : 0);
              if (ankleY > hipY + 0.12) {
                legStretch = {
                  yTop: Math.max(0.15, hipY + 0.02),
                  yBot: Math.min(0.98, ankleY + 0.03),
                  strength: warpCurve(bp.longLegs) * bodyMaster * 0.095,
                  active: 1,
                };
              }
            }
          }
        }
      }
    }

    // Append manual liquify brush strokes (always preserved, exempt from auto bg damping)
    for (const mw of validManual) {
      push(mw.mode ? 1 : 0, { x: mw.x, y: mw.y }, mw.r || 0.06, mw.dx || 0, mw.dy || 0, true);
    }

    return { warps, legStretch };
  }

  // ---------- 5. 两段式 WebGL2 GPU 渲染器 ----------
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

  const FS_WARP = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uSource;
    uniform sampler2D uMask1;  // A = faceEnv
    uniform sampler2D uMask2;  // A = personFg
    uniform sampler2D uRestoreMask; // R = user protect/restore strength
    uniform float uBgProtect;
    uniform float uHasFgMask;
    uniform float uHasRestoreMask;
    uniform float uAspect;
    uniform int uWarpCount;
    uniform vec4 uWarpA[${MAX_WARPS}];
    uniform vec4 uWarpB[${MAX_WARPS}]; // xy = vector/strength, z = isManual (0 or 1)
    uniform vec4 uLegStretch;
    out vec4 outColor;

    void main() {
      float rest = uHasRestoreMask > 0.5 ? texture(uRestoreMask, vUv).r : 0.0;
      vec2 baseUv = vUv;
      if (uLegStretch.w > 0.5 && baseUv.y > uLegStretch.x) {
        float yTop = uLegStretch.x;
        float L = max(0.05, uLegStretch.y - yTop);
        float d = baseUv.y - yTop;
        float s = uLegStretch.z * (1.0 - rest);
        float shift;
        if (d <= L) {
          shift = (d * d / (d + L * 0.12)) * s;
        } else {
          shift = (L * L / (L + L * 0.12)) * s;
        }
        baseUv.y = max(yTop, baseUv.y - shift);
      }

      vec2 p = vec2(baseUv.x * uAspect, baseUv.y);
      vec2 autoOffset = vec2(0.0);
      vec2 manualOffset = vec2(0.0);
      float wSum = 0.0;
      float rAccum = 0.0;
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
          vec2 delta = (wa.w < 0.5) ? (-wb.xy * fall) : (-d * wb.x * fall);
          if (wb.z > 0.5) {
            manualOffset += delta;
          } else {
            autoOffset += delta;
            wSum += fall;
            rAccum += fall * r;
          }
        }
      }
      if (wSum > 0.001) {
        float avgR = rAccum / wSum;
        float maxDisp = max(0.006, avgR * 0.21);
        float autoLen = length(autoOffset);
        if (autoLen > 1e-5) {
          autoOffset *= (maxDisp * tanh(autoLen / maxDisp)) / autoLen;
        }
      }
      float damp = 1.0;
      if (uHasFgMask > 0.5 && uBgProtect > 0.001) {
        float fg = max(texture(uMask1, baseUv).a, texture(uMask2, baseUv).a);
        damp = mix(1.0, smoothstep(0.02, 0.42, fg), uBgProtect * 0.72);
      }
      vec2 offset = (autoOffset * damp + manualOffset) * (1.0 - rest);
      vec2 srcUv = clamp(vec2((p.x + offset.x) / uAspect, p.y + offset.y), vec2(0.0), vec2(1.0));
      outColor = texture(uSource, srcUv);
    }
  `;

  // 手动液化拖动时的轻量直出：只把变形后的纹理直接送到屏幕，跳过整套磨皮/修肤重采样
  const FS_BLIT = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uTex;
    out vec4 outColor;
    void main() {
      outColor = texture(uTex, vUv);
    }
  `;

  const FS_RETOUCH = `#version 300 es
    precision highp float;
    in vec2 vUv;
    uniform sampler2D uWarped;
    uniform sampler2D uOrigSrc;
    uniform sampler2D uMask1;  // R=faceSkin, G=underEye, B=nasolabial, A=faceEnv
    uniform sampler2D uMask2;  // R=eyes, G=teeth, B=bodySkin, A=personFg
    uniform sampler2D uMask3;  // R=3DHighlight, G=3DContour, B=foreheadLines, A=neckLines
    uniform sampler2D uRestoreMask; // R = user protect/restore strength
    uniform float uHasRestoreMask;
    uniform vec2 uTexel;
    uniform float uAspect;
    uniform float uFaceRadius;
    uniform float uBlemishHeal;
    uniform int uSpotCount;
    uniform vec4 uSpots[${MAX_SPOTS}];
    uniform float uSkinSmooth;
    uniform float uNeutralGray;
    uniform float uSkinEven;
    uniform float uFace3D;
    uniform float uNoseBridge;
    uniform float uBodySkinSmooth;
    uniform float uTextureKeep;
    uniform float uSkinWhiten;
    uniform float uSkinClear;
    uniform float uSkinRosy;
    uniform float uSkinTemp;
    uniform float uSkinBodySync;
    uniform float uDarkCircles;
    uniform float uNasolabial;
    uniform float uForeheadLines;
    uniform float uNeckLines;
    uniform float uDeShine;
    uniform float uEyeBrighten;
    uniform float uRedEyeClean;
    uniform float uTeethWhiten;
    out vec4 outColor;

    float luma(vec3 c) {
      return dot(c, vec3(0.299, 0.587, 0.114));
    }

    vec3 healSpots(vec2 uv, vec3 orig, out float healedAmt) {
      vec3 col = orig;
      healedAmt = 0.0;
      vec2 p = vec2(uv.x * uAspect, uv.y);
      const vec2 ring[8] = vec2[8](
        vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
        vec2(0.707, 0.707), vec2(-0.707, 0.707), vec2(0.707, -0.707), vec2(-0.707, -0.707)
      );
      for (int i = 0; i < ${MAX_SPOTS}; i++) {
        if (i >= uSpotCount) break;
        vec4 sp = uSpots[i];
        float r = sp.z;
        float amt = sp.w > 0.5 ? 1.0 : uBlemishHeal;
        if (amt <= 0.005) continue;
        vec2 d = p - sp.xy;
        float dist2 = dot(d, d);
        float maxR = r * 1.25;
        if (dist2 >= maxR * maxR) continue;
        float mask = smoothstep(maxR, r * 0.25, sqrt(dist2)) * amt;
        healedAmt = max(healedAmt, mask);
        vec3 acc = vec3(0.0);
        float wsum = 0.0;
        float refL = luma(col);
        for (int k = 0; k < 8; k++) {
          vec2 off = ring[k] * r * 1.72;
          vec2 suv = clamp(vec2((sp.x + off.x) / uAspect, sp.y + off.y), vec2(0.0), vec2(1.0));
          vec3 s = texture(uWarped, suv).rgb;
          float red = s.r - 0.5 * (s.g + s.b);
          float w = exp(-max(0.0, refL - luma(s)) * 6.0) * (1.0 / (1.0 + max(0.0, red) * 2.5));
          acc += s * w;
          wsum += w;
        }
        vec3 patchTone = acc / max(1e-4, wsum);
        vec2 srcTexUv = clamp(vec2((p.x + r * 1.85) / uAspect, p.y), vec2(0.0), vec2(1.0));
        vec2 srcTexBlur = clamp(srcTexUv + vec2(uTexel.x * 2.0, 0.0), vec2(0.0), vec2(1.0));
        vec3 texDelta = (texture(uWarped, srcTexUv).rgb - texture(uWarped, srcTexBlur).rgb) * 0.48;
        col = mix(col, clamp(patchTone + texDelta, vec3(0.0), vec3(1.0)), mask * 0.94);
      }
      return col;
    }

    vec3 bilatRing(vec2 uv, vec3 orig, float radiusY, float sigmaColor) {
      vec2 rVec = vec2(radiusY / max(0.2, uAspect), radiusY);
      vec3 sum = orig * 1.6;
      float wsum = 1.6;
      float invS2 = 1.0 / max(1e-5, 2.0 * sigmaColor * sigmaColor);
      float oL = luma(orig);
      const vec2 dirs[8] = vec2[8](
        vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0),
        vec2(0.7071, 0.7071), vec2(-0.7071, 0.7071), vec2(0.7071, -0.7071), vec2(-0.7071, -0.7071)
      );
      const vec2 dirsMid[8] = vec2[8](
        vec2(0.9239, 0.3827), vec2(-0.9239, 0.3827), vec2(0.3827, -0.9239), vec2(-0.3827, -0.9239),
        vec2(0.3827, 0.9239), vec2(-0.3827, 0.9239), vec2(0.9239, -0.3827), vec2(-0.9239, -0.3827)
      );
      for (int i = 0; i < 8; i++) {
        vec2 suvIn = clamp(uv + dirsMid[i] * rVec * 0.45, vec2(0.0), vec2(1.0));
        vec3 sIn = texture(uWarped, suvIn).rgb;
        float dlIn = luma(sIn) - oL;
        vec3 dcIn = sIn - orig;
        float wIn = exp(-(dlIn * dlIn * 1.6 + dot(dcIn, dcIn) * 0.6) * invS2) * 1.0;
        sum += sIn * wIn;
        wsum += wIn;

        vec2 suvOut = clamp(uv + dirs[i] * rVec, vec2(0.0), vec2(1.0));
        vec3 sOut = texture(uWarped, suvOut).rgb;
        float dlOut = luma(sOut) - oL;
        vec3 dcOut = sOut - orig;
        float wOut = exp(-(dlOut * dlOut * 1.6 + dot(dcOut, dcOut) * 0.6) * invS2) * 0.55;
        sum += sOut * wOut;
        wsum += wOut;
      }
      return sum / wsum;
    }

    vec3 smoothFreqPreserve(vec2 uv, vec3 cur, float strength, float healedAmt) {
      float rLow = max(uTexel.y * 2.5, uFaceRadius * (0.018 + 0.024 * strength));
      // 颜色容差：常态皮肤纹理（±8%）几乎等权参与平均，只有发丝/眉毛这类强边缘才被挡在外面
      float sigma = 0.10 + 0.10 * strength;
      vec3 lowFreq = bilatRing(uv, cur, rLow, sigma);
      // 质感分层：低频=双边降噪后的肤色底色，细节层=原位相减（毛孔/细纹）
      vec3 detail = cur - lowFreq;
      // 毛孔保留：滑杆越低细节保留越少（越光滑）；磨皮力度越大细节保留也同步收紧
      float keep = clamp(uTextureKeep * 0.85, 0.0, 1.0) * (1.0 - healedAmt * 0.9) * (1.0 - 0.50 * strength);
      return clamp(lowFreq + detail * keep, vec3(0.0), vec3(1.0));
    }

    vec3 liftValleys(vec2 uv, vec3 col, float mask, float strength, float radScale) {
      float rN = max(uTexel.y * 2.0, uFaceRadius * radScale);
      vec3 local = bilatRing(uv, col, rN, 0.135);
      float dip = max(0.0, luma(local) - luma(col));
      float fill = min(0.082, dip * 1.32) * strength * mask;
      return clamp(col + vec3(fill), vec3(0.0), vec3(1.0));
    }

    void main() {
      vec4 basePx = texture(uWarped, vUv);
      vec3 col = basePx.rgb;
      float healedAmt = 0.0;

      if (uSpotCount > 0) col = healSpots(vUv, col, healedAmt);

      vec4 m1 = texture(uMask1, vUv);
      vec4 m2 = texture(uMask2, vUv);
      vec4 m3 = texture(uMask3, vUv);

      // Early-out for unmasked background pixels (saves 65%-80% fragment work)
      float maskSum = m1.r + m1.g + m1.b + m2.r + m2.g + m2.b + m3.r + m3.g + m3.b + m3.a;
      if (uSpotCount == 0 && maskSum < 0.004) {
        if (uHasRestoreMask > 0.5) {
          float restBg = texture(uRestoreMask, vUv).r;
          if (restBg > 0.002) col = mix(col, texture(uOrigSrc, vUv).rgb, restBg);
        }
        outColor = vec4(col, basePx.a);
        return;
      }

      float skinMask = m1.r;
      float underMask = m1.g;
      float nasoMask = m1.b;
      float eyeMask = m2.r;
      float teethMask = m2.g;
      float bodySkinMask = m2.b;
      float hiMask = m3.r;
      float coMask = m3.g;
      float fhMask = m3.b;
      float nkMask = m3.a;

      // 1. 面部高低频保毛孔磨皮（护发丝 + 祛痘环抑制）
      if (uSkinSmooth > 0.001 && skinMask > 0.004) {
        vec3 target = smoothFreqPreserve(vUv, col, uSkinSmooth, healedAmt);
        col = mix(col, target, skinMask * pow(clamp(uSkinSmooth, 0.0, 1.0), 0.75) * 0.95);
      }

      // 1b. 中性灰匀光影 & 1b2. 局部肤色匀净（共用 wide 采样，零全局偏色）
      if ((uNeutralGray > 0.001 || uSkinEven > 0.001) && skinMask > 0.004) {
        float rWide = max(uTexel.y * 3.5, uFaceRadius * 0.055);
        vec3 wide = bilatRing(vUv, col, rWide, 0.13);
        float wY = luma(wide);
        float cY = luma(col);
        if (uNeutralGray > 0.001) {
          float dY = clamp((wY - cY) * skinMask * uNeutralGray * 0.55, -0.085, 0.085);
          col = clamp(col + vec3(dY), vec3(0.0), vec3(1.0));
          cY = luma(col);
        }
        if (uSkinEven > 0.001) {
          vec3 colChr = col - vec3(cY);
          vec3 wideChr = wide - vec3(wY);
          vec3 targetChr = mix(colChr, wideChr, skinMask * uSkinEven * 0.50);
          col = clamp(vec3(cY) + targetChr, vec3(0.0), vec3(1.0));
        }
      }

      // 1c. 3D 立体光影 + 立体鼻梁光影（乘性 Dodge/Burn，纯明暗塑形，零色偏）
      float sculptHi = max(uFace3D, uNoseBridge * 0.85);
      if (sculptHi > 0.001 && hiMask > 0.004) {
        float boost = hiMask * sculptHi * 0.062 * smoothstep(0.12, 0.85, luma(col));
        col = clamp(col * (1.0 + boost), vec3(0.0), vec3(1.0));
      }
      float sculptCo = max(uFace3D * 0.72, uNoseBridge * 0.65);
      if (sculptCo > 0.001 && coMask > 0.004) {
        float shade = coMask * sculptCo * 0.052 * smoothstep(0.95, 0.25, luma(col));
        col = clamp(col * (1.0 - shade), vec3(0.0), vec3(1.0));
      }

      // 1d. 身体皮肤同步磨皮
      if (uBodySkinSmooth > 0.001 && bodySkinMask > 0.004) {
        vec3 bTarget = smoothFreqPreserve(vUv, col, uBodySkinSmooth, 0.0);
        col = mix(col, bTarget, bodySkinMask * pow(clamp(uBodySkinSmooth, 0.0, 1.0), 0.75) * 0.90);
      }

      // 1e. 定向皮肤肤色调整（严格限定脸部 + 身体皮肤蒙版，背景零偏色）
      float toneMask = clamp(max(skinMask, bodySkinMask * uSkinBodySync), 0.0, 1.0);
      if (toneMask > 0.004 && (uSkinWhiten > 0.001 || uSkinClear > 0.001 || uSkinRosy > 0.001 || abs(uSkinTemp) > 0.001)) {
        float yT = luma(col);
        float midGate = smoothstep(0.14, 0.44, yT) * smoothstep(0.94, 0.56, yT);
        // 去黄提透：定向去除黄气，保持自然明度不发灰
        if (uSkinClear > 0.001) {
          float yell = max(0.0, 0.5 * (col.r + col.g) - col.b);
          float clAmt = yell * uSkinClear * 0.44 * midGate;
          vec3 cleared = col + vec3(-clAmt * 0.30, -clAmt * 0.18, clAmt * 0.72);
          float tgtY = clamp(yT + uSkinClear * 0.022 * midGate, 0.0, 0.97);
          cleared += vec3(tgtY - luma(cleared));
          col = mix(col, clamp(cleared, vec3(0.0), vec3(1.0)), toneMask);
          yT = luma(col);
        }
        // 皮肤美白：高光保护柔和提亮 + 微降高光饱和防死白
        if (uSkinWhiten > 0.001) {
          float hiGuard = smoothstep(0.98, 0.64, yT) * smoothstep(0.08, 0.28, yT);
          float liftW = uSkinWhiten * 0.095 * hiGuard;
          vec3 whitened = col + vec3(liftW * 0.98, liftW * 1.00, liftW * 1.04);
          float wY = luma(whitened);
          whitened = mix(whitened, vec3(wY), uSkinWhiten * 0.10 * hiGuard);
          col = mix(col, clamp(whitened, vec3(0.0), vec3(1.0)), toneMask);
          yT = luma(col);
        }
        // 气色红润：中灰肤色微加健康血色
        if (uSkinRosy > 0.001) {
          float rAmt = uSkinRosy * 0.042 * midGate;
          vec3 rosy = col + vec3(rAmt * 1.15, -rAmt * 0.22, -rAmt * 0.12);
          col = mix(col, clamp(rosy, vec3(0.0), vec3(1.0)), toneMask);
        }
        // 肤色冷暖：负值清透冷白，正值暖蜜柔和
        if (abs(uSkinTemp) > 0.001) {
          float tAmt = uSkinTemp * 0.045 * midGate;
          vec3 tempCol = col + vec3(tAmt * 0.85, tAmt * 0.18, -tAmt * 0.92);
          col = mix(col, clamp(tempCol, vec3(0.0), vec3(1.0)), toneMask);
        }
      }

      // 2. 淡黑眼圈（局部参考引导提亮 + 柔和暖调中和）
      if (uDarkCircles > 0.001 && underMask > 0.004) {
        float shadowW = smoothstep(0.76, 0.22, luma(col));
        float rU = max(uTexel.y * 2.5, uFaceRadius * 0.032);
        vec3 localU = bilatRing(vUv, col, rU, 0.16);
        float dipU = max(0.0, luma(localU) - luma(col));
        float lift = min(0.078, (dipU * 1.15 + shadowW * 0.042) * uDarkCircles * underMask);
        vec3 lifted = col + vec3(lift * 1.02, lift * 1.00, lift * 0.96);
        col = clamp(mix(col, lifted, 0.88), vec3(0.0), vec3(1.0));
      }

      // 3. 淡法令纹 / 淡抬头纹 / 淡颈纹
      if (uNasolabial > 0.001 && nasoMask > 0.004) col = liftValleys(vUv, col, nasoMask, uNasolabial, 0.020);
      if (uForeheadLines > 0.001 && fhMask > 0.004) col = liftValleys(vUv, col, fhMask, uForeheadLines, 0.018);
      if (uNeckLines > 0.001 && nkMask > 0.004) col = liftValleys(vUv, col, nkMask, uNeckLines, 0.024);

      // 4. 去油光（向邻近柔和肤色融合，避免高光发灰）
      float anySkin = max(skinMask, bodySkinMask * 0.7);
      if (uDeShine > 0.001 && anySkin > 0.004) {
        float y = luma(col);
        float maxC = max(col.r, max(col.g, col.b));
        float minC = min(col.r, min(col.g, col.b));
        float sat = (maxC - minC) / max(0.001, maxC);
        float glare = smoothstep(0.66, 0.94, y) * smoothstep(0.45, 0.05, sat);
        float gAmt = glare * uDeShine * anySkin;
        if (gAmt > 0.002) {
          float rD = max(uTexel.y * 2.5, uFaceRadius * 0.028);
          vec3 localD = bilatRing(vUv, col, rD, 0.12);
          vec3 toned = mix(col, localD, min(0.65, gAmt * 0.78));
          col = clamp(toned - vec3(gAmt * 0.105), vec3(0.0), vec3(1.0));
        }
      }

      // 5. 亮眼提神 + 去眼白红血丝
      if (eyeMask > 0.004) {
        if (uRedEyeClean > 0.001) {
          float y = luma(col);
          float maxC = max(col.r, max(col.g, col.b));
          float minC = min(col.r, min(col.g, col.b));
          float sat = (maxC - minC) / max(0.001, maxC);
          float sclera = smoothstep(0.36, 0.62, y) * smoothstep(0.42, 0.08, sat);
          float exRed = max(0.0, col.r - 0.5 * (col.g + col.b));
          float amt = exRed * sclera * eyeMask * uRedEyeClean * 0.85;
          col = clamp(vec3(col.r - amt, col.g + amt * 0.25, col.b + amt * 0.25), vec3(0.0), vec3(1.0));
        }
        if (uEyeBrighten > 0.001) {
          float re = max(uTexel.y, uFaceRadius * 0.005);
          float reX = re / max(0.2, uAspect);
          vec3 blurE = (
            texture(uWarped, clamp(vUv + vec2(reX, 0.0), vec2(0.0), vec2(1.0))).rgb +
            texture(uWarped, clamp(vUv - vec2(reX, 0.0), vec2(0.0), vec2(1.0))).rgb +
            texture(uWarped, clamp(vUv + vec2(0.0, re), vec2(0.0), vec2(1.0))).rgb +
            texture(uWarped, clamp(vUv - vec2(0.0, re), vec2(0.0), vec2(1.0))).rgb
          ) * 0.25;
          vec3 eDelta = clamp(col - blurE, vec3(-0.075), vec3(0.075));
          vec3 sharp = col + eDelta * (0.48 * uEyeBrighten);
          float bright = 0.032 * uEyeBrighten * smoothstep(0.16, 0.48, luma(col)) * smoothstep(0.96, 0.55, luma(col));
          col = mix(col, clamp(sharp + vec3(bright), vec3(0.0), vec3(1.0)), eyeMask);
        }
      }

      // 6. 微白牙（定向去黄 + 保持明度，避免发灰或发暗）
      if (uTeethWhiten > 0.001 && teethMask > 0.004) {
        float y = luma(col);
        float toothGate = smoothstep(0.28, 0.62, y);
        float yell = max(0.0, 0.5 * (col.r + col.g) - col.b);
        vec3 deYell = clamp(vec3(
          col.r - yell * 0.36 * uTeethWhiten,
          col.g - yell * 0.18 * uTeethWhiten,
          col.b + yell * 0.45 * uTeethWhiten
        ), vec3(0.0), vec3(1.0));
        float targetY = min(0.96, y + 0.036 * uTeethWhiten);
        vec3 clean = clamp(deYell + vec3(targetY - luma(deYell)), vec3(0.0), vec3(1.0));
        col = mix(col, clean, teethMask * toothGate);
      }

      // 7. 局部保护/还原原图笔触（保护被拉弯或过度磨皮的发丝/背景/饰品）
      if (uHasRestoreMask > 0.5) {
        float rest = texture(uRestoreMask, vUv).r;
        if (rest > 0.002) {
          col = mix(col, texture(uOrigSrc, vUv).rgb, rest);
        }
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
        powerPreference: 'high-performance',
      });
      if (!gl) throw new Error('当前环境不支持 WebGL2 硬件加速');
      this.gl = gl;
      this.maxTexSize = Math.min(16384, gl.getParameter(gl.MAX_TEXTURE_SIZE) || 8192);

      this.progWarp = createProgram(gl, VS_QUAD, FS_WARP);
      this.progRetouch = createProgram(gl, VS_QUAD, FS_RETOUCH);
      this.progBlit = createProgram(gl, VS_QUAD, FS_BLIT);

      // 判断是否为软件渲染（无独显 / 显卡被禁用时浏览器走 SwiftShader），决定预览分辨率上限
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        this.gpuName = String((dbg && gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) || gl.getParameter(gl.RENDERER) || '');
      } catch (eGpuName) { this.gpuName = ''; }
      this.isSoftware = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(this.gpuName);
      this.locBlit = {
        uFlipY: gl.getUniformLocation(this.progBlit, 'uFlipY'),
        uTex: gl.getUniformLocation(this.progBlit, 'uTex'),
      };

      // Cache all uniform locations once to eliminate per-frame GL lookup overhead
      this.locWarp = {
        uFlipY: gl.getUniformLocation(this.progWarp, 'uFlipY'),
        uAspect: gl.getUniformLocation(this.progWarp, 'uAspect'),
        uWarpCount: gl.getUniformLocation(this.progWarp, 'uWarpCount'),
        uWarpA: gl.getUniformLocation(this.progWarp, 'uWarpA'),
        uWarpB: gl.getUniformLocation(this.progWarp, 'uWarpB'),
        uLegStretch: gl.getUniformLocation(this.progWarp, 'uLegStretch'),
        uBgProtect: gl.getUniformLocation(this.progWarp, 'uBgProtect'),
        uHasFgMask: gl.getUniformLocation(this.progWarp, 'uHasFgMask'),
        uHasRestoreMask: gl.getUniformLocation(this.progWarp, 'uHasRestoreMask'),
        uSource: gl.getUniformLocation(this.progWarp, 'uSource'),
        uMask1: gl.getUniformLocation(this.progWarp, 'uMask1'),
        uMask2: gl.getUniformLocation(this.progWarp, 'uMask2'),
        uRestoreMask: gl.getUniformLocation(this.progWarp, 'uRestoreMask'),
      };
      this.locRetouch = {
        uFlipY: gl.getUniformLocation(this.progRetouch, 'uFlipY'),
        uTexel: gl.getUniformLocation(this.progRetouch, 'uTexel'),
        uAspect: gl.getUniformLocation(this.progRetouch, 'uAspect'),
        uFaceRadius: gl.getUniformLocation(this.progRetouch, 'uFaceRadius'),
        uHasRestoreMask: gl.getUniformLocation(this.progRetouch, 'uHasRestoreMask'),
        uBlemishHeal: gl.getUniformLocation(this.progRetouch, 'uBlemishHeal'),
        uSpotCount: gl.getUniformLocation(this.progRetouch, 'uSpotCount'),
        uSpots: gl.getUniformLocation(this.progRetouch, 'uSpots'),
        uSkinSmooth: gl.getUniformLocation(this.progRetouch, 'uSkinSmooth'),
        uNeutralGray: gl.getUniformLocation(this.progRetouch, 'uNeutralGray'),
        uSkinEven: gl.getUniformLocation(this.progRetouch, 'uSkinEven'),
        uFace3D: gl.getUniformLocation(this.progRetouch, 'uFace3D'),
        uNoseBridge: gl.getUniformLocation(this.progRetouch, 'uNoseBridge'),
        uBodySkinSmooth: gl.getUniformLocation(this.progRetouch, 'uBodySkinSmooth'),
        uTextureKeep: gl.getUniformLocation(this.progRetouch, 'uTextureKeep'),
        uSkinWhiten: gl.getUniformLocation(this.progRetouch, 'uSkinWhiten'),
        uSkinClear: gl.getUniformLocation(this.progRetouch, 'uSkinClear'),
        uSkinRosy: gl.getUniformLocation(this.progRetouch, 'uSkinRosy'),
        uSkinTemp: gl.getUniformLocation(this.progRetouch, 'uSkinTemp'),
        uSkinBodySync: gl.getUniformLocation(this.progRetouch, 'uSkinBodySync'),
        uDarkCircles: gl.getUniformLocation(this.progRetouch, 'uDarkCircles'),
        uNasolabial: gl.getUniformLocation(this.progRetouch, 'uNasolabial'),
        uForeheadLines: gl.getUniformLocation(this.progRetouch, 'uForeheadLines'),
        uNeckLines: gl.getUniformLocation(this.progRetouch, 'uNeckLines'),
        uDeShine: gl.getUniformLocation(this.progRetouch, 'uDeShine'),
        uEyeBrighten: gl.getUniformLocation(this.progRetouch, 'uEyeBrighten'),
        uRedEyeClean: gl.getUniformLocation(this.progRetouch, 'uRedEyeClean'),
        uTeethWhiten: gl.getUniformLocation(this.progRetouch, 'uTeethWhiten'),
        uWarped: gl.getUniformLocation(this.progRetouch, 'uWarped'),
        uMask1: gl.getUniformLocation(this.progRetouch, 'uMask1'),
        uMask2: gl.getUniformLocation(this.progRetouch, 'uMask2'),
        uMask3: gl.getUniformLocation(this.progRetouch, 'uMask3'),
        uRestoreMask: gl.getUniformLocation(this.progRetouch, 'uRestoreMask'),
        uOrigSrc: gl.getUniformLocation(this.progRetouch, 'uOrigSrc'),
      };
      this._emptyTexCanvas = makeCanvas(4, 4);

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
      this.texMask3 = this._mkTex();
      this.texRestore = this._mkTex();
      this.texWarp = this._mkTex();
      this.fboWarp = gl.createFramebuffer();
      this.fboW = 0;
      this.fboH = 0;
      this.srcW = 0;
      this.srcH = 0;
      this.hasMask = false;
      this.hasRestoreMask = false;
      this._srcSeq = 0;
      this._restoreSeq = 0;
      this._lastWarpSig = '';
      this._uWarpA = new Float32Array(MAX_WARPS * 4);
      this._uWarpB = new Float32Array(MAX_WARPS * 4);
      this._uSpots = new Float32Array(MAX_SPOTS * 4);
    }

    updateRestoreMask(restoreCanvas) {
      const gl = this.gl;
      if (!gl) return;
      this._restoreSeq++;
      this._lastWarpSig = '';
      if (!restoreCanvas) {
        this.hasRestoreMask = false;
        gl.bindTexture(gl.TEXTURE_2D, this.texRestore);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this._emptyTexCanvas);
        return;
      }
      this.hasRestoreMask = true;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, this.texRestore);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, restoreCanvas);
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

    uploadSource(imageEl, mask1Canvas, mask2Canvas, maxEdgeOverride, mask3Canvas) {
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
      this._srcSeq++;
      this._lastWarpSig = '';
      // 画布与变形 FBO 的实际尺寸交给 render() 按显示需要来定，这里不再一次性分配全尺寸缓冲（省内存、少一次重分配）

      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.bindTexture(gl.TEXTURE_2D, this.texSrc);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      // 预览按显示分辨率缩采样时用三线性 mipmap，避免大图缩小后发虚/闪烁；失败则退回线性过滤
      try {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.generateMipmap(gl.TEXTURE_2D);
      } catch (eMip) {
        try { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); } catch (eMip2) {}
      }

      const empty = this._emptyTexCanvas;
      this.hasMask = !!(mask1Canvas || mask2Canvas);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask1Canvas || empty);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask2Canvas || empty);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask3);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask3Canvas || empty);
    }

    render(faces, paramsForFace, options) {
      const gl = this.gl;
      if (!this.srcW || !this.srcH) return null;
      const opts = options || {};
      const showOriginal = !!opts.original;
      const poses = opts.poses || [];
      const bodyParams = normParams(opts.bodyParams || {});
      const manualWarps = (!showOriginal && opts.manualWarps) ? opts.manualWarps : [];
      const blemishes = (!showOriginal && opts.blemishes) ? opts.blemishes : [];
      const w = this.srcW, h = this.srcH;
      const aspect = w / Math.max(1, h);

      // 显示驱动的预览分辨率：opts.maxEdge 由界面按「屏幕显示像素 × 缩放 × DPR」算好传进来，
      // 不再每次都按原图全尺寸重算（大图 6000×4000 全尺寸每帧跑两遍着色器是无核显机器卡顿的根因）
      let rw = w, rh = h;
      const natMax = Math.max(w, h);
      if (opts.maxEdge && Number(opts.maxEdge) > 0) {
        const capEdge = Math.min(natMax, Math.max(256, Math.round(Number(opts.maxEdge))));
        if (natMax > capEdge) {
          const s = capEdge / natMax;
          rw = Math.max(64, Math.round(w * s));
          rh = Math.max(64, Math.round(h * s));
        }
      } else if (opts.interactive && natMax > 2400) {
        // 兼容旧调用：没传 maxEdge 时仍走原来的 2048 交互代理
        const s = 2048 / natMax;
        rw = Math.max(64, Math.round(w * s));
        rh = Math.max(64, Math.round(h * s));
      }
      if (this.canvas.width !== rw || this.canvas.height !== rh) {
        this.canvas.width = rw;
        this.canvas.height = rh;
      }

      let warps = [];
      let legStretch = { yTop: 0.5, yBot: 0.95, strength: 0, active: 0 };
      if (!showOriginal && ((faces && faces.length) || (poses && poses.length) || manualWarps.length)) {
        const compiled = buildWarpPrimitives(faces, paramsForFace, w, h, poses, bodyParams, manualWarps);
        warps = compiled.warps;
        legStretch = compiled.legStretch;
      }

      const needWarp = !showOriginal && (warps.length > 0 || legStretch.active > 0);
      gl.bindVertexArray(this.vao);

      let cachedWarp = false;
      if (needWarp) {
        let warpSig = this._srcSeq + '|' + rw + 'x' + rh + '|' + this._restoreSeq + '|' + (this.hasMask ? 1 : 0) + '|' + bodyParams.bgProtect + '|'
          + legStretch.yTop.toFixed(4) + ',' + legStretch.yBot.toFixed(4) + ',' + legStretch.strength.toFixed(5) + ',' + (legStretch.active ? 1 : 0) + '|' + warps.length;
        for (let i = 0; i < warps.length; i++) {
          const wp = warps[i];
          warpSig += ';' + wp.mode + ',' + wp.cx.toFixed(4) + ',' + wp.cy.toFixed(4) + ',' + wp.r.toFixed(4) + ',' + wp.vx.toFixed(5) + ',' + wp.vy.toFixed(5) + ',' + (wp.manual ? 1 : 0);
        }
        if (warpSig === this._lastWarpSig && this.fboW === rw && this.fboH === rh) {
          cachedWarp = true;
        } else {
          this._ensureFbo(rw, rh);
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
            this._uWarpB[i * 4 + 2] = wp.manual ? 1.0 : 0.0;
          }
          const lw = this.locWarp;
          gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboWarp);
          gl.viewport(0, 0, rw, rh);
          gl.useProgram(this.progWarp);
          gl.uniform1f(lw.uFlipY, 0.0);
          gl.uniform1f(lw.uAspect, aspect);
          gl.uniform1i(lw.uWarpCount, warps.length);
          gl.uniform4fv(lw.uWarpA, this._uWarpA);
          gl.uniform4fv(lw.uWarpB, this._uWarpB);
          gl.uniform4f(lw.uLegStretch, legStretch.yTop, legStretch.yBot, legStretch.strength, legStretch.active);
          gl.uniform1f(lw.uBgProtect, bodyParams.bgProtect / 100);
          gl.uniform1f(lw.uHasFgMask, this.hasMask ? 1.0 : 0.0);
          gl.uniform1f(lw.uHasRestoreMask, this.hasRestoreMask ? 1.0 : 0.0);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.texSrc);
          gl.uniform1i(lw.uSource, 0);
          gl.activeTexture(gl.TEXTURE1);
          gl.bindTexture(gl.TEXTURE_2D, this.texMask1);
          gl.uniform1i(lw.uMask1, 1);
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, this.texMask2);
          gl.uniform1i(lw.uMask2, 2);
          gl.activeTexture(gl.TEXTURE3);
          gl.bindTexture(gl.TEXTURE_2D, this.texRestore);
          gl.uniform1i(lw.uRestoreMask, 3);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          this._lastWarpSig = warpSig;
        }
      }

      // 手动液化拖动中（无核显时）只直出变形结果：跳过整屏磨皮/修肤的 16 采样重算，落笔结束再补全效果
      if (opts.warpOnly) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, rw, rh);
        gl.useProgram(this.progBlit);
        gl.uniform1f(this.locBlit.uFlipY, 1.0);
        gl.uniform1i(this.locBlit.uTex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, needWarp ? this.texWarp : this.texSrc);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        return { legStretch, warpCount: warps.length, spotCount: 0, renderW: rw, renderH: rh, bypassedWarp: !needWarp, warpOnly: true };
      }

      let avgSmooth = 0, avgNeutral = 0, avgSkinEven = 0, avg3D = 0, avgNoseB = 0, avgKeep = 0;
      let avgWhiten = 0, avgClear = 0, avgRosy = 0, avgTemp = 0, avgBodySync = 0.8;
      let avgDark = 0, avgNaso = 0, avgFh = 0, avgNk = 0;
      let avgShine = 0, avgEye = 0, avgRedEye = 0, avgTeeth = 0, avgBlemish = 0, avgSens = 0, avgFw = 0.25;
      const bodyMaster = Math.max(0, Math.min(1, (bodyParams.masterStrength != null ? bodyParams.masterStrength : 100) / 100));
      if (!showOriginal && faces && faces.length) {
        let sumW = 0;
        for (let fi = 0; fi < faces.length; fi++) {
          const p = normParams(paramsForFace(fi));
          const m = Math.max(0, Math.min(1, (p.masterStrength != null ? p.masterStrength : 100) / 100));
          avgSmooth += skinCurve(p.skinSmooth) * m;
          avgNeutral += skinCurve(p.neutralGray) * m;
          avgSkinEven += skinCurve(p.skinEven) * m;
          avg3D += skinCurve(p.face3D) * m;
          avgNoseB += skinCurve(p.noseBridge) * m;
          avgKeep += p.textureKeep;
          avgWhiten += skinCurve(p.skinWhiten) * m;
          avgClear += skinCurve(p.skinClear) * m;
          avgRosy += skinCurve(p.skinRosy) * m;
          avgTemp += (p.skinTemp / 100) * m;
          avgBodySync += (p.skinBodySync == null ? 80 : p.skinBodySync) / 100;
          avgDark += skinCurve(p.darkCircles) * m;
          avgNaso += skinCurve(p.nasolabial) * m;
          avgFh += skinCurve(p.foreheadLines) * m;
          avgNk += skinCurve(p.neckLines) * m;
          avgShine += skinCurve(p.deShine) * m;
          avgEye += skinCurve(p.eyeBrighten) * m;
          avgRedEye += skinCurve(p.redEyeClean) * m;
          avgTeeth += skinCurve(p.teethWhiten) * m;
          avgBlemish += (p.blemishHeal / 100) * m;
          avgSens += p.blemishSens;
          sumW += faces[fi].faceWidth;
        }
        const n = faces.length;
        avgSmooth /= n; avgNeutral /= n; avgSkinEven /= n; avg3D /= n; avgNoseB /= n; avgKeep /= n;
        avgWhiten /= n; avgClear /= n; avgRosy /= n; avgTemp /= n; avgBodySync /= n;
        avgDark /= n; avgNaso /= n; avgFh /= n; avgNk /= n;
        avgShine /= n; avgEye /= n; avgRedEye /= n; avgTeeth /= n; avgBlemish /= n; avgSens /= n; avgFw = sumW / n;
      } else if (!showOriginal) {
        // 无正脸（背影/全身照）时回退读取全局肤质与肤色参数
        avgSmooth = skinCurve(bodyParams.skinSmooth) * bodyMaster;
        avgNeutral = skinCurve(bodyParams.neutralGray) * bodyMaster;
        avgSkinEven = skinCurve(bodyParams.skinEven) * bodyMaster;
        avgWhiten = skinCurve(bodyParams.skinWhiten) * bodyMaster;
        avgClear = skinCurve(bodyParams.skinClear) * bodyMaster;
        avgRosy = skinCurve(bodyParams.skinRosy) * bodyMaster;
        avgTemp = (bodyParams.skinTemp / 100) * bodyMaster;
        avgBodySync = (bodyParams.skinBodySync == null ? 80 : bodyParams.skinBodySync) / 100;
        avgShine = skinCurve(bodyParams.deShine) * bodyMaster;
        avgKeep = bodyParams.textureKeep || 72;
        avgSens = bodyParams.blemishSens || 50;
      } else {
        avgKeep = bodyParams.textureKeep || 72;
        avgSens = bodyParams.blemishSens || 50;
      }

      this._uSpots.fill(0);
      let spotCount = 0;
      if (!showOriginal && blemishes.length) {
        const activeSpots = filterActiveSpots(blemishes, avgSens);
        for (const sp of activeSpots) {
          if (spotCount >= MAX_SPOTS) break;
          if (!sp.manual && avgBlemish <= 0.005) continue;
          this._uSpots[spotCount * 4] = sp.x * aspect;
          this._uSpots[spotCount * 4 + 1] = sp.y;
          this._uSpots[spotCount * 4 + 2] = Math.max(0.003, sp.r * aspect);
          this._uSpots[spotCount * 4 + 3] = sp.manual ? 1.0 : 0.0;
          spotCount++;
        }
      }

      const bodySmoothVal = showOriginal ? 0 : skinCurve(bodyParams.bodySkinSmooth) * bodyMaster;
      const needRetouch = !showOriginal && (
        spotCount > 0 ||
        this.hasRestoreMask ||
        avgSmooth > 0.001 || avgNeutral > 0.001 || avgSkinEven > 0.001 ||
        avg3D > 0.001 || avgNoseB > 0.001 || bodySmoothVal > 0.001 ||
        avgWhiten > 0.001 || avgClear > 0.001 || avgRosy > 0.001 || Math.abs(avgTemp) > 0.001 ||
        avgDark > 0.001 || avgNaso > 0.001 || avgFh > 0.001 || avgNk > 0.001 ||
        avgShine > 0.001 || avgEye > 0.001 || avgRedEye > 0.001 || avgTeeth > 0.001
      );

      if (!needRetouch) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, rw, rh);
        gl.useProgram(this.progBlit);
        gl.uniform1f(this.locBlit.uFlipY, 1.0);
        gl.uniform1i(this.locBlit.uTex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, needWarp ? this.texWarp : this.texSrc);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        gl.bindVertexArray(null);
        return { legStretch, warpCount: warps.length, spotCount: 0, renderW: rw, renderH: rh, bypassedWarp: !needWarp, cachedWarp, bypassedRetouch: true };
      }

      const lr = this.locRetouch;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, rw, rh);
      gl.useProgram(this.progRetouch);
      gl.uniform1f(lr.uFlipY, 1.0);
      gl.uniform2f(lr.uTexel, 1.0 / rw, 1.0 / rh);
      gl.uniform1f(lr.uAspect, aspect);
      gl.uniform1f(lr.uFaceRadius, Math.max(0.06, avgFw * aspect));
      gl.uniform1f(lr.uHasRestoreMask, (!showOriginal && this.hasRestoreMask) ? 1.0 : 0.0);
      gl.uniform1f(lr.uBlemishHeal, showOriginal ? 0 : avgBlemish);
      gl.uniform1i(lr.uSpotCount, spotCount);
      gl.uniform4fv(lr.uSpots, this._uSpots);
      gl.uniform1f(lr.uSkinSmooth, showOriginal ? 0 : avgSmooth);
      gl.uniform1f(lr.uNeutralGray, showOriginal ? 0 : avgNeutral);
      gl.uniform1f(lr.uSkinEven, showOriginal ? 0 : avgSkinEven);
      gl.uniform1f(lr.uFace3D, showOriginal ? 0 : avg3D);
      gl.uniform1f(lr.uNoseBridge, showOriginal ? 0 : avgNoseB);
      gl.uniform1f(lr.uBodySkinSmooth, bodySmoothVal);
      gl.uniform1f(lr.uTextureKeep, avgKeep / 100);
      gl.uniform1f(lr.uSkinWhiten, showOriginal ? 0 : avgWhiten);
      gl.uniform1f(lr.uSkinClear, showOriginal ? 0 : avgClear);
      gl.uniform1f(lr.uSkinRosy, showOriginal ? 0 : avgRosy);
      gl.uniform1f(lr.uSkinTemp, showOriginal ? 0 : avgTemp);
      gl.uniform1f(lr.uSkinBodySync, avgBodySync);
      gl.uniform1f(lr.uDarkCircles, showOriginal ? 0 : avgDark);
      gl.uniform1f(lr.uNasolabial, showOriginal ? 0 : avgNaso);
      gl.uniform1f(lr.uForeheadLines, showOriginal ? 0 : avgFh);
      gl.uniform1f(lr.uNeckLines, showOriginal ? 0 : avgNk);
      gl.uniform1f(lr.uDeShine, showOriginal ? 0 : avgShine);
      gl.uniform1f(lr.uEyeBrighten, showOriginal ? 0 : avgEye);
      gl.uniform1f(lr.uRedEyeClean, showOriginal ? 0 : avgRedEye);
      gl.uniform1f(lr.uTeethWhiten, showOriginal ? 0 : avgTeeth);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, needWarp ? this.texWarp : this.texSrc);
      gl.uniform1i(lr.uWarped, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask1);
      gl.uniform1i(lr.uMask1, 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask2);
      gl.uniform1i(lr.uMask2, 2);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.texMask3);
      gl.uniform1i(lr.uMask3, 3);
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, this.texRestore);
      gl.uniform1i(lr.uRestoreMask, 4);
      gl.activeTexture(gl.TEXTURE5);
      gl.bindTexture(gl.TEXTURE_2D, this.texSrc);
      gl.uniform1i(lr.uOrigSrc, 5);

      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindVertexArray(null);
      return { legStretch, warpCount: warps.length, spotCount, renderW: rw, renderH: rh, bypassedWarp: !needWarp, cachedWarp, bypassedRetouch: false };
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
      try { gl.deleteTexture(this.texMask3); } catch (e) {}
      try { gl.deleteTexture(this.texRestore); } catch (e) {}
      try { gl.deleteTexture(this.texWarp); } catch (e) {}
      try { gl.deleteFramebuffer(this.fboWarp); } catch (e) {}
      try { gl.deleteBuffer(this.vbo); } catch (e) {}
      try { gl.deleteVertexArray(this.vao); } catch (e) {}
      try { gl.deleteProgram(this.progWarp); } catch (e) {}
      try { gl.deleteProgram(this.progRetouch); } catch (e) {}
      try { gl.deleteProgram(this.progBlit); } catch (e) {}
      // 导出用的临时全尺寸上下文用完即释放，避免多次「回贴 PS」后撞到浏览器 WebGL 上下文数量上限
      try { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); } catch (e) {}
    }
  }

  function renderFullResolution(imageEl, faces, paramsForFace, masks, opts) {
    const c = document.createElement('canvas');
    const r = new PortraitWebGLRenderer(c);
    const o = opts || {};
    let createdMasks = null;
    try {
      const imgW = imageEl.naturalWidth || imageEl.width;
      const imgH = imageEl.naturalHeight || imageEl.height;
      const useMasks = masks || (createdMasks = buildPhotoMasks(imgW, imgH, faces, o.seg || null));
      r.uploadSource(imageEl, useMasks.mask1, useMasks.mask2, undefined, useMasks.mask3);
      let restC = null;
      if (o.restoreDabs && o.restoreDabs.length) {
        restC = buildRestoreMaskCanvas(imgW, imgH, o.restoreDabs);
        r.updateRestoreMask(restC);
      } else {
        r.updateRestoreMask(null);
      }
      const info = r.render(faces, paramsForFace, {
        original: false,
        poses: o.poses || [],
        bodyParams: o.bodyParams || {},
        blemishes: o.blemishes || [],
        manualWarps: o.manualWarps || [],
      });
      if (restC) { restC.width = 0; restC.height = 0; }
      return { dataUrl: r.toDataUrl('image/png'), legStretch: info && info.legStretch };
    } finally {
      if (createdMasks) {
        for (const mc of [createdMasks.mask1, createdMasks.mask2, createdMasks.mask3]) {
          if (mc) { mc.width = 0; mc.height = 0; }
        }
      }
      r.dispose();
    }
  }

  window.PortraitEngine = {
    DEFAULT_PARAMS,
    NEUTRAL_KEYS,
    PARAM_GROUPS,
    PARAM_META,
    warpCurve,
    skinCurve,
    normParams,
    isParamsModified,
    hasBodyOrFullEdits,
    filterActiveSpots,
    initDetector,
    detectFaces,
    detectFaceInBox,
    faceIoU,
    detectPoses,
    segmentPortrait,
    detectBlemishes,
    buildPhotoMasks,
    buildRestoreMaskCanvas,
    exportFullResMaskDataUrl,
    buildMaskPreviewDataUrl,
    buildWarpPrimitives,
    PortraitWebGLRenderer,
    renderFullResolution,
    getDelegate: () => detectorDelegate,
    hasPose: () => poseReady,
    hasSeg: () => segReady,
    isReady: () => initDone && !!detector,
  };
})();
