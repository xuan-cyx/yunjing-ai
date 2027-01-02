// 杂项：尿尿提醒（主进程计时） + 打光灯具OS级拖放 + 自定义提示音文件夹
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('./ctx');

// ---------- 自定义提示音：文档目录云景AI/sounds，丢音频进去即可在设置里选用（卸载重装不丢） ----------
const soundDir = () => path.join(app.getPath('documents'), '云景AI', 'sounds');

// 出厂音效播种：随包分发的音频首启复制进用户提示音文件夹（已存在的不覆盖，用户删了不复活——
// 靠soundSeedV1一次性标志），并把「爱你.mp3」设为出厂默认提示音（用户改过就不动）
app.whenReady().then(() => setTimeout(() => {
  try {
    const src = app.isPackaged
      ? path.join(process.resourcesPath, 'sounds')
      : path.join(__dirname, '..', '..', 'sounds');
    if (!fs.existsSync(src)) return;
    const config = ctx.config;
    const SEED_V = 4;   // 出厂音效批次号：新增音效时+1，老用户会补种新增的（不复活他们删过的老音效）
    if ((config.soundSeedV || 0) >= SEED_V) return;
    const dst = soundDir();
    fs.mkdirSync(dst, { recursive: true });
    let seeded = 0;
    for (const f of fs.readdirSync(src)) {
      if (!/\.(mp3|wav|ogg|m4a|flac)$/i.test(f)) continue;
      const to = path.join(dst, f);
      if (!fs.existsSync(to)) { fs.copyFileSync(path.join(src, f), to); seeded++; }
    }
    if (!config.gen.soundFile && fs.existsSync(path.join(dst, '爱你.mp3'))) {
      config.gen.soundFile = '爱你.mp3';
    }
    config.soundSeedV = SEED_V;
    ctx.saveConfig();
    if (seeded) ctx.dlog('[sound-seed] 出厂音效已播种 ' + seeded + ' 个');
  } catch (e) {
    try { ctx.dlog('[sound-seed] 异常: ' + (e && e.message)); } catch {}
  }
}, 3000));
ipcMain.handle('sound-list', () => {
  try {
    const dir = soundDir();
    fs.mkdirSync(dir, { recursive: true });
    const files = fs.readdirSync(dir).filter((f) => /\.(mp3|wav|ogg|m4a|flac|aac|webm)$/i.test(f)).sort();
    return { dir, files };
  } catch (e) {
    return { dir: soundDir(), files: [], error: e.message || String(e) };
  }
});
ipcMain.handle('sound-open-folder', async () => {
  const dir = soundDir();
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  try { await shell.openPath(dir); } catch {}
  return { ok: true, dir };
});

// ---------- 背景图片/视频：系统文件对话框选一个，路径落config.ui.bgFile（glass.js各窗口直引file://） ----------
ipcMain.handle('bg-pick', async () => {
  const { dialog } = require('electron');
  const r = await dialog.showOpenDialog({
    title: '选择背景图片或视频',
    properties: ['openFile'],
    filters: [
      { name: '图片/动图/视频', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp', 'mp4', 'webm', 'mov', 'm4v'] },
    ],
  });
  if (ctx.assertTopmost) ctx.assertTopmost('背景文件对话框收场');   // 无父对话框会剥置顶带（坑61家族）
  if (r.canceled || !r.filePaths.length) return { ok: false };
  return { ok: true, file: r.filePaths[0] };
});

// ---------- 打光：拖拽置入PS（原生OS拖放，PS收到文件自动在落点置入智能对象） ----------
// 面板参数一变就预渲染PNG落盘，dragstart时直接用现成文件（startDrag必须同步发起）
ipcMain.handle('lh-prep-drag', (_e, { base64, name }) => {
  try {
    const dir = path.join(ctx.genDir(), 'lightdrag');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(name || '灯光示意').replace(/[<>:"/\\|?*]/g, '_').slice(0, 60);
    const file = path.join(dir, safe + '.png');
    fs.writeFileSync(file, Buffer.from(base64, 'base64'));
    return { ok: true, file };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});
ipcMain.on('lh-start-drag', (e, file) => {
  try {
    const { nativeImage } = require('electron');
    let icon = nativeImage.createFromPath(file);
    if (!icon.isEmpty()) {
      icon = icon.resize({ width: 64 });
    } else {
      // icon为空Electron会直接抛错——用1x1兜底图标保证拖拽总能发起
      icon = nativeImage.createFromDataURL('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==');
    }
    e.sender.startDrag({ file, icon });
  } catch (err) {
    try { fs.appendFileSync(ctx.glassLogPath(), new Date().toISOString() + ' [lh-drag] ' + (err && err.message) + '\n'); } catch {}
  }
});

// ---------- 休息提醒：倒计时在主进程跑（卡片关着也照样到点） ----------
let peeDeadline = null, peeTimer = null;
function peeClear() { clearTimeout(peeTimer); peeTimer = null; peeDeadline = null; }
// 鼓励语录池：到点洗牌逐窗分发，每张卡背一句不重复
const PEE_QUOTES = [
  '你今天修的图真的很棒！',
  '适当休息，是为了修出更好的画面',
  '喝口水，伸个懒腰，放松一下眼睛',
  '保持节奏，今天的审美状态很在线',
  '再投入也要记得起身活动一下',
  '起来走两步，换个视角看图会更清晰',
  '已经连续工作一段时间啦，补充点水分吧',
  '远眺 30 秒，让眼睛好好歇一歇',
  '深呼吸，放松一下肩膀和颈椎',
  '慢慢来，每张好图都值得被认真对待',
  '记得保护手腕，适当做个拉伸',
  '片刻休息能让注意力更集中',
  '喝杯温水，回来继续创作',
];
ipcMain.handle('pee-start', (_e, seconds) => {
  peeClear();
  const ms = Math.max(1, Math.min(43200, Number(seconds) || 2700)) * 1000;   // 1秒~12小时
  peeDeadline = Date.now() + ms;
  peeTimer = setTimeout(() => {
    peeDeadline = null; peeTimer = null;
    const pool = [...PEE_QUOTES].sort(() => Math.random() - 0.5);
    let i = 0;
    for (const w of BrowserWindow.getAllWindows()) {
      if (w.isDestroyed()) continue;
      w.webContents.send('pee-alarm', { phrase: pool[i++ % pool.length] });
    }
    ctx.olog('☕ 云景 AI 提醒：已专注一段时间，建议起身喝水休息一下');
  }, ms);
  return { ok: true, deadline: peeDeadline };
});
ipcMain.handle('pee-stop', () => { peeClear(); return { ok: true }; });
ipcMain.handle('pee-status', () => ({ deadline: peeDeadline }));
ipcMain.on('pee-ack', () => ctx.broadcast('pee-alarm-clear', {}));   // 点任一卡牌→全体翻回
