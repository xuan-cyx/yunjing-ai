// 在线更新（官网直链优先 · 已预留空位 + GitHub Release 自动兜底）
// 流程：优先读取云景官网 latest.json（未配置或不可达时自动回退 GitHub Release API / main package.json）
//       → 本地流式下载（支持取消 + SHA256 校验；无资产直链时可跳转发布页）
//       → 更新前检测运行中任务/弹窗并提示先退出 → 独立 PowerShell 脚本安全退出
//       → robocopy /MIR 镜像替换并自动删除旧版冗余文件（保留 %APPDATA% 与 文档\云景AI 全部用户数据）
//       → 失败自动回滚 → 成功后自动清理临时包并重启云景AI插件。
const { app, ipcMain, shell } = require('electron');
const { spawn } = require('child_process');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');
const ctx = require('./ctx');

// 官网更新清单预留位：正式部署云景官网下载源后，填入例如：
// 'https://yunjing0810.xyz/downloads/yunjing-ai/latest.json'
// 留空或不可达时会自动兜底到 GitHub Releases / main package.json，确保至少有一条可用更新通道。
const OFFICIAL_MANIFEST_URL = '';
const DEFAULT_SITE_PAGE = 'https://yunjing0810.xyz';
const REPO_SLUG = 'xuan-cyx/yunjing-ai';
const GITHUB_RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
const GITHUB_RAW_PKG_URL = `https://raw.githubusercontent.com/${REPO_SLUG}/main/%E6%BA%90%E7%A0%81/package.json`;
const GITHUB_RELEASE_PAGE = `https://github.com/${REPO_SLUG}/releases`;
const ALLOWED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'raw.githubusercontent.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;

function currentVer() {
  try { return String(app.getVersion() || '2.1.0').replace(/^v/i, '').trim(); }
  catch { return '2.1.0'; }
}

function resolveManifestUrl() {
  const cfgUrl = ctx.config && ctx.config.updater && typeof ctx.config.updater.manifestUrl === 'string'
    ? ctx.config.updater.manifestUrl.trim()
    : '';
  return cfgUrl || OFFICIAL_MANIFEST_URL;
}

function isAllowedUpdateUrl(urlStr) {
  let u;
  try { u = new URL(String(urlStr || '')); } catch { return false; }
  if (process.env.YJ_UPDATER_TEST_LOCAL === '1' && u.protocol === 'http:' && u.hostname === '127.0.0.1') {
    return true;
  }
  if (u.protocol !== 'https:') return false;
  const host = String(u.hostname || '').toLowerCase();
  if (/(^|\.)yunjing0810\.xyz$/.test(host)) return true;
  return ALLOWED_GITHUB_HOSTS.has(host);
}

function parseVer(v) {
  const core = String(v || '').trim().replace(/^v/i, '').split('-')[0];
  if (!core) return [0, 0, 0];
  return core.split('.').map((n) => parseInt(n, 10) || 0);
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

function updateTempDir() {
  return path.join(os.tmpdir(), 'yunjing-updates');
}

function safeVerTag(v) {
  return String(v || 'new').replace(/[^0-9A-Za-z._-]/g, '_').slice(0, 32) || 'new';
}

let state = {
  configured: true,
  officialConfigured: !!resolveManifestUrl(),
  source: '', // '' | 'official' | 'github-release' | 'github-main'
  phase: 'idle', // idle | checking | up-to-date | available | downloading | downloaded | installing | error
  checking: false,
  current: currentVer(),
  latest: '',
  hasUpdate: false,
  packageType: '',
  downloadUrl: '',
  expectedSha256: '',
  expectedSize: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  percent: 0,
  downloadedFile: '',
  releaseUrl: DEFAULT_SITE_PAGE,
  notes: '',
  checkedAt: 0,
  message: '',
  error: '',
};

let inflightCheck = null;
let activeDlReq = null;
let activeDlStream = null;
let activeDlPart = '';
let dlCanceled = false;

function pubState() {
  const officialConfigured = !!resolveManifestUrl();
  return Object.assign({}, state, { configured: true, officialConfigured, current: currentVer() });
}

function emitState() {
  try { if (ctx.broadcast) ctx.broadcast('update-state', pubState()); } catch {}
}

function httpGetJson(urlStr, timeoutMs = 8000, redirects = 0) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(urlStr); } catch { return reject(new Error('更新地址无效')); }
    if (!isAllowedUpdateUrl(urlStr)) return reject(new Error('仅允许连接云景官网或 GitHub 更新源'));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, {
      timeout: timeoutMs,
      headers: {
        'Accept': 'application/vnd.github+json, application/json',
        'User-Agent': 'YunjingAI-Plugin/' + currentVer(),
      },
    }, (res) => {
      const code = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location && redirects < 3) {
        const nextUrl = new URL(res.headers.location, u).toString();
        try { res.resume(); } catch {}
        if (!isAllowedUpdateUrl(nextUrl)) return reject(new Error('更新跳转地址不在允许范围内'));
        return httpGetJson(nextUrl, timeoutMs, redirects + 1).then(resolve, reject);
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        total += c.length;
        if (total > 2 * 1024 * 1024) { try { req.destroy(new Error('清单响应过大')); } catch {} return; }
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
    req.on('timeout', () => { try { req.destroy(new Error('连接更新源超时')); } catch {} });
    req.on('error', reject);
  });
}

function pickGithubAsset(assets) {
  if (!Array.isArray(assets)) return { zip: null, pkgType: '', manifest: null };
  const manifest = assets.find((a) => a && typeof a.name === 'string' && /^latest\.json$/i.test(a.name.trim())) || null;
  const zips = assets.filter((a) => a && typeof a.name === 'string' && /\.zip$/i.test(a.name.trim()) && a.browser_download_url);
  if (!zips.length) return { zip: null, pkgType: '', manifest };
  const hotfix = zips.find((a) => /热更|hotfix/i.test(a.name));
  if (hotfix) return { zip: hotfix, pkgType: 'hotfix', manifest };
  const full = zips.find((a) => /全套|full/i.test(a.name));
  if (full) return { zip: full, pkgType: 'full', manifest };
  return { zip: zips[0], pkgType: 'hotfix', manifest };
}

async function fetchOfficialManifest(manifestUrl) {
  if (!isAllowedUpdateUrl(manifestUrl)) {
    throw new Error('官网更新地址配置无效（仅支持 https://*.yunjing0810.xyz）');
  }
  const r = await httpGetJson(manifestUrl, 8000);
  if (r.status !== 200 || !r.data || typeof r.data !== 'object') {
    throw new Error(r.status ? ('官网返回 HTTP ' + r.status) : '无法读取官网版本清单');
  }
  const d = r.data;
  const latest = String(d.version || '').trim().replace(/^v/i, '');
  if (!latest) throw new Error('官网版本清单缺少 version 字段');
  const dlRaw = String(d.url || d.fullUrl || '').trim();
  const dlUrl = (dlRaw && isAllowedUpdateUrl(dlRaw)) ? dlRaw : '';
  const sha = String(d.url ? (d.sha256 || '') : (d.fullSha256 || '')).trim().toLowerCase();
  const size = Number(d.url ? (d.size || 0) : (d.fullSize || 0)) || 0;
  const pkgType = d.url ? String(d.packageType || 'hotfix') : (dlUrl ? 'full' : '');
  const pageUrl = (d.pageUrl && isAllowedUpdateUrl(d.pageUrl)) ? String(d.pageUrl) : DEFAULT_SITE_PAGE;
  return {
    source: 'official',
    latest,
    downloadUrl: dlUrl,
    expectedSha256: dlUrl ? sha : '',
    expectedSize: dlUrl ? size : 0,
    packageType: dlUrl ? pkgType : '',
    releaseUrl: pageUrl,
    notes: String(d.notes || '').trim().slice(0, 600),
  };
}

async function fetchGithubFallback() {
  let relErr = '';
  try {
    const r = await httpGetJson(GITHUB_RELEASE_API, 8000);
    if (r.status === 200 && r.data && r.data.tag_name) {
      const d = r.data;
      const latest = String(d.tag_name || '').trim().replace(/^v/i, '');
      if (latest) {
        const picked = pickGithubAsset(d.assets);
        let dlUrl = '';
        let size = 0;
        let pkgType = '';
        let sha = '';
        if (picked.zip && isAllowedUpdateUrl(picked.zip.browser_download_url)) {
          dlUrl = String(picked.zip.browser_download_url).trim();
          size = Number(picked.zip.size || 0) || 0;
          pkgType = picked.pkgType || 'hotfix';
        }
        if (dlUrl && picked.manifest && isAllowedUpdateUrl(picked.manifest.browser_download_url)) {
          try {
            const mr = await httpGetJson(picked.manifest.browser_download_url, 5000);
            if (mr.status === 200 && mr.data && typeof mr.data === 'object') {
              const mVer = String(mr.data.version || '').trim().replace(/^v/i, '');
              if (!mVer || compareVer(mVer, latest) === 0) {
                const rawSha = pkgType === 'full' ? (mr.data.fullSha256 || '') : (mr.data.sha256 || '');
                if (/^[0-9a-f]{64}$/i.test(String(rawSha).trim())) sha = String(rawSha).trim().toLowerCase();
              }
            }
          } catch {}
        }
        const pageUrl = (d.html_url && isAllowedUpdateUrl(d.html_url)) ? String(d.html_url) : GITHUB_RELEASE_PAGE;
        return {
          source: 'github-release',
          latest,
          downloadUrl: dlUrl,
          expectedSha256: sha,
          expectedSize: size,
          packageType: pkgType,
          releaseUrl: pageUrl,
          notes: String(d.body || '').trim().slice(0, 600),
        };
      }
    } else if (r.status) {
      relErr = 'Release HTTP ' + r.status;
    }
  } catch (e) {
    relErr = (e && e.message) ? String(e.message) : 'Release 请求失败';
  }

  const pkg = await httpGetJson(GITHUB_RAW_PKG_URL, 8000);
  if (pkg.status === 200 && pkg.data && typeof pkg.data === 'object' && pkg.data.version) {
    return {
      source: 'github-main',
      latest: String(pkg.data.version || '').trim().replace(/^v/i, ''),
      downloadUrl: '',
      expectedSha256: '',
      expectedSize: 0,
      packageType: '',
      releaseUrl: GITHUB_RELEASE_PAGE,
      notes: '',
    };
  }
  const pkgErr = pkg.status ? ('package.json HTTP ' + pkg.status) : '无法读取版本信息';
  throw new Error(relErr ? (relErr + ' / ' + pkgErr) : pkgErr);
}

async function checkUpdate(opts = {}) {
  const manual = !!(opts && opts.manual);
  if (inflightCheck) return inflightCheck;

  const manifestUrl = resolveManifestUrl();
  state.configured = true;
  state.officialConfigured = !!manifestUrl;
  state.checking = true;
  state.phase = 'checking';
  if (manual) state.error = '';
  emitState();

  inflightCheck = (async () => {
    try {
      let info = null;
      let officialErr = '';
      if (manifestUrl) {
        try {
          info = await fetchOfficialManifest(manifestUrl);
        } catch (e) {
          officialErr = (e && e.message) ? String(e.message) : '官网检查失败';
        }
      }
      if (!info) {
        try {
          info = await fetchGithubFallback();
        } catch (e) {
          const ghErr = (e && e.message) ? String(e.message) : 'GitHub 兜底检查失败';
          throw new Error(officialErr ? ('官网：' + officialErr + '；GitHub：' + ghErr) : ghErr);
        }
      }

      const cur = currentVer();
      const hasUpdate = compareVer(info.latest, cur) > 0;
      const cachedZip = path.join(updateTempDir(), 'update_v' + safeVerTag(info.latest) + '.zip');
      const alreadyDownloaded = hasUpdate && !!info.downloadUrl && fs.existsSync(cachedZip);
      const srcLabel = info.source === 'official'
        ? '官网直链'
        : (info.source === 'github-release' ? 'GitHub 兜底' : 'GitHub 主分支兜底');
      const msg = hasUpdate
        ? (alreadyDownloaded
          ? '安装包已就绪，可退出并安装'
          : (info.downloadUrl
            ? ('发现新版本 v' + info.latest + '（' + srcLabel + '）')
            : ('发现新版本 v' + info.latest + '（' + srcLabel + '，请前往下载页）')))
        : ('已是最新版本（' + srcLabel + '）');

      state = Object.assign({}, state, {
        configured: true,
        officialConfigured: !!manifestUrl,
        source: info.source,
        phase: hasUpdate ? (alreadyDownloaded ? 'downloaded' : 'available') : 'up-to-date',
        checking: false,
        current: cur,
        latest: info.latest,
        hasUpdate,
        packageType: hasUpdate ? info.packageType : '',
        downloadUrl: hasUpdate ? info.downloadUrl : '',
        expectedSha256: hasUpdate ? info.expectedSha256 : '',
        expectedSize: hasUpdate ? info.expectedSize : 0,
        downloadedFile: alreadyDownloaded ? cachedZip : '',
        percent: alreadyDownloaded ? 100 : 0,
        releaseUrl: info.releaseUrl,
        notes: info.notes,
        checkedAt: Date.now(),
        message: msg,
        error: '',
      });
      emitState();
      return pubState();
    } catch (e) {
      const msg = (e && e.message) ? String(e.message) : '检查失败';
      state = Object.assign({}, state, {
        checking: false,
        current: currentVer(),
        phase: manual ? 'error' : 'idle',
        checkedAt: Date.now(),
        error: manual ? ('检查失败：' + msg) : '',
      });
      emitState();
      return pubState();
    } finally {
      inflightCheck = null;
    }
  })();

  return inflightCheck;
}

function cleanupPartFile(p) {
  try { if (p && fs.existsSync(p)) fs.unlinkSync(p); } catch {}
}

function cancelDownload() {
  if (!activeDlReq && state.phase !== 'downloading') return { ok: true, state: pubState() };
  dlCanceled = true;
  try { if (activeDlReq) activeDlReq.destroy(); } catch {}
  try { if (activeDlStream) activeDlStream.destroy(); } catch {}
  cleanupPartFile(activeDlPart);
  activeDlReq = null;
  activeDlStream = null;
  activeDlPart = '';
  state = Object.assign({}, state, {
    phase: state.hasUpdate ? 'available' : 'idle',
    downloadedBytes: 0,
    percent: 0,
    message: '已取消下载',
    error: '',
  });
  emitState();
  return { ok: true, state: pubState() };
}

function downloadStream(urlStr, destPart, expectedSize, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (dlCanceled) return reject(new Error('CANCELED'));
    let u;
    try { u = new URL(urlStr); } catch { return reject(new Error('下载地址无效')); }
    if (!isAllowedUpdateUrl(urlStr)) return reject(new Error('仅允许从云景官网或 GitHub 下载更新包'));
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, {
      timeout: 30000,
      headers: { 'User-Agent': 'YunjingAI-Plugin/' + currentVer() },
    }, (res) => {
      const code = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location && redirects < 4) {
        const nextUrl = new URL(res.headers.location, u).toString();
        try { res.resume(); } catch {}
        if (!isAllowedUpdateUrl(nextUrl)) return reject(new Error('下载跳转地址不在允许范围内'));
        return downloadStream(nextUrl, destPart, expectedSize, redirects + 1).then(resolve, reject);
      }
      if (code !== 200) {
        try { res.resume(); } catch {}
        return reject(new Error('下载失败（HTTP ' + code + '）'));
      }
      const total = Number(res.headers['content-length']) || expectedSize || 0;
      if (total > MAX_DOWNLOAD_BYTES) {
        try { res.resume(); } catch {}
        return reject(new Error('更新包体积超出安全上限'));
      }
      fs.mkdirSync(path.dirname(destPart), { recursive: true });
      const hash = crypto.createHash('sha256');
      const ws = fs.createWriteStream(destPart);
      activeDlStream = ws;
      let received = 0;
      let lastEmit = 0;

      res.on('data', (chunk) => {
        if (dlCanceled) { try { req.destroy(); ws.destroy(); } catch {} return; }
        received += chunk.length;
        if (received > MAX_DOWNLOAD_BYTES) {
          try { req.destroy(new Error('更新包体积超出安全上限')); } catch {}
          return;
        }
        hash.update(chunk);
        const now = Date.now();
        if (now - lastEmit >= 120 || (total > 0 && received >= total)) {
          lastEmit = now;
          state.downloadedBytes = received;
          state.totalBytes = total;
          state.percent = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 0;
          state.message = total > 0 ? ('正在下载更新包 ' + state.percent + '%') : ('已下载 ' + (received / 1048576).toFixed(1) + ' MB');
          emitState();
        }
      });
      res.on('error', (err) => { try { ws.destroy(); } catch {} reject(err); });
      ws.on('error', reject);
      ws.on('finish', () => {
        if (dlCanceled) return reject(new Error('CANCELED'));
        resolve({ bytes: received, sha256: hash.digest('hex') });
      });
      res.pipe(ws);
    });
    activeDlReq = req;
    req.on('timeout', () => { try { req.destroy(new Error('下载超时，请重试')); } catch {} });
    req.on('error', reject);
  });
}

async function downloadUpdate() {
  if (state.phase === 'downloading') return { ok: true, running: true, state: pubState() };
  if (!state.hasUpdate || !state.downloadUrl || !isAllowedUpdateUrl(state.downloadUrl)) {
    return { ok: false, error: '当前版本暂无可直链下载的安装包，请点击前往下载页获取', state: pubState() };
  }
  dlCanceled = false;
  const dir = updateTempDir();
  fs.mkdirSync(dir, { recursive: true });
  const finalPath = path.join(dir, 'update_v' + safeVerTag(state.latest) + '.zip');
  const partPath = finalPath + '.part';
  activeDlPart = partPath;
  cleanupPartFile(partPath);

  state = Object.assign({}, state, {
    phase: 'downloading',
    downloadedBytes: 0,
    totalBytes: state.expectedSize || 0,
    percent: 0,
    message: state.source === 'official' ? '正在从云景官网下载更新包…' : '正在从 GitHub 兜底源下载更新包…',
    error: '',
  });
  emitState();

  try {
    const res = await downloadStream(state.downloadUrl, partPath, state.expectedSize || 0);
    if (state.expectedSha256 && res.sha256 !== state.expectedSha256) {
      cleanupPartFile(partPath);
      throw new Error('安装包 SHA256 校验失败，已自动删除损坏文件');
    }
    if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
    fs.renameSync(partPath, finalPath);
    state = Object.assign({}, state, {
      phase: 'downloaded',
      downloadedBytes: res.bytes,
      totalBytes: res.bytes,
      percent: 100,
      downloadedFile: finalPath,
      message: '下载并校验完成，可退出并安装更新',
      error: '',
    });
    emitState();
    return { ok: true, file: finalPath, state: pubState() };
  } catch (e) {
    cleanupPartFile(partPath);
    if (e && e.message === 'CANCELED') {
      return { ok: false, canceled: true, state: pubState() };
    }
    const msg = (e && e.message) ? String(e.message) : '下载失败';
    state = Object.assign({}, state, {
      phase: 'error',
      error: msg,
      message: '',
    });
    emitState();
    return { ok: false, error: msg, state: pubState() };
  } finally {
    activeDlReq = null;
    activeDlStream = null;
    activeDlPart = '';
  }
}

function checkBusyBeforeUpdate() {
  const reasons = [];
  try {
    const tasks = ctx.getGenTasks ? ctx.getGenTasks() : [];
    const runningGen = Array.isArray(tasks) ? tasks.filter((t) => t && t.status === 'running').length : 0;
    if (runningGen > 0) reasons.push('有 ' + runningGen + ' 个生图任务正在运行，请等待完成或取消后再更新');
  } catch {}
  try {
    if (ctx.autofixIsRunning && ctx.autofixIsRunning()) {
      reasons.push('自动修图批量任务正在执行，请等待完成或停止后再更新');
    }
  } catch {}
  try {
    if (ctx.portraitIsOpen && ctx.portraitIsOpen()) {
      reasons.push('人像精修工作台仍处于打开状态，请先确认回贴或关闭窗口后再更新');
    }
  } catch {}
  try {
    if (ctx.siteLibIsBusy && ctx.siteLibIsBusy()) {
      reasons.push('提示词库正在与云端同步，请等待几秒完成后再更新');
    }
  } catch {}
  return { busy: reasons.length > 0, reasons };
}

function psQuote(s) {
  return "'" + String(s || '').replace(/'/g, "''") + "'";
}

function buildUpdaterScript({ pid, appDir, exePath, zipPath, logPath, noRelaunch }) {
  const lines = [
    '$ErrorActionPreference = "Stop"',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$targetPid = ${Number(pid) || 0}`,
    `$appDir = ${psQuote(appDir)}`,
    `$exePath = ${psQuote(exePath)}`,
    `$zipPath = ${psQuote(zipPath)}`,
    `$logPath = ${psQuote(logPath)}`,
    `$noRelaunch = ${noRelaunch ? '$true' : '$false'}`,
    'function Write-UpdLog([string]$msg) {',
    '  try { Add-Content -LiteralPath $logPath -Value ((Get-Date -Format "yyyy-MM-dd HH:mm:ss") + " " + $msg) -Encoding UTF8 } catch {}',
    '}',
    'Write-UpdLog ("开始更新 pid=$targetPid appDir=$appDir zip=$zipPath")',
    '# 1) 等待旧进程安全退出（最多 20 秒）',
    'if ($targetPid -gt 0) {',
    '  $deadline = (Get-Date).AddSeconds(20)',
    '  while ((Get-Date) -lt $deadline) {',
    '    $p = Get-Process -Id $targetPid -ErrorAction SilentlyContinue',
    '    if (-not $p) { break }',
    '    Start-Sleep -Milliseconds 300',
    '  }',
    '  $still = Get-Process -Id $targetPid -ErrorAction SilentlyContinue',
    '  if ($still) { Write-UpdLog "旧进程超时未退出，强制结束"; Stop-Process -Id $targetPid -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 800 }',
    '}',
    '$stage = Join-Path $env:TEMP ("yj_upd_stage_" + [guid]::NewGuid().ToString("N"))',
    '$bak   = Join-Path $env:TEMP ("yj_upd_bak_" + [guid]::NewGuid().ToString("N"))',
    '$mode  = ""',
    'function Build-AsarIndex([string]$srcDir, [string]$asarOut) {',
    '  function Get-Node([string]$d) {',
    '    $o = [ordered]@{}',
    '    foreach ($it in @(Get-ChildItem -LiteralPath $d -Force | Sort-Object Name)) {',
    '      if ($it.PSIsContainer) { $o[$it.Name] = [ordered]@{ unpacked = $true; files = (Get-Node $it.FullName) } }',
    '      else {',
    '        $h = (Get-FileHash -LiteralPath $it.FullName -Algorithm SHA256).Hash.ToLower()',
    '        $o[$it.Name] = [ordered]@{ size = [int64]$it.Length; integrity = [ordered]@{ algorithm = "SHA256"; hash = $h; blockSize = 4194304; blocks = @($h) }; unpacked = $true }',
    '      }',
    '    }',
    '    return $o',
    '  }',
    '  $header = [ordered]@{ files = (Get-Node $srcDir) }',
    '  $json = $header | ConvertTo-Json -Depth 100 -Compress',
    '  $bytes = [Text.Encoding]::UTF8.GetBytes($json)',
    '  $padLen = [int]([Math]::Ceiling($bytes.Length / 4) * 4)',
    '  $payload = 4 + $padLen',
    '  $pickle = 4 + $payload',
    '  $ms = New-Object System.IO.MemoryStream',
    '  $bw = New-Object System.IO.BinaryWriter($ms)',
    '  $bw.Write([uint32]4); $bw.Write([uint32]$pickle); $bw.Write([uint32]$payload); $bw.Write([uint32]$bytes.Length); $bw.Write($bytes)',
    '  $rem = $padLen - $bytes.Length; if ($rem -gt 0) { $bw.Write((New-Object byte[] $rem)) }',
    '  $bw.Flush()',
    '  $tmp = $asarOut + ".new"',
    '  [IO.File]::WriteAllBytes($tmp, $ms.ToArray())',
    '  Move-Item -LiteralPath $tmp -Destination $asarOut -Force',
    '}',
    'try {',
    '  New-Item -ItemType Directory -Force -Path $stage | Out-Null',
    '  New-Item -ItemType Directory -Force -Path $bak | Out-Null',
    '  Add-Type -AssemblyName System.IO.Compression.FileSystem',
    '  [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $stage)',
    '  # 兼容顶层包一层目录的压缩包',
    '  $root = $stage',
    '  $topItems = @(Get-ChildItem -LiteralPath $stage -Force)',
    '  if ($topItems.Count -eq 1 -and $topItems[0].PSIsContainer -and $topItems[0].Name -ne "源码" -and $topItems[0].Name -ne "程序") { $root = $topItems[0].FullName }',
    '  $hotfixSrc = Join-Path $root "源码"',
    '  $fullApp   = Join-Path $root "程序"',
    '  $resDir    = Join-Path $appDir "resources"',
    '  if (Test-Path -LiteralPath (Join-Path $hotfixSrc "package.json")) {',
    '    $mode = "hotfix"',
    '    Write-UpdLog "检测到轻量热更包模式"',
    '    $unpacked = Join-Path $resDir "app.asar.unpacked"',
    '    $asarFile = Join-Path $resDir "app.asar"',
    '    if (Test-Path -LiteralPath $asarFile) { Copy-Item -LiteralPath $asarFile -Destination (Join-Path $bak "app.asar") -Force }',
    '    if (Test-Path -LiteralPath $unpacked) { & robocopy $unpacked (Join-Path $bak "app.asar.unpacked") /MIR /XD node_modules /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null }',
    '    $rc = @($hotfixSrc, $unpacked, "/MIR", "/XD", "node_modules", "/R:3", "/W:1", "/NFL", "/NDL", "/NJH", "/NJS", "/NP")',
    '    & robocopy @rc | Out-Null',
    '    if ($LASTEXITCODE -ge 8) { throw "热更镜像替换失败 robocopy=$LASTEXITCODE" }',
    '    $outerSrc = Join-Path $root "外围资源"',
    '    if (Test-Path -LiteralPath $outerSrc) {',
    '      $outerDst = Join-Path $resDir "外围资源"',
    '      & robocopy $outerSrc $outerDst /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null',
    '      if ($LASTEXITCODE -ge 8) { throw "外围资源镜像失败 robocopy=$LASTEXITCODE" }',
    '    }',
    '    Build-AsarIndex -srcDir $unpacked -asarOut $asarFile',
    '  } elseif (Test-Path -LiteralPath (Join-Path $fullApp "云景AI插件.exe")) {',
    '    $mode = "full"',
    '    Write-UpdLog "检测到全套包模式"',
    '    & robocopy $appDir $bak /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null',
    '    & robocopy $fullApp $appDir /MIR /R:3 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null',
    '    if ($LASTEXITCODE -ge 8) { throw "全套镜像替换失败 robocopy=$LASTEXITCODE" }',
    '  } else {',
    '    throw "更新包结构无法识别（未找到 源码\\package.json 或 程序\\云景AI插件.exe）"',
    '  }',
    '  Write-UpdLog "更新替换与旧冗余清理完成 (mode=$mode)"',
    '  Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue',
    '  Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue',
    '  Remove-Item -LiteralPath $bak -Recurse -Force -ErrorAction SilentlyContinue',
    '  Get-ChildItem -LiteralPath $env:TEMP -Filter "yunjing_apply_update_*.ps1" -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -ne $PSCommandPath } | Remove-Item -Force -ErrorAction SilentlyContinue',
    '  if (-not $noRelaunch -and (Test-Path -LiteralPath $exePath)) { Start-Process -FilePath $exePath }',
    '} catch {',
    '  Write-UpdLog ("更新失败，开始回滚: " + $_.Exception.Message)',
    '  try {',
    '    if ($mode -eq "hotfix") {',
    '      $resDir = Join-Path $appDir "resources"',
    '      $bakUnp = Join-Path $bak "app.asar.unpacked"',
    '      if (Test-Path -LiteralPath $bakUnp) { & robocopy $bakUnp (Join-Path $resDir "app.asar.unpacked") /MIR /XD node_modules /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null }',
    '      $bakAsar = Join-Path $bak "app.asar"',
    '      if (Test-Path -LiteralPath $bakAsar) { Copy-Item -LiteralPath $bakAsar -Destination (Join-Path $resDir "app.asar") -Force }',
    '    } elseif ($mode -eq "full") {',
    '      if (Test-Path -LiteralPath $bak) { & robocopy $bak $appDir /MIR /R:2 /W:1 /NFL /NDL /NJH /NJS /NP | Out-Null }',
    '    }',
    '    Write-UpdLog "已回滚至旧版本"',
    '  } catch { Write-UpdLog ("回滚异常: " + $_.Exception.Message) }',
    '  Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue',
    '  Remove-Item -LiteralPath $bak -Recurse -Force -ErrorAction SilentlyContinue',
    '  if (-not $noRelaunch -and (Test-Path -LiteralPath $exePath)) { Start-Process -FilePath $exePath }',
    '  exit 1',
    '}',
  ];
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function installUpdate(opts = {}) {
  const force = !!(opts && opts.force);
  const zipPath = state.downloadedFile;
  if (!zipPath || !fs.existsSync(zipPath)) {
    return { ok: false, error: '未找到已下载的更新包，请重新下载' };
  }
  const pf = checkBusyBeforeUpdate();
  if (pf.busy && !force) {
    return { ok: false, busy: true, reasons: pf.reasons, error: pf.reasons[0] || '有任务正在运行' };
  }
  const exePath = app.getPath('exe');
  const appDir = path.dirname(exePath);
  const logPath = path.join(os.tmpdir(), 'yunjing-update.log');
  const scriptPath = path.join(os.tmpdir(), 'yunjing_apply_update_' + Date.now() + '.ps1');
  const script = buildUpdaterScript({ pid: process.pid, appDir, exePath, zipPath, logPath, noRelaunch: false });
  fs.writeFileSync(scriptPath, script, 'utf8');

  state = Object.assign({}, state, { phase: 'installing', message: '正在安全退出并安装更新…' });
  emitState();

  try { if (ctx.flushConfig) ctx.flushConfig(); } catch {}
  try { if (ctx.flushPlib) ctx.flushPlib(); } catch {}
  try { if (ctx.flushChatStore) ctx.flushChatStore(); } catch {}
  try { if (ctx.flushTasks) ctx.flushTasks(); } catch {}
  try { if (ctx.fgwatchStop) ctx.fgwatchStop(); } catch {}

  try {
    const child = spawn('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath,
    ], { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch (e) {
    return { ok: false, error: '启动更新安装脚本失败：' + ((e && e.message) || e) };
  }
  setTimeout(() => { try { app.exit(0); } catch {} }, 180);
  return { ok: true };
}

ipcMain.handle('app-update-state', () => pubState());
ipcMain.handle('app-check-update', () => checkUpdate({ manual: true }));
ipcMain.handle('app-download-update', () => downloadUpdate());
ipcMain.handle('app-cancel-update', () => cancelDownload());
ipcMain.handle('app-update-preflight', () => checkBusyBeforeUpdate());
ipcMain.handle('app-install-update', (_e, opts) => installUpdate(opts || {}));
ipcMain.handle('app-open-release', async () => {
  const url = String(state.releaseUrl || DEFAULT_SITE_PAGE);
  if (!isAllowedUpdateUrl(url)) return { ok: false, error: '仅允许打开云景官网或 GitHub 发布页链接' };
  try { await shell.openExternal(url); return { ok: true }; }
  catch { return { ok: false, error: '打不开浏览器' }; }
});

ctx.compareVer = compareVer;
ctx.isAllowedUpdateUrl = isAllowedUpdateUrl;
ctx.checkBusyBeforeUpdate = checkBusyBeforeUpdate;
ctx.buildUpdaterScript = buildUpdaterScript;
ctx.updaterAutoStart = () => {
  const t = setTimeout(() => { void checkUpdate({ manual: false }); }, 5000);
  if (t.unref) t.unref();
};
