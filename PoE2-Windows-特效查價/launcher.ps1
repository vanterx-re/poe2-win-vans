# Windows launcher for visual-effect optimization and the price checker.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 can read the Chinese text.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent $MyInvocation.MyCommand.Path }
$logPath = Join-Path $root 'launcher-error.log'
$script:Utf8NoBom = New-Object System.Text.UTF8Encoding $false
$script:Utf8Bom = New-Object System.Text.UTF8Encoding $true
try {
  [Console]::OutputEncoding = $script:Utf8NoBom
  [Console]::InputEncoding = $script:Utf8NoBom
} catch {}
$OutputEncoding = $script:Utf8NoBom

function Write-StartupLog([string]$text) {
  $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text`r`n"
  try { [System.IO.File]::AppendAllText($logPath, $line, $script:Utf8Bom) } catch {}
}

function Show-StartupError([string]$text) {
  Write-StartupLog $text
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($text, 'PoE2 啟動失敗') | Out-Null
  } catch {
    Write-Host $text
  }
}

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
} catch {
  Show-StartupError "無法載入 Windows 視窗元件。$($_.Exception.Message)"
  exit 1
}

function New-UiFont([float]$size, [System.Drawing.FontStyle]$style = [System.Drawing.FontStyle]::Regular) {
  foreach ($name in @('Microsoft JhengHei UI', 'Microsoft JhengHei', 'Microsoft YaHei UI', 'Segoe UI', 'Tahoma')) {
    try { return New-Object System.Drawing.Font($name, $size, $style) } catch {}
  }
  return [System.Drawing.SystemFonts]::MessageBoxFont
}

try {
  $node = Join-Path $root 'runtime\node.exe'
  $apply = Join-Path $root 'apply.mjs'
  $overlay = Join-Path $root 'price-check\overlay.ps1'

  function ConvertTo-ProcessArgument([string]$value) {
    if ($null -eq $value) { $value = '' }
    if ($value.Length -gt 0 -and $value -notmatch '[\s"]') { return $value }
    $escaped = [regex]::Replace($value, '(\\*)"', '$1$1\"')
    $escaped = [regex]::Replace($escaped, '(\\+)$', '$1$1')
    return '"' + $escaped + '"'
  }

  function Invoke-NodeUtf8([string[]]$nodeArguments) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $node
    $quoted = @($nodeArguments | ForEach-Object { ConvertTo-ProcessArgument $_ })
    $psi.Arguments = ($quoted -join ' ')
    $psi.WorkingDirectory = $root
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    $psi.StandardOutputEncoding = $script:Utf8NoBom
    $psi.StandardErrorEncoding = $script:Utf8NoBom
    $process = [System.Diagnostics.Process]::Start($psi)
    $stdoutTask = $process.StandardOutput.ReadToEndAsync()
    $stderrTask = $process.StandardError.ReadToEndAsync()
    $process.WaitForExit()
    $stdout = $stdoutTask.Result
    $stderr = $stderrTask.Result
    if ($null -eq $stdout) { $stdout = '' }
    if ($null -eq $stderr) { $stderr = '' }
    $text = $stdout + $stderr
    $lines = @()
    if ($text.Length -gt 0) {
      $lines = @($text -split '\r?\n')
      if ($lines.Count -gt 0 -and $lines[-1] -eq '') {
        if ($lines.Count -eq 1) { $lines = @() } else { $lines = $lines[0..($lines.Count - 2)] }
      }
    }
    return [pscustomobject]@{ ExitCode = $process.ExitCode; Text = $text; Lines = $lines }
  }
  $settingsPath = Join-Path $env:LOCALAPPDATA 'PoE2WinEffects\launcher.json'
  New-Item -ItemType Directory -Force -Path (Split-Path $settingsPath) | Out-Null

  function Load-Settings {
    if (Test-Path -LiteralPath $settingsPath) {
      try { return Get-Content -LiteralPath $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
    }
    return [pscustomobject]@{ gameDir = ''; edition = ''; priceCheck = $false; custom = 'basic' }
  }
  function Save-Settings($settings) {
    $settings | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding UTF8
  }

  $settings = Load-Settings
  if (-not $settings.custom) { $settings | Add-Member -NotePropertyName custom -NotePropertyValue 'basic' -Force }
  $script:overlay = $null
  $script:busy = $false

  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'PoE2 Windows 特效與查價'
  $form.Width = 560
  $form.Height = 680
  $form.StartPosition = 'CenterScreen'
  $form.BackColor = [System.Drawing.Color]::FromArgb(244, 247, 243)
  $form.Font = New-UiFont 10

  $title = New-Object System.Windows.Forms.Label
  $title.Text = 'PoE2 特效優化與查價'
  $title.Font = New-UiFont 16 ([System.Drawing.FontStyle]::Bold)
  $title.Left = 20; $title.Top = 16; $title.Width = 500; $title.Height = 32
  $form.Controls.Add($title)

  $status = New-Object System.Windows.Forms.Label
  $status.Left = 20; $status.Top = 54; $status.Width = 400; $status.Height = 40
  $form.Controls.Add($status)

  $pick = New-Object System.Windows.Forms.Button
  $pick.Text = '選擇資料夾…'; $pick.Left = 420; $pick.Top = 54; $pick.Width = 110
  $form.Controls.Add($pick)

  function Add-Action($text, $top, $handler) {
    $button = New-Object System.Windows.Forms.Button
    $button.Text = $text
    $button.Left = 20; $button.Top = $top; $button.Width = 510; $button.Height = 36
    $button.Add_Click($handler)
    $form.Controls.Add($button)
    return $button
  }

  $log = New-Object System.Windows.Forms.TextBox
  $log.Multiline = $true
  $log.ScrollBars = 'Vertical'
  $log.ReadOnly = $true
  $log.Left = 20; $log.Top = 390; $log.Width = 510; $log.Height = 230
  $form.Controls.Add($log)

  function Write-Log($text) {
    $log.AppendText($text + "`r`n")
  }

  function Current-Args {
    if (-not $settings.gameDir) { throw '請先選擇遊戲資料夾。' }
    return @('--game-dir', $settings.gameDir, '--edition', $settings.edition)
  }

  function Run-Apply($extra) {
    if ($script:busy) { return }
    $script:busy = $true
    $form.UseWaitCursor = $true
    try {
      $applyArgs = @(Current-Args) + $extra
      Write-Log ('> ' + ($applyArgs -join ' '))
      $result = Invoke-NodeUtf8 (@($apply) + $applyArgs)
      Write-Log $result.Text.TrimEnd()
    } catch {
      Write-Log $_.Exception.Message
    } finally {
      $script:busy = $false
      $form.UseWaitCursor = $false
      Refresh-Status
    }
  }

  function Refresh-Status {
    if ($settings.gameDir) {
      $label = if ($settings.edition -eq 'steam') { 'Steam 版' } else { '官網版' }
      $status.Text = "目前版本：$label`r`n$($settings.gameDir)"
    } else {
      $status.Text = '尚未找到遊戲。請選擇遊戲資料夾。'
    }
  }

  function Detect-Game {
    if (-not (Test-Path -LiteralPath $node)) {
      Write-Log '找不到 runtime\node.exe。請重新複製完整資料夾。'
      Refresh-Status
      return
    }
    $detect = Invoke-NodeUtf8 @($apply, '--detect')
    $lines = $detect.Lines
    $found = @()
    foreach ($line in $lines) {
      if ("$line" -match '^(standalone|steam)\t(.+)$') {
        $found += [pscustomobject]@{ edition = $Matches[1]; path = $Matches[2] }
      }
    }
    if ($settings.gameDir -and (Test-Path -LiteralPath $settings.gameDir)) { Refresh-Status; return }
    if ($found.Count -eq 1) {
      $settings.edition = $found[0].edition
      $settings.gameDir = $found[0].path
      Save-Settings $settings
    } elseif ($found.Count -gt 1) {
      $choice = [System.Windows.Forms.MessageBox]::Show(
        "找到官網版和 Steam 版。要使用 Steam 版嗎？`n選「否」會使用官網版。",
        '選擇遊戲版本', 'YesNo')
      $want = if ($choice -eq 'Yes') { 'steam' } else { 'standalone' }
      $picked = $found | Where-Object { $_.edition -eq $want } | Select-Object -First 1
      if (-not $picked) { $picked = $found[0] }
      $settings.edition = $picked.edition
      $settings.gameDir = $picked.path
      Save-Settings $settings
    }
    Refresh-Status
  }

  $pick.Add_Click({
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    $dialog.Description = '選擇 Path of Exile 2 遊戲資料夾'
    if ($dialog.ShowDialog() -eq 'OK') {
      $folder = $dialog.SelectedPath
      if (Test-Path -LiteralPath (Join-Path $folder 'Bundles2\_.index.bin')) { $settings.edition = 'steam' }
      elseif (Test-Path -LiteralPath (Join-Path $folder 'Content.ggpk')) { $settings.edition = 'standalone' }
      else { [System.Windows.Forms.MessageBox]::Show('這個資料夾裡沒有 Content.ggpk 或 Bundles2。') | Out-Null; return }
      $settings.gameDir = $folder
      Save-Settings $settings
      Refresh-Status
    }
  })

  Add-Action '套用特效優化並啟動' 110 { Run-Apply @('--optimize-effects', '--launch') } | Out-Null
  Add-Action '自訂特效優化…' 154 {
    $options = @(
      @{ id = 'basic'; label = '基本技能特效優化' },
      @{ id = 'skills'; label = '技能粒子只保留主要輪廓' },
      @{ id = 'delirium'; label = '關閉譫妄迷霧' },
      @{ id = 'blood'; label = '減少血跡噴濺' },
      @{ id = 'bloom'; label = '關閉泛光（Bloom）' },
      @{ id = 'environment'; label = '關閉環境微粒與天氣' },
      @{ id = 'darkness'; label = '關閉地城暗角與暗霧' },
      @{ id = 'cosmetics'; label = '減少外觀特效' },
      @{ id = 'trails'; label = '減少技能拖尾與裝飾模型' },
      @{ id = 'hits'; label = '減少命中閃光與碎屑' },
      @{ id = 'distortion'; label = '關閉畫面扭曲與模糊' }
    )
    $dialog = New-Object System.Windows.Forms.Form
    $dialog.Text = '自訂特效優化'
    $dialog.Width = 420; $dialog.Height = 420
    $dialog.StartPosition = 'CenterParent'
    $dialog.Font = New-UiFont 10
    $boxes = @()
    $y = 12
    $saved = @($settings.custom -split ',')
    foreach ($option in $options) {
      $box = New-Object System.Windows.Forms.CheckBox
      $box.Text = $option.label
      $box.Tag = $option.id
      $box.Left = 16; $box.Top = $y; $box.Width = 360
      $box.Checked = $saved -contains $option.id
      $dialog.Controls.Add($box)
      $boxes += $box
      $y += 26
    }
    $ok = New-Object System.Windows.Forms.Button
    $ok.Text = '儲存並套用'; $ok.Left = 16; $ok.Top = $y + 8; $ok.Width = 120
    $ok.Add_Click({ $dialog.DialogResult = 'OK'; $dialog.Close() })
    $dialog.Controls.Add($ok)
    if ($dialog.ShowDialog() -eq 'OK') {
      $chosen = @($boxes | Where-Object { $_.Checked } | ForEach-Object { $_.Tag })
      if ($chosen -contains 'basic' -and $chosen -contains 'skills') {
        [System.Windows.Forms.MessageBox]::Show('基本技能特效優化與只保留主要輪廓只能選擇一種。') | Out-Null
        return
      }
      if ($chosen.Count -eq 0) { [System.Windows.Forms.MessageBox]::Show('請至少選擇一項。') | Out-Null; return }
      $settings.custom = ($chosen -join ',')
      Save-Settings $settings
      Run-Apply @('--custom-effects', $settings.custom, '--launch')
    }
  } | Out-Null
  Add-Action '還原原版特效' 198 { Run-Apply @('--restore') } | Out-Null
  Add-Action '只檢查，不寫入' 242 { Run-Apply @('--check', '--optimize-effects') } | Out-Null

  $price = New-Object System.Windows.Forms.CheckBox
  $price.Text = '開啟遊戲內查價（測試中）'
  $price.Left = 20; $price.Top = 292; $price.Width = 300
  $price.Checked = [bool]$settings.priceCheck
  $form.Controls.Add($price)

  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = '滑鼠停在物品上按 Control + C。長按一秒或按「進階」可改搜尋條件。Esc 關閉。'
  $hint.Left = 20; $hint.Top = 318; $hint.Width = 510; $hint.Height = 36
  $form.Controls.Add($hint)

  function Stop-Overlay {
    if ($script:overlay -and -not $script:overlay.HasExited) {
      try { $script:overlay.CloseMainWindow() | Out-Null } catch {}
      Start-Sleep -Milliseconds 300
      try { if (-not $script:overlay.HasExited) { $script:overlay.Kill() } } catch {}
    }
    $script:overlay = $null
  }

  function Start-Overlay {
    Stop-Overlay
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $psi.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -File `"$overlay`" -FromLauncher"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $script:overlay = [System.Diagnostics.Process]::Start($psi)
  }

  $price.Add_CheckedChanged({
    $settings.priceCheck = $price.Checked
    Save-Settings $settings
    if ($price.Checked) { Start-Overlay } else { Stop-Overlay }
  })

  $note = New-Object System.Windows.Forms.Label
  $note.Text = '這個工具只改特效，不改語言，也不改 Steam 的 libsteam_api。請先關閉遊戲再套用或還原。'
  $note.Left = 20; $note.Top = 354; $note.Width = 510; $note.Height = 32
  $form.Controls.Add($note)

  $form.Add_Shown({
    try {
      $console = [PoeConsole]::GetConsoleWindow()
      if ($console -ne [IntPtr]::Zero) { [void][PoeConsole]::ShowWindow($console, 0) }
    } catch {}
    try {
      Detect-Game
      if ($price.Checked) { Start-Overlay }
    } catch {
      Write-Log $_.Exception.Message
      Write-StartupLog $_.Exception.Message
    }
  })
  $form.Add_FormClosed({
    if (-not ($price.Checked -and $script:overlay -and -not $script:overlay.HasExited)) { Stop-Overlay }
  })

  if (Test-Path -LiteralPath $logPath) { Remove-Item -LiteralPath $logPath -Force -ErrorAction SilentlyContinue }

  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class PoeConsole {
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@

  [System.Windows.Forms.Application]::EnableVisualStyles()
  [System.Windows.Forms.Application]::Run($form)
} catch {
  $detail = $_.Exception.Message
  if ($_.ScriptStackTrace) { $detail = "$detail`r`n$($_.ScriptStackTrace)" }
  Show-StartupError $detail
  exit 1
}
