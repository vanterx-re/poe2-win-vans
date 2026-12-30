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

$script:InterFonts = $null
$script:InterFamily = $null
function Initialize-InterFonts {
  if ($script:InterFonts) { return }
  $regular = Join-Path $root 'fonts\Inter-Regular.ttf'
  if (-not (Test-Path -LiteralPath $regular)) { return }
  try {
    $script:InterFonts = New-Object System.Drawing.Text.PrivateFontCollection
    $script:InterFonts.AddFontFile($regular)
    $script:InterFamily = $script:InterFonts.Families[0]
  } catch {
    $script:InterFonts = $null
    $script:InterFamily = $null
  }
}
function Test-HasCjk([string]$text) {
  if (-not $text) { return $false }
  return [regex]::IsMatch($text, '[\u3400-\u9FFF\uF900-\uFAFF]')
}
function New-UiFont([float]$size, [System.Drawing.FontStyle]$style = [System.Drawing.FontStyle]::Regular) {
  foreach ($name in @('Noto Sans TC', 'Noto Sans TC Medium')) {
    try {
      $font = New-Object System.Drawing.Font($name, $size, $style)
      if ($font.Name -eq $name -or $font.FontFamily.Name -eq $name) { return $font }
      $font.Dispose()
    } catch {}
  }
  throw '找不到 Noto Sans TC，無法套用統一字型。'
}
function New-LatinFont([float]$size) {
  Initialize-InterFonts
  if ($script:InterFamily) {
    try { return New-Object System.Drawing.Font($script:InterFamily, $size, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point) } catch {}
  }
  return New-UiFont $size
}
function New-TextFont([string]$text, [float]$size) {
  if (-not (Test-HasCjk $text)) { return New-LatinFont $size }
  return New-UiFont $size
}

function New-TitleFont([float]$size) {
  foreach ($name in @('Noto Serif TC', 'Noto Serif TC SemiBold')) {
    try {
      $font = New-Object System.Drawing.Font($name, $size, [System.Drawing.FontStyle]::Bold)
      if ($font.Name -like 'Noto Serif TC*') { return $font }
      $font.Dispose()
    } catch {}
  }
  throw '找不到 Noto Serif TC，無法套用標題字型。'
}

function New-ButtonFont([float]$size) {
  try {
    $font = New-Object System.Drawing.Font('Noto Sans TC Medium', $size, [System.Drawing.FontStyle]::Regular)
    if ($font.Name -eq 'Noto Sans TC Medium') { return $font }
    $font.Dispose()
  } catch {}
  return New-UiFont $size ([System.Drawing.FontStyle]::Bold)
}

Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;
public static class PoeDraw {
  public static GraphicsPath RoundRect(Rectangle bounds, int radius) {
    int d = Math.Max(2, radius * 2);
    GraphicsPath path = new GraphicsPath();
    path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
    path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
    path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
    path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
    path.CloseFigure();
    return path;
  }
}
public class PoeRoundButton : Button {
  public int Radius = 18;
  public Color BorderColor = Color.Transparent;
  public Color HoverColor = Color.Empty;
  public Color PressedColor = Color.Empty;
  bool hover;
  bool pressed;
  public PoeRoundButton() {
    FlatStyle = FlatStyle.Flat;
    FlatAppearance.BorderSize = 0;
    FlatAppearance.MouseOverBackColor = Color.Transparent;
    FlatAppearance.MouseDownBackColor = Color.Transparent;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    Cursor = Cursors.Hand;
  }
  Color CurrentFill() {
    if (pressed) {
      if (PressedColor.A > 0) return PressedColor;
      if (HoverColor.A > 0) return HoverColor;
    }
    if (hover && HoverColor.A > 0) return HoverColor;
    if (HoverColor.A > 0 && ClientRectangle.Contains(PointToClient(Cursor.Position))) return HoverColor;
    return BackColor;
  }
  protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
  protected override void OnMouseLeave(EventArgs e) { hover = false; pressed = false; Invalidate(); base.OnMouseLeave(e); }
  protected override void OnMouseDown(MouseEventArgs e) {
    if (e.Button == MouseButtons.Left) { pressed = true; Invalidate(); Update(); }
    base.OnMouseDown(e);
  }
  protected override void OnMouseUp(MouseEventArgs e) {
    pressed = false; Invalidate();
    base.OnMouseUp(e);
  }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    Color fill = CurrentFill();
    Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
    using (GraphicsPath path = PoeDraw.RoundRect(bounds, Radius))
    using (SolidBrush clear = new SolidBrush(Parent != null ? Parent.BackColor : SystemColors.Control))
    using (SolidBrush brush = new SolidBrush(fill))
    using (Pen pen = new Pen(pressed && BorderColor.A > 0 ? Color.FromArgb(Math.Min(255, BorderColor.A + 40), BorderColor) : BorderColor)) {
      e.Graphics.FillRectangle(clear, ClientRectangle);
      e.Graphics.FillPath(brush, path);
      if (BorderColor.A > 0) e.Graphics.DrawPath(pen, path);
    }
    e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
    Rectangle textRect = ClientRectangle;
    if (pressed) textRect.Offset(0, 1);
    using (SolidBrush textBrush = new SolidBrush(ForeColor))
    using (StringFormat format = new StringFormat()) {
      format.Alignment = StringAlignment.Center;
      format.LineAlignment = StringAlignment.Center;
      format.Trimming = StringTrimming.EllipsisCharacter;
      format.FormatFlags = StringFormatFlags.NoWrap;
      e.Graphics.DrawString(Text, Font, textBrush, textRect, format);
    }
  }
}
public class PoeCard : Panel {
  public int Radius = 14;
  public Color BorderColor = Color.FromArgb(40, 20, 53, 47);
  public PoeCard() {
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
  }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
    using (GraphicsPath path = PoeDraw.RoundRect(bounds, Radius))
    using (SolidBrush brush = new SolidBrush(BackColor))
    using (Pen pen = new Pen(BorderColor)) {
      e.Graphics.FillPath(brush, path);
      e.Graphics.DrawPath(pen, path);
    }
  }
}
public class PoeCheck : Control {
  bool isChecked;
  bool hover;
  public Color OnFill = Color.FromArgb(0x14, 0x35, 0x2f);
  public Color OffBorder = Color.FromArgb(0x2a, 0x53, 0x4a);
  public Color TickColor = Color.FromArgb(255, 247, 235);
  public Color OffFill = Color.White;
  public int BoxSize = 16;
  public bool Checked {
    get { return isChecked; }
    set {
      if (isChecked == value) return;
      isChecked = value;
      Invalidate();
      EventHandler handler = CheckedChanged;
      if (handler != null) handler(this, EventArgs.Empty);
    }
  }
  public event EventHandler CheckedChanged;
  public PoeCheck() {
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw | ControlStyles.SupportsTransparentBackColor, true);
    Cursor = Cursors.Hand;
    TabStop = true;
    Height = 24;
  }
  protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
  protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
  protected override void OnClick(EventArgs e) {
    Checked = !Checked;
    Focus();
    base.OnClick(e);
  }
  protected override void OnKeyDown(KeyEventArgs e) {
    if (e.KeyCode == Keys.Space) { Checked = !Checked; e.Handled = true; }
    base.OnKeyDown(e);
  }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    Color back = BackColor.A == 0 && Parent != null ? Parent.BackColor : BackColor;
    using (SolidBrush clear = new SolidBrush(back)) e.Graphics.FillRectangle(clear, ClientRectangle);
    int box = BoxSize;
    int top = Math.Max(0, (Height - box) / 2);
    Rectangle rect = new Rectangle(0, top, box - 1, box - 1);
    using (GraphicsPath path = PoeDraw.RoundRect(rect, 4)) {
      if (isChecked) {
        using (SolidBrush fill = new SolidBrush(OnFill)) e.Graphics.FillPath(fill, path);
        using (Pen tick = new Pen(TickColor, 1.8f)) {
          tick.StartCap = LineCap.Round;
          tick.EndCap = LineCap.Round;
          tick.LineJoin = LineJoin.Round;
          e.Graphics.DrawLines(tick, new Point[] {
            new Point(rect.X + 3, rect.Y + box / 2),
            new Point(rect.X + box / 2 - 1, rect.Bottom - 3),
            new Point(rect.Right - 2, rect.Y + 3)
          });
        }
      } else {
        Color fillColor = hover ? Color.FromArgb(245, 250, 247) : OffFill;
        using (SolidBrush fill = new SolidBrush(fillColor)) e.Graphics.FillPath(fill, path);
        using (Pen pen = new Pen(OffBorder, 1.4f)) e.Graphics.DrawPath(pen, path);
      }
    }
    if (!string.IsNullOrEmpty(Text)) {
      Rectangle textRect = new Rectangle(box + 8, 0, Math.Max(0, Width - box - 8), Height);
      e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
      using (SolidBrush textBrush = new SolidBrush(ForeColor))
      using (StringFormat format = new StringFormat()) {
        format.Alignment = StringAlignment.Near;
        format.LineAlignment = StringAlignment.Center;
        format.Trimming = StringTrimming.EllipsisCharacter;
        format.FormatFlags = StringFormatFlags.NoWrap;
        e.Graphics.DrawString(Text, Font, textBrush, textRect, format);
      }
    }
  }
}
"@

try {
  $node = Join-Path $root 'runtime\node.exe'
  $apply = Join-Path $root 'apply.mjs'
  $overlayScript = Join-Path $root 'price-check\overlay.ps1'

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
    return [pscustomobject]@{ gameDir = ''; edition = ''; priceCheck = $false; custom = '' }
  }
  function Save-Settings($settings) {
    $settings | ConvertTo-Json | Set-Content -LiteralPath $settingsPath -Encoding UTF8
  }

  $settings = Load-Settings
  if (-not ($settings.PSObject.Properties.Name -contains 'custom')) { $settings | Add-Member -NotePropertyName custom -NotePropertyValue '' -Force }
  $script:overlay = $null
  $script:busy = $false

  $ink = [System.Drawing.Color]::FromArgb(0x14, 0x35, 0x2f)
  $inkSoft = [System.Drawing.Color]::FromArgb(0x2a, 0x53, 0x4a)
  $jade = [System.Drawing.Color]::FromArgb(0x1f, 0x6b, 0x5a)
  $jadeBright = [System.Drawing.Color]::FromArgb(0x2a, 0x8f, 0x76)
  $brass = [System.Drawing.Color]::FromArgb(0xb8, 0x89, 0x3d)
  $brassDeep = [System.Drawing.Color]::FromArgb(0x8f, 0x6a, 0x2a)
  $mist = [System.Drawing.Color]::FromArgb(0xe8, 0xf0, 0xea)
  $danger = [System.Drawing.Color]::FromArgb(0x8a, 0x4a, 0x3a)
  $cream = [System.Drawing.Color]::FromArgb(255, 247, 235)
  $page = [System.Drawing.Color]::FromArgb(0xf4, 0xf7, 0xf3)

  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'PoE2 Windows 特效與查價'
  $form.ClientSize = New-Object System.Drawing.Size(560, 720)
  $form.MinimumSize = New-Object System.Drawing.Size(576, 760)
  $form.StartPosition = 'CenterScreen'
  $form.BackColor = $page
  $form.Font = New-UiFont 10
  $form.ForeColor = $ink
  $form.Add_Paint({
    try {
      $g = $_.Graphics
      $rect = $this.ClientRectangle
      if ($rect.Width -lt 1 -or $rect.Height -lt 1) { return }
      $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $page, $mist, [single]90)
      $g.FillRectangle($brush, $rect)
      $brush.Dispose()
    } catch {
      Write-StartupLog ("paint form: " + $_.Exception.Message)
    }
  })

  $mark = New-Object System.Windows.Forms.Panel
  $mark.Left = 256; $mark.Top = 18; $mark.Width = 48; $mark.Height = 48
  $mark.BackColor = $page
  $mark.Add_Paint({
    try {
      $g = $_.Graphics
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $box = New-Object System.Drawing.Rectangle 0, 0, 48, 48
      $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($box, $jadeBright, $jade, [single]45)
      $g.FillEllipse($brush, 1, 1, 46, 46)
      $brush.Dispose()
      $pen = New-Object System.Drawing.Pen -ArgumentList @($brass, [single]1.5)
      $g.DrawEllipse($pen, 1, 1, 45, 45)
      $pen.Dispose()
    } catch {
      Write-StartupLog ("paint mark: " + $_.Exception.Message)
    }
  })
  $form.Controls.Add($mark)

  $check = New-Object PoeRoundButton
  $check.Text = '檢查遊戲檔案'
  $check.Left = 16; $check.Top = 16; $check.Width = 148; $check.Height = 30
  $check.Radius = 14
  $check.BackColor = [System.Drawing.Color]::FromArgb(242, 255, 255, 255)
  $check.ForeColor = $jade
  $check.BorderColor = [System.Drawing.Color]::FromArgb(80, $jade)
  $check.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
  $check.PressedColor = [System.Drawing.Color]::FromArgb(255, 206, 222, 214)
  $check.Font = New-ButtonFont 10
  $form.Controls.Add($check)

  $updateBtn = New-Object PoeRoundButton
  $updateBtn.Text = '更新'
  $updateBtn.Top = 16; $updateBtn.Height = 30; $updateBtn.Width = 78
  $updateBtn.Left = $form.ClientSize.Width - 16 - $updateBtn.Width
  $updateBtn.Radius = 14
  $updateBtn.Anchor = 'Top,Right'
  $updateBtn.BackColor = [System.Drawing.Color]::FromArgb(242, 255, 255, 255)
  $updateBtn.ForeColor = $jade
  $updateBtn.BorderColor = [System.Drawing.Color]::FromArgb(80, $jade)
  $updateBtn.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
  $updateBtn.PressedColor = [System.Drawing.Color]::FromArgb(255, 206, 222, 214)
  $updateBtn.Font = New-ButtonFont 10
  $form.Controls.Add($updateBtn)

  $title = New-Object System.Windows.Forms.Label
  $title.Text = 'PoE2 特效與查價'
  $title.Font = New-TitleFont 28
  $title.ForeColor = $ink
  $title.BackColor = [System.Drawing.Color]::Transparent
  $title.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
  $title.Left = 28; $title.Top = 70; $title.Width = 504; $title.Height = 42
  $form.Controls.Add($title)

  $subtitle = New-Object System.Windows.Forms.Label
  $subtitle.Text = 'Windows 專用'
  try {
    $subtitleFont = New-Object System.Drawing.Font('Noto Serif TC', 11, [System.Drawing.FontStyle]::Italic)
    if ($subtitleFont.Name -eq 'Noto Serif TC') { $subtitle.Font = $subtitleFont } else { $subtitleFont.Dispose(); $subtitle.Font = New-TitleFont 11 }
  } catch { $subtitle.Font = New-TitleFont 11 }
  $subtitle.ForeColor = $brassDeep
  $subtitle.BackColor = [System.Drawing.Color]::Transparent
  $subtitle.TextAlign = [System.Drawing.ContentAlignment]::MiddleCenter
  $subtitle.Left = 28; $subtitle.Top = 112; $subtitle.Width = 504; $subtitle.Height = 22
  $form.Controls.Add($subtitle)

  $status = New-Object System.Windows.Forms.Label
  $status.Left = 28; $status.Top = 144; $status.Width = 220; $status.Height = 26
  $status.ForeColor = $ink
  $status.BackColor = [System.Drawing.Color]::Transparent
  $status.Font = New-ButtonFont 11
  $status.TextAlign = [System.Drawing.ContentAlignment]::MiddleLeft
  $form.Controls.Add($status)

  $pathTip = New-Object System.Windows.Forms.ToolTip

  $pick = New-Object PoeRoundButton
  $pick.Text = '切換 ▾'
  $pick.Left = 400; $pick.Top = 142; $pick.Width = 78; $pick.Height = 28
  $pick.Radius = 14
  $pick.BackColor = [System.Drawing.Color]::FromArgb(242, 255, 255, 255)
  $pick.ForeColor = $jade
  $pick.BorderColor = [System.Drawing.Color]::FromArgb(80, $jade)
  $pick.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
  $pick.PressedColor = [System.Drawing.Color]::FromArgb(255, 206, 222, 214)
  $pick.Font = New-ButtonFont 10
  $form.Controls.Add($pick)

  function Add-Action($text, $top, $kind, $handler) {
    $button = New-Object PoeRoundButton
    $button.Text = $text
    $button.Left = 28; $button.Top = $top; $button.Width = 504; $button.Height = 40
    $button.Radius = 18
    $button.Font = New-ButtonFont 13
    if ($kind -eq 'play') {
      $button.BackColor = $brass
      $button.ForeColor = $cream
      $button.HoverColor = $brassDeep
      $button.PressedColor = [System.Drawing.Color]::FromArgb(0x74, 0x54, 0x1e)
    } else {
      $button.BackColor = [System.Drawing.Color]::FromArgb(190, 255, 255, 255)
      $button.ForeColor = $ink
      $button.BorderColor = [System.Drawing.Color]::FromArgb(36, $ink)
      $button.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
      $button.PressedColor = [System.Drawing.Color]::FromArgb(255, 198, 216, 208)
    }
    $button.Add_Click($handler)
    $form.Controls.Add($button)
    return $button
  }

  $logTitle = New-Object System.Windows.Forms.Label
  $logTitle.Text = '執行日誌'
  $logTitle.Left = 28; $logTitle.Top = 460; $logTitle.Width = 200; $logTitle.Height = 20
  $logTitle.ForeColor = $inkSoft
  $logTitle.BackColor = [System.Drawing.Color]::Transparent
  $logTitle.Font = New-ButtonFont 9
  $form.Controls.Add($logTitle)

  $logCard = New-Object System.Windows.Forms.Panel
  $logCard.Left = 28; $logCard.Top = 484; $logCard.Width = 504; $logCard.Height = 212
  $logCard.BackColor = [System.Drawing.Color]::FromArgb(0xf3, 0xf6, 0xf3)
  $logCard.Add_Paint({
    try {
      $g = $_.Graphics
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $rect = New-Object System.Drawing.Rectangle 0, 0, ($this.Width - 1), ($this.Height - 1)
      $path = [PoeDraw]::RoundRect($rect, 14)
      $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(40, 20, 53, 47))
      $g.DrawPath($pen, $path)
      $pen.Dispose(); $path.Dispose()
    } catch {
      Write-StartupLog ("paint log: " + $_.Exception.Message)
    }
  })
  $form.Controls.Add($logCard)

  $log = New-Object System.Windows.Forms.TextBox
  $log.Multiline = $true
  $log.ScrollBars = 'Vertical'
  $log.ReadOnly = $true
  $log.BorderStyle = 'None'
  $log.Left = 14; $log.Top = 12; $log.Width = 476; $log.Height = 188
  $log.BackColor = [System.Drawing.Color]::FromArgb(0xf3, 0xf6, 0xf3)
  $log.ForeColor = $ink
  $log.Font = New-UiFont 9
  $logCard.Controls.Add($log)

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

  $script:installs = @()

  function Edition-Label([string]$edition) {
    if ($edition -eq 'steam') { return 'Steam 版' }
    return '官網版'
  }

  function Same-GamePath([string]$left, [string]$right) {
    if (-not $left -or -not $right) { return $false }
    try {
      $a = [System.IO.Path]::GetFullPath($left).TrimEnd('\')
      $b = [System.IO.Path]::GetFullPath($right).TrimEnd('\')
      return [string]::Equals($a, $b, [System.StringComparison]::OrdinalIgnoreCase)
    } catch {
      return [string]::Equals($left, $right, [System.StringComparison]::OrdinalIgnoreCase)
    }
  }

  function Install-Title($item) {
    $label = Edition-Label $item.edition
    $dup = @($script:installs | Where-Object { $_.edition -eq $item.edition }).Count -gt 1
    if ($dup) { return "$label（$($item.path)）" }
    return $label
  }

  function Place-VersionRow {
    $textSize = [System.Windows.Forms.TextRenderer]::MeasureText($status.Text, $status.Font)
    $buttonSize = [System.Windows.Forms.TextRenderer]::MeasureText($pick.Text, $pick.Font)
    $textWidth = [Math]::Max(80, $textSize.Width + 4)
    $buttonWidth = [Math]::Max(64, $buttonSize.Width + 22)
    $total = $textWidth + 8 + $buttonWidth
    $left = [Math]::Max(28, [int](($form.ClientSize.Width - $total) / 2))
    $status.Left = $left
    $status.Top = 144
    $status.Width = $textWidth
    $status.Height = 26
    $pick.Left = $left + $textWidth + 8
    $pick.Top = 142
    $pick.Width = $buttonWidth
    $pick.Height = 28
  }

  function Refresh-Installs {
    $found = @()
    if (Test-Path -LiteralPath $node) {
      $detect = Invoke-NodeUtf8 @($apply, '--detect')
      foreach ($line in $detect.Lines) {
        if ("$line" -match '^(standalone|steam)\t(.+)$') {
          $found += [pscustomobject]@{ edition = $Matches[1]; path = $Matches[2] }
        }
      }
    }
    $script:installs = @($found)
    return $script:installs
  }

  function Refresh-Status {
    if ($settings.gameDir -and (Test-Path -LiteralPath $settings.gameDir)) {
      $status.Text = '目前版本：' + (Edition-Label $settings.edition)
      $status.ForeColor = $ink
      $pick.Text = '切換 ▾'
      $pathTip.SetToolTip($status, [string]$settings.gameDir)
      $pathTip.SetToolTip($pick, '切換官網版或 Steam 版，或選擇其他遊戲資料夾')
    } elseif (@($script:installs).Count -gt 0) {
      $status.Text = '請選擇遊戲版本'
      $status.ForeColor = $ink
      $pick.Text = '選擇 ▾'
      $pathTip.SetToolTip($status, '')
      $pathTip.SetToolTip($pick, '切換官網版或 Steam 版，或選擇其他遊戲資料夾')
    } else {
      $status.Text = '找不到 Path of Exile 2'
      $status.ForeColor = $danger
      $pick.Text = '選擇資料夾…'
      $pathTip.SetToolTip($status, '')
      $pathTip.SetToolTip($pick, '選擇遊戲資料夾')
    }
    Place-VersionRow
  }

  function Select-Install($item) {
    $settings.edition = $item.edition
    $settings.gameDir = $item.path
    Save-Settings $settings
    Refresh-Status
  }

  function Pick-GameFolder([bool]$missing) {
    $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
    if ($missing) {
      $dialog.Description = '找不到 Path of Exile 2。請選擇遊戲資料夾：官網版內有 Content.ggpk，Steam 版內有 Bundles2。'
    } else {
      $dialog.Description = '請選擇遊戲資料夾：官網版內有 Content.ggpk，Steam 版內有 Bundles2。'
    }
    while ($dialog.ShowDialog() -eq 'OK') {
      $folder = $dialog.SelectedPath
      if (Test-Path -LiteralPath (Join-Path $folder 'Bundles2\_.index.bin')) {
        Select-Install ([pscustomobject]@{ edition = 'steam'; path = $folder })
        return
      }
      if (Test-Path -LiteralPath (Join-Path $folder 'Content.ggpk')) {
        Select-Install ([pscustomobject]@{ edition = 'standalone'; path = $folder })
        return
      }
      $retry = [System.Windows.Forms.MessageBox]::Show(
        "這個資料夾不是可用的 PoE 2 遊戲資料夾。`n官網版需要 Content.ggpk。`nSteam 版需要 Bundles2\_.index.bin。",
        '選擇遊戲資料夾', 'RetryCancel')
      if ($retry -ne 'Retry') { return }
    }
  }

  function Choose-Install {
    if (@($script:installs).Count -eq 0) { return $false }
    if (@($script:installs).Count -eq 1) {
      Select-Install $script:installs[0]
      return $true
    }
    $dialog = New-Object System.Windows.Forms.Form
    $dialog.Text = '選擇遊戲版本'
    $dialog.ClientSize = New-Object System.Drawing.Size(420, (120 + (@($script:installs).Count * 44)))
    $dialog.StartPosition = 'CenterParent'
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.BackColor = $page
    $dialog.Font = New-UiFont 10
    $prompt = New-Object System.Windows.Forms.Label
    $prompt.Text = '這台電腦找到多個安裝。選擇後會記住，之後可以隨時按「切換」更改。'
    $prompt.Left = 20; $prompt.Top = 16; $prompt.Width = 380; $prompt.Height = 40
    $prompt.ForeColor = $ink
    $dialog.Controls.Add($prompt)
    $top = 64
    foreach ($item in $script:installs) {
      $button = New-Object PoeRoundButton
      $button.Text = Install-Title $item
      $button.Left = 20; $button.Top = $top; $button.Width = 380; $button.Height = 36
      $button.Radius = 14
      $button.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
      $button.ForeColor = $ink
      $button.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
      $button.Font = New-ButtonFont 10
      $chosen = $item
      $button.Add_Click({
        Select-Install $chosen
        $dialog.DialogResult = 'OK'
        $dialog.Close()
      }.GetNewClosure())
      $dialog.Controls.Add($button)
      $top += 44
    }
    $later = New-Object PoeRoundButton
    $later.Text = '稍後再選'
    $later.Left = 20; $later.Top = $top; $later.Width = 380; $later.Height = 36
    $later.Radius = 14
    $later.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
    $later.ForeColor = $ink
    $later.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
    $later.Font = New-ButtonFont 10
    $later.Add_Click({ $dialog.DialogResult = 'Cancel'; $dialog.Close() })
    $dialog.Controls.Add($later)
    $dialog.ClientSize = New-Object System.Drawing.Size(420, ($top + 56))
    [void]$dialog.ShowDialog()
    return [bool]($settings.gameDir)
  }

  function Show-InstallMenu {
    Refresh-Installs | Out-Null
    Refresh-Status
    $menu = New-Object System.Windows.Forms.ContextMenuStrip
    $menu.Font = New-UiFont 9
    $menu.ShowImageMargin = $true
    foreach ($item in $script:installs) {
      $entry = New-Object System.Windows.Forms.ToolStripMenuItem (Install-Title $item)
      $entry.Tag = $item
      $entry.ToolTipText = [string]$item.path
      $entry.Checked = ($settings.edition -eq $item.edition -and (Same-GamePath $settings.gameDir $item.path))
      $entry.Add_Click({
        Select-Install $this.Tag
      })
      [void]$menu.Items.Add($entry)
    }
    $listed = $false
    foreach ($item in $script:installs) {
      if (Same-GamePath $settings.gameDir $item.path) { $listed = $true }
    }
    if ($settings.gameDir -and -not $listed) {
      $current = New-Object System.Windows.Forms.ToolStripMenuItem ((Edition-Label $settings.edition) + '（' + $settings.gameDir + '）')
      $current.Checked = $true
      $current.Enabled = $false
      [void]$menu.Items.Add($current)
    }
    if ($menu.Items.Count -gt 0) { [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator)) }
    $other = New-Object System.Windows.Forms.ToolStripMenuItem '選擇其他資料夾…'
    $other.Add_Click({ Pick-GameFolder $false })
    [void]$menu.Items.Add($other)
    $again = New-Object System.Windows.Forms.ToolStripMenuItem '重新偵測'
    $again.Add_Click({
      Refresh-Installs | Out-Null
      if (-not ($settings.gameDir -and (Test-Path -LiteralPath $settings.gameDir))) {
        if (@($script:installs).Count -eq 1) { Select-Install $script:installs[0] }
      }
      Refresh-Status
    })
    [void]$menu.Items.Add($again)
    $menu.Show($pick, 0, $pick.Height)
  }

  function Detect-Game {
    if (-not (Test-Path -LiteralPath $node)) {
      Write-Log '找不到 runtime\node.exe。請重新複製完整資料夾。'
      Refresh-Status
      return
    }
    Refresh-Installs | Out-Null
    if ($settings.gameDir -and (Test-Path -LiteralPath $settings.gameDir)) { Refresh-Status; return }
    if (@($script:installs).Count -eq 1) {
      Select-Install $script:installs[0]
      return
    }
    if (@($script:installs).Count -gt 1) { [void](Choose-Install) }
    Refresh-Status
  }

  $pick.Add_Click({
    Refresh-Installs | Out-Null
    $missing = -not ($settings.gameDir -and (Test-Path -LiteralPath $settings.gameDir)) -and @($script:installs).Count -eq 0
    if ($missing) { Pick-GameFolder $true } else { Show-InstallMenu }
  })

  Add-Action '還原原版（更新遊戲用）' 192 'restore' { Run-Apply @('--restore', '--launch') } | Out-Null
  $script:customScene = @(
    @{ id = 'delirium'; label = '關閉譫妄迷霧'; detail = '移除譫妄的迷霧、灰階畫面與灰燼，保留指示方向的效果。' },
    @{ id = 'blood'; label = '減少血跡噴濺'; detail = '大幅減少擊中與死亡時的血跡噴濺。' },
    @{ id = 'bloom'; label = '關閉泛光（Bloom）'; detail = '強制移除畫面中的泛光效果。' },
    @{ id = 'environment'; label = '關閉環境微粒與天氣'; detail = '移除飄浮灰塵、雨雪、火焰與餘燼等環境效果。' },
    @{ id = 'darkness'; label = '關閉地城暗角與暗霧（Darkness）'; detail = '移除畫面邊緣的暗角，以及遮蔽地城視野的霧。' }
  )
  $script:customAdditional = @(
    @{ id = 'cosmetics'; label = '減少外觀特效'; detail = '精簡外觀道具、技能外觀與裝備上的粒子效果。' },
    @{ id = 'trails'; label = '減少技能拖尾與裝飾模型'; detail = '縮短技能拖尾，隱藏部分裝飾模型，保留主要技能形狀。' },
    @{ id = 'hits'; label = '減少命中閃光與碎屑'; detail = '減少擊中時的閃光、火花與碎屑，保留少量命中效果。' },
    @{ id = 'distortion'; label = '關閉畫面扭曲與模糊'; detail = '關閉畫面扭曲、景深模糊與放射狀模糊。' },
    @{ id = 'league'; label = '減少裂隙、深淵等玩法的環境裝飾'; detail = '減少裂隙、深淵等玩法的背景粒子，保留範圍與危險提示。' },
    @{ id = 'character'; label = '減少角色增益與日常小效果'; detail = '精簡增益、升級與水花效果，並關閉腳步粒子。' },
    @{ id = 'moderate'; label = '溫和減少技能裝飾粒子'; detail = '適度減少煙霧、火花與碎屑，保留技能主體和範圍提示。' },
    @{ id = 'decals'; label = '減少玩家技能的地面痕跡'; detail = '減少燒焦、刮痕等裝飾痕跡，保留怪物的攻擊提示。' },
    @{ id = 'vegetation'; label = '減少場景裝飾草地與小植物'; detail = '隱藏部分不影響通行的草地、花朵與落葉。' },
    @{ id = 'wind'; label = '關閉玩家技能的風場效果'; detail = '關閉玩家技能使周圍草地與裝飾物晃動的效果。' },
    @{ id = 'lights'; label = '減少場景裝飾火光的動態光源'; detail = '移除小蠟燭的微弱光源，縮小火把、火盆等裝飾光源的範圍；保留角色與怪物攻擊的照明。' }
  )
  $script:customOptions = @($script:customScene + $script:customAdditional)
  $script:customPreset = @('delirium', 'blood', 'bloom', 'environment', 'darkness', 'distortion', 'league', 'vegetation', 'lights')
  $script:customDefault = 'delirium,blood,bloom,environment,darkness,skills'

  function Get-CustomChoice {
    $chosen = @()
    foreach ($option in $script:customOptions) {
      if ($script:customBoxes[$option.id].Checked) { $chosen += $option.id }
    }
    if ($script:skillMode -eq 'basic' -or $script:skillMode -eq 'skills') { $chosen += $script:skillMode }
    return $chosen
  }

  function Set-CustomChecks([string[]]$ids) {
    $want = @($ids)
    foreach ($option in $script:customOptions) {
      $script:customBoxes[$option.id].Checked = $want -contains $option.id
    }
    if ($want -contains 'skills') { $script:skillMode = 'skills' }
    elseif ($want -contains 'basic') { $script:skillMode = 'basic' }
    else { $script:skillMode = 'none' }
    Update-SkillButtons
    Update-CustomActions
  }

  function Set-SkillMode([string]$mode) {
    $script:skillMode = $mode
    Update-SkillButtons
    Update-CustomActions
  }

  function Update-SkillButtons {
    foreach ($pair in @(
      @{ id = 'none'; button = $script:skillNone },
      @{ id = 'basic'; button = $script:skillBasic },
      @{ id = 'skills'; button = $script:skillOutline }
    )) {
      $on = $script:skillMode -eq $pair.id
      $pair.button.BackColor = if ($on) { $brass } else { [System.Drawing.Color]::FromArgb(236, 255, 255, 255) }
      $pair.button.ForeColor = if ($on) { $cream } else { $ink }
      $pair.button.HoverColor = if ($on) { $brassDeep } else { [System.Drawing.Color]::FromArgb(255, 232, 240, 234) }
      $pair.button.PressedColor = if ($on) { [System.Drawing.Color]::FromArgb(0x74, 0x54, 0x1e) } else { [System.Drawing.Color]::FromArgb(255, 198, 216, 208) }
    }
  }

  function Update-CustomActions {
    $ready = @(Get-CustomChoice).Count -gt 0
    $script:customSave.Enabled = $ready
    $script:customApply.Enabled = $ready
    $script:customHint.Visible = -not $ready
  }

  function Save-CustomChoice {
    $chosen = @(Get-CustomChoice)
    if ($chosen.Count -eq 0) { return $false }
    $settings.custom = ($chosen -join ',')
    Save-Settings $settings
    return $true
  }

  function Show-CustomDialog {
    $dialog = New-Object System.Windows.Forms.Form
    $dialog.Text = '自訂特效優化'
    $dialog.ClientSize = New-Object System.Drawing.Size(760, 792)
    $dialog.StartPosition = 'CenterParent'
    $dialog.Font = New-UiFont 10
    $dialog.BackColor = $page
    $dialog.ForeColor = $ink
    $dialog.FormBorderStyle = 'FixedDialog'
    $dialog.MaximizeBox = $false
    $dialog.MinimizeBox = $false
    $dialog.AutoScroll = $true

    $dialogTitle = New-Object System.Windows.Forms.Label
    $dialogTitle.Text = '自訂特效優化'
    $dialogTitle.Font = New-TitleFont 18
    $dialogTitle.ForeColor = $ink
    $dialogTitle.BackColor = [System.Drawing.Color]::Transparent
    $dialogTitle.Left = 24; $dialogTitle.Top = 16; $dialogTitle.Width = 400; $dialogTitle.Height = 32
    $dialog.Controls.Add($dialogTitle)

    $presets = @(
      @{ text = '全部優化'; ids = @($script:customOptions | ForEach-Object { $_.id }) + @('skills') },
      @{ text = '建議優化'; ids = @($script:customPreset + @('basic')) },
      @{ text = '只優化場景'; ids = @($script:customPreset) },
      @{ text = '基本優化'; ids = @('basic') },
      @{ text = '全部取消'; ids = @() }
    )
    $px = 24
    foreach ($preset in $presets) {
      $button = New-Object PoeRoundButton
      $button.Text = $preset.text
      $button.Left = $px; $button.Top = 58; $button.Width = 108; $button.Height = 32
      $button.Radius = 14
      $button.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
      $button.ForeColor = $ink
      $button.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
      $button.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
      $button.PressedColor = [System.Drawing.Color]::FromArgb(255, 198, 216, 208)
      $button.Font = New-ButtonFont 9
      $presetIds = @($preset.ids)
      $button.Add_Click({ Set-CustomChecks $presetIds }.GetNewClosure())
      $dialog.Controls.Add($button)
      $px += 116
    }

    $script:customBoxes = @{}
    $saved = @()
    if ($settings.custom) { $saved = @($settings.custom -split ',') }
    else { $saved = @($script:customDefault -split ',') }
    $index = 0
    foreach ($option in $script:customOptions) {
      $column = if ($index -lt 8) { 0 } else { 1 }
      $row = if ($index -lt 8) { $index } else { $index - 8 }
      $left = 24 + ($column * 368)
      $top = 106 + ($row * 62)
      $box = New-Object PoeCheck
      $box.Tag = $option.id
      $box.Left = $left; $box.Top = $top + 4; $box.Width = 22; $box.Height = 22
      $box.BackColor = $page
      $box.OnFill = $ink
      $box.TickColor = $cream
      $box.Checked = $saved -contains $option.id
      $title = New-Object System.Windows.Forms.Label
      $title.Text = $option.label
      $title.Font = New-ButtonFont 9
      $title.ForeColor = $ink
      $title.BackColor = [System.Drawing.Color]::Transparent
      $title.Left = $left + 26; $title.Top = $top; $title.Width = 330; $title.Height = 20
      $detail = New-Object System.Windows.Forms.Label
      $detail.Text = $option.detail
      $detail.Font = New-UiFont 8
      $detail.ForeColor = $inkSoft
      $detail.BackColor = [System.Drawing.Color]::Transparent
      $detail.Left = $left + 26; $detail.Top = $top + 20; $detail.Width = 330; $detail.Height = 40
      $boxRef = $box
      $title.Add_Click({ $boxRef.Checked = -not $boxRef.Checked }.GetNewClosure())
      $detail.Add_Click({ $boxRef.Checked = -not $boxRef.Checked }.GetNewClosure())
      $box.Add_CheckedChanged({ Update-CustomActions })
      $dialog.Controls.Add($box)
      $dialog.Controls.Add($title)
      $dialog.Controls.Add($detail)
      $script:customBoxes[$option.id] = $box
      $index++
    }

    $skillLabel = New-Object System.Windows.Forms.Label
    $skillLabel.Text = '技能粒子'
    $skillLabel.Font = New-ButtonFont 9
    $skillLabel.ForeColor = $ink
    $skillLabel.BackColor = [System.Drawing.Color]::Transparent
    $skillLabel.Left = 24; $skillLabel.Top = 614; $skillLabel.Width = 80; $skillLabel.Height = 22
    $dialog.Controls.Add($skillLabel)

    $script:skillNone = New-Object PoeRoundButton
    $script:skillBasic = New-Object PoeRoundButton
    $script:skillOutline = New-Object PoeRoundButton
    $skillButtons = @(
      @{ button = $script:skillNone; text = '保留原樣'; mode = 'none'; left = 110 },
      @{ button = $script:skillBasic; text = '基本優化'; mode = 'basic'; left = 230 },
      @{ button = $script:skillOutline; text = '只保留主要輪廓'; mode = 'skills'; left = 350 }
    )
    foreach ($item in $skillButtons) {
      $item.button.Text = $item.text
      $item.button.Left = $item.left; $item.button.Top = 610; $item.button.Width = 112; $item.button.Height = 32
      $item.button.Radius = 14
      $item.button.Font = New-ButtonFont 9
      $item.button.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
      $mode = $item.mode
      $item.button.Add_Click({ Set-SkillMode $mode }.GetNewClosure())
      $dialog.Controls.Add($item.button)
    }
    $script:skillOutline.Width = 148

    $skillNote = New-Object System.Windows.Forms.Label
    $skillNote.Text = '精簡技能粒子時，會保留主要技能形狀、範圍提示，以及怪物共用的技能特效。'
    $skillNote.Font = New-UiFont 8
    $skillNote.ForeColor = $inkSoft
    $skillNote.BackColor = [System.Drawing.Color]::Transparent
    $skillNote.Left = 24; $skillNote.Top = 650; $skillNote.Width = 700; $skillNote.Height = 20
    $dialog.Controls.Add($skillNote)

    $applyNote = New-Object System.Windows.Forms.Label
    $applyNote.Text = '套用時會從原始遊戲檔重新建立所選設定。要恢復全部原始畫面，可使用「還原原版（更新遊戲用）」。'
    $applyNote.Font = New-UiFont 8
    $applyNote.ForeColor = $inkSoft
    $applyNote.BackColor = [System.Drawing.Color]::Transparent
    $applyNote.Left = 24; $applyNote.Top = 674; $applyNote.Width = 700; $applyNote.Height = 20
    $dialog.Controls.Add($applyNote)

    $script:customHint = New-Object System.Windows.Forms.Label
    $script:customHint.Text = '請至少選擇一項優化。'
    $script:customHint.Font = New-UiFont 8
    $script:customHint.ForeColor = $inkSoft
    $script:customHint.BackColor = [System.Drawing.Color]::Transparent
    $script:customHint.Left = 24; $script:customHint.Top = 748; $script:customHint.Width = 180; $script:customHint.Height = 22
    $dialog.Controls.Add($script:customHint)

    $cancel = New-Object PoeRoundButton
    $cancel.Text = '取消'; $cancel.Left = 360; $cancel.Top = 740; $cancel.Width = 88; $cancel.Height = 36
    $cancel.Radius = 16
    $cancel.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
    $cancel.ForeColor = $ink
    $cancel.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
    $cancel.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
    $cancel.PressedColor = [System.Drawing.Color]::FromArgb(255, 198, 216, 208)
    $cancel.Font = New-ButtonFont 10
    $cancel.Add_Click({ $dialog.DialogResult = 'Cancel'; $dialog.Close() })
    $dialog.Controls.Add($cancel)

    $script:customSave = New-Object PoeRoundButton
    $script:customSave.Text = '儲存設定'; $script:customSave.Left = 456; $script:customSave.Top = 740; $script:customSave.Width = 120; $script:customSave.Height = 36
    $script:customSave.Radius = 16
    $script:customSave.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
    $script:customSave.ForeColor = $ink
    $script:customSave.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
    $script:customSave.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
    $script:customSave.PressedColor = [System.Drawing.Color]::FromArgb(255, 198, 216, 208)
    $script:customSave.Font = New-ButtonFont 10
    $script:customSave.Add_Click({
      if (Save-CustomChoice) { $dialog.DialogResult = 'OK'; $dialog.Close() }
    })
    $dialog.Controls.Add($script:customSave)

    $script:customApply = New-Object PoeRoundButton
    $script:customApply.Text = '套用並啟動遊戲'; $script:customApply.Left = 584; $script:customApply.Top = 740; $script:customApply.Width = 152; $script:customApply.Height = 36
    $script:customApply.Radius = 16
    $script:customApply.BackColor = $brass
    $script:customApply.ForeColor = $cream
    $script:customApply.HoverColor = $brassDeep
    $script:customApply.PressedColor = [System.Drawing.Color]::FromArgb(0x74, 0x54, 0x1e)
    $script:customApply.Font = New-ButtonFont 10
    $script:customApply.Add_Click({
      if (Save-CustomChoice) { $dialog.DialogResult = 'Yes'; $dialog.Close() }
    })
    $dialog.Controls.Add($script:customApply)

    if ($saved -contains 'skills') { $script:skillMode = 'skills' }
    elseif ($saved -contains 'basic') { $script:skillMode = 'basic' }
    else { $script:skillMode = 'none' }
    Update-SkillButtons
    Update-CustomActions

    $result = $dialog.ShowDialog()
    if ($result -eq 'Yes') { Run-Apply @('--custom-effects', $settings.custom, '--launch') }
  }

  Add-Action '自訂特效優化…' 240 'restore' { Show-CustomDialog } | Out-Null
  Add-Action '自訂特效優化並啟動' 288 'play' {
    if (-not $settings.custom) {
      [System.Windows.Forms.MessageBox]::Show('請先開啟「自訂特效優化…」，選擇項目後按「儲存設定」。') | Out-Null
      return
    }
    Run-Apply @('--custom-effects', $settings.custom, '--launch')
  } | Out-Null
  $check.Add_Click({ Run-Apply @('--check', '--optimize-effects') })

  $priceCard = New-Object System.Windows.Forms.Panel
  $priceCard.Left = 28; $priceCard.Top = 340; $priceCard.Width = 504; $priceCard.Height = 108
  $priceCard.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
  $priceCard.Add_Paint({
    try {
      $g = $_.Graphics
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $rect = New-Object System.Drawing.Rectangle 0, 0, ($this.Width - 1), ($this.Height - 1)
      $path = [PoeDraw]::RoundRect($rect, 14)
      $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(40, 20, 53, 47))
      $g.DrawPath($pen, $path)
      $pen.Dispose(); $path.Dispose()
    } catch {
      Write-StartupLog ("paint price: " + $_.Exception.Message)
    }
  })
  $form.Controls.Add($priceCard)

  $price = New-Object PoeCheck
  $price.Text = '開啟遊戲內查價'
  $price.Left = 16; $price.Top = 12; $price.Width = 188; $price.Height = 26
  $price.ForeColor = $ink
  $price.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
  $price.Font = New-ButtonFont 10
  $price.OnFill = $ink
  $price.TickColor = $cream
  $price.Checked = [bool]$settings.priceCheck
  $priceCard.Controls.Add($price)

  $badge = New-Object System.Windows.Forms.Label
  $badge.Text = '測試中'
  $badge.AutoSize = $true
  $badge.Left = 214; $badge.Top = 16
  $badge.ForeColor = $brassDeep
  $badge.BackColor = [System.Drawing.Color]::Transparent
  $badge.Font = New-ButtonFont 8
  $priceCard.Controls.Add($badge)

  $hint = New-Object System.Windows.Forms.Label
  $hint.Text = '滑鼠停在物品上按 Control + C。長按一秒或按「進階」可改搜尋條件。Esc 關閉。'
  $hint.Left = 16; $hint.Top = 44; $hint.Width = 472; $hint.Height = 52
  $hint.ForeColor = $inkSoft
  $hint.BackColor = [System.Drawing.Color]::Transparent
  $hint.Font = New-UiFont 9
  $priceCard.Controls.Add($hint)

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
    $psi.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -File `"$overlayScript`" -FromLauncher"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $script:overlay = [System.Diagnostics.Process]::Start($psi)
    Start-Sleep -Milliseconds 800
    if ($script:overlay.HasExited) {
      $detail = "查價器啟動後立刻結束，結束代碼 $($script:overlay.ExitCode)。"
      $overlayLog = Join-Path $root 'overlay-error.log'
      if (Test-Path -LiteralPath $overlayLog) {
        $detail = $detail + "`r`n" + [System.IO.File]::ReadAllText($overlayLog)
      }
      Write-Log $detail
      Write-StartupLog $detail
    }
  }

  $price.Add_CheckedChanged({
    $settings.priceCheck = $price.Checked
    Save-Settings $settings
    if ($price.Checked) { Start-Overlay } else { Stop-Overlay }
  })

  $script:updateRepo = 'vanterx-re/poe2-win-zh-hant'
  $script:updateAsset = 'PoE2-Windows-Effects.zip'
  $script:updateFolder = 'PoE2-Windows-特效查價'
  $script:updatePhase = 'idle'
  $script:updateAvailable = $null
  $script:updateManual = $false
  $script:updatePresenting = $false
  $script:updateClient = $null
  $script:updateDownload = $null
  $script:updateWork = $null
  $script:updateCurrent = $null

  function Enable-UpdateTls {
    try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
  }

  function Parse-LauncherVersion([string]$raw) {
    if (-not $raw) { return $null }
    $value = $raw.Trim()
    if ($value.Length -gt 0 -and ($value[0] -eq 'v' -or $value[0] -eq 'V')) { $value = $value.Substring(1) }
    $pieces = @($value.Split('.'))
    if ($pieces.Count -ne 3) { return $null }
    $nums = @()
    foreach ($piece in $pieces) {
      if ($piece -notmatch '^\d{1,9}$') { return $null }
      $nums += [int]$piece
    }
    return [pscustomobject]@{ Major = $nums[0]; Minor = $nums[1]; Patch = $nums[2]; Text = ($nums -join '.') }
  }

  function Compare-LauncherVersion($left, $right) {
    if ($left.Major -ne $right.Major) { return $left.Major.CompareTo($right.Major) }
    if ($left.Minor -ne $right.Minor) { return $left.Minor.CompareTo($right.Minor) }
    return $left.Patch.CompareTo($right.Patch)
  }

  function Read-InstalledVersion {
    $path = Join-Path $root 'VERSION.txt'
    if (-not (Test-Path -LiteralPath $path)) { return $null }
    $text = [System.IO.File]::ReadAllText($path)
    $first = @($text -split '\r?\n')[0]
    return Parse-LauncherVersion $first
  }

  function Place-UpdateButton {
    if (-not $updateBtn) { return }
    $measured = [System.Windows.Forms.TextRenderer]::MeasureText($updateBtn.Text, $updateBtn.Font)
    $width = [Math]::Max(78, $measured.Width + 28)
    $maxWidth = [Math]::Max(78, $form.ClientSize.Width - 16 - 176)
    if ($width -gt $maxWidth) { $width = $maxWidth }
    $updateBtn.Width = $width
    $updateBtn.Height = 30
    $updateBtn.Top = 16
    $updateBtn.Left = $form.ClientSize.Width - 16 - $width
  }

  function Set-UpdateIdleStyle {
    $highlighted = $null -ne $script:updateAvailable
    if ($highlighted) {
      $updateBtn.BackColor = $jade
      $updateBtn.ForeColor = $cream
      $updateBtn.BorderColor = [System.Drawing.Color]::FromArgb(0, $jade)
      $updateBtn.HoverColor = $jadeBright
      $updateBtn.PressedColor = $inkSoft
    } else {
      $updateBtn.BackColor = [System.Drawing.Color]::FromArgb(242, 255, 255, 255)
      $updateBtn.ForeColor = $jade
      $updateBtn.BorderColor = [System.Drawing.Color]::FromArgb(80, $jade)
      $updateBtn.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
      $updateBtn.PressedColor = [System.Drawing.Color]::FromArgb(255, 206, 222, 214)
    }
  }

  function Set-UpdatePhase([string]$phase, [int]$percent = 0) {
    $script:updatePhase = $phase
    switch ($phase) {
      'checking' { $updateBtn.Text = '檢查中…' }
      'downloading' { $updateBtn.Text = "下載中 $percent%" }
      'installing' { $updateBtn.Text = '安裝中…' }
      'restarting' { $updateBtn.Text = '重新啟動中…' }
      default {
        if ($script:updateAvailable) { $updateBtn.Text = '更新至 ' + $script:updateAvailable.Version.Text }
        else { $updateBtn.Text = '更新' }
      }
    }
    $idle = $phase -eq 'idle'
    $updateBtn.Enabled = $idle
    $check.Enabled = $idle
    if ($idle) { Set-UpdateIdleStyle }
    Place-UpdateButton
  }

  function Show-UpdateMessage([string]$title, [string]$detail, [bool]$warning = $false) {
    $script:updatePresenting = $true
    try {
      $icon = if ($warning) { [System.Windows.Forms.MessageBoxIcon]::Warning } else { [System.Windows.Forms.MessageBoxIcon]::Information }
      [void][System.Windows.Forms.MessageBox]::Show($form, $detail, $title, [System.Windows.Forms.MessageBoxButtons]::OK, $icon)
    } finally {
      $script:updatePresenting = $false
    }
  }

  function Test-UpdateBusy {
    return [bool]$script:busy
  }

  function Get-HttpErrorText($errorValue) {
    $ex = $errorValue
    if ($errorValue -and $errorValue.Exception -and -not ($errorValue -is [System.Exception])) {
      $ex = $errorValue.Exception
    }
    while ($ex -and $ex.InnerException) { $ex = $ex.InnerException }
    if ($ex -is [System.Net.WebException] -and $ex.Response) {
      $code = [int]$ex.Response.StatusCode
      if ($code -eq 403 -or $code -eq 429) { return 'GitHub 暫時限制了檢查次數，請稍後再試。' }
      return "無法取得版本資訊（HTTP $code）。"
    }
    if ($ex -and $ex.Message) { return $ex.Message }
    return '無法取得版本資訊。'
  }

  function Select-AvailableUpdate($json, $current) {
    $releases = @($json)
    $best = $null
    foreach ($release in $releases) {
      if ($release.draft -or $release.prerelease) { continue }
      $version = Parse-LauncherVersion ([string]$release.tag_name)
      if (-not $version) { continue }
      if ((Compare-LauncherVersion $version $current) -le 0) { continue }
      if ($best -and (Compare-LauncherVersion $best.Version $version) -ge 0) { continue }
      $asset = $null
      foreach ($item in @($release.assets)) {
        if ([string]$item.name -eq $script:updateAsset) { $asset = $item; break }
      }
      if (-not $asset) { continue }
      if ($asset.state -and [string]$asset.state -ne 'uploaded') { continue }
      $urlText = [string]$asset.browser_download_url
      $uri = $null
      try { $uri = [Uri]$urlText } catch { $uri = $null }
      $expectedPath = '/' + $script:updateRepo + '/releases/download/' + [string]$release.tag_name + '/' + $script:updateAsset
      $size = 0
      try { $size = [int64]$asset.size } catch { $size = 0 }
      $badPort = $uri -and ($uri.Port -ne 443 -and $uri.Port -ne -1)
      if (-not $uri -or $uri.Scheme -ne 'https' -or $uri.Host -ne 'github.com' -or $uri.UserInfo -or $badPort) {
        throw '新版本的下載資訊無效，請稍後再試。'
      }
      if ($uri.Query -or $uri.Fragment) { throw '新版本的下載資訊無效，請稍後再試。' }
      $path = [Uri]::UnescapeDataString($uri.AbsolutePath)
      if ($path -ne $expectedPath) { throw '新版本的下載資訊無效，請稍後再試。' }
      if ($size -le 0 -or $size -gt 524288000) { throw '新版本的下載資訊無效，請稍後再試。' }
      $digest = [string]$asset.digest
      if (-not $digest -or -not $digest.StartsWith('sha256:')) { throw '新版本缺少檔案校驗資訊，請稍後再試。' }
      $hash = $digest.Substring(7).ToLowerInvariant()
      if ($hash -notmatch '^[0-9a-f]{64}$') { throw '新版本的檔案校驗資訊無效。' }
      $title = [string]$release.name
      if (-not $title) { $title = [string]$release.tag_name }
      $best = [pscustomobject]@{
        Version = $version
        Tag = [string]$release.tag_name
        Title = $title
        Url = $uri.AbsoluteUri
        Size = $size
        Sha256 = $hash
      }
    }
    return $best
  }

  function Get-FileSha256([string]$path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
      $stream = [System.IO.File]::OpenRead($path)
      try { return ([BitConverter]::ToString($sha.ComputeHash($stream)) -replace '-', '').ToLowerInvariant() }
      finally { $stream.Dispose() }
    } finally { $sha.Dispose() }
  }

  function Test-UpdateZipPath([string]$name) {
    if (-not $name) { throw '更新壓縮檔包含不安全的路徑。' }
    $value = $name.Replace('\', '/')
    if ($value.Contains([char]0)) { throw '更新壓縮檔包含不安全的路徑。' }
    if ($value.StartsWith('/') -or $value -match '^[A-Za-z]:') { throw '更新壓縮檔包含不安全的路徑。' }
    if ($value.EndsWith('/')) { $value = $value.TrimEnd('/') }
    $parts = @($value.Split('/'))
    if ($parts[0] -ne $script:updateFolder) { throw '更新壓縮檔包含不安全的路徑。' }
    foreach ($part in $parts) {
      if (-not $part -or $part -eq '.' -or $part -eq '..') { throw '更新壓縮檔包含不安全的路徑。' }
    }
    if ($parts.Count -ge 2) {
      $top = $parts[1]
      if (($top.StartsWith('.') -and $top -ne '.gitignore') -or $top -eq 'dist') {
        throw "更新壓縮檔包含不允許的檔案：$top"
      }
    }
    foreach ($part in $parts) {
      $lower = $part.ToLowerInvariant()
      if ($lower -eq '.git' -or $lower.Contains('.ggpk') -or $lower -eq 'poe2_production_config.ini' -or $lower.StartsWith('.poe2-update')) {
        throw "更新壓縮檔包含不允許的檔案：$part"
      }
    }
  }

  function Test-UpdateArchive([string]$zipPath, $update) {
    $info = Get-Item -LiteralPath $zipPath
    if ($info.Length -ne $update.Size) { throw '下載的更新檔大小不符，未變更任何檔案。' }
    $hash = Get-FileSha256 $zipPath
    if ($hash -ne $update.Sha256) { throw '下載的更新檔校驗失敗，未變更任何檔案。請重新檢查更新。' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
      $seen = @{}
      $total = [int64]0
      foreach ($entry in $zip.Entries) {
        Test-UpdateZipPath $entry.FullName
        $key = $entry.FullName.Replace('\', '/').TrimEnd('/').ToLowerInvariant()
        if ($seen.ContainsKey($key)) { throw '更新壓縮檔格式無效。' }
        $seen[$key] = $true
        $total += [int64]$entry.Length
        if ($total -gt 1073741824) { throw '更新壓縮檔格式無效。' }
      }
    } finally { $zip.Dispose() }
  }

  function Expand-UpdateArchive([string]$zipPath, [string]$work) {
    $extracted = Join-Path $work 'extracted'
    New-Item -ItemType Directory -Force -Path $extracted | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zipPath, $extracted)
    $children = @(Get-ChildItem -LiteralPath $extracted -Force)
    if ($children.Count -ne 1 -or -not $children[0].PSIsContainer -or $children[0].Name -ne $script:updateFolder) {
      throw '更新壓縮檔的資料夾結構不正確。'
    }
    return $children[0].FullName
  }

  function Test-UpdatePackage([string]$package, $update) {
    $required = @('VERSION.txt', 'apply.mjs', 'launcher.ps1', '啟動.bat', 'runtime\node.exe')
    foreach ($relative in $required) {
      $path = Join-Path $package $relative
      if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "更新內容缺少檔案：$relative" }
    }
    $text = [System.IO.File]::ReadAllText((Join-Path $package 'VERSION.txt'))
    $first = @($text -split '\r?\n')[0]
    $version = Parse-LauncherVersion $first
    if (-not $version -or (Compare-LauncherVersion $version $update.Version) -ne 0) {
      throw '更新內容的版本與發布版本不一致。'
    }
  }

  function Write-UpdateHelper([string]$helperPath) {
    $lines = @(
      'param([int]$WaitPid, [string]$ToolRoot, [string]$PackageRoot, [string]$WorkRoot)',
      '$ErrorActionPreference = ''Stop''',
      'function Write-UpdateLog([string]$text) {',
      '  try {',
      '    $log = Join-Path $env:TEMP ''PoE2WinEffects-update.log''',
      '    $line = "$(Get-Date -Format ''yyyy-MM-dd HH:mm:ss'') $text`r`n"',
      '    [System.IO.File]::AppendAllText($log, $line, (New-Object System.Text.UTF8Encoding $true))',
      '  } catch {}',
      '}',
      'try {',
      '  $deadline = (Get-Date).AddMinutes(2)',
      '  while (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) {',
      '    if ((Get-Date) -gt $deadline) { throw ''等待啟動器結束逾時。'' }',
      '    Start-Sleep -Milliseconds 200',
      '  }',
      '  Start-Sleep -Milliseconds 500',
      '  $toolFull = [System.IO.Path]::GetFullPath($ToolRoot).TrimEnd(''\'')',
      '  $packageFull = [System.IO.Path]::GetFullPath($PackageRoot).TrimEnd(''\'')',
      '  if (-not (Test-Path -LiteralPath $toolFull -PathType Container)) { throw ''找不到工具資料夾。'' }',
      '  if (-not (Test-Path -LiteralPath $packageFull -PathType Container)) { throw ''找不到更新內容。'' }',
      '  $files = @(Get-ChildItem -LiteralPath $packageFull -Recurse -Force -File)',
      '  foreach ($file in $files) {',
      '    $relative = $file.FullName.Substring($packageFull.Length).TrimStart(''\'')',
      '    if ($relative -match ''(^|\\)\.\.(\\|$)'') { throw ''更新內容包含不安全的路徑。'' }',
      '    $destination = [System.IO.Path]::GetFullPath((Join-Path $toolFull $relative))',
      '    if (-not $destination.StartsWith($toolFull + ''\'', [System.StringComparison]::OrdinalIgnoreCase)) {',
      '      throw ''更新只能寫入工具資料夾。''',
      '    }',
      '    $parent = Split-Path -Parent $destination',
      '    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }',
      '    $copied = $false',
      '    for ($i = 0; $i -lt 20; $i++) {',
      '      try {',
      '        Copy-Item -LiteralPath $file.FullName -Destination $destination -Force',
      '        $copied = $true',
      '        break',
      '      } catch {',
      '        Start-Sleep -Milliseconds 250',
      '      }',
      '    }',
      '    if (-not $copied) { throw "無法取代檔案：$relative" }',
      '  }',
      '  $launcher = Join-Path $toolFull ''launcher.ps1''',
      '  $powershell = Join-Path $env:SystemRoot ''System32\WindowsPowerShell\v1.0\powershell.exe''',
      '  Start-Process -FilePath $powershell -ArgumentList @(''-NoProfile'', ''-STA'', ''-ExecutionPolicy'', ''Bypass'', ''-File'', $launcher) -WorkingDirectory $toolFull',
      '  try { if ($WorkRoot -and (Test-Path -LiteralPath $WorkRoot)) { Remove-Item -LiteralPath $WorkRoot -Recurse -Force -ErrorAction SilentlyContinue } } catch {}',
      '} catch {',
      '  Write-UpdateLog $_.Exception.Message',
      '  try {',
      '    $launcher = Join-Path $ToolRoot ''launcher.ps1''',
      '    if (Test-Path -LiteralPath $launcher) {',
      '      $powershell = Join-Path $env:SystemRoot ''System32\WindowsPowerShell\v1.0\powershell.exe''',
      '      Start-Process -FilePath $powershell -ArgumentList @(''-NoProfile'', ''-STA'', ''-ExecutionPolicy'', ''Bypass'', ''-File'', $launcher) -WorkingDirectory $ToolRoot',
      '    }',
      '  } catch {}',
      '}'
    )
    $text = ($lines -join "`r`n") + "`r`n"
    [System.IO.File]::WriteAllText($helperPath, $text, (New-Object System.Text.UTF8Encoding $true))
  }

  function Complete-UpdateCheck($async) {
    if ($form.IsDisposed) { return }
    $manual = [bool]$script:updateManual
    try {
      if ($async.Error) { throw (Get-HttpErrorText $async.Error) }
      if ($async.Cancelled) { throw '檢查更新已取消。' }
      $current = $script:updateCurrent
      if (-not $current) { throw '無法讀取目前的啟動器版本。' }
      $json = $async.Result | ConvertFrom-Json
      $update = Select-AvailableUpdate $json $current
      $script:updateAvailable = $update
      Set-UpdatePhase 'idle'
      if ($update) {
        if (-not $manual) {
          while ((Test-UpdateBusy) -and -not $form.IsDisposed) {
            [System.Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 200
          }
        }
        if ($form.IsDisposed -or $script:updatePhase -ne 'idle' -or $script:updatePresenting) { return }
        Offer-AvailableUpdate $update $current
      } elseif ($manual) {
        Show-UpdateMessage '目前已是最新版本' ("目前版本：" + $current.Text)
      }
    } catch {
      $script:updateAvailable = $null
      Set-UpdatePhase 'idle'
      if ($manual) {
        $detail = $_.Exception.Message
        if (-not $detail) { $detail = [string]$_ }
        Show-UpdateMessage '檢查更新失敗' $detail $true
      }
    } finally {
      if ($script:updateClient) {
        try { $script:updateClient.Dispose() } catch {}
        $script:updateClient = $null
      }
    }
  }

  function Offer-AvailableUpdate($update, $current) {
    $script:updatePresenting = $true
    $accepted = $false
    try {
      $dialog = New-Object System.Windows.Forms.Form
      $dialog.Text = '發現新版本 ' + $update.Version.Text
      $dialog.ClientSize = New-Object System.Drawing.Size(420, 230)
      $dialog.StartPosition = 'CenterParent'
      $dialog.FormBorderStyle = 'FixedDialog'
      $dialog.MaximizeBox = $false
      $dialog.MinimizeBox = $false
      $dialog.BackColor = $page
      $dialog.Font = New-UiFont 10
      $dialog.ForeColor = $ink

      $heading = New-Object System.Windows.Forms.Label
      $heading.Text = '發現新版本 ' + $update.Version.Text
      $heading.Font = New-ButtonFont 12
      $heading.ForeColor = $ink
      $heading.BackColor = [System.Drawing.Color]::Transparent
      $heading.Left = 20; $heading.Top = 16; $heading.Width = 380; $heading.Height = 28
      $dialog.Controls.Add($heading)

      $detail = New-Object System.Windows.Forms.Label
      $lines = @("目前版本：$($current.Text)")
      if ($update.Title) { $lines += "更新內容：$($update.Title)" }
      $lines += '啟動器會自動下載並安裝更新，完成後重新開啟。已儲存的自訂設定會保留。'
      $detail.Text = ($lines -join "`r`n`r`n")
      $detail.Font = New-UiFont 9
      $detail.ForeColor = $inkSoft
      $detail.BackColor = [System.Drawing.Color]::Transparent
      $detail.Left = 20; $detail.Top = 50; $detail.Width = 380; $detail.Height = 110
      $dialog.Controls.Add($detail)

      $later = New-Object PoeRoundButton
      $later.Text = '稍後'
      $later.Left = 176; $later.Top = 176; $later.Width = 88; $later.Height = 34
      $later.Radius = 14
      $later.BackColor = [System.Drawing.Color]::FromArgb(236, 255, 255, 255)
      $later.ForeColor = $ink
      $later.BorderColor = [System.Drawing.Color]::FromArgb(50, $ink)
      $later.HoverColor = [System.Drawing.Color]::FromArgb(255, 232, 240, 234)
      $later.PressedColor = [System.Drawing.Color]::FromArgb(255, 198, 216, 208)
      $later.Font = New-ButtonFont 10
      $later.Add_Click({ $dialog.DialogResult = 'Cancel'; $dialog.Close() })
      $dialog.Controls.Add($later)

      $now = New-Object PoeRoundButton
      $now.Text = '立即更新'
      $now.Left = 272; $now.Top = 176; $now.Width = 128; $now.Height = 34
      $now.Radius = 14
      $now.BackColor = $brass
      $now.ForeColor = $cream
      $now.HoverColor = $brassDeep
      $now.PressedColor = [System.Drawing.Color]::FromArgb(0x74, 0x54, 0x1e)
      $now.Font = New-ButtonFont 10
      $now.Add_Click({ $dialog.DialogResult = 'OK'; $dialog.Close() })
      $dialog.Controls.Add($now)

      $accepted = ($dialog.ShowDialog($form) -eq 'OK')
    } finally {
      $script:updatePresenting = $false
    }
    if ($accepted) { Start-UpdateInstall $update }
  }

  function Start-UpdateCheck([bool]$manual) {
    if ($script:updatePhase -ne 'idle' -or $script:updatePresenting) { return }
    if ($manual -and (Test-UpdateBusy)) {
      Show-UpdateMessage '暫時無法更新' '請等目前的操作完成後，再按右上角的更新按鈕。' $true
      return
    }
    $current = Read-InstalledVersion
    if (-not $current) {
      if ($manual) { Show-UpdateMessage '檢查更新失敗' '無法讀取目前的啟動器版本。' $true }
      return
    }
    $script:updateManual = $manual
    $script:updateCurrent = $current
    Set-UpdatePhase 'checking'
    try {
      Enable-UpdateTls
      if ($script:updateClient) { try { $script:updateClient.Dispose() } catch {} }
      $client = New-Object System.Net.WebClient
      $client.Encoding = [System.Text.Encoding]::UTF8
      $client.Headers.Add('User-Agent', 'PoE2-Win-ZhHant-Launcher')
      $client.Headers.Add('Accept', 'application/vnd.github+json')
      $client.CachePolicy = New-Object System.Net.Cache.RequestCachePolicy ([System.Net.Cache.RequestCacheLevel]::NoCacheNoStore)
      $client.add_DownloadStringCompleted({
        param($sender, $e)
        Complete-UpdateCheck $e
      })
      $script:updateClient = $client
      $url = 'https://api.github.com/repos/' + $script:updateRepo + '/releases?per_page=30'
      $client.DownloadStringAsync([Uri]$url)
    } catch {
      Set-UpdatePhase 'idle'
      if ($manual) { Show-UpdateMessage '檢查更新失敗' $_.Exception.Message $true }
    }
  }

  function Invoke-UpdateButton {
    if ($script:updatePhase -ne 'idle') { return }
    if ($script:updateAvailable) {
      $current = Read-InstalledVersion
      if (-not $current) { $current = $script:updateCurrent }
      if ($current) { Offer-AvailableUpdate $script:updateAvailable $current }
      return
    }
    Start-UpdateCheck $true
  }

  function Complete-UpdateDownload($async) {
    if ($form.IsDisposed) { return }
    $update = $script:updateAvailable
    try {
      if ($async.Error) { throw (Get-HttpErrorText $async.Error) }
      if ($async.Cancelled) { throw '下載更新檔未完成。' }
      if (-not $update -or -not $script:updateWork) { throw '下載更新檔未完成。' }
      Set-UpdatePhase 'installing'
      $zipPath = Join-Path $script:updateWork 'download.zip'
      Test-UpdateArchive $zipPath $update
      $package = Expand-UpdateArchive $zipPath $script:updateWork
      Test-UpdatePackage $package $update
      $current = Read-InstalledVersion
      if ($current -and (Compare-LauncherVersion $update.Version $current) -le 0) {
        throw '這個工具資料夾已經是相同或較新的版本，請重新檢查更新。'
      }
      Stop-Overlay
      $helper = Join-Path $script:updateWork 'apply-update.ps1'
      Write-UpdateHelper $helper
      $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
      $args = @(
        '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-File', $helper,
        '-WaitPid', [string]$PID,
        '-ToolRoot', $root,
        '-PackageRoot', $package,
        '-WorkRoot', $script:updateWork
      )
      Start-Process -FilePath $powershell -ArgumentList $args -WindowStyle Hidden -WorkingDirectory $env:TEMP | Out-Null
      Set-UpdatePhase 'restarting'
      $form.Close()
    } catch {
      $detail = $_.Exception.Message
      if ($script:updateWork -and (Test-Path -LiteralPath $script:updateWork)) {
        try { Remove-Item -LiteralPath $script:updateWork -Recurse -Force -ErrorAction SilentlyContinue } catch {}
      }
      $script:updateWork = $null
      Set-UpdatePhase 'idle'
      Write-Log ("更新失敗：" + $detail)
      Show-UpdateMessage '更新失敗' $detail $true
    } finally {
      if ($script:updateDownload) {
        try { $script:updateDownload.Dispose() } catch {}
        $script:updateDownload = $null
      }
    }
  }

  function Start-UpdateInstall($update) {
    if ($script:updatePhase -ne 'idle') { return }
    if (Test-UpdateBusy) {
      Show-UpdateMessage '暫時無法更新' '請等目前的操作完成後，再按右上角的更新按鈕。' $true
      return
    }
    try {
      $work = Join-Path $env:TEMP ('PoE2WinEffects-update-' + [guid]::NewGuid().ToString())
      New-Item -ItemType Directory -Force -Path $work | Out-Null
      $script:updateWork = $work
      $script:updateAvailable = $update
      Set-UpdatePhase 'downloading' 0
      Write-Log ('—— 開始下載更新：' + $update.Version.Text + ' ——')
      Enable-UpdateTls
      $client = New-Object System.Net.WebClient
      $client.Headers.Add('User-Agent', 'PoE2-Win-ZhHant-Launcher')
      $client.add_DownloadProgressChanged({
        param($sender, $e)
        if ($script:updatePhase -eq 'downloading') {
          $percent = [int]$e.ProgressPercentage
          if ($percent -lt 0) { $percent = 0 }
          if ($percent -gt 100) { $percent = 100 }
          Set-UpdatePhase 'downloading' $percent
        }
      })
      $client.add_DownloadFileCompleted({
        param($sender, $e)
        Complete-UpdateDownload $e
      })
      $script:updateDownload = $client
      $client.DownloadFileAsync([Uri]$update.Url, (Join-Path $work 'download.zip'))
    } catch {
      if ($script:updateWork -and (Test-Path -LiteralPath $script:updateWork)) {
        try { Remove-Item -LiteralPath $script:updateWork -Recurse -Force -ErrorAction SilentlyContinue } catch {}
      }
      $script:updateWork = $null
      Set-UpdatePhase 'idle'
      Show-UpdateMessage '更新失敗' $_.Exception.Message $true
    }
  }

  $pathTip.SetToolTip($updateBtn, '檢查並安裝啟動器的新版本')
  $updateBtn.Add_Click({ Invoke-UpdateButton })
  $form.Add_Resize({ Place-UpdateButton })
  Place-UpdateButton

  $form.Add_Shown({
    try {
      $console = [PoeConsole]::GetConsoleWindow()
      if ($console -ne [IntPtr]::Zero) { [void][PoeConsole]::ShowWindow($console, 0) }
    } catch {}
    try {
      Detect-Game
      if ($price.Checked) { Start-Overlay }
      Start-UpdateCheck $false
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
