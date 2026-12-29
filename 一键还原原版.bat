@echo off
chcp 65001 >nul
cd /d "%~dp0"
where pwsh >nul 2>nul
if not %errorlevel%==0 (
  echo 需要 PowerShell 7（pwsh）。请先安装 PowerShell 7 后再运行。
  pause
  exit /b 1
)
pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\还原原版.ps1"
echo.
pause