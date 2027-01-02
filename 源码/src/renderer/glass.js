// 界面参数应用器：不透明度/主题色 实时可调
// 镜面引擎已退役——用户放弃模糊后，窗口原生透明即是零延迟的"纯透视玻璃"，
// 无需捕获流(显存归零)、无需捕获隐身(截图工具恢复正常拍到面板)
(function () {
  if (!window.yunjing || !window.yunjing.getConfig) return;
  try {

  // ---------- 盲人修图模式：肌肉记忆党的极简界面（去文字标注/悬停提示/气泡名） ----------
  // 悬停提示是title属性，CSS藏不掉：摘掉并把原文存进data-otitle，切回新手模式时原样还原；
  // 动态新建的元素靠2秒兜底轮询补摘
  let blindTimer = null;
  function stripTitles() {
    document.querySelectorAll('[title]').forEach((el) => {
      if (!el.dataset.otitle) el.dataset.otitle = el.getAttribute('title');
      el.removeAttribute('title');
    });
  }
  function applyBlindMode(on) {
    if (/hub\.html$/.test(location.pathname)) return;   // 控制台不受盲人模式影响（气泡名/logo/提示全保留）
    document.body.classList.toggle('blindmode', on);
    clearInterval(blindTimer);
    blindTimer = null;
    if (on) {
      stripTitles();
      blindTimer = setInterval(stripTitles, 2000);
    } else {
      document.querySelectorAll('[data-otitle]').forEach((el) => {
        el.setAttribute('title', el.dataset.otitle);
        delete el.dataset.otitle;
      });
    }
  }

  // ---------- 背景图片/视频（0906设置项）：挂在.lg首子，玻璃底之上、内容之下；路径直引file://，视频静音循环 ----------
  // 球页豁免（球是主题色玻璃球不铺图）；同一路径只建一次媒体元素，滑杆只改opacity
  let bgEl = null, bgSrc = '';
  function applyBgMedia(ui) {
    if (/(ball|island)\.html$/.test(location.pathname)) return;
    const lg = document.querySelector('.lg');
    if (!lg) return;
    const file = (ui && typeof ui.bgFile === 'string') ? ui.bgFile : '';
    const op = (ui && ui.bgOpacity != null) ? Math.max(0, Math.min(1, Number(ui.bgOpacity))) : 0.6;
    if (!file) {
      if (bgEl) { bgEl.remove(); bgEl = null; bgSrc = ''; }
      return;
    }
    if (!bgEl) {
      bgEl = document.createElement('div');
      bgEl.className = 'bgMedia';
      lg.insertBefore(bgEl, lg.firstChild);
    }
    bgEl.style.opacity = String(op);
    if (file === bgSrc) return;
    bgSrc = file;
    // 中文/空格路径encodeURI；#和?不在encodeURI范围内要单独转，否则被当成URL片段/查询串
    const url = 'file:///' + encodeURI(file.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F');
    const isVideo = /\.(mp4|webm|mov|m4v)$/i.test(file);
    bgEl.innerHTML = '';
    const m = document.createElement(isVideo ? 'video' : 'img');
    if (isVideo) {
      m.muted = true; m.loop = true; m.autoplay = true; m.playsInline = true;
      m.setAttribute('disablepictureinpicture', '');
    }
    m.src = url;
    bgEl.appendChild(m);
    if (isVideo) { try { m.play().catch(() => {}); } catch (e) {} }
  }

  function applyUI(ui) {
    if (!ui) return;
    const r = document.documentElement.style;
    if (ui.tint != null) r.setProperty('--mirror-tint', String(ui.tint));
    if (ui.accent) r.setProperty('--accent', ui.accent);
    if (ui.psBase) r.setProperty('--ps-base', ui.psBase);   // 「跟随PS」主题的自适应底色
    if (ui.cardRadius != null) {
      const rad = Math.max(6, Math.min(28, Number(ui.cardRadius) || 20));
      r.setProperty('--r-card', rad + 'px');
      r.setProperty('--r-sec', Math.max(6, Math.round(rad * 0.68)) + 'px');
    }
    if (ui.borderGlow != null) {
      const gl = Math.max(0, Math.min(100, Number(ui.borderGlow))) / 100;
      r.setProperty('--border-glow', String(gl));
    }
    // 底板风格（classic/frost/gradient/sharp/glacier/leica...），theme.css按data-style整套换材质
    document.documentElement.setAttribute('data-style', ui.style || 'classic');
    userFontScale = (Number(ui.fontScale) || 100) / 100;   // 文字大小滑杆（0905）
    applyBlindMode(ui.uiMode === 'blind');
    applyConstFont(ui.uiMode !== 'blind');
    applyBgMedia(ui);
  }
  window.yunjing.getConfig().then((c) => applyUI(c.ui)).catch(() => {});
  if (window.yunjing.onUIVars) window.yunjing.onUIVars(applyUI);

  // ---------- 字体缩放系统（云景 X1.00：全卡统一像素排版） ----------
  // 主进程把每个窗口的 Electron zoom 固定成界面字号比例 G（字、按钮、行高、留白都乘 G）。
  // 渲染层只做两件事：
  //   1) 把样式表/内联的 px 字号改写成 calc(Npx * var(--fz))，现在 --fz 恒为 1（不再单独把字撑大）；
  //   2) --fzv 设成 G，让少数用 vw 的标题也按同一比例放大（窗口等比缩小不再把字缩糊）。
  // 这样窗口拉大拉小只是可视区域变化/重排，调界面字号才是整卡等比放大，不会再出现字撑破按钮。
  let fontRewritten = false;
  function rewriteFontRules() {
    if (fontRewritten) return;
    fontRewritten = true;
    // ⚠坑65：新Chromium支持CSS嵌套后，普通CSSStyleRule也带cssRules属性——
    // 用"有cssRules=分组规则"分流会把每条规则都当分组跳过（0改写0报错，特性静默全灭）。
    // 正解：先处理自身style再递归子规则；逐条try包住，单条失败不连坐全表
    const walk = (rule) => {
      const st = rule.style;
      if (st) {
        try {
          const fz = st.fontSize;
          if (fz) {
            if (/^[0-9.]+px$/.test(fz)) st.fontSize = 'calc(' + fz + ' * var(--fz, 1))';
            else if (/^[0-9.]+vw$/.test(fz)) st.fontSize = 'calc(' + fz + ' * var(--fzv, 1))';
          }
        } catch (e3) {}
      }
      if (rule.cssRules && rule.cssRules.length) { for (const r of rule.cssRules) walk(r); }
    };
    try {
      for (const sheet of document.styleSheets) {
        let rules = null;
        try { rules = sheet.cssRules; } catch (e2) { continue; }
        for (const rule of rules) walk(rule);
      }
    } catch (e) {}
    watchInlineFonts();
  }
  // 云景：内联 style 与脚本动态插入节点的 px 字号也改写成 calc(Npx * var(--fz))——
  // 之前只改样式表规则，style="font-size:10.5px" 的小字和动态空状态永远是固定大小。
  let inlineFontObs = null;
  function rewriteInlineFont(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.style) {
      const fz = node.style.fontSize;
      if (fz && /^[0-9.]+px$/.test(fz)) node.style.fontSize = 'calc(' + fz + ' * var(--fz, 1))';
    }
    if (node.querySelectorAll) {
      node.querySelectorAll('[style]').forEach((el) => {
        const f2 = el.style && el.style.fontSize;
        if (f2 && /^[0-9.]+px$/.test(f2)) el.style.fontSize = 'calc(' + f2 + ' * var(--fz, 1))';
      });
    }
  }
  function watchInlineFonts() {
    if (inlineFontObs || !document.body) return;
    rewriteInlineFont(document.body);
    inlineFontObs = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === 'attributes') rewriteInlineFont(m.target);
        else if (m.addedNodes) for (const n of m.addedNodes) rewriteInlineFont(n);
      }
    });
    inlineFontObs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  }
  let constFontOn = false, lastZi = 1, userFontScale = 1, lastFit = 1;
  function updateFzVars() {
    if (/ball\.html$/.test(location.pathname)) return;   // 球窗无正文文字
    rewriteFontRules();
    // lastZi 来自主进程实际生效的界面缩放（--zi = 1 / 界面字号比例 G）
    const g = Math.max(0.5, Math.min(2.5, 1 / (Number(lastZi) || 1)));
    const r = document.documentElement.style;
    r.setProperty('--fzv', String(g));
    r.setProperty('--fz', '1');       // 字与控件已同乘 Electron zoom，不再二次放大字号
    r.setProperty('--fit', '1');      // 旧四边拉伸字号系数退役，统一走界面字号
  }
  function applyConstFont(on) {
    constFontOn = !!on;
    updateFzVars();
  }

  // 缩放反向补偿变量：--zi = 1/zoom，配合 calc(Npx * var(--zi,1)) 让元素在等比缩放下保持视觉尺寸恒定
  if (window.yunjing.onZoomVar) {
    window.yunjing.onZoomVar((z) => {
      lastZi = 1 / (Number(z) || 1);
      document.documentElement.style.setProperty('--zi', String(lastZi));
      updateFzVars();
    });
  }
  if (window.yunjing.onFitVar) {
    window.yunjing.onFitVar((f) => {
      lastFit = Math.max(0.5, Math.min(2.0, Number(f) || 1));
      updateFzVars();
    });
  }

  // ---------- 页面身份（关闭钮/盲人模式/热区豁免都要用） ----------
  const isBallPage = /ball\.html$/.test(location.pathname);
  const isHubPage = /hub\.html$/.test(location.pathname);
  // 交互门禁唯一出口在主进程windows.js的canLayout()：渲染端一律直接发起拖/缩请求，
  // 由主进程统一裁决（锁定=拒绝）——渲染端不再持有第二份门禁规则

  // ---------- 武装机制：本卡=武装模块时整卡边缘持续发光 ----------
  // 页面body标 data-arm-id="模块id" 即接入：卡内任何调节(input/change/滚轮/特定点击)自动上报武装
  const armId = document.body.dataset.armId;
  if (armId && window.yunjing.armModule) {
    let armedOn = false;
    function applyArmed(a) {
      const lg = document.querySelector('.lg');
      if (!lg) return;
      let ring = lg.querySelector(':scope > .armring');
      const on = !!(a && a.id === armId);
      if (on) {
        if (!ring) {
          ring = document.createElement('div');
          ring.className = 'glowring armring';   // 专属armPulse常亮脉冲（不挂loop的全灭渐隐）
          lg.appendChild(ring);
        }
        // 上装爆闪（0905用户裁定）：只在"未武装→武装"翻转沿闪一次——
        // 卡内每次调节都重播同id武装广播，不做沿判定=打字一下闪一下
        if (!armedOn) {
          const b = document.createElement('div');
          b.className = 'armburst';
          b.addEventListener('animationend', () => b.remove());
          lg.appendChild(b);
          setTimeout(() => { try { b.remove(); } catch (e) {} }, 1200);   // 动画事件丢失兜底
        }
      } else if (ring) {
        ring.remove();
      }
      armedOn = on;
    }
    window.yunjing.getArmed && window.yunjing.getArmed().then(applyArmed);
    if (window.yunjing.onArmed) window.yunjing.onArmed(applyArmed);

    // 调节即武装：输入/改动/滚轮任何表单与交互元素都算
    // ⚠只认真实用户事件——代码dispatchEvent的合成事件isTrusted=false，不得抢武装
    const arm = (e) => {
      if (e && e.isTrusted === false) return;
      window.yunjing.armModule(armId);
    };
    document.addEventListener('input', arm, true);
    document.addEventListener('change', arm, true);
    document.addEventListener('wheel', (e) => {
      // 只有落在交互元素上的滚轮才算调节（列表滚动不算）
      if (e.target.closest('input, select, .pill, .pslider, #carousel, #cntPill, .switch, canvas, [data-arm]')) arm(e);
    }, true);
    document.addEventListener('click', (e) => {
      // 点交互元素算调节（含点进输入框）；点标题栏/空白不算
      if (e.target.closest('button, input, textarea, select, .pill, .fx-el, .row, .switch, .heart, .gpill, canvas, [data-arm]')) arm(e);
    }, true);
  }

  // ---------- 免抢焦点模式：窗口默认不可聚焦（点按钮/滑块不夺PS焦点） ----------
  // 点进输入类控件→临时开聚焦打字；焦点离开输入控件→立即释放（PS快捷键无缝恢复）
  if (window.yunjing.wantFocus) {
    const needsKb = (el) => el && el.closest && el.closest('input, textarea, select, [contenteditable]');
    // 释放要留150ms缓冲再核实：中文输入法按Shift切换时会瞬时失焦又回来，
    // 立刻释放会把窗口变不可聚焦→系统把焦点甩给旁边按钮，表现为"切中文后打不了字"
    let wfRelease = null;
    let wfOn = false;   // 渲染端也做幂等：已在聚焦态就不再重发（防IPC风暴）
    const holdFocus = () => {
      clearTimeout(wfRelease);
      wfRelease = null;
      if (!wfOn) { wfOn = true; window.yunjing.wantFocus(true); }
    };
    document.addEventListener('pointerdown', (e) => {
      if (needsKb(e.target)) holdFocus();
    }, true);
    document.addEventListener('focusin', (e) => {
      if (needsKb(e.target)) holdFocus();
    });
    document.addEventListener('focusout', (e) => {
      if (needsKb(e.target) && !needsKb(e.relatedTarget)) {
        clearTimeout(wfRelease);
        wfRelease = setTimeout(() => {
          wfRelease = null;
          // ⚠activeElement在窗口失焦后仍陈旧指向输入框（老坑21）：必须配hasFocus双条件，
          // 只有"窗口仍聚焦且焦点真在输入控件上"才算还在打字，否则照常释放还给PS
          if (!(document.hasFocus() && needsKb(document.activeElement))) {
            wfOn = false;
            window.yunjing.wantFocus(false);
          }
        }, 150);
      }
    });
  }

  // ---------- 堆牌（0906）：被压卡只露标题条——悬停抽出发光 / 点击切牌 / 前卡投影画在自己身上 ----------
  // 主进程按几何摆窗与排z序；这里只管：deckbehind状态类、投影层、悬停/点击手势、武装呼吸、锁定热区
  let deckBehind = false;
  if (window.yunjing.onStackState) {
    const sst = document.createElement('style');
    sst.textContent = [
      // 前卡压上来的投影：画在被压卡自己露出的标题条底部（跨窗口画不了真投影，这是"看着真"的做法）
      // 覆盖完整标题条(48px)+前卡底下的尾巴(40 DIP=40×--zi CSS px)：默认露24px，悬停抽出后整条可读；
      // 阴影从24px就开始压深（默认态也要有被压感），抽出后渐变自然过渡
      '.deckshade { position: absolute; left: 0; right: 0; top: 0; height: calc(48px + 40px * var(--zi, 1)); border-radius: inherit; pointer-events: none; z-index: 5;',
      '  background: linear-gradient(to bottom, rgba(0,0,0,0) 12px, rgba(0,0,0,0.16) 24px, rgba(0,0,0,0.30) 44px, rgba(0,0,0,0.44) 48px, rgba(0,0,0,0.52) 100%); }',
      'body.deckbehind #head { cursor: pointer; }',
      'body.deckbehind #head .title { transition: color 0.15s; }',
      // 被压卡=纯标题条：窗口已收成一条（主进程），条上的按钮/输入框一律失活、关闭钮/缩放手柄藏起、
      // 条以下的正文不画（半透明前卡会把它透出来）；底角改直角——条的下缘正好接在前卡玻璃顶边上
      'body.deckbehind #head .hbtn, body.deckbehind #head input, body.deckbehind #head select, body.deckbehind #head button, body.deckbehind #head textarea, body.deckbehind #head [data-pass] { pointer-events: none !important; opacity: 0.55; }',
      'body.deckbehind .lg-close, body.deckbehind .lg-grip, body.deckbehind .lg-edge { display: none !important; }',
      'body.deckbehind .lg > *:not(#head):not(.deckshade):not(.glowring):not(.armburst):not(.bgMedia) { visibility: hidden; }',
      'body.deckbehind .lg { border-bottom-left-radius: 0 !important; border-bottom-right-radius: 0 !important; }',
      // 武装成员被压在堆里：它的标题logo+字主题色呼吸，提示"武装在这张"
      'body.deckbehind.deckarmed #head .title, body.deckbehind.deckarmed #head .title svg { color: var(--accent-text); animation: deckArmed 1.3s ease-in-out infinite; }',
      '@keyframes deckArmed { 0%, 100% { opacity: 0.55; } 50% { opacity: 1; } }',
      // 入堆滑入（缩0.96弹回）/ 被压堆微沉
      '.lg.fusein { animation: deckFuseIn 0.2s cubic-bezier(0.34, 1.4, 0.64, 1); }',
      '@keyframes deckFuseIn { 0% { transform: scale(0.96); } 100% { transform: scale(1); } }',
      '.lg.deckbump { animation: deckBump 0.22s ease-out; }',
      '@keyframes deckBump { 0% { transform: translateY(0); } 45% { transform: translateY(3px); } 100% { transform: translateY(0); } }',
    ].join('\n');
    document.head.appendChild(sst);

    let stackState = null;
    let armedNow = null;
    let hovering = false;
    function applyDeck() {
      const lg = document.querySelector('.lg');
      deckBehind = !!(stackState && stackState.inStack && stackState.behind);
      document.body.classList.toggle('deckbehind', deckBehind);
      // 本卡被压着且正是武装模块 → 标题条主题色呼吸（提示"武装在这张"）
      document.body.classList.toggle('deckarmed', deckBehind && !!armedNow && armedNow === document.body.dataset.armId);
      if (!lg) return;
      let sh = lg.querySelector(':scope > .deckshade');
      if (deckBehind) {
        if (!sh) { sh = document.createElement('div'); sh.className = 'deckshade'; lg.appendChild(sh); }
      } else if (sh) sh.remove();
      if (!deckBehind && hovering) { hovering = false; hoverRing(false); }
    }
    // 悬停亮环（本地即时）+ 通知主进程抽出/归位
    function hoverRing(on) {
      const lg = document.querySelector('.lg');
      if (!lg) return;
      let ring = lg.querySelector(':scope > .deckhover');
      if (on) {
        if (!ring) { ring = document.createElement('div'); ring.className = 'glowring deckhover holdglow'; lg.appendChild(ring); }
      } else if (ring) ring.remove();
    }
    // 被压卡只露标题条：光标进入本窗即=进入标题条（mouseover冒泡到document，合成/真实输入都触发；
    // mouseleave在根元素上捕获离开；按下拖动中不抽——拖动由主进程接管）
    const hoverOn = () => {
      if (!deckBehind || hovering) return;
      hovering = true;
      hoverRing(true);
      if (window.yunjing.deckHover) window.yunjing.deckHover(true);
    };
    const hoverOff = () => {
      if (!hovering) return;
      hovering = false;
      hoverRing(false);
      if (window.yunjing.deckHover) window.yunjing.deckHover(false);
    };
    document.addEventListener('mouseover', (e) => { if (!(e.buttons & 1)) hoverOn(); });
    document.documentElement.addEventListener('mouseleave', hoverOff);
    document.addEventListener('mouseout', (e) => { if (!e.relatedTarget) hoverOff(); });
    document.addEventListener('pointerdown', hoverOff, true);   // 按下=要拖或要切，先收回抽出态
    window.addEventListener('blur', hoverOff);
    window.__deckBehind = () => deckBehind;   // 标题栏手势判定用（下方磁吸拖动段）

    // 滚轮切牌（0907用户裁定，前提=绝不抢卡身正文的调参/滚列表）：只在三个"无主区"接管——
    //   ①被压卡（整窗只是一条标题条，控件全失活）  ②前卡的标题栏#head（从无滑块/列表）  ③按着Ctrl任意位置
    //   （Ctrl+滚轮本就被guardZoomKeys拦掉防Chromium缩放，是空位）。其余位置一律不碰。
    // 节流：一格滚轮切一张，150ms内多余的delta吞掉（高精度滚轮一次滚出十几个事件=一口气切穿整堆）
    let wheelCutAt = 0;
    document.addEventListener('wheel', (e) => {
      const inStack = stackState && stackState.inStack && stackState.total >= 2;
      if (!inStack) return;
      const onHead = !!e.target.closest('#head');
      if (!(deckBehind || onHead || e.ctrlKey)) return;
      e.preventDefault(); e.stopPropagation();
      const now = Date.now();
      if (now - wheelCutAt < 150) return;
      wheelCutAt = now;
      if (window.yunjing.deckWheel) window.yunjing.deckWheel(e.deltaY > 0 ? 1 : -1);
    }, { capture: true, passive: false });

    window.yunjing.onStackState((s) => { stackState = s; applyDeck(); });
    if (window.yunjing.getArmed) window.yunjing.getArmed().then((a) => { armedNow = a && a.id; applyDeck(); });
    if (window.yunjing.onArmed) window.yunjing.onArmed((a) => { armedNow = a && a.id; applyDeck(); });
  }

  // ---------- 收纳/释放特效 ----------
  // 收纳：pregather=全体发光+变大 → gather=快速螺旋卷入(内容缩小微旋)
  // 释放：主进程快速归位，落定后广播glow-all齐闪一次
  if (window.yunjing.onGatherFx) {
    const st = document.createElement('style');
    st.textContent = '.glowring.holdglow { opacity: 1 !important; animation: none !important; }';
    document.head.appendChild(st);

    function fxRing(lg) {
      let ring = lg.querySelector(':scope > .fxring');
      if (!ring) {
        ring = document.createElement('div');
        ring.className = 'glowring fxring';
        lg.appendChild(ring);
      }
      return ring;
    }
    window.yunjing.onGatherFx(({ mode, dur }) => {
      const lg = document.querySelector('.lg');
      if (!lg) return;
      lg.style.transformOrigin = '50% 50%';
      if (mode === 'pregather') {
        // 收回第一幕：边框亮起+整体胀大
        fxRing(lg).classList.add('holdglow');
        lg.style.transition = 'transform 170ms cubic-bezier(.34,1.56,.64,1)';
        lg.style.transform = 'scale(1.07)';
      } else if (mode === 'fusehint') {
        // 融合预览：持续亮环示意"松手即融合"（不做形变，拖动中不能抖）
        fxRing(lg).classList.add('holdglow');
      } else if (mode === 'fusein' || mode === 'bump') {
        // 堆牌：新成员滑入(缩0.96弹回) / 被压堆微沉一下；动画走class，结束自摘
        const ring = lg.querySelector(':scope > .fxring');
        if (ring) ring.remove();
        lg.style.transition = 'none'; lg.style.transform = '';
        const cls = mode === 'fusein' ? 'fusein' : 'deckbump';
        lg.classList.remove(cls); void lg.offsetWidth; lg.classList.add(cls);
        setTimeout(() => lg.classList.remove(cls), 260);
      } else if (mode === 'gather') {
        // 收回第二幕：随螺旋收缩旋转
        lg.style.transition = 'transform ' + dur + 'ms cubic-bezier(.6,0,.9,.4)';
        lg.style.transform = 'scale(0.38) rotate(-14deg)';
      } else {
        // reset
        lg.style.transition = 'none';
        lg.style.transform = '';
        const ring = lg.querySelector(':scope > .fxring');
        if (ring) ring.remove();
      }
    });
  }

  // ---------- 尿尿提醒：到点全体卡牌翻面快闪5下，点击任意卡背全体翻回 ----------
  if (window.yunjing.onPeeAlarm) {
    const ps = document.createElement('style');
    ps.textContent = [
      '.peeback { position: absolute; inset: 0; z-index: 9999; display: none; flex-direction: column;',
      ' align-items: center; justify-content: center; gap: 12px; border-radius: inherit; cursor: pointer;',
      ' padding: 18px; text-align: center;',
      ' background: linear-gradient(160deg, color-mix(in srgb, var(--accent) 32%, rgba(30,26,20,0.97)), rgba(18,16,12,0.99));',
      ' border: 1px solid var(--accent-border); }',
      '@keyframes peeBreath { 0%,100% { filter: brightness(1); } 50% { filter: brightness(1.5); } }',
      '.peeback.on { display: flex; animation: peeBreath 1.9s ease-in-out infinite; }',
      '.pb-big { font-size: 17px; font-weight: 800; color: var(--accent-text); letter-spacing: 1px; }',
      '.pb-small { font-size: 12px; color: #fff; opacity: 0.85; line-height: 1.7; }',
      '.pb-quote { font-size: 11px; color: var(--accent-text); opacity: 0.92; margin-top: 4px; letter-spacing: 0.5px; }',
    ].join('\n');
    document.head.appendChild(ps);

    let peeFlipped = false;
    function peeBack(lg) {
      let back = lg.querySelector(':scope > .peeback');
      if (!back) {
        back = document.createElement('div');
        back.className = 'peeback';
        back.innerHTML = '<div class="pb-big">云景AI提醒你该尿尿了！</div>'
          + '<div class="pb-small">修图虽好可不要贪杯喵，该休息一下了喵喵♥</div>'
          + '<div class="pb-quote"></div>';
        back.addEventListener('click', (e) => {
          e.stopPropagation();
          if (window.yunjing.peeAck) window.yunjing.peeAck();
        });
        lg.appendChild(back);
      }
      return back;
    }
    window.yunjing.onPeeAlarm((p) => {
      const lg = document.querySelector('.lg');
      if (!lg || peeFlipped) return;
      peeFlipped = true;
      const back = peeBack(lg);
      const q = back.querySelector('.pb-quote');
      if (q) q.textContent = (p && p.phrase) ? '「 ' + p.phrase + ' 」' : '';
      // 翻面：侧转90°→亮出卡背→转回→快闪5下
      lg.style.transition = 'transform 160ms ease-in';
      lg.style.transform = 'perspective(900px) rotateY(90deg)';
      setTimeout(() => {
        back.classList.add('on');   // 卡背常驻呼吸闪烁直到被点击
        lg.style.transition = 'transform 160ms ease-out';
        lg.style.transform = 'perspective(900px) rotateY(0deg)';
      }, 165);
    });
    window.yunjing.onPeeAlarmClear(() => {
      const lg = document.querySelector('.lg');
      if (!lg || !peeFlipped) return;
      peeFlipped = false;
      const back = lg.querySelector(':scope > .peeback');
      lg.style.transition = 'transform 160ms ease-in';
      lg.style.transform = 'perspective(900px) rotateY(90deg)';
      setTimeout(() => {
        if (back) back.classList.remove('on');
        lg.style.transition = 'transform 160ms ease-out';
        lg.style.transform = '';
      }, 165);
    });
  }

  // ---------- 释放落位全体发光：主进程广播glow-all → 卡片边框单次脉冲 ----------
  if (window.yunjing.onGlowAll) {
    window.yunjing.onGlowAll(() => {
      const lg = document.querySelector('.lg');
      if (!lg) return;
      let ring = lg.querySelector(':scope > .glowring');
      if (!ring) {
        ring = document.createElement('div');
        ring.className = 'glowring';
        lg.appendChild(ring);
      }
      ring.classList.remove('once');
      void ring.offsetWidth;   // 重启动画
      ring.classList.add('once');
    });
  }

  // ---------- 锁定模式按钮热区上报 ----------
  // 锁定时窗口整体穿透，只有这些矩形内的点击被窗口接收（主进程轮询判定）
  // ⚠球窗口豁免：球菜单自己上报菜单项热区，通用上报会每250ms把它覆盖掉（菜单点击时灵时不灵的元凶）；
  //   菜单关着时球走主进程的圆形判定，本来就不需要热区
  if (window.yunjing.setPassRects && !isBallPage) {
    let lockRectTimer = null;
    function reportPassRects() {
      // 锁定时放行的可点元素：原生控件 + canvas + 各卡片的交互类（气泡/胶囊/pill/列表行/开关/爱心/灯具格等）
      const sel = 'button, input, select, textarea, a, canvas, .hbtn, .lock-btn, .bubble, .gpill, .row, .heart, .fbtn, .pill, .switch, .sq, .fx-el, .cfollow, .chip, .fp-item, .tbtn, .slot, .gpr, .gin, .gout, .gx, #btnAddRef, #presetTrig, #presetList, #carousel, #cntPill, [data-pass]';
      const rects = [];
      document.querySelectorAll(sel).forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push({ x: r.x, y: r.y, w: r.width, h: r.height });
      });
      // 堆牌被压卡：露出的标题条要能点（切牌），锁定时也放行
      if (window.__deckBehind && window.__deckBehind()) {
        const h = document.getElementById('head');
        if (h) { const r = h.getBoundingClientRect(); if (r.width > 0) rects.push({ x: r.x, y: r.y, w: r.width, h: r.height }); }
      }
      window.yunjing.setPassRects(rects);
    }
    function setLockReporting(on) {
      document.body.classList.toggle('lockedon', !!on);   // 锁定时CSS隐藏缩放手柄（主进程同时拒绝grip）
      clearInterval(lockRectTimer);
      lockRectTimer = null;
      if (on) {
        reportPassRects();
        lockRectTimer = setInterval(reportPassRects, 250);   // 布局变化跟随
        document.addEventListener('click', reportPassRects, true);   // 点击后（如弹窗弹出）立即补报
      } else {
        document.removeEventListener('click', reportPassRects, true);
      }
    }
    window.yunjing.getConfig().then((c) => setLockReporting(!!c.locked)).catch(() => {});
    if (window.yunjing.onLockState) window.yunjing.onLockState(({ locked }) => setLockReporting(locked));
  }

  // ---------- 磁吸拖动：标题栏按住拖动（主进程采样鼠标并做窗口间吸附） ----------
  const head = document.getElementById('head');
  if (head && window.yunjing.dragStart) {
    head.addEventListener('pointerdown', (e) => {
      // 点在按钮/输入控件上不触发拖动
      if (e.target.closest('.hbtn') || e.target.closest('input') || e.target.closest('select') || e.target.closest('button')) return;
      if (e.button !== 0 && e.button !== 2) return;   // 只认左键/右键，中键不拖
      e.preventDefault();
      head.setPointerCapture(e.pointerId);
      // 两态模型：未锁定=随时可拖（锁定时主进程直接拒绝）；左键拖=整组联动移动；右键拖=单卡单独移动/拆出
      window.yunjing.dragStart(e.button === 2, e.screenX, e.screenY);
      // 堆牌：被压卡标题条"按下即松、没拖动"=切牌（拖动交主进程；监听挂window级，坑70）
      const sx = e.screenX, sy = e.screenY, btn = e.button;
      let moved = false, ended = false;
      const mv = (ev) => { if (Math.abs(ev.screenX - sx) + Math.abs(ev.screenY - sy) > 4) moved = true; };
      const end = () => {
        if (ended) return; ended = true;
        window.yunjing.dragEnd();
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        window.removeEventListener('blur', end);
        head.removeEventListener('lostpointercapture', end);
        if (!moved && btn === 0 && window.__deckBehind && window.__deckBehind() && window.yunjing.deckCut) window.yunjing.deckCut();
      };
      // ⚠setPointerCapture后pointerup/pointermove都定向到head(捕获元素)，window级收不到→dragEnd/切牌判定失效
      //  →主进程dragTimer一直拿光标坐标挪窗=卡牌失控跟着鼠标飞(0907 bug5)。head上move/up/cancel/lostpointercapture兜底。
      head.addEventListener('pointermove', mv);
      head.addEventListener('pointerup', end);
      head.addEventListener('pointercancel', end);
      head.addEventListener('lostpointercapture', end);
      window.addEventListener('pointermove', mv);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      window.addEventListener('blur', end);          // 拖动中切窗/失焦也一定收尾，卡牌不会粘着鼠标飞
    });
    head.addEventListener('contextmenu', (e) => e.preventDefault());   // 右键用于摘走，屏蔽菜单

    // ---------- 全卡拖拽：按住任意"非交互"区域=左键拖动整卡 ----------
    // 起因：窗口顶边探出屏幕后标题栏抓不到=卡片永远拖不回来；现在任意可见处都是把手
    // 排除清单=原生控件+各卡自定义拖动区(气泡拖出/灯光画布/取色盘/转盘)+可选文字+缩放手柄
    const NODRAG = [
      'button', 'input', 'textarea', 'select', 'a', 'canvas', '[contenteditable]',
      '#head', '.lg-grip', '.lg-edge', '.peeback', '.msg-content', '[data-pass]', '[data-nodrag]',
      '.hbtn', '.lock-btn', '.bubble', '.gpill', '.row', '.heart', '.fbtn', '.pill', '.switch', '.sq',
      '.fx-el', '.cfollow', '.chip', '.fp-item', '.tbtn', '.slot', '.pslider', '.gitem',
      '#sv', '#carousel', '#cntPill', '#presetTrig', '#presetList', '#btnAddRef', '#newMsgTip',
    ].join(', ');
    let bodyDragging = false, swallowClick = false, dSx = 0, dSy = 0, dMoved = false;
    document.addEventListener('pointerdown', (e) => {
      // 左键=整组联动移动；右键=单卡单独移动/拆出（与标题栏语义一致——forge这类标题窄、卡身大的卡右键才有地方按）
      if ((e.button !== 0 && e.button !== 2) || bodyDragging) return;
      if (e.target.closest(NODRAG)) return;
      try { if (getComputedStyle(e.target).userSelect === 'text') return; } catch {}
      e.preventDefault();
      bodyDragging = true; dMoved = false; dSx = e.screenX; dSy = e.screenY;
      window.yunjing.dragStart(e.button === 2, e.screenX, e.screenY);   // 锁定时主进程直接拒绝
      const move = (ev) => { if (Math.abs(ev.screenX - dSx) + Math.abs(ev.screenY - dSy) > 4) dMoved = true; };
      const end = () => {
        window.yunjing.dragEnd();
        bodyDragging = false;
        // 真拖动过才吞后续click，原地点击不吞（不影响正常点按）
        if (dMoved) { swallowClick = true; setTimeout(() => { swallowClick = false; }, 80); }
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        window.removeEventListener('blur', end);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      window.addEventListener('blur', end);   // 失焦结束整卡拖动，避免粘鼠标
    });
    // 右键拖过卡身后不弹上下文菜单（打光等卡自己的contextmenu逻辑在NODRAG区内，不受影响）
    document.addEventListener('contextmenu', (e) => {
      if (!e.target.closest(NODRAG)) e.preventDefault();
    });
    // 拖动释放瞬间的click吞掉，防止"抓着卡内空白拖完"误触点击逻辑
    document.addEventListener('click', (e) => {
      if (swallowClick) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }

  // ---------- 卡片本地关闭钮：每张卡自己就能收起，不用回控制台（Beta反馈P2第9条） ----------
  // 悬停标题栏才现身的弱化×；hub有自己的收起钮、球没有标题栏，都跳过
  (function () {
    const h = document.getElementById('head');
    if (!h || isHubPage || isBallPage || !window.yunjing.closeSelf) return;
    const cb = document.createElement('div');
    cb.className = 'hbtn lg-close';
    cb.innerHTML = '×';
    cb.title = '关闭卡片';
    cb.setAttribute('data-pass', '');   // 穿透模式放行
    cb.addEventListener('click', (e) => { e.stopPropagation(); window.yunjing.closeSelf(); });
    h.appendChild(cb);
  })();

  // ---------- 自绘缩放手柄（透明窗口没有系统边缘拖拽） ----------
  // 角部圆钮=等比缩放；右边缘=自由拉宽；下边缘=自由拉高（内容重排）
  const root = document.querySelector('.lg');
  if (root && window.yunjing.gripStart) {
    function makeHandle(el, mode) {
      let active = false;
      const done = () => {
        if (!active) return;
        active = false;
        window.yunjing.gripEnd();
        window.removeEventListener('pointerup', done);
        window.removeEventListener('pointercancel', done);
      };
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.setPointerCapture(e.pointerId);
        active = true;
        window.yunjing.gripStart(mode);   // 拖动量由主进程轮询鼠标自采，页面只发开始/结束
        // ⚠0907 bug5"鼠标不按按钮却跟着鼠标动"：若用户拖出窗口/系统抢占指针捕获，pointerup
        //  只定向到捕获元素el、或根本不发→gripEnd永不调用→主进程gripTimer一直用光标坐标挪窗=卡牌失控。
        //  三层兜底：el的up/cancel(主通道) + window级up/cancel + lostpointercapture，保证会话一定终结。
        window.addEventListener('pointerup', done);
        window.addEventListener('pointercancel', done);
      });
      el.addEventListener('pointerup', done);
      el.addEventListener('pointercancel', done);
      el.addEventListener('lostpointercapture', done);
      // 挂body(窗口视图层)而非.lg：缩放手柄定位在窗口最外沿的透明边距区(12px)，
      // 不覆盖.lg内容——否则拉伸热区(z-index:5)会压住排到边缘的滑块/按钮(0907 bug8"拉伸框和滑块重叠点不到")，
      // 且用户能自由拖窗口边缘(0907 bug7)。CSS用fixed定位到窗口四边/右下角。
      document.body.appendChild(el);
    }

    // X1.00(C1)：四个角都是等比缩放热区（原来只有右下角，左上/右上/左下 40×40 是死区，一按就变成拖整卡）
    const grip = document.createElement('div');
    grip.className = 'lg-grip lg-grip-br';
    grip.title = '按住拖动：等比缩放';
    makeHandle(grip, 'corner');

    const gripTL = document.createElement('div');
    gripTL.className = 'lg-grip lg-grip-tl';
    gripTL.title = '按住拖动：等比缩放';
    makeHandle(gripTL, 'corner-tl');

    const gripTR = document.createElement('div');
    gripTR.className = 'lg-grip lg-grip-tr';
    gripTR.title = '按住拖动：等比缩放';
    makeHandle(gripTR, 'corner-tr');

    const gripBL = document.createElement('div');
    gripBL.className = 'lg-grip lg-grip-bl';
    gripBL.title = '按住拖动：等比缩放';
    makeHandle(gripBL, 'corner-bl');

    // 四边自由拉伸（0907#1修正：b/t恢复整条单段——拆左右两角分段会连卡片中间区域的上下边
    //   都没有手柄=只能横向拉伸没法上下拉伸。手柄在窗口外沿12px透明区，(content在inset:12px内)不盖滚动条）
    const er = document.createElement('div');
    er.className = 'lg-edge lg-edge-r';
    er.title = '按住拖动：调整宽度';
    makeHandle(er, 'right');

    const el = document.createElement('div');
    el.className = 'lg-edge lg-edge-l';
    el.title = '按住拖动：调整宽度';
    makeHandle(el, 'left');

    const eb = document.createElement('div');
    eb.className = 'lg-edge lg-edge-b';
    eb.title = '按住拖动：调整高度';
    makeHandle(eb, 'bottom');

    const et = document.createElement('div');
    et.className = 'lg-edge lg-edge-t';
    et.title = '按住拖动：调整高度';
    makeHandle(et, 'top');
  }
  } catch (e) {
    // 任何窗口的glass.js运行时错误都落诊断日志（不然拖动/缩放悄悄失效很难排查）
    try { window.yunjing.glassLog('[glass.js异常] ' + location.pathname.split('/').pop() + ' → ' + (e && e.message)); } catch (_) {}
  }
})();
