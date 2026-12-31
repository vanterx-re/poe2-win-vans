# In-game price overlay for Windows. Does not touch Steam library files.
# Saved as UTF-8 with BOM so Windows PowerShell 5.1 can read the Chinese text.
param([switch]$FromLauncher)

$ErrorActionPreference = 'Stop'
try {
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public static class PoeKeys {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern int GetClipboardSequenceNumber();
}
public sealed class PoePipe {
  public readonly ConcurrentQueue<string> Lines = new ConcurrentQueue<string>();
  public readonly ConcurrentQueue<string> Errors = new ConcurrentQueue<string>();
  public void Start(StreamReader output, StreamReader error) {
    StartOne(output, Lines);
    StartOne(error, Errors);
  }
  static void StartOne(StreamReader reader, ConcurrentQueue<string> queue) {
    Thread thread = new Thread(() => {
      try {
        string line;
        while ((line = reader.ReadLine()) != null) queue.Enqueue(line);
      } catch {}
    });
    thread.IsBackground = true;
    thread.Start();
  }
  public static void WriteLine(Stream stdin, string text) {
    byte[] bytes = Encoding.UTF8.GetBytes(text + "\n");
    stdin.Write(bytes, 0, bytes.Length);
    stdin.Flush();
  }
}
"@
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
  public int Radius = 8;
  public Color BorderColor = Color.Transparent;
  public PoeRoundButton() {
    FlatStyle = FlatStyle.Flat;
    FlatAppearance.BorderSize = 0;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
  }
  protected override void OnPaint(PaintEventArgs e) {
    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
    Rectangle bounds = new Rectangle(0, 0, Width - 1, Height - 1);
    using (GraphicsPath path = PoeDraw.RoundRect(bounds, Radius))
    using (SolidBrush clear = new SolidBrush(Parent != null ? Parent.BackColor : BackColor))
    using (SolidBrush brush = new SolidBrush(BackColor))
    using (Pen pen = new Pen(BorderColor)) {
      e.Graphics.FillRectangle(clear, ClientRectangle);
      e.Graphics.FillPath(brush, path);
      if (BorderColor.A > 0) e.Graphics.DrawPath(pen, path);
    }
    e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
    using (SolidBrush textBrush = new SolidBrush(ForeColor))
    using (StringFormat format = new StringFormat()) {
      format.Alignment = StringAlignment.Center;
      format.LineAlignment = StringAlignment.Center;
      format.Trimming = StringTrimming.EllipsisCharacter;
      format.FormatFlags = StringFormatFlags.NoWrap;
      e.Graphics.DrawString(Text, Font, textBrush, ClientRectangle, format);
    }
  }
}
public class PoeCheck : Control {
  bool isChecked;
  bool hover;
  public Color OnFill = Color.FromArgb(232, 199, 130);
  public Color OffBorder = Color.FromArgb(168, 168, 172);
  public Color TickColor = Color.FromArgb(28, 24, 16);
  public Color OffFill = Color.FromArgb(23, 23, 26);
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
    Height = 22;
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
        Color fillColor = hover ? Color.FromArgb(40, 40, 44) : OffFill;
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
public class PoeDarkScroll : Panel {
  public readonly Panel Content;
  public int BarWidth = 10;
  public Color TrackColor = Color.FromArgb(40, 40, 44);
  public Color ThumbColor = Color.FromArgb(120, 120, 126);
  public Color ThumbActive = Color.FromArgb(168, 168, 172);
  int offset;
  bool drag;
  bool hover;
  int dragY;
  int dragOffset;
  public PoeDarkScroll() {
    AutoScroll = false;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    Content = new Panel();
    Content.Left = 0;
    Content.Top = 0;
    Content.AutoScroll = false;
    Content.BackColor = BackColor;
    Controls.Add(Content);
    Content.ControlAdded += delegate(object sender, ControlEventArgs e) { HookWheel(e.Control); };
  }
  public bool NeedsBar {
    get { return Content.Height > Height + 1; }
  }
  public int ViewWidth {
    get { return Math.Max(40, Width - (NeedsBar ? BarWidth : 0)); }
  }
  void HookWheel(Control control) {
    control.MouseWheel += OnWheel;
    control.ControlAdded += delegate(object sender, ControlEventArgs e) { HookWheel(e.Control); };
    foreach (Control child in control.Controls) HookWheel(child);
  }
  public void ScrollBy(int delta) {
    SetOffset(offset + delta);
  }
  public void LayoutContent(int contentHeight) {
    Content.Height = Math.Max(1, contentHeight);
    Content.Width = ViewWidth;
    SetOffset(offset);
    Invalidate();
  }
  void SetOffset(int value) {
    int max = Math.Max(0, Content.Height - Height);
    if (value < 0) value = 0;
    if (value > max) value = max;
    offset = value;
    Content.Top = -offset;
    Content.Width = ViewWidth;
    Invalidate();
  }
  void OnWheel(object sender, MouseEventArgs e) {
    if (!NeedsBar) return;
    int step = e.Delta > 0 ? -36 : 36;
    SetOffset(offset + step);
  }
  protected override void OnMouseWheel(MouseEventArgs e) {
    OnWheel(this, e);
    base.OnMouseWheel(e);
  }
  Rectangle ThumbBounds() {
    int track = Math.Max(1, Height - 8);
    int thumb = Math.Max(24, (int)Math.Round(track * (Height / (double)Math.Max(Height, Content.Height))));
    int max = Math.Max(0, Content.Height - Height);
    int top = 4;
    if (max > 0) top += (int)Math.Round((track - thumb) * (offset / (double)max));
    return new Rectangle(Width - BarWidth + 2, top, Math.Max(4, BarWidth - 4), thumb);
  }
  protected override void OnPaint(PaintEventArgs e) {
    base.OnPaint(e);
    if (!NeedsBar) return;
    Rectangle track = new Rectangle(Width - BarWidth, 0, BarWidth, Height);
    using (SolidBrush trackBrush = new SolidBrush(TrackColor)) e.Graphics.FillRectangle(trackBrush, track);
    Rectangle thumb = ThumbBounds();
    using (SolidBrush thumbBrush = new SolidBrush(hover || drag ? ThumbActive : ThumbColor))
    using (GraphicsPath path = PoeDraw.RoundRect(thumb, 3)) {
      e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
      e.Graphics.FillPath(thumbBrush, path);
    }
  }
  protected override void OnMouseDown(MouseEventArgs e) {
    base.OnMouseDown(e);
    if (!NeedsBar || e.Button != MouseButtons.Left) return;
    Rectangle thumb = ThumbBounds();
    if (thumb.Contains(e.Location)) {
      drag = true;
      dragY = e.Y;
      dragOffset = offset;
      Capture = true;
    } else if (e.X >= Width - BarWidth) {
      int max = Math.Max(0, Content.Height - Height);
      int track = Math.Max(1, Height - 8);
      SetOffset((int)Math.Round(max * ((e.Y - 4) / (double)track)));
    }
  }
  protected override void OnMouseMove(MouseEventArgs e) {
    base.OnMouseMove(e);
    bool next = NeedsBar && e.X >= Width - BarWidth;
    if (next != hover) { hover = next; Invalidate(); }
    if (!drag) return;
    int max = Math.Max(0, Content.Height - Height);
    int track = Math.Max(1, Height - ThumbBounds().Height - 8);
    if (track < 1) track = 1;
    SetOffset(dragOffset + (int)Math.Round(max * ((e.Y - dragY) / (double)track)));
  }
  protected override void OnMouseUp(MouseEventArgs e) {
    base.OnMouseUp(e);
    drag = false;
    Capture = false;
    Invalidate();
  }
  protected override void OnMouseLeave(EventArgs e) {
    base.OnMouseLeave(e);
    if (!drag) { hover = false; Invalidate(); }
  }
  protected override void OnResize(EventArgs e) {
    base.OnResize(e);
    SetOffset(offset);
  }
}
public class PoeWheelFilter : IMessageFilter {
  public PoeDarkScroll Target;
  public bool PreFilterMessage(ref Message m) {
    if (m.Msg != 0x020A || Target == null || !Target.Visible || !Target.IsHandleCreated) return false;
    Point point = Target.PointToClient(Cursor.Position);
    if (!Target.ClientRectangle.Contains(point) || !Target.NeedsBar) return false;
    int delta = (short)((m.WParam.ToInt64() >> 16) & 0xffff);
    Target.ScrollBy(delta > 0 ? -36 : 36);
    return true;
  }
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
$script:tickBusy = $false
$script:serviceReady = $false
$script:searchBusy = $false
$script:suggestions = @()

$utf8NoBom = New-Object System.Text.UTF8Encoding $false
try {
  [Console]::OutputEncoding = $utf8NoBom
  [Console]::InputEncoding = $utf8NoBom
} catch {}
$OutputEncoding = $utf8NoBom

function Start-LookupService {
  if ($script:proc -and -not $script:proc.HasExited) {
    try { $script:proc.StandardInput.Close() } catch {}
    try { $script:proc.Kill() } catch {}
  }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $node
  $psi.Arguments = "`"$service`""
  $psi.WorkingDirectory = $root
  $psi.UseShellExecute = $false
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.CreateNoWindow = $true
  $psi.StandardOutputEncoding = $utf8NoBom
  $psi.StandardErrorEncoding = $utf8NoBom
  $script:proc = [System.Diagnostics.Process]::Start($psi)
  $script:pipe = New-Object PoePipe
  $script:pipe.Start($script:proc.StandardOutput, $script:proc.StandardError)
  $script:lines = $script:pipe.Lines
  $script:errorLines = $script:pipe.Errors
  $script:pending = @{}
}

function Send-LeagueSettings {
  if (-not $settings.league) { return }
  $req = Send-Request @{ op = 'league'; league = $settings.league }
  $script:pending[$req] = $true
  $req = Send-Request @{ op = 'slack'; allow = [bool]$settings.allowSlack }
  $script:pending[$req] = $true
}

function Ensure-LookupService {
  if ($script:proc -and -not $script:proc.HasExited) { return }
  Start-LookupService
  if ($script:serviceReady) { Send-LeagueSettings }
}

function Send-Request($body) {
  Ensure-LookupService
  $id = $script:nextId++
  $body.id = $id
  $json = $body | ConvertTo-Json -Compress -Depth 8
  try {
    [PoePipe]::WriteLine($script:proc.StandardInput.BaseStream, $json)
  } catch {
    Start-LookupService
    if ($script:serviceReady) { Send-LeagueSettings }
    [PoePipe]::WriteLine($script:proc.StandardInput.BaseStream, $json)
  }
  return $id
}

Start-LookupService

function Read-Replies {
  $line = $null
  while ($script:lines.TryDequeue([ref]$line)) {
    try { $reply = $line | ConvertFrom-Json } catch { continue }
    if ($reply.id -and $script:pending.ContainsKey([int]$reply.id)) {
      $script:pending[[int]$reply.id] = $reply
    }
  }
}

function Update-HoldState([switch]$AllowShow) {
  $control = (Key-Down 0x11)
  $cDown = Key-Down 0x43
  $chord = $control -and $cDown
  if ($chord) {
    if (-not $script:holdStart) {
      $script:holdStart = [datetime]::UtcNow
      $script:holdFired = $false
    } elseif (-not $script:holdFired -and (([datetime]::UtcNow - $script:holdStart).TotalSeconds -ge 1)) {
      $script:holdFired = $true
      $script:wantAdvanced = $true
      if ($AllowShow -and $form -and $form.Visible -and $script:conditions.Count -gt 0) { Show-Advanced }
    }
  } else {
    $script:holdStart = $null
    $script:holdFired = $false
  }
  return @{ Control = $control; CDown = $cDown }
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
    [void](Update-HoldState)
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

$gold = [System.Drawing.Color]::FromArgb(232, 199, 130)
$ink = [System.Drawing.Color]::FromArgb(236, 236, 236)
$muted = [System.Drawing.Color]::FromArgb(168, 168, 172)
$panelBg = [System.Drawing.Color]::FromArgb(23, 23, 26)
$chip = [System.Drawing.Color]::FromArgb(46, 46, 50)
$contentWidth = 356

$script:InterFonts = $null
$script:InterFamily = $null
$script:InterMediumFamily = $null
function Initialize-InterFonts {
  if ($script:InterFonts) { return }
  $dir = Join-Path $root 'fonts'
  $regular = Join-Path $dir 'Inter-Regular.ttf'
  $medium = Join-Path $dir 'Inter-Medium.ttf'
  if (-not (Test-Path -LiteralPath $regular)) { return }
  try {
    $script:InterFonts = New-Object System.Drawing.Text.PrivateFontCollection
    $script:InterFonts.AddFontFile($regular)
    $script:InterFamily = $script:InterFonts.Families[0]
    if (Test-Path -LiteralPath $medium) {
      $script:InterFonts.AddFontFile($medium)
      if ($script:InterFonts.Families.Count -gt 1) { $script:InterMediumFamily = $script:InterFonts.Families[1] }
    }
  } catch {
    $script:InterFonts = $null
    $script:InterFamily = $null
    $script:InterMediumFamily = $null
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
function New-LatinFont([float]$size, [switch]$Medium) {
  Initialize-InterFonts
  $family = if ($Medium -and $script:InterMediumFamily) { $script:InterMediumFamily } else { $script:InterFamily }
  if ($family) {
    try { return New-Object System.Drawing.Font($family, $size, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point) } catch {}
  }
  return New-UiFont $size
}
function New-TextFont([string]$text, [float]$size, [switch]$Medium) {
  if (-not (Test-HasCjk $text)) { return New-LatinFont $size -Medium:$Medium }
  if ($Medium) { return New-ButtonFont $size }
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

$form = New-Object System.Windows.Forms.Form
$form.Text = 'PoE2 查價'
$form.FormBorderStyle = 'None'
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.StartPosition = 'Manual'
$form.Width = 392
$form.Height = 168
$form.BackColor = $panelBg
$form.ForeColor = $ink
$form.Font = New-UiFont 9
$form.Padding = New-Object System.Windows.Forms.Padding(0)
function Set-RoundRegion {
  $rect = New-Object System.Drawing.Rectangle(0, 0, [Math]::Max(1, $form.Width), [Math]::Max(1, $form.Height))
  $path = [PoeDraw]::RoundRect($rect, 12)
  $form.Region = New-Object System.Drawing.Region($path)
  $path.Dispose()
}
$form.Add_Resize({ Set-RoundRegion; $form.Invalidate() })
$form.Add_Paint({
  try {
    $g = $_.Graphics
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $rect = New-Object System.Drawing.Rectangle 0, 0, ($this.Width - 1), ($this.Height - 1)
    $path = [PoeDraw]::RoundRect($rect, 12)
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(90, $gold))
    $g.DrawPath($pen, $path)
    $pen.Dispose(); $path.Dispose()
  } catch {}
})
Set-RoundRegion

$searchHost = New-Object System.Windows.Forms.Panel
$searchHost.Left = 14; $searchHost.Top = 14; $searchHost.Width = 364; $searchHost.Height = 34
$searchHost.BackColor = [System.Drawing.Color]::FromArgb(40, 40, 44)
$form.Controls.Add($searchHost)

$search = New-Object System.Windows.Forms.TextBox
$search.BorderStyle = 'None'
$search.Left = 10; $search.Top = 8; $search.Width = 312
$search.BackColor = $searchHost.BackColor
$search.ForeColor = $ink
$search.Font = New-UiFont 10
$searchHost.Controls.Add($search)
try {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class PoeCue {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);
}
"@ -ErrorAction SilentlyContinue
  $search.Add_HandleCreated({
    [void][PoeCue]::SendMessage($search.Handle, 0x1501, [IntPtr]1, '輸入物品名稱')
  })
} catch {}

$close = New-Object PoeRoundButton
$close.Text = '×'; $close.Left = 328; $close.Top = 4; $close.Width = 28; $close.Height = 26
$close.BackColor = $searchHost.BackColor
$close.ForeColor = $muted
$close.Font = New-ButtonFont 11
$searchHost.Controls.Add($close)

$suggest = New-Object System.Windows.Forms.Panel
$suggest.Left = 14; $suggest.Top = 54; $suggest.Width = 364; $suggest.Height = 0
$suggest.Visible = $false
$suggest.BackColor = $panelBg
$form.Controls.Add($suggest)

$details = New-Object System.Windows.Forms.Panel
$details.Left = 14; $details.Top = 58; $details.Width = 364; $details.Height = 72
$details.BackColor = $panelBg
$form.Controls.Add($details)

$trade = New-Object PoeRoundButton
$trade.Text = '在瀏覽器開啟官方市集'
$trade.Width = 168; $trade.Height = 28
$trade.BackColor = $chip
$trade.ForeColor = $ink
$trade.Font = New-ButtonFont 9
$trade.Visible = $false
$form.Controls.Add($trade)

$advanced = New-Object PoeRoundButton
$advanced.Text = '進階'
$advanced.Width = 88; $advanced.Height = 28
$advanced.BackColor = $chip
$advanced.ForeColor = $ink
$advanced.Font = New-ButtonFont 9
$advanced.Visible = $false
$form.Controls.Add($advanced)

$panel = New-Object PoeDarkScroll
$panel.Left = 14; $panel.Width = 364; $panel.Height = 180
$panel.Visible = $false
$panel.BackColor = $panelBg
$panel.Content.BackColor = $panelBg
$form.Controls.Add($panel)
$wheelFilter = New-Object PoeWheelFilter
$wheelFilter.Target = $panel
[System.Windows.Forms.Application]::AddMessageFilter($wheelFilter)

$slack = New-Object PoeCheck
$slack.Text = '允許少符合'
$slack.ForeColor = $muted
$slack.BackColor = $panelBg
$slack.Font = New-UiFont 9
$slack.Width = 340
$slack.Height = 24
$slack.OnFill = $gold
$slack.TickColor = [System.Drawing.Color]::FromArgb(28, 24, 16)
$slack.OffFill = $panelBg
$slack.Checked = [bool]$settings.allowSlack
$slack.Visible = $false
$form.Controls.Add($slack)

$research = New-Object PoeRoundButton
$research.Text = '用所選條件搜尋'
$research.Width = 148; $research.Height = 30
$research.BackColor = $gold
$research.ForeColor = [System.Drawing.Color]::FromArgb(28, 24, 16)
$research.Font = New-ButtonFont 9
$research.Visible = $false
$form.Controls.Add($research)

$script:drag = $false
$script:dragAt = [System.Drawing.Point]::Empty
$form.Add_MouseDown({
  if ($_.Button -eq 'Left') { $script:drag = $true; $script:dragAt = $_.Location }
})
$form.Add_MouseMove({
  if ($script:drag) {
    $form.Left += $_.X - $script:dragAt.X
    $form.Top += $_.Y - $script:dragAt.Y
  }
})
$form.Add_MouseUp({ $script:drag = $false })

function Place-Form {
  $mouse = [System.Windows.Forms.Cursor]::Position
  $screen = [System.Windows.Forms.Screen]::FromPoint($mouse).WorkingArea
  $x = [Math]::Min($mouse.X + 18, $screen.Right - $form.Width - 8)
  $y = [Math]::Min($mouse.Y + 18, $screen.Bottom - $form.Height - 8)
  $form.Left = [Math]::Max($screen.Left + 8, $x)
  $form.Top = [Math]::Max($screen.Top + 8, $y)
}

function Add-WrapLabel($parent, [string]$text, $font, $color, [int]$top, [int]$width) {
  $label = New-Object System.Windows.Forms.Label
  $label.AutoSize = $true
  $label.MaximumSize = New-Object System.Drawing.Size($width, 0)
  $label.Font = $font
  $label.ForeColor = $color
  $label.BackColor = [System.Drawing.Color]::Transparent
  $label.Text = $text
  $label.Left = 0
  $label.Top = $top
  $parent.Controls.Add($label)
  return $label
}

function Fit-Overlay {
  $top = 58
  if ($suggest.Visible) {
    $suggest.Top = 54
    $top = $suggest.Bottom + 8
  }
  $details.Top = $top
  $y = if ($details.Visible) { $details.Bottom + 8 } else { $top }
  $hasActions = $trade.Visible -or $advanced.Visible
  if ($hasActions) {
    $trade.Top = $y
    $advanced.Top = $y
    $trade.Left = 14
    $advanced.Left = $form.ClientSize.Width - $advanced.Width - 14
    $y += 36
  }
  if ($panel.Visible) {
    if ($panel.Height -gt 168) { $panel.Height = 168 }
    $panel.Top = $y
    $y = $panel.Bottom + 8
    if ($slack.Visible) { $slack.Top = $y; $slack.Left = 16; $y += 26 }
    $research.Top = $y
    $research.Left = 14
    $y += 40
  }
  $form.Height = [Math]::Max(120, $y + 8)
  $form.Invalidate()
}

function Clear-Details {
  $details.Controls.Clear()
  $details.Height = 8
}

function Show-Notice([string]$text) {
  $suggest.Visible = $false
  $suggest.Controls.Clear()
  $details.Visible = $true
  Clear-Details
  $label = Add-WrapLabel $details $text (New-UiFont 9) $muted 0 $contentWidth
  $details.Height = [Math]::Max(28, $label.Bottom + 4)
  $advanced.Visible = $false
  $trade.Visible = $false
  $panel.Visible = $false
  $slack.Visible = $false
  $research.Visible = $false
  Fit-Overlay
}

function Render-View($view) {
  $script:view = $view
  if (-not $view) { return }
  $suggest.Visible = $false
  $details.Visible = $true
  Clear-Details
  $y = 0
  if ($view.title) {
    $titleText = [string]$view.title
    $titleFont = if (Test-HasCjk $titleText) { New-TitleFont 14 } else { New-LatinFont 14 -Medium }
    $label = Add-WrapLabel $details $titleText $titleFont $gold $y $contentWidth
    $y = $label.Bottom + 2
  }
  if ($view.subtitle) {
    $label = Add-WrapLabel $details ([string]$view.subtitle) (New-TextFont ([string]$view.subtitle) 8) $muted $y $contentWidth
    $y = $label.Bottom + 8
  }
  if ($view.price) {
    $price = New-Object System.Windows.Forms.Label
    $price.AutoSize = $true
    $price.Font = New-ButtonFont 18
    $price.ForeColor = $ink
    $price.BackColor = [System.Drawing.Color]::Transparent
    $price.Text = [string]$view.price
    $price.Left = 0; $price.Top = $y
    $details.Controls.Add($price)
    if ($null -ne $view.change) {
      $change = [double]$view.change
      $badge = New-Object System.Windows.Forms.Label
      $badge.AutoSize = $true
      $badge.Font = New-ButtonFont 8
      $badge.ForeColor = if ($change -ge 0) { [System.Drawing.Color]::FromArgb(126, 196, 140) } else { [System.Drawing.Color]::FromArgb(220, 120, 110) }
      $badge.BackColor = [System.Drawing.Color]::Transparent
      $sign = if ($change -ge 0) { '+' } else { '' }
      $badge.Text = "7 天 $sign$([Math]::Round($change))%"
      $badge.Left = $price.Right + 8
      $badge.Top = $price.Top + 10
      $details.Controls.Add($badge)
    }
    $y = $price.Bottom + 2
  }
  if ($view.equivalent) {
    $label = Add-WrapLabel $details ([string]$view.equivalent) (New-UiFont 9) $muted $y $contentWidth
    $y = $label.Bottom + 2
  }
  if ($view.priceNote) {
    $label = Add-WrapLabel $details ([string]$view.priceNote) (New-UiFont 8) $muted $y $contentWidth
    $y = $label.Bottom + 8
  }
  if ($view.listTitle) {
    $label = Add-WrapLabel $details ([string]$view.listTitle) (New-ButtonFont 9) $muted $y $contentWidth
    $y = $label.Bottom + 2
  }
  if ($view.listNote) {
    $label = Add-WrapLabel $details ([string]$view.listNote) (New-UiFont 8) $muted $y $contentWidth
    $y = $label.Bottom + 4
  }
  foreach ($row in @($view.rows)) {
    if (-not $row) { continue }
    $line = [string]$row.left
    if ($row.converted) { $line += "   $($row.converted)" }
    $left = Add-WrapLabel $details $line (New-TextFont $line 9) $ink $y 250
    if ($row.right) {
      $right = New-Object System.Windows.Forms.Label
      $right.AutoSize = $true
      $right.Font = New-TextFont ([string]$row.right) 8
      $right.ForeColor = $muted
      $right.BackColor = [System.Drawing.Color]::Transparent
      $right.Text = [string]$row.right
      $right.Top = $y + 2
      $details.Controls.Add($right)
      $right.Left = [Math]::Max($left.Right + 8, $contentWidth - $right.Width)
    }
    $y = [Math]::Max($left.Bottom, $y + 18) + 3
  }
  if ($view.status) {
    $label = Add-WrapLabel $details ([string]$view.status) (New-UiFont 9) $muted $y $contentWidth
    $y = $label.Bottom + 2
  }
  $details.Height = [Math]::Max(24, $y + 2)
  $script:conditions = @($view.conditions)
  $advanced.Visible = $script:conditions.Count -gt 0
  $advanced.Text = if ($panel.Visible) { '收合進階' } else { '進階' }
  $trade.Visible = [bool]$view.page
  $openAdvanced = ($script:wantAdvanced -or $panel.Visible) -and $script:conditions.Count -gt 0
  $script:wantAdvanced = $false
  if ($openAdvanced) { Show-Advanced } else { Fit-Overlay }
  if ($form.Visible) { Place-Form }
}

function Update-ResearchCount {
  $count = @($script:conditions | Where-Object { $_.selected }).Count
  $research.Text = "用所選 $count 項條件搜尋"
  $research.Refresh()
}

function Set-ConditionSelected($id, [bool]$on) {
  foreach ($item in @($script:conditions)) {
    if ([string]$item.id -eq [string]$id) { $item.selected = $on }
  }
  Update-ResearchCount
}

function Set-ConditionInput($id, [string]$text) {
  foreach ($item in @($script:conditions)) {
    if ([string]$item.id -ne [string]$id) { continue }
    $item.input = $text
    $item.selected = $true
    if (-not $text.Trim()) { $item.bound = $null }
    else {
      $parsed = 0.0
      if ([double]::TryParse($text, [ref]$parsed)) {
        $item.bound = if ($item.stat -and $item.stat.negated) { -$parsed } else { $parsed }
      }
    }
  }
  Update-ResearchCount
}

function Fill-AdvancedRows([int]$width) {
  $panel.Content.Controls.Clear()
  $y = 0
  $hint = Add-WrapLabel $panel.Content '勾選搜尋條件，點數值可修改' (New-UiFont 8) $muted 0 $width
  $y = $hint.Bottom + 6
  foreach ($condition in $script:conditions) {
    $editable = $condition.property -or $condition.map -or ($condition.misc -and $condition.misc.value -eq $null) -or ($condition.stat -and $condition.stat.value -ne $null)
    $editWidth = 52
    $editLeft = $width - $editWidth
    $markLeft = $editLeft - 18
    $textWidth = if ($editable) { [Math]::Max(80, $markLeft - 26) } else { [Math]::Max(80, $width - 24) }
    $box = New-Object PoeCheck
    $box.Checked = [bool]$condition.selected
    $box.Tag = $condition.id
    $box.Left = 0; $box.Top = $y + 1; $box.Width = 18; $box.Height = 18
    $box.BoxSize = 15
    $box.ForeColor = $ink
    $box.BackColor = $panelBg
    $box.OnFill = $gold
    $box.TickColor = [System.Drawing.Color]::FromArgb(28, 24, 16)
    $box.OffFill = $panelBg
    $conditionId = $condition.id
    $boxRef = $box
    $box.Add_CheckedChanged({
      Set-ConditionSelected $conditionId ([bool]$boxRef.Checked)
    }.GetNewClosure())
    $panel.Content.Controls.Add($box)
    $labelText = [string]$condition.label
    $name = Add-WrapLabel $panel.Content $labelText (New-TextFont $labelText 8) $(if ($condition.selected) { $ink } else { $muted }) $y $textWidth
    $name.Left = 22
    $name.Cursor = [System.Windows.Forms.Cursors]::Hand
    $nameRef = $name
    $name.Add_Click({
      $boxRef.Checked = -not $boxRef.Checked
    }.GetNewClosure())
    $box.Add_CheckedChanged({
      if ($nameRef) { $nameRef.ForeColor = if ($boxRef.Checked) { $ink } else { $muted } }
    }.GetNewClosure())
    $rowBottom = [Math]::Max($box.Bottom, $name.Bottom)
    if ($editable) {
      $mark = New-Object System.Windows.Forms.Label
      $mark.AutoSize = $true
      $mark.Text = if ($condition.exact) { '=' } elseif ($condition.shownAsMaximum) { '≤' } else { '≥' }
      $mark.ForeColor = $muted
      $mark.BackColor = $panelBg
      $mark.Font = New-UiFont 8
      $mark.Left = $markLeft; $mark.Top = $y + 2
      $panel.Content.Controls.Add($mark)
      $edit = New-Object System.Windows.Forms.TextBox
      $edit.Left = $editLeft; $edit.Top = $y; $edit.Width = $editWidth
      $edit.BackColor = [System.Drawing.Color]::FromArgb(40, 40, 44)
      $edit.ForeColor = $ink
      $edit.Font = New-LatinFont 8
      $edit.BorderStyle = 'FixedSingle'
      $shown = ''
      if ($condition.input) { $shown = [string]$condition.input }
      elseif ($condition.bound -ne $null) {
        $value = [double]$condition.bound
        if ($condition.stat -and $condition.stat.negated) { $value = -$value }
        $shown = [string]$value
      }
      $edit.Text = $shown
      $edit.Tag = $condition.id
      $editRef = $edit
      $edit.Add_Leave({
        Set-ConditionInput $conditionId ([string]$editRef.Text)
      }.GetNewClosure())
      $panel.Content.Controls.Add($edit)
      $rowBottom = [Math]::Max($rowBottom, $edit.Bottom)
    }
    $y = $rowBottom + 6
  }
  return $y
}

function Show-Advanced {
  $panel.Visible = $true
  $maxHeight = 168
  $fullWidth = $panel.Width
  $y = Fill-AdvancedRows $fullWidth
  $panel.Height = [Math]::Min($maxHeight, [Math]::Max(80, $y + 4))
  if (($y + 4) -gt $panel.Height) {
    $y = Fill-AdvancedRows ($fullWidth - $panel.BarWidth)
    $panel.Height = [Math]::Min($maxHeight, [Math]::Max(80, $y + 4))
  }
  $panel.MaximumSize = New-Object System.Drawing.Size($panel.Width, $maxHeight)
  $panel.LayoutContent([Math]::Max(1, $y + 4))
  $slack.Visible = $script:view.slack -gt 0
  if ($script:view.slack -gt 0) { $slack.Text = "允許少符合 $($script:view.slack) 項詞綴" }
  $research.Visible = $true
  Update-ResearchCount
  $advanced.Text = '收合進階'
  Fit-Overlay
}

function Hide-Form {
  $form.Hide()
  $panel.Visible = $false
  $slack.Visible = $false
  $research.Visible = $false
  $suggest.Visible = $false
  $script:wantAdvanced = $false
  $advanced.Text = '進階'
}

function Select-Suggestion($chosen) {
  if (-not $chosen) { return }
  $script:searchBusy = $true
  $search.Text = ''
  $script:searchBusy = $false
  Show-Notice '查價中…'
  $form.Show()
  $pick = Send-Request @{ op = 'select'; name = $chosen }
  $script:pending[$pick] = $true
  $reply = Wait-Reply $pick 25
  $suggest.Visible = $false
  if ($reply -and $reply.view) { Render-View $reply.view; Place-Form; $form.Show() }
  elseif ($reply -and $reply.error) { Show-Notice $reply.error }
  else { Show-Notice '查價服務沒有回應，已重新啟動。請再搜尋一次。'; Start-LookupService; if ($script:serviceReady) { Send-LeagueSettings } }
}

function Show-Suggestions($names) {
  $suggest.Controls.Clear()
  $script:suggestions = @($names | Where-Object { $_ })
  $y = 0
  if ($script:suggestions.Count -eq 0) {
    $empty = Add-WrapLabel $suggest '找不到符合的物品' (New-UiFont 9) $muted 0 $contentWidth
    $y = $empty.Bottom
  } else {
    foreach ($name in @($names)) {
      $zh = [string]$name.zh
      $en = [string]$name.en
      $zhLabel = New-Object System.Windows.Forms.Label
      $zhLabel.AutoSize = $false
      $zhLabel.Left = 0; $zhLabel.Top = $y; $zhLabel.Width = 180; $zhLabel.Height = 22
      $zhLabel.Text = if ($zh) { $zh } else { $en }
      $zhLabel.ForeColor = if ($name.unique) { [System.Drawing.Color]::FromArgb(232, 168, 92) } else { $ink }
      $zhLabel.BackColor = $panelBg
      $zhLabel.Font = New-UiFont 9
      $zhLabel.Cursor = [System.Windows.Forms.Cursors]::Hand
      $picked = $name
      $zhLabel.Tag = $name
      $enLabel = New-Object System.Windows.Forms.Label
      $enLabel.AutoSize = $false
      $enLabel.Left = 184; $enLabel.Top = $y; $enLabel.Width = 180; $enLabel.Height = 22
      $enLabel.Text = $en
      $enLabel.TextAlign = [System.Drawing.ContentAlignment]::MiddleRight
      $enLabel.ForeColor = $muted
      $enLabel.BackColor = $panelBg
      $enLabel.Font = New-TextFont $en 8
      $enLabel.Cursor = [System.Windows.Forms.Cursors]::Hand
      $enLabel.Tag = $name
      $choose = { Select-Suggestion $picked }.GetNewClosure()
      $zhLabel.Add_Click($choose)
      $enLabel.Add_Click($choose)
      $suggest.Controls.Add($zhLabel)
      $suggest.Controls.Add($enLabel)
      $y += 24
    }
  }
  $suggest.Height = [Math]::Max(24, $y)
  $suggest.Visible = $true
  Fit-Overlay
}

$close.Add_Click({ Hide-Form })
$advanced.Add_Click({
  if ($panel.Visible) {
    $panel.Visible = $false
    $slack.Visible = $false
    $research.Visible = $false
    $advanced.Text = '進階'
    Fit-Overlay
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
  Show-Notice '查價中…'
  $id = Send-Request @{ op = 'research'; conditions = $script:conditions; slack = $script:view.slack }
  $script:pending[$id] = $true
  $reply = Wait-Reply $id 25
  if (-not $reply) { Show-Notice '查價服務沒有回應，已重新啟動。請再按一次 Control + C。'; Start-LookupService; if ($script:serviceReady) { Send-LeagueSettings } }
  elseif ($reply.error) { Show-Notice $reply.error }
  elseif ($reply.view) { Render-View $reply.view }
})
function Search-Now {
  if ($script:searchBusy) { return }
  $script:searchBusy = $true
  try {
  $query = $search.Text.Trim()
  if (-not $query) {
    $suggest.Visible = $false
    $suggest.Controls.Clear()
    if ($script:view) { $details.Visible = $true; Render-View $script:view } else { Show-Notice '輸入物品名稱，或在遊戲中指著物品按 Control + C。'; $form.Show() }
    return
  }
  $details.Visible = $false
  $advanced.Visible = $false
  $trade.Visible = $false
  $panel.Visible = $false
  $slack.Visible = $false
  $research.Visible = $false
  $id = Send-Request @{ op = 'search'; query = $query }
  $script:pending[$id] = $true
  $reply = Wait-Reply $id 8
  if (-not $reply) { Show-Notice '查價服務沒有回應，已重新啟動。請再搜尋一次。'; Start-LookupService; if ($script:serviceReady) { Send-LeagueSettings }; return }
  Show-Suggestions @($reply.names)
  } finally { $script:searchBusy = $false }
}

$search.Add_TextChanged({ Search-Now })
$search.Add_KeyDown({
  if ($_.KeyCode -eq 'Enter') {
    $_.SuppressKeyPress = $true
    if ($script:suggestions.Count -gt 0) {
      Select-Suggestion $script:suggestions[0]
    } else {
      Search-Now
    }
  }
})

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Text = 'PoE2 查價'
$notify.Visible = $true
$notify.Icon = [System.Drawing.SystemIcons]::Information
$menu = New-Object System.Windows.Forms.ContextMenuStrip
[void]$menu.Items.Add('遊戲中指著物品按 Control + C')
[void]$menu.Items.Add('搜尋物品價格…', $null, {
  Place-Form
  if (-not $script:view) { Show-Notice '輸入物品名稱，或在遊戲中指著物品按 Control + C。' }
  $form.Show()
  $search.Focus()
})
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
$script:serviceReady = $true

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 40
$timer.Add_Tick({
  if ($script:tickBusy) { return }
  $script:tickBusy = $true
  try {
  Read-Replies
  if ($form.Visible -and (Key-Down 0x1B)) { Hide-Form; return }
  $inGame = Game-Focused
  $hold = Update-HoldState -AllowShow
  $control = [bool]$hold.Control
  $cDown = [bool]$hold.CDown
  $seq = [PoeKeys]::GetClipboardSequenceNumber()
  if ($seq -eq $script:clipSeq) {
    if ($inGame -and $control -and $cDown -and -not $script:cWasDown) { $script:copySeen = $false; $script:copyAt = [datetime]::UtcNow }
    if ($script:copyAt -and -not $script:copySeen -and ([datetime]::UtcNow - $script:copyAt).TotalMilliseconds -gt 700 -and $inGame) {
      $script:copyAt = $null
      Place-Form
      Show-Notice '遊戲沒有複製到物品。請確認滑鼠停在物品上，再按一次 Control + C。'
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
  if (-not $parsed) {
    Place-Form
    Show-Notice '查價服務沒有回應，已重新啟動。請再按一次 Control + C。'
    $form.Show()
    Start-LookupService
    if ($script:serviceReady) { Send-LeagueSettings }
    return
  }
  if (-not $parsed.item) { return }
  if ($control -and $text -eq $script:lastCopy -and $script:holdStart) { return }
  $script:lastCopy = $text
  if ($control -and $cDown) { $script:holdStart = [datetime]::UtcNow; $script:holdFired = $false }
  Place-Form
  Show-Notice '查價中…'
  $form.Show()
  $look = Send-Request @{ op = 'lookup'; text = $text }
  $script:pending[$look] = $true
  $reply = Wait-Reply $look 25
  if (-not $reply) { Show-Notice '查價服務沒有回應，已重新啟動。請再按一次 Control + C。'; Start-LookupService; if ($script:serviceReady) { Send-LeagueSettings } }
  elseif ($reply.error) { Show-Notice $reply.error }
  elseif ($reply.view) { Render-View $reply.view; Place-Form }
  } catch {
    try {
      Place-Form
      Show-Notice $_.Exception.Message
      $form.Show()
    } catch {}
  } finally {
    $script:tickBusy = $false
  }
})
$timer.Start()

$form.Add_FormClosed({
  $timer.Stop()
  $notify.Visible = $false
  try { [System.Windows.Forms.Application]::RemoveMessageFilter($wheelFilter) } catch {}
  try { $script:proc.StandardInput.Close() } catch {}
  try { if (-not $script:proc.HasExited) { $script:proc.Kill() } } catch {}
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
