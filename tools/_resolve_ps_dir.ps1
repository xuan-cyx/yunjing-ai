# 动态解析本机已安装的「云景AI插件」目录（避免在开源脚本中硬编码个人目录名）
# 查找顺序：
#   1. 环境变量 $env:YUNJING_PS_PLUGIN_DIR
#   2. Windows 卸载注册表 InstallLocation（HKLM / HKCU）
#   3. Photoshop 注册表 ApplicationPath 拼接 Plug-ins\云景AI插件
#   4. 常见默认路径 C:\Program Files\Adobe\Adobe Photoshop *\Plug-ins\云景AI插件
#   5. 本地固定磁盘前两层目录扫描 *Adobe Photoshop*\Plug-ins\云景AI插件

function Resolve-YunjingPluginDir {
  param(
    [string]$FallbackDir = ''
  )

  # 1) 环境变量显式指定
  if ($env:YUNJING_PS_PLUGIN_DIR -and (Test-Path -LiteralPath $env:YUNJING_PS_PLUGIN_DIR)) {
    return $env:YUNJING_PS_PLUGIN_DIR
  }

  # 2) 注册表卸载项 InstallLocation
  $unKeys = @(
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\64d07aa3-e03a-5454-9c80-f5863daea2b3',
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\64d07aa3-e03a-5454-9c80-f5863daea2b3'
  )
  foreach ($k in $unKeys) {
    $loc = (Get-ItemProperty -LiteralPath $k -ErrorAction SilentlyContinue).InstallLocation
    if ($loc -and (Test-Path -LiteralPath $loc)) { return $loc }
  }

  # 3) Photoshop 注册表 ApplicationPath
  $psRoots = Get-ChildItem -Path 'HKLM:\SOFTWARE\Adobe\Photoshop' -ErrorAction SilentlyContinue | Sort-Object Name -Descending
  foreach ($r in $psRoots) {
    $appPath = (Get-ItemProperty -LiteralPath $r.PSPath -ErrorAction SilentlyContinue).ApplicationPath
    if ($appPath) {
      $cand = Join-Path $appPath 'Plug-ins\云景AI插件'
      if (Test-Path -LiteralPath $cand) { return $cand }
    }
  }

  # 4) 默认 Adobe 安装目录
  $defAdobe = 'C:\Program Files\Adobe'
  if (Test-Path -LiteralPath $defAdobe) {
    $psDirs = Get-ChildItem -LiteralPath $defAdobe -Directory -Filter 'Adobe Photoshop*' -ErrorAction SilentlyContinue | Sort-Object Name -Descending
    foreach ($d in $psDirs) {
      $cand = Join-Path $d.FullName 'Plug-ins\云景AI插件'
      if (Test-Path -LiteralPath $cand) { return $cand }
    }
  }

  # 5) 本地固定磁盘前两层扫描
  $drives = Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue | Where-Object { $_.Root -match '^[A-Z]:\\$' }
  foreach ($dr in $drives) {
    $lvl1 = Get-ChildItem -LiteralPath $dr.Root -Directory -ErrorAction SilentlyContinue
    foreach ($d1 in $lvl1) {
      if ($d1.Name -like '*Adobe Photoshop*') {
        $cand = Join-Path $d1.FullName 'Plug-ins\云景AI插件'
        if (Test-Path -LiteralPath $cand) { return $cand }
      }
      $lvl2 = Get-ChildItem -LiteralPath $d1.FullName -Directory -ErrorAction SilentlyContinue
      foreach ($d2 in $lvl2) {
        if ($d2.Name -like '*Adobe Photoshop*') {
          $cand = Join-Path $d2.FullName 'Plug-ins\云景AI插件'
          if (Test-Path -LiteralPath $cand) { return $cand }
        }
        $lvl3 = Get-ChildItem -LiteralPath $d2.FullName -Directory -Filter '*Adobe Photoshop*' -ErrorAction SilentlyContinue
        foreach ($d3 in $lvl3) {
          $cand = Join-Path $d3.FullName 'Plug-ins\云景AI插件'
          if (Test-Path -LiteralPath $cand) { return $cand }
        }
      }
    }
  }

  if ($FallbackDir -and (Test-Path -LiteralPath $FallbackDir)) { return $FallbackDir }

  throw "未能自动找到「云景AI插件」安装目录。请确认已将插件放入 Photoshop 的 Plug-ins\云景AI插件 目录，或先设置环境变量：`$env:YUNJING_PS_PLUGIN_DIR = '你的插件路径'"
}
