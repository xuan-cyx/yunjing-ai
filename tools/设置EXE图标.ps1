# 把「源码\src\yunjing-icon.png」写进 云景AI插件.exe 的 exe 文件图标（资源管理器/快捷方式显示的那个），并同步版本信息
# 用法：pwsh -File tools\设置EXE图标.ps1   （想换图标：先换 png，再跑一次本脚本）
# 原版 exe 会自动备份到 备份原版\橙AIper.exe（只需备份一次）；一键还原原版.bat 会连它一起还原。
$ErrorActionPreference = 'Stop'
$proj = Split-Path -Parent $PSScriptRoot
$png = Join-Path $proj '源码\src\yunjing-icon.png'
$bak = Join-Path $proj '备份原版'
$icoPath = Join-Path $PSScriptRoot 'yunjing-icon.ico'
. (Join-Path $PSScriptRoot '_resolve_ps_dir.ps1')
$appDir = Resolve-YunjingPluginDir
$exeNew = Join-Path $appDir '云景AI插件.exe'
$exeOld = Join-Path $appDir '橙AIper.exe'
$exe = if (Test-Path -LiteralPath $exeNew) { $exeNew } else { $exeOld }

if (-not (Test-Path -LiteralPath $png)) { throw "找不到图标源文件：$png" }
if (-not (Test-Path -LiteralPath $exe)) { throw "找不到云景AI插件.exe：$exeNew" }

# 1) 停掉正在运行的云景AI插件（exe 被占用时无法改图标资源）
Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq '云景AI插件' -or $_.Name -eq '橙AIper' } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 800

# 2) 备份原版 exe（首次）
$exeBak = Join-Path $bak '橙AIper.exe'
if (-not (Test-Path -LiteralPath $exeBak)) {
  New-Item -ItemType Directory -Path $bak -Force | Out-Null
  Copy-Item -LiteralPath $exe -Destination $exeBak -Force
  Write-Host "已备份原版 exe 到：$exeBak"
}

# 3) 用 png 生成多尺寸 ico（16/24/32/48/64/128/256，PNG 帧）
Add-Type -AssemblyName System.Drawing
$sizes = @(16, 24, 32, 48, 64, 128, 256)
$frames = @()
$srcBmp = [System.Drawing.Bitmap]::new($png)
foreach ($sz in $sizes) {
  $b = [System.Drawing.Bitmap]::new($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.CompositingMode = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
  $g.DrawImage($srcBmp, [System.Drawing.Rectangle]::new(0, 0, $sz, $sz), [System.Drawing.Rectangle]::new(0, 0, $srcBmp.Width, $srcBmp.Height), [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $ms = [IO.MemoryStream]::new()
  $b.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $frames += , @($sz, $ms.ToArray())
  $ms.Dispose(); $b.Dispose()
}
$srcBmp.Dispose()
$icoMs = [IO.MemoryStream]::new()
$bw = [IO.BinaryWriter]::new($icoMs)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$frames.Count)
$offset = 6 + 16 * $frames.Count
foreach ($f in $frames) {
  $sz = [int]$f[0]; $data = [byte[]]$f[1]
  $dim = [byte]$(if ($sz -ge 256) { 0 } else { $sz })
  $bw.Write($dim); $bw.Write($dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32)
  $bw.Write([uint32]$data.Length); $bw.Write([uint32]$offset)
  $offset += $data.Length
}
foreach ($f in $frames) { $bw.Write([byte[]]$f[1]) }
$bw.Flush()
[IO.File]::WriteAllBytes($icoPath, $icoMs.ToArray())
$bw.Dispose(); $icoMs.Dispose()

# 4) 改写 exe 内的 RT_GROUP_ICON（id=1, 语言 1033）和对应 RT_ICON 帧
Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
public static class YunjingIconUpdater {
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern IntPtr BeginUpdateResource(string pFileName, bool bDeleteExistingResources);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern bool UpdateResource(IntPtr hUpdate, IntPtr lpType, IntPtr lpName, ushort wLanguage, byte[] lpData, uint cbData);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool EndUpdateResource(IntPtr hUpdate, bool fDiscard);
  public static string Apply(string exePath, byte[] ico, int groupId, ushort lang) {
    int count = BitConverter.ToUInt16(ico, 4);
    int[] offsets = new int[count], sizes = new int[count];
    for (int i = 0; i < count; i++) {
      int off = 6 + i * 16;
      sizes[i] = BitConverter.ToInt32(ico, off + 8);
      offsets[i] = BitConverter.ToInt32(ico, off + 12);
    }
    IntPtr h = BeginUpdateResource(exePath, false);
    if (h == IntPtr.Zero) return "BeginUpdateResource 失败，错误码 " + Marshal.GetLastWin32Error();
    try {
      int baseId = 1000;
      for (int i = 0; i < count; i++) {
        byte[] data = new byte[sizes[i]];
        Array.Copy(ico, offsets[i], data, 0, sizes[i]);
        if (!UpdateResource(h, (IntPtr)3, (IntPtr)(baseId + i), lang, data, (uint)data.Length))
          return "写入 RT_ICON 失败，错误码 " + Marshal.GetLastWin32Error();
      }
      using (var ms = new MemoryStream()) {
        var bw = new BinaryWriter(ms);
        bw.Write((ushort)0); bw.Write((ushort)1); bw.Write((ushort)count);
        for (int i = 0; i < count; i++) {
          int off = 6 + i * 16;
          bw.Write(ico[off]); bw.Write(ico[off + 1]); bw.Write(ico[off + 2]); bw.Write(ico[off + 3]);
          bw.Write(BitConverter.ToUInt16(ico, off + 4));
          bw.Write(BitConverter.ToUInt16(ico, off + 6));
          bw.Write((uint)sizes[i]); bw.Write((ushort)(baseId + i));
        }
        bw.Flush();
        byte[] grp = ms.ToArray();
        if (!UpdateResource(h, (IntPtr)14, (IntPtr)groupId, lang, grp, (uint)grp.Length))
          return "写入 RT_GROUP_ICON 失败，错误码 " + Marshal.GetLastWin32Error();
      }
      if (!EndUpdateResource(h, false)) return "保存 exe 失败，错误码 " + Marshal.GetLastWin32Error();
      return "OK";
    } catch (Exception e) { EndUpdateResource(h, true); return "异常：" + e.Message; }
  }
}
'@
$bytes = [IO.File]::ReadAllBytes($icoPath)
$r = [YunjingIconUpdater]::Apply($exe, $bytes, 1, 1033)
if ($r -ne 'OK') { throw "写入 exe 图标失败：$r（原版备份在 $exeBak，可直接复制回来还原）" }
Write-Host ''
Write-Host '完成！exe 文件图标已更新（如果资源管理器还显示旧图标，等几秒或重启资源管理器/重新打开文件夹即可）。' -ForegroundColor Green
$verPy = Join-Path $PSScriptRoot '更新EXE版本信息.py'
if (Test-Path -LiteralPath $verPy) {
  & python $verPy $exe
  if ($LASTEXITCODE -ne 0) { throw "更新 exe 版本信息失败（python 退出码 $LASTEXITCODE）" }
  Write-Host '已同步版本信息：云景AI插件 X1.00' -ForegroundColor Green
}
Write-Host "源图：$png"
Write-Host "ico：$icoPath"