$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$repoRoot    = 'D:\YunjingAI'
$srcPkg      = Join-Path $repoRoot '源码\package.json'
$applyScript = Join-Path $repoRoot 'tools\应用修改.ps1'
$installDoc  = Join-Path $repoRoot '云景AI插件_安装说明.txt'
$licenseFile = Join-Path $repoRoot 'LICENSE'
$installed   = 'C:\Program Files\Adobe\Adobe Photoshop 2026\Plug-ins\云景AI插件'
$distRoot    = 'D:\云景AI插件'
$distApp     = Join-Path $distRoot '云景AI插件'

if (-not (Test-Path $installed)) {
  throw "未找到已安装的插件目录: $installed"
}

$pkg = Get-Content -Raw -Encoding UTF8 $srcPkg | ConvertFrom-Json
$ver = [string]$pkg.version
if (-not $ver) { throw '未能从 源码\package.json 读取版本号' }

Write-Host "==> [1/4] 先同步最新源码到安装目录 (v$ver)..." -ForegroundColor Cyan
& powershell -ExecutionPolicy Bypass -File $applyScript
if ($LASTEXITCODE -ne 0) { throw "应用修改.ps1 执行失败 (exit=$LASTEXITCODE)" }

Write-Host "==> [2/4] 镜像绿色版程序到 $distApp (自动排除日志/卸载器/隐私文件)..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $distRoot | Out-Null
New-Item -ItemType Directory -Force -Path $distApp | Out-Null

# 清理目标中的旧 zip
Get-ChildItem -LiteralPath $distRoot -Filter '云景AI插件_*.zip' -File -ErrorAction SilentlyContinue |
  Remove-Item -Force

# 镜像程序目录（robocopy 成功退出码为 0..7）
$rcArgs = @(
  $installed, $distApp, '/MIR', '/R:2', '/W:1', '/NFL', '/NDL', '/NJH', '/NJS', '/NP',
  '/XF', 'debug.log', 'Uninstall *.exe', '*.bak', 'config.json', '.env', '*.key', '*.log',
  '/XD', 'data'
)
& robocopy @rcArgs | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy 失败 (exit=$LASTEXITCODE)" }

Copy-Item -LiteralPath $installDoc -Destination (Join-Path $distRoot '安装说明.txt') -Force
Copy-Item -LiteralPath $licenseFile -Destination (Join-Path $distRoot 'LICENSE') -Force

Write-Host "==> [3/4] 打包免安装分发 ZIP..." -ForegroundColor Cyan
$zipName  = "云景AI插件_v${ver}_绿色版.zip"
$zipPath  = Join-Path $distRoot $zipName
$stageTop = Join-Path $env:TEMP ("yj_dist_stage_" + [guid]::NewGuid().ToString('N'))
$stageDir = Join-Path $stageTop "云景AI插件_v${ver}"

try {
  New-Item -ItemType Directory -Force -Path $stageDir | Out-Null
  & robocopy $distApp (Join-Path $stageDir '云景AI插件') '/E' '/R:2' '/W:1' '/NFL' '/NDL' '/NJH' '/NJS' '/NP' | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "staging robocopy 失败 (exit=$LASTEXITCODE)" }
  Copy-Item -LiteralPath (Join-Path $distRoot '安装说明.txt') -Destination (Join-Path $stageDir '安装说明.txt') -Force
  Copy-Item -LiteralPath (Join-Path $distRoot 'LICENSE') -Destination (Join-Path $stageDir 'LICENSE') -Force

  if (Test-Path -LiteralPath $zipPath) { Remove-Item -LiteralPath $zipPath -Force }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory($stageDir, $zipPath, [System.IO.Compression.CompressionLevel]::Optimal, $true)
} finally {
  if (Test-Path -LiteralPath $stageTop) {
    Remove-Item -LiteralPath $stageTop -Recurse -Force -ErrorAction SilentlyContinue
  }
}

Write-Host "==> [4/4] 完成！" -ForegroundColor Green
$zi = Get-Item -LiteralPath $zipPath
$mb = [math]::Round($zi.Length / 1MB, 2)
Write-Host ("独立发布目录: {0}" -f $distRoot)
Write-Host ("可直接发送压缩包: {0} ({1} MB)" -f $zipPath, $mb)
