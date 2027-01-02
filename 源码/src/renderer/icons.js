// 云景 3.0 专属图标库：Duotone 双色微面几何风（原创设计，彻底告别旧版单薄线描）
// 约定：fill="currentColor" fill-opacity="0.18" 半透明微面底 + stroke="currentColor" 利落几何主线，颜色由容器 color 驱动。
(function () {
  const S = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">';
  const E = '</svg>';
  const D = (d) => '<path d="' + d + '" fill="currentColor" fill-opacity="0.2" stroke="none"/>';
  const DR = (x, y, w, h, r) => '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + r + '" fill="currentColor" fill-opacity="0.18" stroke="none"/>';
  const DC = (cx, cy, r) => '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="currentColor" fill-opacity="0.2" stroke="none"/>';

  window.YUNJING_ICONS = {
    // 云景品牌标（方形微标）
    brand: S + '<image href="../yunjing-icon.png" x="0" y="0" width="24" height="24" preserveAspectRatio="xMidYMid meet"/>' + E,

    // AI 生图：圆角取景画框 + 双层四角星芒（替换老魔法棒）
    'ai-gen': S
      + DR(3, 4, 15, 15, 4)
      + '<rect x="3" y="4" width="15" height="15" rx="4"/>'
      + '<circle cx="8" cy="9" r="1.5" fill="currentColor" stroke="none"/>'
      + '<path d="m4.5 16.5 3.6-3.8 2.8 2.6 2.6-2.4 3.5 3.6"/>'
      + '<path d="M19.2 2.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="currentColor" stroke="none"/>'
      + E,

    // 生图进度：双弧仪表环 + 中心亮核（替换老心电图折线）
    progress: S
      + DC(12, 12, 8.5)
      + '<path d="M12 3.5a8.5 8.5 0 1 1-7.4 4.3"/>'
      + '<path d="M12 7.5a4.5 4.5 0 1 1-3.9 2.3" stroke-opacity="0.75"/>'
      + '<circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>'
      + '<path d="M12 12 15.8 8.2"/>'
      + E,

    // 人像精修：光学四角框 + 柔润人像廓形 + 精修星点
    portrait: S
      + DC(11.5, 9.2, 3.3)
      + '<path d="M6.4 18.8c.5-3 2.6-4.7 5.1-4.7s4.6 1.7 5.1 4.7Z" fill="currentColor" fill-opacity="0.18" stroke="none"/>'
      + '<path d="M3 7.5V5.5A2.5 2.5 0 0 1 5.5 3h2M21 7.5V5.5A2.5 2.5 0 0 0 18.5 3h-2M3 16.5v2A2.5 2.5 0 0 0 5.5 21h2M21 16.5v2a2.5 2.5 0 0 1-2.5 2h-2"/>'
      + '<circle cx="11.5" cy="9.2" r="3.1"/>'
      + '<path d="M6.6 18.5c.6-2.7 2.5-4.3 4.9-4.3s4.3 1.6 4.9 4.3"/>'
      + '<path d="M18.6 2.8l.6 1.7 1.7.6-1.7.6-.6 1.7-.6-1.7-1.7-.6 1.7-.6z" fill="currentColor" stroke="none"/>'
      + E,

    // AI 对话：双层圆角对话气泡 + 智慧星点
    chat: S
      + DR(3, 4, 15, 11.5, 4)
      + '<path d="M7 15.5h8a4 4 0 0 0 4-4V7.5a3.5 3.5 0 0 0-3.5-3.5h-9A3.5 3.5 0 0 0 3 7.5v8.5l4-2.5"/>'
      + '<path d="M13 18.5h5l3 2.2v-5.7a2.5 2.5 0 0 0-2-2.4" stroke-opacity="0.72"/>'
      + '<path d="M11 7.2l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7z" fill="currentColor" stroke="none"/>'
      + E,

    // 提示词库：叠层灵感索引卡（替换老翻开的书）
    prompts: S
      + '<rect x="6.5" y="3" width="14" height="15" rx="3" stroke-opacity="0.55"/>'
      + DR(3.5, 6.5, 14, 14.5, 3.2)
      + '<rect x="3.5" y="6.5" width="14" height="14.5" rx="3.2"/>'
      + '<line x1="7" y1="11.2" x2="14" y2="11.2"/>'
      + '<line x1="7" y1="14.8" x2="12" y2="14.8"/>'
      + '<circle cx="14.2" cy="17" r="1.1" fill="currentColor" stroke="none"/>'
      + E,

    // 配置后台：三行精密滑杆控制面板（清晰通透，不再糊成一团）
    settings: S
      + DR(3.5, 3.5, 17, 17, 5)
      + '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/>'
      + '<line x1="7.5" y1="8.5" x2="16.5" y2="8.5"/>'
      + '<circle cx="10" cy="8.5" r="1.4" fill="currentColor" stroke="none"/>'
      + '<line x1="7.5" y1="12" x2="16.5" y2="12"/>'
      + '<circle cx="14" cy="12" r="1.4" fill="currentColor" stroke="none"/>'
      + '<line x1="7.5" y1="15.5" x2="16.5" y2="15.5"/>'
      + '<circle cx="11.2" cy="15.5" r="1.4" fill="currentColor" stroke="none"/>'
      + E,

    // 自动修图：批处理循环轨道 + 闪星
    autofix: S
      + DR(4, 5, 16, 14, 3.5)
      + '<path d="M5 10.5A7 7 0 0 1 17.5 7l1.5 1.8"/>'
      + '<polyline points="15.5 8.8 19.2 8.8 19.2 5"/>'
      + '<path d="M19 13.5A7 7 0 0 1 6.5 17L5 15.2"/>'
      + '<polyline points="8.5 15.2 4.8 15.2 4.8 19"/>'
      + '<path d="M12 9.2l.9 2 2 .9-2 .9-.9 2-.9-2-2-.9 2-.9z" fill="currentColor" stroke="none"/>'
      + E,

    // 快捷预设：棱形快门脉冲徽标
    qpresets: S
      + D('M12 2.5 21 12l-9 9.5L3 12Z')
      + '<polygon points="12 2.8 20.8 12 12 21.2 3.2 12"/>'
      + '<path d="M13 7.3 8.5 12.6h3.2L11 16.8l4.6-5.5h-3.3z" fill="currentColor" stroke="none"/>'
      + E,

    // 打光：影棚聚光灯罩 + 柔和光锥（替换老灯泡）
    relight: S
      + D('M9.5 10.5h5L19.5 20h-15Z')
      + '<path d="M8.5 5.5A3.5 3.5 0 0 1 12 2a3.5 3.5 0 0 1 3.5 3.5v2l1.8 2.8H6.7l1.8-2.8Z"/>'
      + '<path d="M7.5 14 5.2 19.5M12 13.5V20M16.5 14l2.3 5.5" stroke-opacity="0.78"/>'
      + E,

    // 辉光：双环柔焦光晕核
    glow: S
      + DC(12, 12, 7.5)
      + '<circle cx="12" cy="12" r="3.4" fill="currentColor" fill-opacity="0.32"/>'
      + '<path d="M12 2.2v3M12 18.8v3M2.2 12h3M18.8 12h3M5.1 5.1l2.1 2.1M16.8 16.8l2.1 2.1M5.1 18.9l2.1-2.1M16.8 7.2l2.1-2.1"/>'
      + E,

    // 特效：星轨流动粒子
    fx: S
      + D('M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2Z')
      + '<path d="M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1Z"/>'
      + '<circle cx="19" cy="5.5" r="1.3" fill="currentColor" stroke="none"/>'
      + '<circle cx="5.5" cy="18.5" r="1.1" fill="currentColor" stroke="none"/>'
      + E,

    // 半合成：透视三层叠片
    composite: S
      + D('M12 3 21.5 8 12 13 2.5 8Z')
      + '<polygon points="12 3 21.5 8 12 13 2.5 8"/>'
      + '<polyline points="2.5 12.2 12 17.2 21.5 12.2"/>'
      + '<polyline points="2.5 16.4 12 21.4 21.5 16.4" stroke-opacity="0.72"/>'
      + E,

    // Forge：六边形熔炉晶核
    forge: S
      + D('M12 2.5 20.2 7.2v9.6L12 21.5l-8.2-4.7V7.2Z')
      + '<polygon points="12 2.5 20.2 7.2 20.2 16.8 12 21.5 3.8 16.8 3.8 7.2"/>'
      + '<polygon points="12 7.5 16 9.8 16 14.2 12 16.5 8 14.2 8 9.8" fill="currentColor" fill-opacity="0.28"/>'
      + E,

    // ComfyUI：现代圆角节点流
    comfy: S
      + DR(2.5, 4, 7.5, 5.5, 2)
      + DR(14, 4, 7.5, 5.5, 2)
      + DR(8.2, 14.5, 7.6, 5.5, 2)
      + '<rect x="2.5" y="4" width="7.5" height="5.5" rx="2"/>'
      + '<rect x="14" y="4" width="7.5" height="5.5" rx="2"/>'
      + '<rect x="8.2" y="14.5" width="7.6" height="5.5" rx="2"/>'
      + '<path d="M6.2 9.5c0 3 5.8 2 5.8 5M17.8 9.5c0 3-5.8 2-5.8 5"/>'
      + E,

    // 声明与说明：云景徽章信息卡
    statement: S
      + DR(4, 2.5, 16, 19, 3.5)
      + '<rect x="4" y="2.5" width="16" height="19" rx="3.5"/>'
      + '<circle cx="12" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>'
      + '<line x1="12" y1="11.2" x2="12" y2="16.5"/>'
      + '<line x1="9.8" y1="11.2" x2="12" y2="11.2"/>'
      + E,

    // 新增灵动岛与快捷工具图标
    island: S
      + DR(2, 7, 20, 10, 5)
      + '<rect x="2" y="7" width="20" height="10" rx="5"/>'
      + '<circle cx="7" cy="12" r="2" fill="currentColor" stroke="none"/>'
      + '<line x1="11.5" y1="12" x2="17.5" y2="12"/>'
      + E,
    paste: S
      + DR(5, 4.5, 14, 16.5, 3)
      + '<rect x="5" y="4.5" width="14" height="16.5" rx="3"/>'
      + '<rect x="9" y="2.5" width="6" height="4" rx="1.4" fill="currentColor" fill-opacity="0.25"/>'
      + '<path d="m8.8 14.5 2.4-2.5 2 2 2-1.8 1.8 2.3"/>'
      + E,
    tidy: S
      + DR(3, 3, 8, 8, 2.2)
      + DR(13, 3, 8, 8, 2.2)
      + DR(3, 13, 8, 8, 2.2)
      + '<rect x="3" y="3" width="8" height="8" rx="2.2"/>'
      + '<rect x="13" y="3" width="8" height="8" rx="2.2"/>'
      + '<rect x="3" y="13" width="8" height="8" rx="2.2"/>'
      + '<rect x="13" y="13" width="8" height="8" rx="2.2" stroke-dasharray="2.4 2"/>'
      + E,
    gather: S
      + DC(12, 12, 5.5)
      + '<circle cx="12" cy="12" r="2.6" fill="currentColor"/>'
      + '<path d="M4.5 4.5 8 8M19.5 4.5 16 8M4.5 19.5 8 16M19.5 19.5 16 16"/>'
      + E,
    top: S
      + DC(12, 12, 9)
      + '<polyline points="7.5 13 12 8.5 16.5 13"/>'
      + '<line x1="7" y1="5.5" x2="17" y2="5.5"/>'
      + '<line x1="12" y1="8.8" x2="12" y2="18.5"/>'
      + E,

    // 校色 / 辅助按钮全套同步升级
    colorcal: S
      + DC(12, 12, 8.5)
      + '<circle cx="12" cy="12" r="8.2"/>'
      + '<path d="M12 3.8v16.4M3.8 12h16.4" stroke-opacity="0.45"/>'
      + '<circle cx="15" cy="9" r="2" fill="currentColor"/>'
      + E,
    'prompt-box': S
      + DR(3.5, 4, 17, 16, 3.2)
      + '<rect x="3.5" y="4" width="17" height="16" rx="3.2"/>'
      + '<path d="m8 14.5 6.8-6.8 2 2-6.8 6.8H8v-2z"/>'
      + E,
    'cc-light': S + DR(3, 3, 18, 18, 3) + '<path d="M4 19V4M4 19h16"/><path d="M6 17c6.5 0 9.5-4 12-12"/>' + E,
    'cc-chart': S + DR(3, 4, 18, 10, 2.5) + '<rect x="3" y="4" width="18" height="10" rx="2.5"/><rect x="3.5" y="16.5" width="4.5" height="3.8" rx="1.2"/><rect x="9.7" y="16.5" width="4.5" height="3.8" rx="1.2" fill="currentColor" fill-opacity="0.3"/><rect x="16" y="16.5" width="4.5" height="3.8" rx="1.2"/>' + E,
    'cc-lut': S + D('M12 2.5 21 7.6v8.8L12 21.5 3 16.4V7.6Z') + '<polygon points="12 2.8 20.8 7.7 20.8 16.3 12 21.2 3.2 16.3 3.2 7.7"/><polyline points="3.4 7.8 12 12.6 20.6 7.8"/><line x1="12" y1="21" x2="12" y2="12.6"/>' + E,
    batchall: S + DR(7.5, 7.5, 13.5, 13.5, 3) + '<rect x="7.5" y="7.5" width="13.5" height="13.5" rx="3"/><path d="M3.5 15.5V6A2.5 2.5 0 0 1 6 3.5h9.5"/><circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><path d="m20.5 17-3.2-3.2L11 20"/>' + E,
    align: S + DC(12, 12, 7.2) + '<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/>' + E,
    anti: S + D('M12 2.5 20 6v6.5c0 4.5-3.4 7.4-8 9-4.6-1.6-8-4.5-8-9V6Z') + '<path d="M12 2.5 20 6v6.5c0 4.5-3.4 7.4-8 9-4.6-1.6-8-4.5-8-9V6Z"/><polyline points="9 12.2 11.2 14.4 15.2 9.8"/>' + E,
    lock: S + DR(4.5, 10.5, 15, 10.5, 3) + '<rect x="4.5" y="10.5" width="15" height="10.5" rx="3"/><path d="M8.2 10.5V7.2a3.8 3.8 0 0 1 7.6 0v3.3"/><circle cx="12" cy="15.7" r="1.3" fill="currentColor" stroke="none"/>' + E,
    'lock-open': S + DR(4.5, 10.5, 15, 10.5, 3) + '<rect x="4.5" y="10.5" width="15" height="10.5" rx="3"/><path d="M8.2 10.5V7.2a3.8 3.8 0 0 1 7.3-1.4"/><circle cx="12" cy="15.7" r="1.3" fill="currentColor" stroke="none"/>' + E,
    logs: S + DR(3, 3.5, 18, 17, 3) + '<rect x="3" y="3.5" width="18" height="17" rx="3"/><line x1="7.5" y1="8.5" x2="16.5" y2="8.5"/><line x1="7.5" y1="12" x2="16.5" y2="12"/><line x1="7.5" y1="15.5" x2="13" y2="15.5"/>' + E,
    fav: S + D('M12 20.5 4.2 13a5.2 5.2 0 0 1 7.3-7.4L12 6.2l.5-.6a5.2 5.2 0 0 1 7.3 7.4Z') + '<path d="M12 20.5 4.2 13a5.2 5.2 0 0 1 7.3-7.4L12 6.2l.5-.6a5.2 5.2 0 0 1 7.3 7.4Z"/>' + E,
    gen: S + D('M7 4.2 20 12 7 19.8Z') + '<polygon points="7 4.2 20 12 7 19.8"/>' + E,
    pee: S + D('M12 2.8C12 2.8 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.8 12 2.8Z') + '<path d="M12 2.8C12 2.8 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.8 12 2.8Z"/>' + E,
    refs: S + DR(3, 4, 18, 16, 3.2) + '<rect x="3" y="4" width="18" height="16" rx="3.2"/><circle cx="8.6" cy="9.2" r="1.5" fill="currentColor" stroke="none"/><path d="m20.5 16.5-4.8-4.8L5.5 19.5"/>' + E,
    layout: S + DR(3, 3, 8, 11, 2.2) + DR(13, 3, 8, 6.5, 2.2) + DR(13, 11.8, 8, 9.2, 2.2) + DR(3, 16.2, 8, 4.8, 2.2) + '<rect x="3" y="3" width="8" height="11" rx="2.2"/><rect x="13" y="3" width="8" height="6.5" rx="2.2"/><rect x="13" y="11.8" width="8" height="9.2" rx="2.2"/><rect x="3" y="16.2" width="8" height="4.8" rx="2.2"/>' + E,
    params: S + '<line x1="4.5" y1="20.5" x2="4.5" y2="14"/><line x1="4.5" y1="10" x2="4.5" y2="3.5"/><line x1="12" y1="20.5" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3.5"/><line x1="19.5" y1="20.5" x2="19.5" y2="16"/><line x1="19.5" y1="12" x2="19.5" y2="3.5"/><circle cx="4.5" cy="12" r="2.1" fill="currentColor" fill-opacity="0.28"/><circle cx="12" cy="10" r="2.1" fill="currentColor" fill-opacity="0.28"/><circle cx="19.5" cy="14" r="2.1" fill="currentColor" fill-opacity="0.28"/>' + E,
    power: S + DC(12, 12.5, 8) + '<path d="M12 2.5v9.5"/><path d="M18.2 6.8a8.8 8.8 0 1 1-12.4 0"/>' + E,
    'chat-settings': S + DC(12, 12, 8) + '<rect x="3.5" y="3.5" width="17" height="17" rx="5.5"/><circle cx="12" cy="12" r="3" fill="currentColor" fill-opacity="0.28"/><path d="M12 6.5v1.6M12 15.9v1.6M6.5 12h1.6M15.9 12h1.6"/>' + E,
    trash: S + DR(6.5, 6.5, 11, 14.2, 2.2) + '<path d="M3.5 6.5h17"/><path d="M18.5 6.5v13a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-13"/><path d="M8.5 6.5V4.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2"/><line x1="10.2" y1="11" x2="10.2" y2="16.8"/><line x1="13.8" y1="11" x2="13.8" y2="16.8"/>' + E,
    camera: S + DR(2.5, 7, 19, 13, 3) + '<path d="M21.5 18a2.5 2.5 0 0 1-2.5 2.5H5A2.5 2.5 0 0 1 2.5 18V9.5A2.5 2.5 0 0 1 5 7h2.6l1.7-2.6h5.4L16.4 7H19a2.5 2.5 0 0 1 2.5 2.5Z"/><circle cx="12" cy="13.3" r="3.4" fill="currentColor" fill-opacity="0.25"/>' + E,
    send: S + D('M21.5 2.5 10.5 13.5 14.8 21.5Z') + '<polygon points="21.5 2.5 14.8 21.5 10.8 13.2 2.5 9.2 21.5 2.5"/><line x1="21.5" y1="2.5" x2="10.8" y2="13.2"/>' + E,
    refresh: S + '<path d="M4.6 9.5a8 8 0 0 1 13.4-3l3.2 3.2"/><polyline points="21.2 4.5 21.2 9.7 16 9.7"/><path d="M19.4 14.5a8 8 0 0 1-13.4 3l-3.2-3.2"/><polyline points="2.8 19.5 2.8 14.3 8 14.3"/>' + E,
    user: S + DC(12, 7.5, 3.8) + '<circle cx="12" cy="7.5" r="3.6"/><path d="M4.5 20.5v-1.2A5.8 5.8 0 0 1 10.3 13.5h3.4a5.8 5.8 0 0 1 5.8 5.8v1.2"/>' + E,
    folder: S + DR(2.5, 7, 19, 13, 3) + '<path d="M4.5 20h15a2.5 2.5 0 0 0 2.5-2.5v-9A2.5 2.5 0 0 0 19.5 6h-7.6L9.7 3.8A2 2 0 0 0 8.3 3.2H4.5A2 2 0 0 0 2.5 5.2v12.3A2.5 2.5 0 0 0 4.5 20Z"/>' + E,

    // 快捷预设动作图标（同步双色几何语言）
    'qp-skin': S + DC(12, 12, 8.5) + '<path d="M3.5 9.5c2.8-2.6 5.6-2.6 8.5 0s5.7 2.6 8.5 0M3.5 15c2.8-2.6 5.6-2.6 8.5 0s5.7 2.6 8.5 0"/>' + E,
    'qp-freq2': S + '<path d="M3 7.5l2-2 2 2 2-2 2 2 2-2 2 2 2-2 2 2 2-2"/><path d="M3 16.8c3-3.6 6-3.6 9 0s6 3.6 9 0"/>' + E,
    'qp-freq3': S + '<path d="M3 5.5l1.8-1.6L6.6 5.5l1.8-1.6L10.2 5.5 12 3.9l1.8 1.6 1.8-1.6 1.8 1.6 1.8-1.6L21 5.5"/><path d="M3 12c2.2-2 4.2-2 6 0s3.8 2 6 0 3.8-2 6 0"/><path d="M3 18.8c3-3.4 6-3.4 9 0s6 3.4 9 0"/>' + E,
    'qp-gray': S + DR(4, 4, 16, 16, 3.5) + '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M4 12h16v4.5a3.5 3.5 0 0 1-3.5 3.5h-9A3.5 3.5 0 0 1 4 16.5Z" fill="currentColor" fill-opacity="0.45"/>' + E,
    'qp-curves2': S + DR(4, 4, 16, 16, 3) + '<path d="M4.5 19.5V4.5M4.5 19.5h15"/><path d="M5 19c6.5 0 10.5-8.5 14.5-14.5"/><path d="M5 19c4-3 8.5-5.5 14.5-6.5" stroke-opacity="0.65"/>' + E,
    'qp-obs-bw': S + DC(12, 12, 8.2) + '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 0 0 16Z" fill="currentColor" fill-opacity="0.5"/>' + E,
    'qp-obs-sat': S + DC(12, 12, 8.2) + '<circle cx="12" cy="12" r="8"/><path d="M12 4v8l6.8 4M12 12l-6.8 4"/>' + E,
    'qp-obs-inv': S + DR(4, 4, 16, 16, 3) + '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4.5 4.5 19.5 19.5V6.5a2 2 0 0 0-2-2Z" fill="currentColor" fill-opacity="0.45"/>' + E,
    'qp-obs-contrast': S + DR(4, 4, 16, 16, 3) + '<path d="M4.5 19.5V4.5M4.5 19.5h15"/><path d="M5 18.5c2.5-1 4.5-8.5 7-7.5s4.5 7.5 7.5-7"/>' + E,
    'qp-stamp': S + DR(7, 13.5, 10, 4, 1.5) + '<path d="M5 20.5h14"/><path d="M7 17h10v-2.8a2 2 0 0 0-2-2h-1V7a2 2 0 0 0-4 0v5.2H9a2 2 0 0 0-2 2Z"/>' + E,
    'qp-mask-black': S + '<rect x="3.5" y="3.5" width="17" height="17" rx="3.2"/><rect x="7.5" y="7.5" width="9" height="9" rx="1.6" fill="currentColor"/>' + E,
    'qp-mask-white': S + DR(3.5, 3.5, 17, 17, 3.2) + '<rect x="3.5" y="3.5" width="17" height="17" rx="3.2"/><rect x="7.5" y="7.5" width="9" height="9" rx="1.6" fill="none"/>' + E,
    'qp-mask-inv': S + '<rect x="3.5" y="3.5" width="17" height="17" rx="3.2"/><path d="M7.5 16.5v-9h9Z" fill="currentColor"/>' + E,
    'qp-sharp-web': S + D('M12 3.2 17 12l-5 8.8L7 12Z') + '<path d="M12 3.2 17 12l-5 8.8L7 12ZM7 12h10"/>' + E,
    'qp-sharp-print': S + DR(5.5, 3.5, 13, 17, 2.5) + '<path d="M6 3.5h8.5L18.5 7.5v13H6Z"/><path d="M12 9l2.8 4.2-2.8 4.3-2.8-4.3Z" fill="currentColor" fill-opacity="0.35"/>' + E,
    'qp-grain': S + DR(3.5, 3.5, 17, 17, 3.2) + '<circle cx="8" cy="8" r="1.2" fill="currentColor" stroke="none"/><circle cx="15" cy="7.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="11.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="7.5" cy="16.2" r="1.1" fill="currentColor" stroke="none"/><circle cx="16.2" cy="15.8" r="1.2" fill="currentColor" stroke="none"/>' + E,
    'qp-action': S + D('M7 4.2 20 12 7 19.8Z') + '<polygon points="7 4.2 20 12 7 19.8"/>' + E,
    'qp-plus': S + '<path d="M12 5v14M5 12h14"/>' + E,
    'qp-edit': S + '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>' + E,
    'qp-x': S + '<path d="M18 6 6 18M6 6l12 12"/>' + E,
    'qp-check': S + '<polyline points="20 6 9 17 4 12"/>' + E,
    'qp-star': S + D('M12 2.4l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.2l-5.9 3.2 1.3-6.6-4.9-4.5 6.6-.8Z') + '<polygon points="12 2.4 14.9 8.5 21.5 9.3 16.6 13.8 17.9 20.4 12 17.2 6.1 20.4 7.4 13.8 2.5 9.3 9.1 8.5"/>' + E,
    'qp-sparkle': S + D('M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1Z') + '<path d="M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1Z"/>' + E,
    'qp-bolt': S + D('M13.2 2.5 3.8 13.8h7.5L10.8 21.5l9.4-11.3h-7.5Z') + '<polygon points="13.2 2.5 3.8 13.8 11.3 13.8 10.8 21.5 20.2 10.2 12.7 10.2"/>' + E,
    'qp-drop': S + D('M12 2.8C12 2.8 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.8 12 2.8Z') + '<path d="M12 2.8C12 2.8 5.5 10 5.5 14.5a6.5 6.5 0 0 0 13 0C18.5 10 12 2.8 12 2.8Z"/>' + E,
    'qp-eye': S + DC(12, 12, 3.2) + '<path d="M2.2 12s3.6-6.8 9.8-6.8 9.8 6.8 9.8 6.8-3.6 6.8-9.8 6.8S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.8"/>' + E,
    'qp-brush': S + '<path d="M9.1 11.9 17.5 3.5a2.6 2.6 0 0 1 3.7 3.7l-8.4 8.4"/><path d="M7.2 14.8c-1.7 0-3 1.3-3 3 0 1.4-2.2 1.5-1.8 2 1.1 1.1 2.4 2 4 2 2.2 0 4-1.8 4-4a3.1 3.1 0 0 0-3.2-3Z" fill="currentColor" fill-opacity="0.22"/>' + E,
    'qp-layers': S + D('M12 3 21.5 8 12 13 2.5 8Z') + '<polygon points="12 3 21.5 8 12 13 2.5 8"/><polyline points="2.5 12.2 12 17.2 21.5 12.2"/><polyline points="2.5 16.4 12 21.4 21.5 16.4"/>' + E,
    'qp-sun': S + DC(12, 12, 4.2) + '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>' + E,
    'qp-moon': S + D('M20.5 13a8.5 8.5 0 1 1-9.5-9.5 6.8 6.8 0 0 0 9.5 9.5Z') + '<path d="M20.5 13a8.5 8.5 0 1 1-9.5-9.5 6.8 6.8 0 0 0 9.5 9.5Z"/>' + E,
  };

  // 提示词库分组图标集（同步升级为 Duotone 双色几何风）
  window.PLIB_ICONS = {
    hair:   S + DC(12, 12, 8.2) + '<path d="M7.2 4.5c-1.8 2.8-1.8 5.2 0 7.5s1.8 4.8 0 7.5M12 3.8c-1.8 2.8-1.8 5.5 0 8.2s1.8 5.4 0 8.2M16.8 4.5c-1.8 2.8-1.8 5.2 0 7.5s1.8 4.8 0 7.5"/>' + E,
    face:   S + DC(12, 12, 8.5) + '<circle cx="12" cy="12" r="8.2"/><circle cx="9.2" cy="10.2" r="1" fill="currentColor" stroke="none"/><circle cx="14.8" cy="10.2" r="1" fill="currentColor" stroke="none"/><path d="M9 14.8c1 .9 2 1.3 3 1.3s2-.4 3-1.3"/>' + E,
    body:   S + DC(12, 4.8, 2.3) + '<circle cx="12" cy="4.8" r="2.2"/><path d="M12 7.2v6.3M7.5 9.6h9M12 13.5l-3 7.5M12 13.5l3 7.5"/>' + E,
    upper:  S + DC(12, 6.8, 3.2) + '<circle cx="12" cy="6.8" r="3"/><path d="M4.8 20.5v-1.2a7.2 7.2 0 0 1 14.4 0v1.2"/>' + E,
    lower:  S + '<path d="M7 3h10L18.5 21h-4.3L12 10.5 9.8 21H5.5Z" fill="currentColor" fill-opacity="0.18"/>' + '<path d="M7 3h10M7 3 5.5 21h4.3L12 10.5 14.2 21h4.3L17 3"/>' + E,
    cloth:  S + D('M20 3.8 16 2.2a4 4 0 0 1-8 0L4 3.8 2.8 8.2 6 8.8v11.7h12V8.8l3.2-.6Z') + '<path d="M20 3.8 16 2.2a4 4 0 0 1-8 0L4 3.8a2 2 0 0 0-1.2 2.1l.6 3.2a1 1 0 0 0 1 .8H6v10.2a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V9.9h1.6a1 1 0 0 0 1-.8l.6-3.2A2 2 0 0 0 20 3.8Z"/>' + E,
    prop:   S + D('M12 2.8 21 7.8v8.4L12 21.2 3 16.2V7.8Z') + '<path d="M21 7.8 12 2.8 3 7.8v8.4l9 5 9-5Z"/><path d="m3.4 7.9 8.6 4.8 8.6-4.8M12 21V12.7"/>' + E,
    scene:  S + DR(2.5, 6.8, 19, 13.2, 3) + '<path d="M14.5 4h-5L7.6 6.8H4.5a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h15a2 2 0 0 0 2-2V8.8a2 2 0 0 0-2-2h-3.1Z"/><circle cx="12" cy="13.4" r="3.4" fill="currentColor" fill-opacity="0.24"/>' + E,
    bg:     S + DR(3, 4, 18, 16, 3) + '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.6" cy="9.2" r="1.5" fill="currentColor" stroke="none"/><path d="m20.5 16.5-4.8-4.8L5.5 19.5"/>' + E,
    gfx:    S + D('M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1Z') + '<path d="M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1Z"/>' + E,
    other:  S + DR(3.5, 7, 17, 10, 5) + '<circle cx="8" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="1.3" fill="currentColor" stroke="none"/>' + E,
    forgeF: S + DR(4, 3.5, 16, 17, 4) + '<path d="M15.8 7.5H9.2v9.5M9.2 12.2h5.2"/>' + E,
    tag:    S + D('M12 2.5H2.8v9.2l9.1 9.1a2 2 0 0 0 2.8 0l6.6-6.6a2 2 0 0 0 0-2.8Z') + '<path d="M12 2.5H2.8v9.2l9.1 9.1a2 2 0 0 0 2.8 0l6.6-6.6a2 2 0 0 0 0-2.8Z"/><circle cx="7.4" cy="7.4" r="1.1" fill="currentColor" stroke="none"/>' + E,
    star:   S + D('M12 2.4l2.9 6.1 6.6.8-4.9 4.5 1.3 6.6L12 17.2l-5.9 3.2 1.3-6.6-4.9-4.5 6.6-.8Z') + '<polygon points="12 2.4 14.9 8.5 21.5 9.3 16.6 13.8 17.9 20.4 12 17.2 6.1 20.4 7.4 13.8 2.5 9.3 9.1 8.5"/>' + E,
    heart2: S + D('M12 20.5 4.2 13a5.2 5.2 0 0 1 7.3-7.4L12 6.2l.5-.6a5.2 5.2 0 0 1 7.3 7.4Z') + '<path d="M12 20.5 4.2 13a5.2 5.2 0 0 1 7.3-7.4L12 6.2l.5-.6a5.2 5.2 0 0 1 7.3 7.4Z"/>' + E,
    folder: S + DR(2.5, 7, 19, 13, 3) + '<path d="M4.5 20h15a2.5 2.5 0 0 0 2.5-2.5v-9A2.5 2.5 0 0 0 19.5 6h-7.6L9.7 3.8A2 2 0 0 0 8.3 3.2H4.5A2 2 0 0 0 2.5 5.2v12.3A2.5 2.5 0 0 0 4.5 20Z"/>' + E,
    drop:   S + D('M12 2.8 6.6 8.9a7.2 7.2 0 1 0 10.8 0Z') + '<path d="M12 2.8 6.6 8.9a7.2 7.2 0 1 0 10.8 0Z"/>' + E,
    fire:   S + D('M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5Z') + '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3a2.5 2.5 0 0 0 2.5 2.5Z"/>' + E,
    moon:   S + D('M20.5 13a8.5 8.5 0 1 1-9.5-9.5 6.8 6.8 0 0 0 9.5 9.5Z') + '<path d="M20.5 13a8.5 8.5 0 1 1-9.5-9.5 6.8 6.8 0 0 0 9.5 9.5Z"/>' + E,
    bolt:   S + D('M13.2 2.5 3.8 13.8h7.5L10.8 21.5l9.4-11.3h-7.5Z') + '<polygon points="13.2 2.5 3.8 13.8 11.3 13.8 10.8 21.5 20.2 10.2 12.7 10.2"/>' + E,
    eye:    S + DC(12, 12, 3.2) + '<path d="M2.2 12s3.6-6.8 9.8-6.8 9.8 6.8 9.8 6.8-3.6 6.8-9.8 6.8S2.2 12 2.2 12Z"/><circle cx="12" cy="12" r="2.8"/>' + E,
    flower: S + DC(12, 12, 3.2) + '<circle cx="12" cy="12" r="2.5"/><path d="M12 9.5V3.5M12 20.5v-6M14.5 12h6M3.5 12h6m4.5-2 4-4M6 18l4-4m4 0 4 4M6 6l4 4"/>' + E,
    sun:    S + DC(12, 12, 4.2) + '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4"/>' + E,
    cloud:  S + D('M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z') + '<path d="M17.5 19H9a7 7 0 1 1 6.7-9h1.8a4.5 4.5 0 1 1 0 9Z"/>' + E,
    snow:   S + '<path d="M12 3v18M4.3 7.5l15.4 9M19.7 7.5l-15.4 9M9.5 4l2.5 2 2.5-2M9.5 20l2.5-2 2.5 2"/>' + E,
    leaf:   S + D('M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10Z') + '<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10ZM2 21c0-3 1.9-5.5 3.5-7"/>' + E,
    tree:   S + D('M12 2.5 7 10h3l-4 7h12l-4-7h3Z') + '<path d="M12 22v-5M12 2.5 7 10h3l-4 7h12l-4-7h3Z"/>' + E,
    mount:  S + D('M8 3.5 12 11l5-5 4.5 14H2.5Z') + '<path d="m8 3.5 4 7.5 5-5 4.5 14H2.5Z"/>' + E,
    wave:   S + '<path d="M2 8.5c2.5 0 2.5 2.8 5 2.8s2.5-2.8 5-2.8 2.5 2.8 5 2.8 2.5-2.8 5-2.8M2 15c2.5 0 2.5 2.8 5 2.8s2.5-2.8 5-2.8 2.5 2.8 5 2.8 2.5-2.8 5-2.8"/>' + E,
    feather:S + D('M20.2 3.8c-2.6-2.6-6.9-2.4-9.8.5L4 10.7V20h9.3l6.4-6.4c2.9-2.9 3.1-7.2.5-9.8Z') + '<path d="M20.2 3.8c-2.6-2.6-6.9-2.4-9.8.5L4 10.7V20h9.3l6.4-6.4c2.9-2.9 3.1-7.2.5-9.8ZM16 8 4 20"/>' + E,
    crown:  S + D('M3 7.5 7.5 11.2 12 5l4.5 6.2L21 7.5 19 19H5Z') + '<path d="M3 7.5 7.5 11.2 12 5l4.5 6.2L21 7.5 19 19H5Z"/>' + E,
    gem:    S + D('M6 3.5h12l4 5.8-10 11.5L2 9.3Z') + '<path d="M6 3.5h12l4 5.8-10 11.5L2 9.3ZM2 9.3h20M9 3.5l3 5.8 3-5.8"/>' + E,
    film:   S + DR(3, 3.5, 18, 17, 3) + '<rect x="3" y="3.5" width="18" height="17" rx="3"/><path d="M7 3.5v17M17 3.5v17M3 8.5h4M3 15.5h4M17 8.5h4M17 15.5h4"/>' + E,
    brush:  S + '<path d="M9.1 11.9 20 2.1c.9-.9 2.4.5 1.5 1.5l-9.9 10.8"/><path d="M8.5 12.5c-2.2 0-4.5 1.2-4.5 4 0 1.5-.9 2.5-2 3.2 1.5 1.4 3.5 1.8 5 1.8 3 0 5-2.4 5-5" fill="currentColor" fill-opacity="0.22"/>' + E,
    palette:S + D('M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3 3h-2a2 2 0 0 0-1.5 3.3c.4.5.5.9.5 1.2 0 .8-1 1.5-3 1.5Z') + '<path d="M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3 3h-2a2 2 0 0 0-1.5 3.3c.4.5.5.9.5 1.2 0 .8-1 1.5-3 1.5Z"/><circle cx="7.8" cy="10.5" r=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="7.6" r=".9" fill="currentColor" stroke="none"/><circle cx="16.2" cy="10.5" r=".9" fill="currentColor" stroke="none"/>' + E,
    glasses:S + DC(6.5, 14, 3.3) + DC(17.5, 14, 3.3) + '<circle cx="6.5" cy="14" r="3.3"/><circle cx="17.5" cy="14" r="3.3"/><path d="M9.8 14h4.4M3.2 13.5 2.2 8M20.8 13.5l1-5.5"/>' + E,
    hat:    S + D('M8 15.5c0-4.5 1.2-9.5 4-9.5s4 5 4 9.5Z') + '<path d="M4 17.5c0-1.1 1.4-2 3-2h10c1.6 0 3 .9 3 2s-1.4 2-3 2H7c-1.6 0-3-.9-3-2ZM8 15.5c0-4.5 1.2-9.5 4-9.5s4 5 4 9.5"/>' + E,
    bag:    S + D('M6 8h12l1.5 12.2a1.5 1.5 0 0 1-1.5 1.7H6a1.5 1.5 0 0 1-1.5-1.7Z') + '<path d="M6 8h12l1.5 12.2a1.5 1.5 0 0 1-1.5 1.7H6a1.5 1.5 0 0 1-1.5-1.7ZM9 11V6a3 3 0 0 1 6 0v5"/>' + E,
    lips:   S + D('M12 9.5c-1.8-2-4.8-2-6.5-.3L2.5 12c2.8 4 6 6 9.5 6s6.7-2 9.5-6l-3-2.8c-1.7-1.7-4.7-1.7-6.5.3Z') + '<path d="M12 9.5c-1.8-2-4.8-2-6.5-.3L2.5 12c2.8 4 6 6 9.5 6s6.7-2 9.5-6l-3-2.8c-1.7-1.7-4.7-1.7-6.5.3ZM2.5 12h19"/>' + E,
    hand:   S + '<path d="M7 12V5.5a1.5 1.5 0 0 1 3 0V11M10 11V4a1.5 1.5 0 0 1 3 0v7M13 11V5.5a1.5 1.5 0 0 1 3 0V13M16 12.5c1-1.5 3.4-.7 3 1.5-.5 2.7-1 4-2.5 5.5A8 8 0 0 1 11 22c-2.5 0-4.5-1.5-6-4l-2.3-4.2c-.9-1.7 1.2-3 2.4-1.6L7 14.5"/>' + E,
    house:  S + D('m3.5 10 8.5-6.8 8.5 6.8V20H3.5Z') + '<path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2ZM9 22v-8h6v8"/>' + E,
    cup:    S + DR(3, 8.2, 13.5, 11.8, 3) + '<path d="M16.5 8.5H18a3.8 3.8 0 0 1 0 7.6h-1.5M3 8.2h13.5v8.8a3.5 3.5 0 0 1-3.5 3.5H6.5A3.5 3.5 0 0 1 3 17ZM6 2.5v2.3M9.8 2.5v2.3M13.5 2.5v2.3"/>' + E,
  };

  window.PLIB_ICON_NAMES = {
    hair: '发丝', face: '面部', body: '全身', upper: '上半身', lower: '下半身',
    cloth: '服饰', prop: '道具', scene: '场景', bg: '背景', gfx: '特效', other: '其他',
    forgeF: 'Forge', tag: '标签', star: '星星', heart2: '爱心', folder: '文件夹',
    drop: '水滴', fire: '火焰', moon: '月亮', bolt: '闪电', eye: '眼睛', flower: '花',
    sun: '太阳', cloud: '云', snow: '雪花', leaf: '叶子', tree: '树', mount: '山',
    wave: '水波', feather: '羽毛', crown: '皇冠', gem: '宝石', film: '胶片',
    brush: '画笔', palette: '调色盘', glasses: '眼镜', hat: '帽子', bag: '包',
    lips: '嘴唇', hand: '手', house: '房子', cup: '杯子',
  };
})();
