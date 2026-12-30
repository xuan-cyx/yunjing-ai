// 在线版本检查：静默检查 GitHub Release 最新版本（若无 Release 则回退读取 main 分支 package.json）
// - 只做只读 HTTPS GET，不自动下载或替换本机程序
// - 状态通过 'update-state' 广播给 settings / statement / hub
const { app, ipcMain, shell } = require('electron');
const https = require('https');
const ctx = require('./ctx');

const REPO_SLUG = 'xuan-cyx/yunjing-ai';
const RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
const RAW_PKG_URL = `https://raw.githubusercontent.com/${REPO_SLUG}/main/%E6%BA%90%E7%A0%81/package.json`;
const DEFAULT_RELEASE_PAGE = `https://github.com/${REPO_SLUG}/releases`;

function currentVer() {
  try { return String(app.getVersion() || '1.1.0').replace(/^v/i, '').trim(); }
  catch { return '1.1.0'; }
}

function parseVer(v) {
  return String(v || '').trim().replace(/^v/i, '').split(/[.-]/)[0]
    ? String(v || '').trim().replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
    : [0, 0, 0];
}

function compareVer(a, b) {
  const pa = parseVer(a);
  const pb = parseVer(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

let state = {
  checking: false,
  current: currentVer(),
  latest: '',
  hasUpdate: false,
  releaseUrl: DEFAULT_RELEASE_PAGE,
  notes: '',
  checkedAt: 0,
  source: '',
  error: '',
};

function pubState() {
  return Object.assign({}, state, { current: currentVer() });
}

function emitState() {
  try { if (ctx.broadcast) ctx.broadcast('update-state', pubState()); } catch {}
}

function fetchJson(urlStr, timeoutMs = 8000, redirects = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { return reject(new Error('地址无效')); }
    const req = https.get(u, {
      timeout: timeoutMs,
      headers: {
        'Accept': 'application/vnd.github+json, application/json',
        'User-Agent': 'YunjingAI-Plugin/' + currentVer(),
      },
    }, (res) => {
      const code = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location && redirects < 2) {
        try { res.resume(); } catch {}
        return fetchJson(new URL(res.headers.location, u).toString(), timeoutMs, redirects + 1).then(resolve, reject);
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > 2 * 1024 * 1024) { try { req.destroy(new Error('响应过大')); } catch {} return; }
        chunks.push(c);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try { data = JSON.parse(text); } catch {}
        resolve({ status: code, data });
      });
      res.on('error', reject);
    });
    req.on('timeout', () => { try { req.destroy(new Error('连接超时')); } catch {} });
    req.on('error', reject);
  });
}

let inflight = null;
async function checkUpdate(opts = {}) {
  const manual = !!(opts && opts.manual);
  if (inflight) return inflight;
  state.checking = true;
  if (manual) state.error = '';
  emitState();

  inflight = (async () => {
    try {
      let latest = '';
      let releaseUrl = DEFAULT_RELEASE_PAGE;
      let notes = '';
      let source = '';

      try {
        const r = await fetchJson(RELEASE_API, 8000);
        if (r.status === 200 && r.data && typeof r.data.tag_name === 'string' && r.data.tag_name.trim()) {
          latest = r.data.tag_name.trim().replace(/^v/i, '');
          if (typeof r.data.html_url === 'string' && r.data.html_url.startsWith('https://github.com/')) {
            releaseUrl = r.data.html_url;
          }
          notes = String(r.data.body || '').trim().slice(0, 600);
          source = 'release';
        }
      } catch (e) {
        if (manual) try { ctx.dlog('[updater] Release API 检查失败: ' + (e && e.message)); } catch {}
      }

      if (!latest) {
        const r2 = await fetchJson(RAW_PKG_URL, 8000);
        if (r2.status === 200 && r2.data && typeof r2.data.version === 'string' && r2.data.version.trim()) {
          latest = r2.data.version.trim().replace(/^v/i, '');
          releaseUrl = DEFAULT_RELEASE_PAGE;
          source = 'main';
        } else {
          throw new Error(r2.status ? ('HTTP ' + r2.status) : '无法获取版本信息');
        }
      }

      const cur = currentVer();
      state = {
        checking: false,
        current: cur,
        latest,
        hasUpdate: compareVer(latest, cur) > 0,
        releaseUrl,
        notes,
        checkedAt: Date.now(),
        source,
        error: '',
      };
      emitState();
      return pubState();
    } catch (e) {
      const msg = (e && e.message) ? String(e.message) : '检查失败';
      state = Object.assign({}, state, {
        checking: false,
        current: currentVer(),
        checkedAt: Date.now(),
        error: manual ? ('检查失败：' + msg) : '',
      });
      emitState();
      return pubState();
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

ipcMain.handle('app-update-state', () => pubState());
ipcMain.handle('app-check-update', () => checkUpdate({ manual: true }));
ipcMain.handle('app-open-release', async () => {
  const url = String(state.releaseUrl || DEFAULT_RELEASE_PAGE);
  if (!/^https:\/\/(github\.com\/xuan-cyx\/yunjing-ai|([a-z0-9-]+\.)?yunjing0810\.xyz)/i.test(url)) {
    return { ok: false, error: '无效的发布页链接' };
  }
  try { await shell.openExternal(url); return { ok: true }; }
  catch (e) { return { ok: false, error: '打不开浏览器' }; }
});

ctx.compareVer = compareVer;
ctx.updaterAutoStart = () => {
  const t = setTimeout(() => { void checkUpdate({ manual: false }); }, 5000);
  if (t.unref) t.unref();
};
