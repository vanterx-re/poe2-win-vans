@echo off
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo 找不到 runtime\node.exe，請重新複製完整資料夾。
  pause
  exit /b 1
)
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher.ps1"
