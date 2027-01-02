$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$repoRoot    = Split-Path -Parent $PSScriptRoot
$srcPkg      = Join-Path $repoRoot '源码\package.json'
$applyScript = Join-Path $repoRoot 'tools\应用修改.ps1'
$installDoc  = Join-Path $repoRoot '云景AI插件_安装说明.txt'
$adaptDoc    = Join-Path $repoRoot '云景适配说明.txt'
$fullDoc     = Join-Path $repoRoot '云景AI插件说明.md'
$licenseFile = Join-Path $repoRoot 'LICENSE'
. (Join-Path $PSScriptRoot '_resolve_ps_dir.ps1')
$installed   = Resolve-YunjingPluginDir
$distRoot    = 'D:\Yunjing\releases\云景AI插件'
$distApp     = Join-Path $distRoot '程序'
$distSrc     = Join-Path $distRoot '开发源码'

if (-not (Test-Path $installed)) {
  throw "未找到已安装的插件目录: $installed"
}

$pkg = Get-Content -Raw -Encoding UTF8 $srcPkg | ConvertFrom-Json
$ver = [string]$pkg.version
if (-not $ver) { throw '未能从 源码\package.json 读取版本号' }

Write-Host "==> [1/5] 先同步最新源码到安装目录 (v$ver)..." -ForegroundColor Cyan
$psExe = if (Get-Command pwsh -ErrorAction SilentlyContinue) { 'pwsh' } else { 'powershell' }
& $psExe -NoProfile -ExecutionPolicy Bypass -File $applyScript
if ($LASTEXITCODE -ne 0) { throw "应用修改.ps1 执行失败 (exit=$LASTEXITCODE)" }

Write-Host "==> [2/5] 构建独立发布目录 $distRoot (程序 + 开发源码 + 全部说明文档)..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $distRoot | Out-Null

# 清理目标中的旧嵌套目录、旧 zip 与旧 latest.json
$oldNested = Join-Path $distRoot '云景AI插件'
if (Test-Path -LiteralPath $oldNested) {
  Remove-Item -LiteralPath $oldNested -Recurse -Force
}
Get-ChildItem -LiteralPath $distRoot -Filter '云景AI插件_*.zip' -File -ErrorAction SilentlyContinue |
  Remove-Item -Force
$oldManifest = Join-Path $distRoot 'latest.json'
if (Test-Path -LiteralPath $oldManifest) { Remove-Item -LiteralPath $oldManifest -Force }

New-Item -ItemType Directory -Force -Path $distApp | Out-Null
New-Item -ItemType Directory -Force -Path $distSrc | Out-Null

# 镜像程序目录（排除日志/卸载器/隐私文件）
$rcApp = @(
  $installed, $distApp, '/MIR', '/R:2', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP',
  '/XF', 'debug.log', 'Uninstall *.exe', '*.bak', 'config.json', '.env', '*.key', '*.log',
  '/XD', 'data'
)
& robocopy @rcApp | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy 程序目录失败 (exit=$LASTEXITCODE)" }

# 镜像开发源码（源码 + tools + 外围资源，排除 node_modules/.git/日志/数据/密钥）
foreach ($sub in @('源码', 'tools', '外围资源')) {
  $srcSub = Join-Path $repoRoot $sub
  $dstSub = Join-Path $distSrc $sub
  if (Test-Path -LiteralPath $srcSub) {
    $rcSrc = @(
      $srcSub, $dstSub, '/MIR', '/R:2', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP',
      '/XF', '*.log', '*.bak', 'config.json', '.env', '*.key',
      '/XD', 'node_modules', '.git', 'data'
    )
    & robocopy @rcSrc | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy 开发源码/$sub 失败 (exit=$LASTEXITCODE)" }
  }
}

# 复制全部说明文档与许可文件到发布目录根目录
Copy-Item -LiteralPath $installDoc  -Destination (Join-Path $distRoot '安装说明.txt')       -Force
Copy-Item -LiteralPath $adaptDoc    -Destination (Join-Path $distRoot '云景适配说明.txt')   -Force
Copy-Item -LiteralPath $fullDoc     -Destination (Join-Path $distRoot '云景AI插件说明.md')  -Force
Copy-Item -LiteralPath $licenseFile -Destination (Join-Path $distRoot 'LICENSE')            -Force

Write-Host "==> [3/5] 打包全套分发 ZIP 与轻量热更包..." -ForegroundColor Cyan
$zipName    = "云景AI插件_v${ver}_全套.zip"
$zipPath    = Join-Path $distRoot $zipName
$hotName    = "云景AI插件_v${ver}_热更包.zip"
$hotPath    = Join-Path $distRoot $hotName
$stageTop   = Join-Path $env:TEMP ("yj_dist_stage_" + [guid]::NewGuid().ToString('N'))
$stageDir   = Join-Path $stageTop "云景AI插件_v${ver}_全套"
$hotStage   = Join-Path $stageTop 'hotfix'

try {
  Add-Type -AssemblyName System.IO.Compression.FileSystem

  # 全套包
  New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
  & robocopy $distApp (Join-Path $stageDir '程序') '/E' '/R:2' '/W:1' '/NFL' '/NDL' '/NJH' '/NJS' '/NP' | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "staging 程序 robocopy 失败 (exit=$LASTEXITCODE)" }
  & robocopy $distSrc (Join-Path $stageDir '开发源码') '/E' '/R:2' '/W:1' '/NFL' '/NDL' '/NJH' '/NJS' '/NP' | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "staging 开发源码 robocopy 失败 (exit=$LASTEXITCODE)" }
  Copy-Item -LiteralPath (Join-Path $distRoot '安装说明.txt')      -Destination (Join-Path $stageDir '安装说明.txt')      -Force
  Copy-Item -LiteralPath (Join-Path $distRoot '云景适配说明.txt')  -Destination (Join-Path $stageDir '云景适配说明.txt')  -Force
  Copy-Item -LiteralPath (Join-Path $distRoot '云景AI插件说明.md') -Destination (Join-Path $stageDir '云景AI插件说明.md') -Force
  Copy-Item -LiteralPath (Join-Path $distRoot 'LICENSE')           -Destination (Join-Path $stageDir 'LICENSE')           -Force
  [System.IO.Compression.ZipFile]::CreateFromDirectory($stageDir, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $true)

  # 轻量热更包（仅含 源码 + 外围资源，供官网自动更新镜像替换使用）
  New-Item -ItemType Directory -Force -Path $hotStage | Out-Null
  & robocopy (Join-Path $distSrc '源码') (Join-Path $hotStage '源码') '/E' '/R:2' '/W:1' '/NFL' '/NDL' '/NJH' '/NJS' '/NP' | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "hotfix 源码 robocopy 失败 (exit=$LASTEXITCODE)" }
  if (Test-Path -LiteralPath (Join-Path $distSrc '外围资源')) {
    & robocopy (Join-Path $distSrc '外围资源') (Join-Path $hotStage '外围资源') '/E' '/R:2' '/W:1' '/NFL' '/NDL' '/NJH' '/NJS' '/NP' | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "hotfix 外围资源 robocopy 失败 (exit=$LASTEXITCODE)" }
  }
  [System.IO.Compression.ZipFile]::CreateFromDirectory($hotStage, $hotPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)
} finally {
  if (Test-Path -LiteralPath $stageTop) {
    Remove-Item -LiteralPath $stageTop -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Write-Host "==> [4/5] 生成官网更新清单模板 latest.json..." -ForegroundColor Cyan
$zi = Get-Item -LiteralPath $zipPath
$hi = Get-Item -LiteralPath $hotPath
$fullHash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLower()
$hotHash  = (Get-FileHash -LiteralPath $hotPath -Algorithm SHA256).Hash.ToLower()
$manifest = [ordered]@{
  version     = $ver
  packageType = 'hotfix'
  url         = ''
  urlHint     = "https://yunjing0810.xyz/downloads/yunjing-ai/$hotName"
  sha256      = $hotHash
  size        = [int64]$hi.Length
  fullUrl     = ''
  fullUrlHint = "https://yunjing0810.xyz/downloads/yunjing-ai/$zipName"
  fullSha256  = $fullHash
  fullSize    = [int64]$zi.Length
  pageUrl     = 'https://yunjing0810.xyz'
  releasedAt  = (Get-Date).ToString('yyyy-MM-ddTHH:mm:ss+08:00')
  notes       = "云景AI插件 v$ver：官网正式部署后将 url / fullUrl 填入直链即可启用一键自动更新。"
}
$manifestJson = $manifest | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $distRoot 'latest.json'), $manifestJson, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "==> [5/5] 完成！" -ForegroundColor Green
Write-Host ("独立发布目录: {0}" -f $distRoot)
Write-Host ("全套分发压缩包: {0} ({1} MB)" -f $zipPath, [math]::Round($zi.Length / 1MB, 2))
Write-Host ("轻量热更更新包: {0} ({1} MB)" -f $hotPath, [math]::Round($hi.Length / 1MB, 2))
Write-Host ("官网清单模板:   {0}" -f (Join-Path $distRoot 'latest.json'))