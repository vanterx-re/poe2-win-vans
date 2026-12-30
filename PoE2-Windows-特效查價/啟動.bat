@echo off
setlocal
cd /d "%~dp0"
set "POWERSHELL=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%POWERSHELL%" set "POWERSHELL=powershell.exe"
if not exist "runtime\node.exe" (
  echo Missing runtime\node.exe. Copy the whole folder again.
  pause
  exit /b 1
)
if not exist "launcher.ps1" (
  echo Missing launcher.ps1. Copy the whole folder again.
  pause
  exit /b 1
)
"%POWERSHELL%" -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0launcher.ps1"
if errorlevel 1 (
  echo.
  echo Launcher failed.
  if exist "launcher-error.log" (
    echo ----- launcher-error.log -----
    type "launcher-error.log"
  ) else (
    echo No launcher-error.log was written. The PowerShell error above is the cause.
  )
  pause
  exit /b 1
)
exit /b 0
