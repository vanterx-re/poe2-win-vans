# Compatibility entry for older updaters that restart launcher.ps1.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 can read this file.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$exe = Join-Path $root 'PoE2Launcher.exe'
if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) {
  throw 'Missing PoE2Launcher.exe. Copy the whole folder again.'
}
Start-Process -FilePath $exe -WorkingDirectory $root
