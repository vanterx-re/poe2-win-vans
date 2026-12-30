@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\node.exe" (
  echo Missing runtime\node.exe. Copy the whole folder again.
  pause
  exit /b 1
)
if not exist "PoE2Launcher.exe" (
  echo Missing PoE2Launcher.exe. Copy the whole folder again.
  pause
  exit /b 1
)
start "" /wait "%~dp0PoE2Launcher.exe"
if errorlevel 1 (
  echo.
  echo Launcher failed.
  if exist "launcher-error.log" (
    echo ----- launcher-error.log -----
    type "launcher-error.log"
  ) else (
    echo No launcher-error.log was written. See the message box or copy the whole folder again.
  )
  pause
  exit /b 1
)
exit /b 0
