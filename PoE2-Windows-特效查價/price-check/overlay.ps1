# In-game price overlay for Windows. Does not touch Steam library files.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 can read the Chinese text.
param([switch]$FromLauncher)

$ErrorActionPreference = 'Stop'
try {
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class PoeKeys {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern int GetClipboardSequenceNumber();
}
"@

$root = Split-Path -Parent $PSScriptRoot
if (-not $root) { $root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$node = Join-Path $root 'runtime\node.exe'
$service = Join-Path $PSScriptRoot 'service.mjs'
$settingsPath = Join-Path $env:LOCALAPPDATA 'PoE2WinEffects\price-check.json'
New-Item -ItemType Directory -Force -Path (Split-Path $settingsPath) | Out-Null

function Load-Settings {
  if (Test-Path $settingsPath) {
    try { return Get-Content $settingsPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
  }
  return [pscustomobject]@{ league = ''; allowSlack = $true }
}
function Save-Settings($settings) {
  $settings | ConvertTo-Json | Set-Content -Path $settingsPath -Encoding UTF8
}

$settings = Load-Settings
$script:nextId = 1
$script:pending = @{}
$script:view = $null
$script:conditions = @()
$script:clipSeq = [PoeKeys]::GetClipboardSequenceNumber()
$script:holdStart = $null
$script:holdFired = $false
$script:lastCopy = ''
$script:copySeen = $false
$script:cWasDown = $false
$script:wantAdvanced = $false

$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $node
$psi.Arguments = "`"$service`""
$psi.WorkingDirectory = $root
$psi.UseShellExecute = $false
$psi.RedirectStandardInput = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.CreateNoWindow = $true
$utf8NoBom = New-Object System.Text.UTF8Encoding $false
try {
  [Console]::OutputEncoding = $utf8NoBom
  [Console]::InputEncoding = $utf8NoBom
} catch {}
$OutputEncoding = $utf8NoBom
$psi.StandardOutputEncoding = $utf8NoBom
$psi.StandardErrorEncoding = $utf8NoBom
$proc = [System.Diagnostics.Process]::Start($psi)
$script:lines = New-Object System.Collections.Concurrent.ConcurrentQueue[string]
$script:errorLines = New-Object System.Collections.Concurrent.ConcurrentQueue[string]
$proc.add_OutputDataReceived({
  if ($EventArgs.Data) { $script:lines.Enqueue($EventArgs.Data) }
})
$proc.add_ErrorDataReceived({
  if ($EventArgs.Data) { $script:errorLines.Enqueue($EventArgs.Data) }
})
$proc.BeginOutputReadLine()
$proc.BeginErrorReadLine()

function Send-Request($body) {
  $id = $script:nextId++
  $body.id = $id
  $json = $body | ConvertTo-Json -Compress -Depth 8
  $proc.StandardInput.WriteLine($json)
  $proc.StandardInput.Flush()
  return $id
}

function Read-Replies {
  $line = $null
  while ($script:lines.TryDequeue([ref]$line)) {
    try { $reply = $line | ConvertFrom-Json } catch { continue }
    if ($reply.id -and $script:pending.ContainsKey([int]$reply.id)) {
      $script:pending[[int]$reply.id] = $reply
    }
  }
}

function Wait-Reply($id, $seconds = 20) {
  $until = [datetime]::UtcNow.AddSeconds($seconds)
  while ([datetime]::UtcNow -lt $until) {
    Read-Replies
    if ($script:pending.ContainsKey($id) -and $script:pending[$id] -ne $true) {
      $reply = $script:pending[$id]
      $script:pending.Remove($id)
      return $reply
    }
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 30
  }
  return $null
}

function Game-Focused {
  $hwnd = [PoeKeys]::GetForegroundWindow()
  $processId = 0
  [void][PoeKeys]::GetWindowThreadProcessId($hwnd, [ref]$processId)
  try {
    $name = (Get-Process -Id $processId -ErrorAction Stop).ProcessName
  } catch { return $false }
  return @('PathOfExile', 'PathOfExile_x64', 'PathOfExileSteam', 'PathOfExile_x64Steam', 'PathOfExile_KG', 'Client') -contains $name
}

function Key-Down($code) { return ([PoeKeys]::GetAsyncKeyState($code) -band 0x8000) -ne 0 }

$form = New-Object System.Windows.Forms.Form
$form.Text = 'PoE2 查價'
$form.FormBorderStyle = 'FixedToolWindow'
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.StartPosition = 'Manual'
$form.Width = 380
$form.Height = 220
$form.BackColor = [System.Drawing.Color]::FromArgb(28, 32, 30)
$form.ForeColor = [System.Drawing.Color]::FromArgb(236, 232, 220)
$form.Font = [System.Drawing.SystemFonts]::MessageBoxFont
foreach ($fontName in @('Microsoft JhengHei UI', 'Microsoft JhengHei', 'Segoe UI')) {
  try { $form.Font = New-Object System.Drawing.Font($fontName, 9); break } catch {}
}

$search = New-Object System.Windows.Forms.TextBox
$search.Left = 10; $search.Top = 8; $search.Width = 300
$search.BackColor = [System.Drawing.Color]::FromArgb(40, 46, 42)
$search.ForeColor = $form.ForeColor
$form.Controls.Add($search)

$close = New-Object System.Windows.Forms.Button
$close.Text = '關閉'; $close.Left = 316; $close.Top = 6; $close.Width = 48; $close.Height = 24
$close.FlatStyle = 'Flat'
$form.Controls.Add($close)

$body = New-Object System.Windows.Forms.Label
$body.Left = 10; $body.Top = 38; $body.Width = 350; $body.Height = 120
$body.ForeColor = $form.ForeColor
$form.Controls.Add($body)

$advanced = New-Object System.Windows.Forms.Button
$advanced.Text = '進階'; $advanced.Left = 10; $advanced.Top = 164; $advanced.Width = 64
$advanced.FlatStyle = 'Flat'
$advanced.Visible = $false
$form.Controls.Add($advanced)

$trade = New-Object System.Windows.Forms.Button
$trade.Text = '官方市集'; $trade.Left = 80; $trade.Top = 164; $trade.Width = 80
$trade.FlatStyle = 'Flat'
$trade.Visible = $false
$form.Controls.Add($trade)

$panel = New-Object System.Windows.Forms.Panel
$panel.Left = 8; $panel.Top = 194; $panel.Width = 350; $panel.Height = 220
$panel.AutoScroll = $true
$panel.Visible = $false
$form.Controls.Add($panel)

$slack = New-Object System.Windows.Forms.CheckBox
$slack.Text = '允許少符合'
$slack.ForeColor = $form.ForeColor
$slack.Checked = [bool]$settings.allowSlack
$slack.Visible = $false
$form.Controls.Add($slack)

$research = New-Object System.Windows.Forms.Button
$research.Text = '用所選條件搜尋'
$research.FlatStyle = 'Flat'
$research.Visible = $false
$form.Controls.Add($research)

function Place-Form {
  $mouse = [System.Windows.Forms.Cursor]::Position
  $screen = [System.Windows.Forms.Screen]::FromPoint($mouse).WorkingArea
  $x = [Math]::Min($mouse.X + 18, $screen.Right - $form.Width - 8)
  $y = [Math]::Min($mouse.Y + 18, $screen.Bottom - $form.Height - 8)
  $form.Left = [Math]::Max($screen.Left + 8, $x)
  $form.Top = [Math]::Max($screen.Top + 8, $y)
}

function Render-View($view) {
  $script:view = $view
  if (-not $view) { return }
  $lines = @()
  if ($view.title) { $lines += $view.title }
  if ($view.subtitle) { $lines += $view.subtitle }
  if ($view.price) { $lines += $view.price }
  if ($view.equivalent) { $lines += $view.equivalent }
  if ($view.priceNote) { $lines += $view.priceNote }
  if ($view.listTitle) { $lines += $view.listTitle }
  if ($view.listNote) { $lines += $view.listNote }
  foreach ($row in @($view.rows)) {
    $text = $row.left
    if ($row.converted) { $text += "  $($row.converted)" }
    if ($row.right) { $text += "  $($row.right)" }
    $lines += $text
  }
  if ($view.status) { $lines += $view.status }
  $body.Text = ($lines -join "`r`n")
  $script:conditions = @($view.conditions)
  $advanced.Visible = $script:conditions.Count -gt 0
  $trade.Visible = [bool]$view.page
  if ($script:wantAdvanced -and $script:conditions.Count -gt 0) { Show-Advanced }
  $needed = 180 + [Math]::Min(8, $lines.Count) * 4
  if (-not $panel.Visible) { $form.Height = [Math]::Max(210, 70 + $lines.Count * 18) }
}

function Show-Advanced {
  $panel.Controls.Clear()
  $panel.Visible = $true
  $y = 0
  foreach ($condition in $script:conditions) {
    $box = New-Object System.Windows.Forms.CheckBox
    $box.Text = $condition.label
    $box.Checked = [bool]$condition.selected
    $box.Tag = $condition.id
    $box.Left = 0; $box.Top = $y; $box.Width = 230
    $box.ForeColor = $form.ForeColor
    $box.Add_CheckedChanged({
      $id = $this.Tag
      foreach ($item in $script:conditions) { if ($item.id -eq $id) { $item.selected = $this.Checked } }
    })
    $panel.Controls.Add($box)
    if ($condition.property -or ($condition.stat -and $condition.stat.value -ne $null)) {
      $edit = New-Object System.Windows.Forms.TextBox
      $edit.Left = 236; $edit.Top = $y; $edit.Width = 70
      $shown = ''
      if ($condition.input) { $shown = [string]$condition.input }
      elseif ($condition.bound -ne $null) {
        $value = [double]$condition.bound
        if ($condition.stat -and $condition.stat.negated) { $value = -$value }
        $shown = [string]$value
      }
      $edit.Text = $shown
      $edit.Tag = $condition.id
      $edit.Add_Leave({
        $id = $this.Tag
        foreach ($item in $script:conditions) {
          if ($item.id -eq $id) {
            $item.input = $this.Text
            $item.selected = $true
            if (-not $this.Text.Trim()) { $item.bound = $null }
            else {
              $parsed = 0.0
              if ([double]::TryParse($this.Text, [ref]$parsed)) {
                $item.bound = if ($item.stat -and $item.stat.negated) { -$parsed } else { $parsed }
              }
            }
          }
        }
      })
      $panel.Controls.Add($edit)
    }
    $y += 26
  }
  $slack.Top = 194 + [Math]::Min(220, $y + 8)
  $slack.Left = 10
  $slack.Visible = $script:view.slack -gt 0
  if ($script:view.slack -gt 0) { $slack.Text = "允許少符合 $($script:view.slack) 項詞綴" }
  $research.Top = $slack.Top + 24
  $research.Left = 10
  $research.Width = 140
  $research.Visible = $true
  $form.Height = $research.Top + 50
}

function Hide-Form {
  $form.Hide()
  $panel.Visible = $false
  $slack.Visible = $false
  $research.Visible = $false
  $script:wantAdvanced = $false
}

$close.Add_Click({ Hide-Form })
$advanced.Add_Click({
  if ($panel.Visible) {
    $panel.Visible = $false
    $slack.Visible = $false
    $research.Visible = $false
    $form.Height = 210
  } else { Show-Advanced }
})
$trade.Add_Click({ if ($script:view.page) { Start-Process $script:view.page } })
$slack.Add_CheckedChanged({
  $settings.allowSlack = $slack.Checked
  Save-Settings $settings
  $id = Send-Request @{ op = 'slack'; allow = $slack.Checked }
  $script:pending[$id] = $true
})
$research.Add_Click({
  $body.Text = '查價中…'
  $id = Send-Request @{ op = 'research'; conditions = $script:conditions; slack = $script:view.slack }
  $script:pending[$id] = $true
  $reply = Wait-Reply $id 25
  if ($reply.error) { $body.Text = $reply.error } elseif ($reply.view) { Render-View $reply.view }
})
$search.Add_KeyDown({
  if ($_.KeyCode -eq 'Enter') {
    $id = Send-Request @{ op = 'search'; query = $search.Text }
    $script:pending[$id] = $true
    $reply = Wait-Reply $id 8
    if ($reply.names -and $reply.names.Count -gt 0) {
      $pick = Send-Request @{ op = 'select'; name = $reply.names[0] }
      $script:pending[$pick] = $true
      $chosen = Wait-Reply $pick 25
      if ($chosen.view) { Place-Form; Render-View $chosen.view; $form.Show() }
    }
  }
})

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Text = 'PoE2 查價'
$notify.Visible = $true
$notify.Icon = [System.Drawing.SystemIcons]::Information
$menu = New-Object System.Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add('遊戲中指著物品按 Control + C')
[void]$menu.Items.Add('搜尋物品價格…', $null, { Place-Form; $form.Show(); $search.Focus() })
$leagueItem = New-Object System.Windows.Forms.ToolStripMenuItem '聯盟'
[void]$menu.Items.Add($leagueItem)
[void]$menu.Items.Add('關閉查價', $null, { $form.Close() })
$notify.ContextMenuStrip = $menu

$id = Send-Request @{ op = 'leagues' }
$script:pending[$id] = $true
$leagueReply = Wait-Reply $id 15
$leagues = @()
if ($leagueReply.leagues) { $leagues = @($leagueReply.leagues) }
if (-not $settings.league -or ($leagues.Count -gt 0 -and $leagues -notcontains $settings.league)) {
  $settings.league = if ($leagues.Count -gt 0) { $leagues[0] } else { 'Standard' }
}
foreach ($name in $leagues) {
  $item = New-Object System.Windows.Forms.ToolStripMenuItem $name
  $item.Tag = $name
  $item.Add_Click({
    $settings.league = [string]$this.Tag
    Save-Settings $settings
    $req = Send-Request @{ op = 'league'; league = $settings.league }
    $script:pending[$req] = $true
  })
  [void]$leagueItem.DropDownItems.Add($item)
}
$req = Send-Request @{ op = 'league'; league = $settings.league }
$script:pending[$req] = $true
$req = Send-Request @{ op = 'slack'; allow = [bool]$settings.allowSlack }
$script:pending[$req] = $true

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 40
$timer.Add_Tick({
  Read-Replies
  if ($form.Visible -and (Key-Down 0x1B)) { Hide-Form; return }
  $inGame = Game-Focused
  $control = (Key-Down 0x11)
  $cDown = Key-Down 0x43
  if ($script:holdStart -and $control -and -not $script:holdFired) {
    if (([datetime]::UtcNow - $script:holdStart).TotalSeconds -ge 1) {
      $script:holdFired = $true
      $script:wantAdvanced = $true
      if ($form.Visible) { Show-Advanced }
    }
  }
  if (-not $control) { $script:holdStart = $null; $script:holdFired = $false }
  $seq = [PoeKeys]::GetClipboardSequenceNumber()
  if ($seq -eq $script:clipSeq) {
    if ($inGame -and $control -and $cDown -and -not $script:cWasDown) { $script:copySeen = $false; $script:copyAt = [datetime]::UtcNow }
    if ($script:copyAt -and -not $script:copySeen -and ([datetime]::UtcNow - $script:copyAt).TotalMilliseconds -gt 700 -and $inGame) {
      $script:copyAt = $null
      Place-Form
      $body.Text = '遊戲沒有複製到物品。請確認滑鼠停在物品上，再按一次 Control + C。'
      $form.Show()
    }
    $script:cWasDown = $cDown
    return
  }
  $script:clipSeq = $seq
  $script:copySeen = $true
  $script:copyAt = $null
  if (-not $inGame -and -not $form.ContainsFocus) { return }
  $text = ''
  try { $text = [System.Windows.Forms.Clipboard]::GetText() } catch { return }
  if (-not $text) { return }
  $parseId = Send-Request @{ op = 'parse'; text = $text }
  $script:pending[$parseId] = $true
  $parsed = Wait-Reply $parseId 5
  if (-not $parsed.item) { return }
  if ($control -and $text -eq $script:lastCopy -and $script:holdStart) { return }
  $script:lastCopy = $text
  if ($control) { $script:holdStart = [datetime]::UtcNow; $script:holdFired = $false }
  Place-Form
  $body.Text = '查價中…'
  $form.Show()
  $look = Send-Request @{ op = 'lookup'; text = $text }
  $script:pending[$look] = $true
  $reply = Wait-Reply $look 25
  if ($reply.error) { $body.Text = $reply.error }
  elseif ($reply.view) { Render-View $reply.view }
})
$timer.Start()

$form.Add_FormClosed({
  $timer.Stop()
  $notify.Visible = $false
  try { $proc.StandardInput.Close() } catch {}
  try { if (-not $proc.HasExited) { $proc.Kill() } } catch {}
})

[System.Windows.Forms.Application]::Run()
} catch {
  $log = Join-Path (Split-Path -Parent $PSScriptRoot) 'overlay-error.log'
  $detail = $_.Exception.Message
  if ($_.ScriptStackTrace) { $detail = "$detail`r`n$($_.ScriptStackTrace)" }
  try {
    $utf8Bom = New-Object System.Text.UTF8Encoding $true
    [System.IO.File]::WriteAllText($log, ($detail + "`r`n"), $utf8Bom)
  } catch {}
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'PoE2 查價啟動失敗') | Out-Null
  } catch {}
  exit 1
}
