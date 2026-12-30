# 一次性提权收尾：把云景桥接 1.0.67（com.yunjing.bridge）装到机器级 UXP，清理旧 com.orange.bridge 残留
$ErrorActionPreference = 'Stop'
$log = Join-Path $env:TEMP 'yj-bridge67-result.txt'
try {
  $utf8 = New-Object System.Text.UTF8Encoding $false
  $src = Join-Path (Split-Path -Parent $PSScriptRoot) '外围资源\ps-bridge'
  $mf = Get-Content -Raw -Encoding UTF8 (Join-Path $src 'manifest.json') | ConvertFrom-Json
  $ver = [string]$mf.version
  $name = [string]$mf.name

  $extBase = 'C:\Program Files\Common Files\Adobe\UXP\Plugins\External'
  $dst = Join-Path $extBase 'com.yunjing.bridge_live'
  $regDir = 'C:\Program Files\Common Files\Adobe\UXP\PluginsInfo\v1'
  $reg = Join-Path $regDir 'PS.json'

  New-Item -ItemType Directory -Force -Path $dst | Out-Null
  Copy-Item -Path (Join-Path $src '*') -Destination $dst -Recurse -Force
  New-Item -ItemType Directory -Force -Path $regDir | Out-Null

  $j = $null
  if (Test-Path -LiteralPath $reg) { try { $j = Get-Content -Raw -Encoding UTF8 -LiteralPath $reg | ConvertFrom-Json } catch {} }
  if (-not $j) { $j = [pscustomobject]@{ plugins = @() } }
  if (-not $j.plugins) { $j | Add-Member -Force -MemberType NoteProperty -Name plugins -Value @() }
  $entry = [pscustomobject]@{
    hostMinVersion = [string]$mf.host.minVersion
    name = $name
    path = '$systemPlugins\External\com.yunjing.bridge_live'
    pluginId = 'com.yunjing.bridge'
    status = 'enabled'
    type = 'uxp'
    versionString = $ver
  }
  $j.plugins = @($j.plugins | Where-Object { $_ -and $_.pluginId -ne 'com.yunjing.bridge' -and $_.pluginId -ne 'com.orange.bridge' }) + $entry
  [IO.File]::WriteAllText($reg, ($j | ConvertTo-Json -Depth 8), $utf8)

  Get-ChildItem -LiteralPath $extBase -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -like 'com.orange.bridge*' -or ($_.Name -like 'com.yunjing.bridge_*' -and $_.Name -ne 'com.yunjing.bridge_live') } |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue

  # 用户级：清理旧橙桥接目录与同 ID 新目录，避免与机器级重复加载；PS.json 同步摘掉旧条目
  $userExt = Join-Path $env:APPDATA 'Adobe\UXP\Plugins\External'
  $userReg = Join-Path $env:APPDATA 'Adobe\UXP\PluginsInfo\v1\PS.json'
  if (Test-Path -LiteralPath $userExt) {
    Get-ChildItem -LiteralPath $userExt -Directory -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -like 'com.orange.bridge*' -or $_.Name -like 'com.yunjing.bridge*' } |
      Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  }
  if (Test-Path -LiteralPath $userReg) {
    try {
      $uj = Get-Content -Raw -Encoding UTF8 -LiteralPath $userReg | ConvertFrom-Json
      if ($uj -and $uj.plugins) {
        $uj.plugins = @($uj.plugins | Where-Object { $_ -and $_.pluginId -ne 'com.yunjing.bridge' -and $_.pluginId -ne 'com.orange.bridge' })
        [IO.File]::WriteAllText($userReg, ($uj | ConvertTo-Json -Depth 8), $utf8)
      }
    } catch {}
  }

  [IO.File]::WriteAllText($log, "OK`nID=" + $mf.id + "`nVER=" + $ver + "`nNAME=" + $name + "`n", $utf8)
} catch {
  [IO.File]::WriteAllText($log, "ERR " + $_.Exception.Message + "`n", (New-Object System.Text.UTF8Encoding $false))
}