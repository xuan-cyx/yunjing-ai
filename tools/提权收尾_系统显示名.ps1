# 一次性提权收尾：只改系统级显示名（Program Files 的 UXP 桥接注册 + HKLM 卸载项），不动程序逻辑
$ErrorActionPreference = 'Stop'
$log = Join-Path $env:TEMP 'yj-elevate-result.txt'
try {
  $utf8 = New-Object System.Text.UTF8Encoding $false

  function Patch-Name([string]$p) {
    if (-not (Test-Path -LiteralPath $p)) { throw "缺少文件：$p" }
    $raw = Get-Content -LiteralPath $p -Raw -Encoding UTF8
    $new = [regex]::Replace($raw, '("name"\s*:\s*)"橙子桥接"', '$1"云景桥接"')
    $new = [regex]::Replace($new, '("default"\s*:\s*)"橙子桥接"', '$1"云景桥接"')
    [IO.File]::WriteAllText($p, $new, $utf8)
  }

  $machUxp = 'C:\Program Files\Common Files\Adobe\UXP\Plugins\External\com.orange.bridge_live\manifest.json'
  $machPs = 'C:\Program Files\Common Files\Adobe\UXP\PluginsInfo\v1\PS.json'
  Patch-Name $machUxp
  Patch-Name $machPs

  . (Join-Path $PSScriptRoot '_resolve_ps_dir.ps1')
  $appDir = Resolve-YunjingPluginDir
  $exe = Join-Path $appDir '云景AI插件.exe'
  $un = Join-Path $appDir 'Uninstall 云景AI插件.exe'
  $key = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\64d07aa3-e03a-5454-9c80-f5863daea2b3'
  Set-ItemProperty -LiteralPath $key -Name DisplayName -Value '云景AI插件'
  Set-ItemProperty -LiteralPath $key -Name Publisher -Value '云景工作室（原作 橙子是oranG）'
  Set-ItemProperty -LiteralPath $key -Name DisplayVersion -Value 'X1.00'
  Set-ItemProperty -LiteralPath $key -Name DisplayIcon -Value "$exe,0"
  Set-ItemProperty -LiteralPath $key -Name UninstallString -Value "`"$un`" /allusers"
  Set-ItemProperty -LiteralPath $key -Name QuietUninstallString -Value "`"$un`" /allusers /S"
  New-ItemProperty -LiteralPath $key -Name InstallLocation -Value $appDir -PropertyType String -Force | Out-Null
  New-ItemProperty -LiteralPath $key -Name URLInfoAbout -Value 'https://yunjing0810.xyz' -PropertyType String -Force | Out-Null
  New-ItemProperty -LiteralPath $key -Name HelpLink -Value 'https://yunjing0810.xyz' -PropertyType String -Force | Out-Null

  [IO.File]::WriteAllText($log, "OK`n", $utf8)
} catch {
  [IO.File]::WriteAllText($log, "ERR " + $_.Exception.Message + "`n", (New-Object System.Text.UTF8Encoding $false))
}