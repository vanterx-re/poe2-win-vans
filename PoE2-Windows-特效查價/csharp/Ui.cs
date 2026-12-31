using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows.Forms;

static class PoeDraw {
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

class PoeRoundCard : Panel {
  public int Radius = 14;
  public Color FillColor = Color.White;
  public Color BorderColor = Color.FromArgb(40, 20, 53, 47);
  public Color GradientTop = Color.FromArgb(0xf4, 0xf7, 0xf3);
  public Color GradientBottom = Color.FromArgb(0xe8, 0xf0, 0xea);

  public PoeRoundCard() {
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
  }

  protected override void OnPaintBackground(PaintEventArgs e) {
    PaintCard(e.Graphics);
  }

  protected override void OnPaint(PaintEventArgs e) {
    PaintCard(e.Graphics);
  }

  void PaintCard(Graphics g) {
    g.SmoothingMode = SmoothingMode.AntiAlias;
    Form form = FindForm();
    if (form != null && form.ClientRectangle.Width > 0 && form.ClientRectangle.Height > 0) {
      GraphicsState state = g.Save();
      Point origin = form.PointToClient(PointToScreen(Point.Empty));
      g.TranslateTransform(-origin.X, -origin.Y);
      using (LinearGradientBrush brush = new LinearGradientBrush(form.ClientRectangle, GradientTop, GradientBottom, 90f)) {
        g.FillRectangle(brush, form.ClientRectangle);
      }
      g.Restore(state);
    } else {
      Color back = Parent != null ? Parent.BackColor : BackColor;
      using (SolidBrush brush = new SolidBrush(back)) g.FillRectangle(brush, ClientRectangle);
    }
    if (Width < 2 || Height < 2) return;
    Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
    using (GraphicsPath path = PoeDraw.RoundRect(rect, Radius))
    using (SolidBrush fill = new SolidBrush(FillColor))
    using (Pen pen = new Pen(BorderColor)) {
      g.FillPath(fill, path);
      g.DrawPath(pen, path);
    }
  }
}

class PoeRoundButton : Button {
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
    e.Graphics.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
    Rectangle textRect = ClientRectangle;
    textRect.Inflate(-8, 0);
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

class PoeCheck : Control {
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
      e.Graphics.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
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

class PoeDarkScroll : Panel {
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

  public bool NeedsBar { get { return Content.Height > Height + 1; } }
  public int ViewWidth { get { return Math.Max(40, Width - (NeedsBar ? BarWidth : 0)); } }

  void HookWheel(Control control) {
    control.MouseWheel += OnWheel;
    control.ControlAdded += delegate(object sender, ControlEventArgs e) { HookWheel(e.Control); };
    foreach (Control child in control.Controls) HookWheel(child);
  }

  public void ScrollBy(int delta) { SetOffset(offset + delta); }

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

class PoeWheelFilter : IMessageFilter {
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

sealed class UiFonts : IDisposable {
  readonly string root;
  readonly System.Collections.Generic.Dictionary<string, Font> cache = new System.Collections.Generic.Dictionary<string, Font>();
  PrivateFontCollection interFonts;
  FontFamily interFamily;
  FontFamily interMediumFamily;

  public UiFonts(string root) {
    this.root = root;
  }

  public void Dispose() {
    foreach (Font font in cache.Values) {
      try { font.Dispose(); } catch {}
    }
    cache.Clear();
    if (interFonts != null) {
      try { interFonts.Dispose(); } catch {}
      interFonts = null;
    }
    interFamily = null;
    interMediumFamily = null;
  }

  Font Remember(string key, Font font) {
    Font existing;
    if (cache.TryGetValue(key, out existing)) {
      if (!object.ReferenceEquals(existing, font)) {
        try { font.Dispose(); } catch {}
      }
      return existing;
    }
    cache[key] = font;
    return font;
  }

  void InitializeInter() {
    if (interFonts != null) return;
    string regular = Path.Combine(root, "fonts", "Inter-Regular.ttf");
    if (!File.Exists(regular)) return;
    try {
      interFonts = new PrivateFontCollection();
      interFonts.AddFontFile(regular);
      interFamily = interFonts.Families[0];
      string medium = Path.Combine(root, "fonts", "Inter-Medium.ttf");
      if (File.Exists(medium)) {
        interFonts.AddFontFile(medium);
        if (interFonts.Families.Length > 1) interMediumFamily = interFonts.Families[1];
      }
    } catch {
      interFonts = null;
      interFamily = null;
      interMediumFamily = null;
    }
  }

  public static bool HasCjk(string text) {
    if (string.IsNullOrEmpty(text)) return false;
    return Regex.IsMatch(text, @"[\u3400-\u9FFF\uF900-\uFAFF]");
  }

  public Font Ui(float size) {
    return Ui(size, FontStyle.Regular);
  }

  public Font Ui(float size, FontStyle style) {
    string key = "ui:" + size.ToString(System.Globalization.CultureInfo.InvariantCulture) + ":" + ((int)style).ToString();
    Font cached;
    if (cache.TryGetValue(key, out cached)) return cached;
    string[] names = new string[] { "Noto Serif TC", "Noto Serif TC Medium" };
    for (int i = 0; i < names.Length; i++) {
      try {
        Font font = new Font(names[i], size, style);
        if (font.Name == names[i] || font.FontFamily.Name == names[i]) return Remember(key, font);
        font.Dispose();
      } catch {}
    }
    throw new InvalidOperationException("找不到 Noto Serif TC，無法套用統一字型。");
  }

  public Font Latin(float size, bool medium) {
    string key = "latin:" + size.ToString(System.Globalization.CultureInfo.InvariantCulture) + ":" + (medium ? "m" : "r");
    Font cached;
    if (cache.TryGetValue(key, out cached)) return cached;
    InitializeInter();
    FontFamily family = medium && interMediumFamily != null ? interMediumFamily : interFamily;
    if (family != null) {
      try { return Remember(key, new Font(family, size, FontStyle.Regular, GraphicsUnit.Point)); } catch {}
    }
    return Ui(size);
  }

  public Font Text(string text, float size, bool medium) {
    if (!HasCjk(text)) return Latin(size, medium);
    if (medium) return Button(size);
    return Ui(size);
  }

  public Font Title(float size) {
    string key = "title:" + size.ToString(System.Globalization.CultureInfo.InvariantCulture);
    Font cached;
    if (cache.TryGetValue(key, out cached)) return cached;
    string[] names = new string[] { "Noto Serif TC", "Noto Serif TC SemiBold" };
    for (int i = 0; i < names.Length; i++) {
      try {
        Font font = new Font(names[i], size, FontStyle.Bold);
        if (font.Name.StartsWith("Noto Serif TC")) return Remember(key, font);
        font.Dispose();
      } catch {}
    }
    throw new InvalidOperationException("找不到 Noto Serif TC，無法套用標題字型。");
  }

  public Font Button(float size) {
    string key = "button:" + size.ToString(System.Globalization.CultureInfo.InvariantCulture);
    Font cached;
    if (cache.TryGetValue(key, out cached)) return cached;
    try {
      Font font = new Font("Noto Serif TC Medium", size, FontStyle.Regular);
      if (font.Name == "Noto Serif TC Medium") return Remember(key, font);
      font.Dispose();
    } catch {}
    return Ui(size, FontStyle.Bold);
  }

  public Font TitleItalic(float size) {
    string key = "italic:" + size.ToString(System.Globalization.CultureInfo.InvariantCulture);
    Font cached;
    if (cache.TryGetValue(key, out cached)) return cached;
    try {
      Font font = new Font("Noto Serif TC", size, FontStyle.Italic);
      if (font.Name == "Noto Serif TC") return Remember(key, font);
      font.Dispose();
    } catch {}
    return Title(size);
  }
}

static class UiDispose {
  public static void ClearOwned(Control parent, Font[] keepFonts) {
    if (parent == null) return;
    Control[] old = new Control[parent.Controls.Count];
    parent.Controls.CopyTo(old, 0);
    parent.Controls.Clear();
    for (int i = 0; i < old.Length; i++) DisposeDetached(old[i], keepFonts);
  }

  static void DisposeDetached(Control control, Font[] keepFonts) {
    if (control == null) return;
    Control[] children = new Control[0];
    try {
      children = new Control[control.Controls.Count];
      control.Controls.CopyTo(children, 0);
    } catch {}
    for (int i = 0; i < children.Length; i++) DisposeDetached(children[i], keepFonts);
    try { if (!control.IsDisposed) control.Dispose(); } catch {}
    // Cached UI fonts stay alive until UiFonts.Dispose. Disposing a private Inter
    // font makes the next TextBox measure fail with an invalid Font.Height.
  }
}
