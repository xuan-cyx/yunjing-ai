# 一键应用修改：把「源码」目录部署成松散模式，改完源码后双击运行即可生效
# 原理：把 app.asar 换成一个“所有文件都指向 app.asar.unpacked 目录”的索引头，
#        Electron 启动时会直接读 resources\app.asar.unpacked\ 里的真实文件，不需要重新打包。
$ErrorActionPreference = 'Stop'
$proj = Split-Path -Parent $PSScriptRoot
$src = Join-Path $proj '源码'
$bak = Join-Path $proj '备份原版'
. (Join-Path $PSScriptRoot '_resolve_ps_dir.ps1')
$appDir = Resolve-YunjingPluginDir
$res = Join-Path $appDir 'resources'

if (-not (Test-Path -LiteralPath $src)) { throw "找不到源码目录：$src" }
if (-not (Test-Path -LiteralPath $res)) { throw "找不到云景AI插件的 resources 目录：$res`n（如果你移动过 Photoshop 或云景AI插件，请用记事本打开本脚本改第一段的 appDir 路径）" }

# 1) 停掉正在运行的云景AI插件（文件被占用时无法替换）
Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq '云景AI插件' -or $_.Name -eq '橙AIper' } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 800

# 2) 首次运行先备份原版
if (-not (Test-Path -LiteralPath (Join-Path $bak 'app.asar'))) {
  New-Item -ItemType Directory -Path $bak -Force | Out-Null
  Copy-Item -LiteralPath (Join-Path $res 'app.asar') -Destination (Join-Path $bak 'app.asar') -Force
  Copy-Item -LiteralPath (Join-Path $res 'app.asar.unpacked') -Destination (Join-Path $bak 'app.asar.unpacked') -Recurse -Force
}

# 3) 按「源码」目录生成松散模式的 app.asar（只含索引头：每个文件标 unpacked=true + SHA256）
function Get-FilesNode([string]$dir) {
  $files = [ordered]@{}
  foreach ($item in @(Get-ChildItem -LiteralPath $dir -Force | Sort-Object Name)) {
    if ($item.PSIsContainer) {
      $files[$item.Name] = [ordered]@{ unpacked = $true; files = (Get-FilesNode $item.FullName) }
    } else {
      $hash = (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash.ToLower()
      $files[$item.Name] = [ordered]@{
        size      = [int64]$item.Length
        integrity = [ordered]@{ algorithm = 'SHA256'; hash = $hash; blockSize = 4194304; blocks = @($hash) }
        unpacked  = $true
      }
    }
  }
  return $files
}

Write-Host '正在生成 app.asar 索引...'
$rootFiles = Get-FilesNode $src
$srcNm = Join-Path $src 'node_modules'
$instNm = Join-Path $res 'app.asar.unpacked\node_modules'
if ((-not (Test-Path -LiteralPath $srcNm)) -and (Test-Path -LiteralPath $instNm)) {
  Write-Host '检测到源码不含 node_modules，保留安装目录现有 node_modules 索引...'
  $rootFiles['node_modules'] = [ordered]@{ unpacked = $true; files = (Get-FilesNode $instNm) }
}
$header = [ordered]@{ files = $rootFiles }
$json = $header | ConvertTo-Json -Depth 100 -Compress
$bytes = [Text.Encoding]::UTF8.GetBytes($json)
$paddedLen = [int]([Math]::Ceiling($bytes.Length / 4) * 4)
$payloadSize = 4 + $paddedLen
$pickleSize = 4 + $payloadSize

$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)
$bw.Write([uint32]4)
$bw.Write([uint32]$pickleSize)
$bw.Write([uint32]$payloadSize)
$bw.Write([uint32]$bytes.Length)
$bw.Write($bytes)
$pad = $paddedLen - $bytes.Length
if ($pad -gt 0) { $bw.Write((New-Object byte[] $pad)) }
$bw.Flush()
$tmpAsar = Join-Path $res 'app.asar.new'
[IO.File]::WriteAllBytes($tmpAsar, $ms.ToArray())
Move-Item -LiteralPath $tmpAsar -Destination (Join-Path $res 'app.asar') -Force

# 4) 把「源码」镜像到 resources\app.asar.unpacked（/MIR 会清掉多余旧文件）
Write-Host '正在同步源码到 app.asar.unpacked ...'
$roboArgs = @($src, (Join-Path $res 'app.asar.unpacked'), '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/NP')
if (-not (Test-Path -LiteralPath $srcNm)) { $roboArgs += @('/XD', 'node_modules') }
& robocopy @roboArgs | Out-Null
if ($LASTEXITCODE -ge 8) { throw "复制源码到 app.asar.unpacked 失败（robocopy 返回码 $LASTEXITCODE）" }

# 4b) 同步外围资源：PS 桥接 67（com.yunjing.bridge）、提示音、安装脚本（/MIR 清旧文件）
$outer = Join-Path $proj '外围资源'
foreach ($pair in @(@('ps-bridge', 'ps-bridge'), @('sounds', 'sounds'))) {
  $from = Join-Path $outer $pair[0]; $to = Join-Path $res $pair[1]
  if (Test-Path -LiteralPath $from) {
    & robocopy $from $to /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "复制外围资源 $($pair[0]) 失败（robocopy 返回码 $LASTEXITCODE）" }
  }
}
foreach ($f in @('bridge-machine-install.ps1', 'elevate.exe')) {
  $from = Join-Path $outer $f
  if (Test-Path -LiteralPath $from) { Copy-Item -LiteralPath $from -Destination (Join-Path $res $f) -Force }
}

Write-Host ''
Write-Host '完成！修改已应用，现在启动云景AI插件就能看到效果。' -ForegroundColor Green
Write-Host "源码目录：$src"
Write-Host '以后每次改完源码，再双击一次本脚本即可；想恢复原版就双击「一键还原原版.bat」。'