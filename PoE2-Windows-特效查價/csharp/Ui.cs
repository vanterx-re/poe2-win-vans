using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.IO;
using System.Text.RegularExpressions;
using System.Windows.Forms;

interface IPoeAnimatable {
  bool StepAnimation(long nowTicks);
}

static class PoeAnimator {
  [ThreadStatic] static Timer timer;
  [ThreadStatic] static List<IPoeAnimatable> items;

  public static void Register(IPoeAnimatable target) {
    if (target == null) return;
    if (items == null) items = new List<IPoeAnimatable>();
    if (!items.Contains(target)) items.Add(target);
    if (timer == null) {
      timer = new Timer();
      timer.Interval = 15;
      timer.Tick += OnTick;
    }
    if (!timer.Enabled) timer.Start();
  }

  public static void Unregister(IPoeAnimatable target) {
    if (items == null || target == null) return;
    items.Remove(target);
    if (items.Count == 0 && timer != null && timer.Enabled) timer.Stop();
  }

  static void OnTick(object sender, EventArgs e) {
    if (items == null || items.Count == 0) {
      if (timer != null && timer.Enabled) timer.Stop();
      return;
    }
    long now = Stopwatch.GetTimestamp();
    for (int i = items.Count - 1; i >= 0; i--) {
      bool keep = false;
      try { keep = items[i].StepAnimation(now); } catch { keep = false; }
      if (!keep) items.RemoveAt(i);
    }
    if (items.Count == 0 && timer != null && timer.Enabled) timer.Stop();
  }

  public static float EaseOutCubic(long startTicks, long nowTicks, double durationSeconds) {
    double elapsed = (nowTicks - startTicks) / (double)Stopwatch.Frequency;
    if (elapsed <= 0.0) return 0f;
    if (elapsed >= durationSeconds) return 1f;
    double u = 1.0 - (elapsed / durationSeconds);
    return (float)(1.0 - u * u * u);
  }
}

static class PoeDraw {
  [ThreadStatic] static StringFormat centerFormat;
  [ThreadStatic] static StringFormat nearFormat;

  public static StringFormat CenterFormat {
    get {
      if (centerFormat == null) {
        centerFormat = new StringFormat();
        centerFormat.Alignment = StringAlignment.Center;
        centerFormat.LineAlignment = StringAlignment.Center;
        centerFormat.Trimming = StringTrimming.EllipsisCharacter;
        centerFormat.FormatFlags = StringFormatFlags.NoWrap;
      }
      return centerFormat;
    }
  }

  public static StringFormat NearFormat {
    get {
      if (nearFormat == null) {
        nearFormat = new StringFormat();
        nearFormat.Alignment = StringAlignment.Near;
        nearFormat.LineAlignment = StringAlignment.Center;
        nearFormat.Trimming = StringTrimming.EllipsisCharacter;
        nearFormat.FormatFlags = StringFormatFlags.NoWrap;
      }
      return nearFormat;
    }
  }

  public static Color LerpColor(Color from, Color to, float t) {
    if (t <= 0f) return from;
    if (t >= 1f) return to;
    int a = from.A + (int)Math.Round((to.A - from.A) * t);
    int r = from.R + (int)Math.Round((to.R - from.R) * t);
    int g = from.G + (int)Math.Round((to.G - from.G) * t);
    int b = from.B + (int)Math.Round((to.B - from.B) * t);
    return Color.FromArgb(
      Math.Max(0, Math.Min(255, a)),
      Math.Max(0, Math.Min(255, r)),
      Math.Max(0, Math.Min(255, g)),
      Math.Max(0, Math.Min(255, b))
    );
  }

  public static GraphicsPath RoundRect(Rectangle bounds, int radius) {
    return RoundRect(new RectangleF(bounds.X, bounds.Y, bounds.Width, bounds.Height), radius);
  }

  public static GraphicsPath RoundRect(RectangleF bounds, float radius) {
    GraphicsPath path = new GraphicsPath();
    if (bounds.Width <= 0f || bounds.Height <= 0f) return path;
    float maxR = Math.Min(bounds.Width, bounds.Height) / 2f;
    float r = Math.Max(0.5f, Math.Min(radius, maxR));
    float d = r * 2f;
    float right = bounds.Right;
    float bottom = bounds.Bottom;
    path.AddArc(bounds.X, bounds.Y, d, d, 180f, 90f);
    path.AddArc(right - d, bounds.Y, d, d, 270f, 90f);
    path.AddArc(right - d, bottom - d, d, d, 0f, 90f);
    path.AddArc(bounds.X, bottom - d, d, d, 90f, 90f);
    path.CloseFigure();
    return path;
  }
}

class PoeForm : Form {
  public Color GradientTop = Color.Empty;
  public Color GradientBottom = Color.Empty;
  Bitmap gradientCache;
  int gradientW;
  int gradientH;
  Color gradientCachedTop = Color.Empty;
  Color gradientCachedBottom = Color.Empty;

  public PoeForm() {
    DoubleBuffered = true;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    UpdateStyles();
  }

  public bool HasGradient {
    get { return GradientTop.A > 0 && GradientBottom.A > 0; }
  }

  Bitmap EnsureGradientCache() {
    int w = ClientRectangle.Width;
    int h = ClientRectangle.Height;
    if (!HasGradient || w < 1 || h < 1) return null;
    if (gradientCache != null && gradientW == w && gradientH == h &&
        gradientCachedTop == GradientTop && gradientCachedBottom == GradientBottom) {
      return gradientCache;
    }
    if (gradientCache != null) {
      try { gradientCache.Dispose(); } catch {}
      gradientCache = null;
    }
    Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
    using (Graphics g = Graphics.FromImage(bmp))
    using (LinearGradientBrush brush = new LinearGradientBrush(new Rectangle(0, 0, w, h), GradientTop, GradientBottom, 90f)) {
      brush.WrapMode = WrapMode.TileFlipXY;
      g.FillRectangle(brush, new Rectangle(0, 0, w, h));
    }
    gradientCache = bmp;
    gradientW = w;
    gradientH = h;
    gradientCachedTop = GradientTop;
    gradientCachedBottom = GradientBottom;
    return gradientCache;
  }

  protected override void Dispose(bool disposing) {
    if (disposing && gradientCache != null) {
      try { gradientCache.Dispose(); } catch {}
      gradientCache = null;
    }
    base.Dispose(disposing);
  }

  protected override void OnPaintBackground(PaintEventArgs e) {
    Bitmap cache = EnsureGradientCache();
    if (cache != null) {
      Rectangle clip = Rectangle.Intersect(e.ClipRectangle, new Rectangle(0, 0, cache.Width, cache.Height));
      if (clip.Width > 0 && clip.Height > 0) {
        e.Graphics.DrawImage(cache, clip, clip, GraphicsUnit.Pixel);
      }
      return;
    }
    base.OnPaintBackground(e);
  }

  public void PaintGradientSlice(Graphics g, Control child) {
    Bitmap cache = EnsureGradientCache();
    if (cache == null) return;
    Rectangle rect = child.ClientRectangle;
    if (rect.Width < 1 || rect.Height < 1) return;
    int ox = child.Left;
    int oy = child.Top;
    Control p = child.Parent;
    while (p != null && p != this) {
      ox += p.Left;
      oy += p.Top;
      p = p.Parent;
    }
    Rectangle src = new Rectangle(ox, oy, rect.Width, rect.Height);
    Rectangle clippedSrc = Rectangle.Intersect(src, new Rectangle(0, 0, cache.Width, cache.Height));
    if (clippedSrc.Width < 1 || clippedSrc.Height < 1) return;
    Rectangle dst = new Rectangle(clippedSrc.X - ox, clippedSrc.Y - oy, clippedSrc.Width, clippedSrc.Height);
    GraphicsState state = g.Save();
    g.PixelOffsetMode = PixelOffsetMode.Default;
    g.CompositingMode = CompositingMode.SourceCopy;
    g.DrawImage(cache, dst, clippedSrc, GraphicsUnit.Pixel);
    g.Restore(state);
  }
}

class PoeRoundCard : Panel {
  public int Radius = 14;
  public Color FillColor = Color.White;
  public Color BorderColor = Color.FromArgb(40, 20, 53, 47);
  public Color GradientTop = Color.FromArgb(0xf4, 0xf7, 0xf3);
  public Color GradientBottom = Color.FromArgb(0xe8, 0xf0, 0xea);
  GraphicsPath cachedFillPath;
  GraphicsPath cachedBorderPath;
  int cachedW;
  int cachedH;
  int cachedRadius;

  public PoeRoundCard() {
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
  }

  void EnsurePaths() {
    if (cachedFillPath != null && cachedW == Width && cachedH == Height && cachedRadius == Radius) return;
    DisposePaths();
    if (Width < 4 || Height < 4) return;
    cachedFillPath = PoeDraw.RoundRect(new RectangleF(1f, 1f, Width - 2f, Height - 2f), Radius);
    cachedBorderPath = PoeDraw.RoundRect(new RectangleF(1.5f, 1.5f, Width - 3f, Height - 3f), Math.Max(0.5f, Radius - 0.5f));
    cachedW = Width;
    cachedH = Height;
    cachedRadius = Radius;
  }

  void DisposePaths() {
    if (cachedFillPath != null) { try { cachedFillPath.Dispose(); } catch {} cachedFillPath = null; }
    if (cachedBorderPath != null) { try { cachedBorderPath.Dispose(); } catch {} cachedBorderPath = null; }
  }

  protected override void Dispose(bool disposing) {
    if (disposing) DisposePaths();
    base.Dispose(disposing);
  }

  protected override void OnPaintBackground(PaintEventArgs e) {
  }

  protected override void OnPaint(PaintEventArgs e) {
    Graphics g = e.Graphics;
    PoeForm poeForm = FindForm() as PoeForm;
    if (poeForm != null && poeForm.HasGradient) {
      poeForm.PaintGradientSlice(g, this);
    } else {
      Form form = FindForm();
      if (form != null && form.ClientRectangle.Width > 0 && form.ClientRectangle.Height > 0) {
        GraphicsState state = g.Save();
        Point origin = form.PointToClient(PointToScreen(Point.Empty));
        g.TranslateTransform(-origin.X, -origin.Y);
        using (LinearGradientBrush brush = new LinearGradientBrush(form.ClientRectangle, GradientTop, GradientBottom, 90f)) {
          brush.WrapMode = WrapMode.TileFlipXY;
          g.FillRectangle(brush, new Rectangle(origin.X, origin.Y, Width, Height));
        }
        g.Restore(state);
      } else {
        Color back = Parent != null ? Parent.BackColor : BackColor;
        using (SolidBrush brush = new SolidBrush(back)) g.FillRectangle(brush, ClientRectangle);
      }
    }
    if (Width < 4 || Height < 4) return;
    EnsurePaths();
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
    using (SolidBrush fill = new SolidBrush(FillColor)) {
      g.FillPath(fill, cachedFillPath);
    }
    if (BorderColor.A > 0) {
      using (Pen pen = new Pen(BorderColor, 1f)) {
        g.DrawPath(pen, cachedBorderPath);
      }
    }
  }
}

class PoeRoundButton : Button, IPoeAnimatable {
  public int Radius = 18;
  public Color BorderColor = Color.Transparent;
  public Color HoverColor = Color.Empty;
  public Color PressedColor = Color.Empty;
  bool hover;
  bool pressed;
  bool animating;
  Color animFrom;
  Color animTo;
  Color animCurrent;
  long animStart;
  const double animDuration = 0.12;
  GraphicsPath cachedFillPath;
  GraphicsPath cachedBorderPath;
  int cachedW;
  int cachedH;
  int cachedRadius;

  public PoeRoundButton() {
    FlatStyle = FlatStyle.Flat;
    FlatAppearance.BorderSize = 0;
    FlatAppearance.MouseOverBackColor = Color.Transparent;
    FlatAppearance.MouseDownBackColor = Color.Transparent;
    SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.ResizeRedraw, true);
    Cursor = Cursors.Hand;
  }

  public void DisableFocus() {
    SetStyle(ControlStyles.Selectable, false);
    TabStop = false;
  }

  protected override bool ShowFocusCues { get { return false; } }

  Color TargetFill() {
    if (!Enabled) return BackColor;
    if (pressed) {
      if (PressedColor.A > 0) return PressedColor;
      if (HoverColor.A > 0) return HoverColor;
    }
    if (hover && HoverColor.A > 0) return HoverColor;
    return BackColor;
  }

  Color CurrentFill() {
    return animating ? animCurrent : TargetFill();
  }

  void TransitionToTarget(Color previous) {
    Color target = TargetFill();
    if (!IsHandleCreated || !Visible || previous == target) {
      animating = false;
      animCurrent = target;
      PoeAnimator.Unregister(this);
      Invalidate();
      return;
    }
    animFrom = previous;
    animTo = target;
    animCurrent = previous;
    animStart = Stopwatch.GetTimestamp();
    animating = true;
    PoeAnimator.Register(this);
    Invalidate();
  }

  public bool StepAnimation(long nowTicks) {
    if (IsDisposed || !IsHandleCreated || !Visible || !animating) {
      animating = false;
      return false;
    }
    float t = PoeAnimator.EaseOutCubic(animStart, nowTicks, animDuration);
    Color next = PoeDraw.LerpColor(animFrom, animTo, t);
    if (next != animCurrent) {
      animCurrent = next;
      Invalidate();
    }
    if (t >= 1f) {
      animCurrent = animTo;
      animating = false;
      Invalidate();
      return false;
    }
    return true;
  }

  void EnsurePaths() {
    if (cachedFillPath != null && cachedW == Width && cachedH == Height && cachedRadius == Radius) return;
    DisposePaths();
    if (Width < 4 || Height < 4) return;
    cachedFillPath = PoeDraw.RoundRect(new RectangleF(1f, 1f, Width - 2f, Height - 2f), Radius);
    cachedBorderPath = PoeDraw.RoundRect(new RectangleF(1.5f, 1.5f, Width - 3f, Height - 3f), Math.Max(0.5f, Radius - 0.5f));
    cachedW = Width;
    cachedH = Height;
    cachedRadius = Radius;
  }

  void DisposePaths() {
    if (cachedFillPath != null) { try { cachedFillPath.Dispose(); } catch {} cachedFillPath = null; }
    if (cachedBorderPath != null) { try { cachedBorderPath.Dispose(); } catch {} cachedBorderPath = null; }
  }

  protected override void Dispose(bool disposing) {
    if (disposing) {
      animating = false;
      PoeAnimator.Unregister(this);
      DisposePaths();
    }
    base.Dispose(disposing);
  }

  protected override void OnBackColorChanged(EventArgs e) {
    if (!IsHandleCreated || !Visible) {
      animating = false;
      animCurrent = TargetFill();
    } else {
      Color prev = animating ? animCurrent : animTo;
      if (prev.IsEmpty) prev = BackColor;
      TransitionToTarget(prev);
    }
    base.OnBackColorChanged(e);
  }

  protected override void OnEnabledChanged(EventArgs e) {
    Color prev = CurrentFill();
    if (!Enabled) { hover = false; pressed = false; }
    TransitionToTarget(prev);
    base.OnEnabledChanged(e);
  }
  protected override void OnMouseEnter(EventArgs e) {
    if (Enabled && !hover) {
      Color prev = CurrentFill();
      hover = true;
      TransitionToTarget(prev);
    }
    base.OnMouseEnter(e);
  }
  protected override void OnMouseLeave(EventArgs e) {
    if (hover || pressed) {
      Color prev = CurrentFill();
      hover = false;
      pressed = false;
      TransitionToTarget(prev);
    }
    base.OnMouseLeave(e);
  }
  protected override void OnMouseDown(MouseEventArgs e) {
    if (Enabled && e.Button == MouseButtons.Left && !pressed) {
      Color prev = CurrentFill();
      pressed = true;
      TransitionToTarget(prev);
    }
    base.OnMouseDown(e);
  }
  protected override void OnMouseUp(MouseEventArgs e) {
    if (pressed) {
      Color prev = CurrentFill();
      pressed = false;
      TransitionToTarget(prev);
    }
    base.OnMouseUp(e);
  }

  protected override void OnPaintBackground(PaintEventArgs e) {
  }

  void PaintParentBackdrop(Graphics g) {
    PoeForm poeForm = Parent as PoeForm;
    if (poeForm != null && poeForm.HasGradient) {
      poeForm.PaintGradientSlice(g, this);
      return;
    }
    Color back = Parent != null ? Parent.BackColor : SystemColors.Control;
    using (SolidBrush clear = new SolidBrush(back)) {
      g.FillRectangle(clear, ClientRectangle);
    }
  }

  protected override void OnPaint(PaintEventArgs e) {
    Graphics g = e.Graphics;
    PaintParentBackdrop(g);
    if (Width < 4 || Height < 4) return;
    EnsurePaths();
    Color fill = CurrentFill();
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
    using (SolidBrush brush = new SolidBrush(fill)) {
      g.FillPath(brush, cachedFillPath);
    }
    if (BorderColor.A > 0) {
      Color border = pressed && Enabled
        ? Color.FromArgb(Math.Min(255, BorderColor.A + 40), BorderColor)
        : BorderColor;
      using (Pen pen = new Pen(border, 1f)) {
        g.DrawPath(pen, cachedBorderPath);
      }
    }
    g.PixelOffsetMode = PixelOffsetMode.Default;
    g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
    Rectangle textRect = ClientRectangle;
    textRect.Inflate(-8, 0);
    if (pressed && Enabled) textRect.Offset(0, 1);
    Color textColor = Enabled ? ForeColor : Color.FromArgb(140, ForeColor);
    using (SolidBrush textBrush = new SolidBrush(textColor)) {
      g.DrawString(Text, Font, textBrush, textRect, PoeDraw.CenterFormat);
    }
  }
}

class PoeCheck : Control, IPoeAnimatable {
  bool isChecked;
  bool hover;
  float checkProgress;
  float hoverProgress;
  float checkFrom;
  float hoverFrom;
  long animStart;
  bool animating;
  const double animDuration = 0.12;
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
      StartAnim();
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

  public void DisableFocus() {
    SetStyle(ControlStyles.Selectable, false);
    TabStop = false;
  }

  void StartAnim() {
    float targetCheck = isChecked ? 1f : 0f;
    float targetHover = hover ? 1f : 0f;
    if (!IsHandleCreated || !Visible) {
      checkProgress = targetCheck;
      hoverProgress = targetHover;
      animating = false;
      PoeAnimator.Unregister(this);
      Invalidate();
      return;
    }
    checkFrom = checkProgress;
    hoverFrom = hoverProgress;
    animStart = Stopwatch.GetTimestamp();
    animating = true;
    PoeAnimator.Register(this);
    Invalidate();
  }

  public bool StepAnimation(long nowTicks) {
    if (IsDisposed || !IsHandleCreated || !Visible || !animating) {
      animating = false;
      return false;
    }
    float t = PoeAnimator.EaseOutCubic(animStart, nowTicks, animDuration);
    float targetCheck = isChecked ? 1f : 0f;
    float targetHover = hover ? 1f : 0f;
    checkProgress = checkFrom + (targetCheck - checkFrom) * t;
    hoverProgress = hoverFrom + (targetHover - hoverFrom) * t;
    Invalidate();
    if (t >= 1f) {
      checkProgress = targetCheck;
      hoverProgress = targetHover;
      animating = false;
      return false;
    }
    return true;
  }

  protected override void Dispose(bool disposing) {
    if (disposing) {
      animating = false;
      PoeAnimator.Unregister(this);
    }
    base.Dispose(disposing);
  }

  protected override void OnMouseEnter(EventArgs e) { if (!hover) { hover = true; StartAnim(); } base.OnMouseEnter(e); }
  protected override void OnMouseLeave(EventArgs e) { if (hover) { hover = false; StartAnim(); } base.OnMouseLeave(e); }
  protected override void OnClick(EventArgs e) {
    Checked = !Checked;
    if (GetStyle(ControlStyles.Selectable) && Form.ActiveForm == FindForm()) Focus();
    base.OnClick(e);
  }
  protected override void OnKeyDown(KeyEventArgs e) {
    if (e.KeyCode == Keys.Space) { Checked = !Checked; e.Handled = true; }
    base.OnKeyDown(e);
  }
  protected override void OnPaintBackground(PaintEventArgs e) {
  }
  protected override void OnPaint(PaintEventArgs e) {
    Graphics g = e.Graphics;
    if (BackColor.A < 255) {
      PoeForm poeForm = FindForm() as PoeForm;
      if (poeForm != null && poeForm.HasGradient) {
        poeForm.PaintGradientSlice(g, this);
      } else if (Parent != null) {
        using (SolidBrush parentBrush = new SolidBrush(Parent.BackColor)) g.FillRectangle(parentBrush, ClientRectangle);
      }
      if (BackColor.A > 0) {
        using (SolidBrush clear = new SolidBrush(BackColor)) g.FillRectangle(clear, ClientRectangle);
      }
    } else {
      using (SolidBrush clear = new SolidBrush(BackColor)) g.FillRectangle(clear, ClientRectangle);
    }
    g.SmoothingMode = SmoothingMode.AntiAlias;
    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
    int box = BoxSize;
    int top = Math.Max(0, (Height - box) / 2);
    RectangleF rect = new RectangleF(0.5f, top + 0.5f, box - 1f, box - 1f);
    float cp = animating ? checkProgress : (isChecked ? 1f : 0f);
    float hp = animating ? hoverProgress : (hover ? 1f : 0f);
    Color offHoverFill = Color.FromArgb(245, 250, 247);
    Color offColor = PoeDraw.LerpColor(OffFill, offHoverFill, hp);
    Color boxFill = PoeDraw.LerpColor(offColor, OnFill, cp);
    using (GraphicsPath path = PoeDraw.RoundRect(rect, 4f)) {
      using (SolidBrush fill = new SolidBrush(boxFill)) g.FillPath(fill, path);
      if (cp < 0.99f) {
        int borderAlpha = (int)Math.Round(OffBorder.A * (1f - cp));
        if (borderAlpha > 0) {
          using (Pen pen = new Pen(Color.FromArgb(borderAlpha, OffBorder), 1.4f)) g.DrawPath(pen, path);
        }
      }
      if (cp > 0.05f) {
        int tickAlpha = (int)Math.Round(TickColor.A * cp);
        using (Pen tick = new Pen(Color.FromArgb(tickAlpha, TickColor), 1.8f)) {
          tick.StartCap = LineCap.Round;
          tick.EndCap = LineCap.Round;
          tick.LineJoin = LineJoin.Round;
          g.DrawLines(tick, new PointF[] {
            new PointF(rect.X + 3f, rect.Y + box / 2f),
            new PointF(rect.X + box / 2f - 1f, rect.Bottom - 3f),
            new PointF(rect.Right - 2f, rect.Y + 3f)
          });
        }
      }
    }
    if (!string.IsNullOrEmpty(Text)) {
      Rectangle textRect = new Rectangle(box + 8, 0, Math.Max(0, Width - box - 8), Height);
      g.PixelOffsetMode = PixelOffsetMode.Default;
      g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;
      using (SolidBrush textBrush = new SolidBrush(ForeColor)) {
        g.DrawString(Text, Font, textBrush, textRect, PoeDraw.NearFormat);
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
