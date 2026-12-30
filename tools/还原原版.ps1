# 一键还原原版：恢复安装目录里原始的 app.asar 和 app.asar.unpacked
$ErrorActionPreference = 'Stop'
$proj = Split-Path -Parent $PSScriptRoot
$bak = Join-Path $proj '备份原版'
. (Join-Path $PSScriptRoot '_resolve_ps_dir.ps1')
$appDir = Resolve-YunjingPluginDir
$res = Join-Path $appDir 'resources'

if (-not (Test-Path -LiteralPath (Join-Path $bak 'app.asar'))) { throw "找不到原版备份：$bak\app.asar" }
if (-not (Test-Path -LiteralPath $res)) { throw "找不到云景AI插件的 resources 目录：$res" }

Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq '云景AI插件' -or $_.Name -eq '橙AIper' } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 800

# 如果之前改过 exe 图标（备份原版里有 exe），连 exe 一起还原成原版（放回当前程序文件名）
$exeBak = Join-Path $bak '橙AIper.exe'
if (Test-Path -LiteralPath $exeBak) {
  Copy-Item -LiteralPath $exeBak -Destination (Join-Path $appDir '云景AI插件.exe') -Force
}
Copy-Item -LiteralPath (Join-Path $bak 'app.asar') -Destination (Join-Path $res 'app.asar') -Force
if (Test-Path -LiteralPath (Join-Path $res 'app.asar.unpacked')) {
  Remove-Item -LiteralPath (Join-Path $res 'app.asar.unpacked') -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $bak 'app.asar.unpacked') -Destination (Join-Path $res 'app.asar.unpacked') -Recurse -Force

Write-Host ''
Write-Host '已还原为原版橙AIper 内容（程序文件名仍为 云景AI插件.exe；源码目录里的修改不会丢，只是暂时不生效）。' -ForegroundColor Green