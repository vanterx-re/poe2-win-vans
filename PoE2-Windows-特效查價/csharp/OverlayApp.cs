using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Windows.Forms;

sealed class OverlaySettings {
  public string league = "";
  public bool allowSlack = true;
}

static class OverlayApp {
  static OverlayForm current;

  public static void Run(string root) {
    Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
    Application.ThreadException += delegate(object sender, System.Threading.ThreadExceptionEventArgs e) {
      try {
        string detail = e.Exception.Message;
        if (!string.IsNullOrEmpty(e.Exception.StackTrace)) detail = detail + "\r\n" + e.Exception.StackTrace;
        File.WriteAllText(Path.Combine(root, "overlay-error.log"), detail + "\r\n", new UTF8Encoding(true));
      } catch {}
    };
    current = new OverlayForm(root);
    current.ShowInTaskbar = false;
    current.Visible = false;
    IntPtr unused = current.Handle;
    Application.Run();
    current = null;
  }
}

sealed class OverlayForm : PoeForm {
  readonly string root;
  readonly string node;
  readonly string service;
  readonly string settingsPath;
  readonly UiFonts fonts;
  readonly Color gold = Color.FromArgb(232, 199, 130);
  readonly Color ink = Color.FromArgb(236, 236, 236);
  readonly Color muted = Color.FromArgb(168, 168, 172);
  readonly Color panelBg = Color.FromArgb(23, 23, 26);
  readonly Color chip = Color.FromArgb(46, 46, 50);
  const int contentWidth = 356;

  OverlaySettings settings;
  Process proc;
  NodePipe pipe;
  readonly Dictionary<int, object> pending = new Dictionary<int, object>();
  int nextId = 1;
  object view;
  IList conditions = new object[0];
  int clipSeq;
  DateTime? holdStart;
  bool holdFired;
  string lastCopy = "";
  bool copySeen;
  bool cWasDown;
  bool wantAdvanced;
  bool tickBusy;
  bool serviceReady;
  bool searchBusy;
  bool uiReady;
  IList suggestions = new object[0];
  int? waitingReplyId;
  DateTime? copyAt;
  bool drag;
  Point dragAt;
  IntPtr lastGameHwnd = IntPtr.Zero;

  Panel searchHost;
  TextBox search;
  PoeRoundButton close;
  Panel suggest;
  Panel details;
  PoeRoundButton trade;
  PoeRoundButton advanced;
  PoeDarkScroll panel;
  PoeCheck slack;
  PoeRoundButton research;
  NotifyIcon notify;
  Timer timer;
  PoeWheelFilter wheelFilter;
  Font[] keepFonts;

  protected override bool ShowWithoutActivation { get { return true; } }

  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008;
      return cp;
    }
  }

  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x0021) {
      m.Result = new IntPtr(3);
      return;
    }
    base.WndProc(ref m);
  }

  public OverlayForm(string root) {
    this.root = root;
    node = Path.Combine(root, "runtime", "node.exe");
    service = Path.Combine(root, "price-check", "service.mjs");
    settingsPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PoE2WinEffects", "price-check.json");
    Directory.CreateDirectory(Path.GetDirectoryName(settingsPath));
    fonts = new UiFonts(root);
    settings = LoadSettings();
    clipSeq = Native.GetClipboardSequenceNumber();
    BuildUi();
    StartLookupService();
    LoadLeagues();
    uiReady = true;
    timer = new Timer();
    timer.Interval = 40;
    timer.Tick += OnTick;
    timer.Start();
  }

  OverlaySettings LoadSettings() {
    OverlaySettings loaded = new OverlaySettings();
    if (!File.Exists(settingsPath)) return loaded;
    try {
      object parsed = JsonUtil.Parse(File.ReadAllText(settingsPath, Encoding.UTF8));
      loaded.league = JsonUtil.Str(JsonUtil.Get(parsed, "league"));
      if (JsonUtil.Get(parsed, "allowSlack") != null) loaded.allowSlack = JsonUtil.Bool(JsonUtil.Get(parsed, "allowSlack"));
    } catch {}
    return loaded;
  }

  void SaveSettings() {
    StringBuilder builder = new StringBuilder();
    builder.Append("{\r\n");
    builder.Append("    \"league\":  ").Append(JsonUtil.Quote(settings.league ?? "")).Append(",\r\n");
    builder.Append("    \"allowSlack\":  ").Append(settings.allowSlack ? "true" : "false").Append("\r\n");
    builder.Append("}\r\n");
    File.WriteAllText(settingsPath, builder.ToString(), new UTF8Encoding(true));
  }

  void BuildUi() {
    Text = "PoE2 查價";
    AutoScaleMode = AutoScaleMode.None;
    FormBorderStyle = FormBorderStyle.None;
    TopMost = true;
    ShowInTaskbar = false;
    StartPosition = FormStartPosition.Manual;
    Width = 392;
    Height = 168;
    BackColor = panelBg;
    ForeColor = ink;
    Font = fonts.Ui(9);
    Padding = new Padding(0);
    Resize += delegate { SetRoundRegion(); Invalidate(); };
    Paint += delegate(object sender, PaintEventArgs e) {
      try {
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);
        using (GraphicsPath path = PoeDraw.RoundRect(rect, 12))
        using (Pen pen = new Pen(Color.FromArgb(90, gold))) {
          e.Graphics.DrawPath(pen, path);
        }
      } catch {}
    };
    SetRoundRegion();

    searchHost = new Panel();
    searchHost.Left = 14; searchHost.Top = 14; searchHost.Width = 364; searchHost.Height = 34;
    searchHost.BackColor = Color.FromArgb(40, 40, 44);
    Controls.Add(searchHost);

    search = new TextBox();
    search.BorderStyle = BorderStyle.None;
    search.Left = 10; search.Top = 8; search.Width = 312;
    search.BackColor = searchHost.BackColor;
    search.ForeColor = ink;
    search.Font = fonts.Ui(10);
    searchHost.Controls.Add(search);
    search.HandleCreated += delegate {
      Native.SendMessage(search.Handle, 0x1501, new IntPtr(1), "輸入物品名稱");
    };
    search.MouseDown += delegate { ActivateForInput(search); };

    close = new PoeRoundButton();
    close.Text = "×"; close.Left = 328; close.Top = 4; close.Width = 28; close.Height = 26;
    close.Radius = 8;
    close.BackColor = searchHost.BackColor;
    close.HoverColor = Color.FromArgb(62, 62, 68);
    close.ForeColor = muted;
    close.Font = fonts.Button(11);
    close.DisableFocus();
    searchHost.Controls.Add(close);

    suggest = new Panel();
    suggest.Left = 14; suggest.Top = 54; suggest.Width = 364; suggest.Height = 0;
    suggest.Visible = false;
    suggest.BackColor = panelBg;
    Controls.Add(suggest);

    details = new Panel();
    details.Left = 14; details.Top = 58; details.Width = 364; details.Height = 72;
    details.BackColor = panelBg;
    Controls.Add(details);

    trade = new PoeRoundButton();
    trade.Text = "在瀏覽器開啟官方市集";
    trade.Width = 168; trade.Height = 28;
    trade.Radius = 8;
    trade.BackColor = chip;
    trade.HoverColor = Color.FromArgb(64, 64, 70);
    trade.ForeColor = ink;
    trade.Font = fonts.Button(9);
    trade.Visible = false;
    trade.DisableFocus();
    Controls.Add(trade);

    advanced = new PoeRoundButton();
    advanced.Text = "進階";
    advanced.Width = 88; advanced.Height = 28;
    advanced.Radius = 8;
    advanced.BackColor = chip;
    advanced.HoverColor = Color.FromArgb(64, 64, 70);
    advanced.ForeColor = ink;
    advanced.Font = fonts.Button(9);
    advanced.Visible = false;
    advanced.DisableFocus();
    Controls.Add(advanced);

    panel = new PoeDarkScroll();
    panel.Left = 14; panel.Width = 364; panel.Height = 180;
    panel.Visible = false;
    panel.BackColor = panelBg;
    panel.Content.BackColor = panelBg;
    Controls.Add(panel);
    wheelFilter = new PoeWheelFilter();
    wheelFilter.Target = panel;
    Application.AddMessageFilter(wheelFilter);

    slack = new PoeCheck();
    slack.Text = "允許少符合";
    slack.ForeColor = muted;
    slack.BackColor = panelBg;
    slack.Font = fonts.Ui(9);
    slack.Width = 340;
    slack.Height = 24;
    slack.OnFill = gold;
    slack.TickColor = Color.FromArgb(28, 24, 16);
    slack.OffFill = panelBg;
    slack.OffBorder = Color.FromArgb(168, 168, 172);
    slack.Checked = settings.allowSlack;
    slack.Visible = false;
    slack.DisableFocus();
    Controls.Add(slack);

    research = new PoeRoundButton();
    research.Text = "用所選條件搜尋";
    research.Width = 148; research.Height = 30;
    research.Radius = 8;
    research.BackColor = gold;
    research.HoverColor = Color.FromArgb(245, 214, 148);
    research.ForeColor = Color.FromArgb(28, 24, 16);
    research.Font = fonts.Button(9);
    research.Visible = false;
    research.DisableFocus();
    Controls.Add(research);

    keepFonts = new Font[] { Font, search.Font, close.Font, trade.Font, advanced.Font, slack.Font, research.Font };

    MouseDown += delegate(object sender, MouseEventArgs e) {
      if (e.Button == MouseButtons.Left) { drag = true; dragAt = e.Location; }
    };
    MouseMove += delegate(object sender, MouseEventArgs e) {
      if (drag) {
        Left += e.X - dragAt.X;
        Top += e.Y - dragAt.Y;
      }
    };
    MouseUp += delegate { drag = false; };

    close.Click += delegate { HideForm(); };
    advanced.Click += delegate {
      if (panel.Visible) {
        panel.Visible = false;
        slack.Visible = false;
        research.Visible = false;
        advanced.Text = "進階";
        FitOverlay();
      } else ShowAdvanced();
    };
    trade.Click += delegate {
      string page = JsonUtil.Str(JsonUtil.Get(view, "page"));
      if (page.Length > 0) Process.Start(page);
    };
    slack.CheckedChanged += delegate {
      settings.allowSlack = slack.Checked;
      SaveSettings();
      Dictionary<string, object> body = NewOp("slack");
      body["allow"] = slack.Checked;
      int id = SendRequest(body);
      pending[id] = true;
    };
    research.Click += delegate {
      RestoreGameFocus();
      ShowNotice("查價中…");
      Dictionary<string, object> body = NewOp("research");
      body["conditions"] = conditions;
      body["slack"] = JsonUtil.Int(JsonUtil.Get(view, "slack"), 0);
      int id = SendRequest(body);
      pending[id] = true;
      object reply = WaitReply(id, 25);
      if (reply == null) {
        ShowNotice("查價服務沒有回應，已重新啟動。請再按一次 Control + C。");
        StartLookupService();
        if (serviceReady) SendLeagueSettings();
      } else if (JsonUtil.Str(JsonUtil.Get(reply, "error")).Length > 0) ShowNotice(JsonUtil.Str(JsonUtil.Get(reply, "error")));
      else if (JsonUtil.Get(reply, "view") != null) RenderView(JsonUtil.Get(reply, "view"));
    };
    search.TextChanged += delegate { SearchNow(); };
    search.KeyDown += delegate(object sender, KeyEventArgs e) {
      if (e.KeyCode == Keys.Enter) {
        e.SuppressKeyPress = true;
        if (suggestions.Count > 0) SelectSuggestion(suggestions[0]);
        else SearchNow();
      }
    };

    notify = new NotifyIcon();
    notify.Text = "PoE2 查價";
    notify.Visible = true;
    notify.Icon = SystemIcons.Information;
    ContextMenuStrip menu = new ContextMenuStrip();
    menu.Items.Add("遊戲中指著物品按 Control + C");
    menu.Items.Add("搜尋物品價格…", null, delegate {
      PlaceForm();
      if (view == null) ShowNotice("輸入物品名稱，或在遊戲中指著物品按 Control + C。");
      ShowOverlayNoActivate();
      ActivateForInput(search);
    });
    ToolStripMenuItem leagueItem = new ToolStripMenuItem("聯盟");
    menu.Items.Add(leagueItem);
    menu.Items.Add("關閉查價", null, delegate { Close(); });
    notify.ContextMenuStrip = menu;
    Tag = leagueItem;

    FormClosed += delegate {
      if (timer != null) {
        timer.Stop();
        try { timer.Dispose(); } catch {}
        timer = null;
      }
      if (notify != null) {
        notify.Visible = false;
        try { notify.Dispose(); } catch {}
        notify = null;
      }
      try { Application.RemoveMessageFilter(wheelFilter); } catch {}
      StopLookupService();
      if (fonts != null) fonts.Dispose();
      try { Application.Exit(); } catch {}
    };
  }

  void SetRoundRegion() {
    Rectangle rect = new Rectangle(0, 0, Math.Max(1, Width), Math.Max(1, Height));
    Region oldRegion = Region;
    using (GraphicsPath path = PoeDraw.RoundRect(rect, 12)) {
      Region = new Region(path);
    }
    if (oldRegion != null) {
      try { oldRegion.Dispose(); } catch {}
    }
  }

  void ShowOverlayNoActivate() {
    if (!Visible) {
      Visible = true;
    }
    if (IsHandleCreated) {
      Native.SetWindowPos(
        Handle,
        Native.HWND_TOPMOST,
        Left, Top, Width, Height,
        Native.SWP_NOACTIVATE | Native.SWP_SHOWWINDOW
      );
    }
  }

  void ActivateForInput(TextBox box) {
    if (box == null || box.IsDisposed || !IsHandleCreated) return;
    Native.SetForegroundWindow(Handle);
    box.Focus();
  }

  void RestoreGameFocus() {
    if (lastGameHwnd == IntPtr.Zero || !IsHandleCreated) return;
    if (!Native.IsWindow(lastGameHwnd)) {
      lastGameHwnd = IntPtr.Zero;
      return;
    }
    if (Native.GetForegroundWindow() == Handle) {
      Native.SetForegroundWindow(lastGameHwnd);
    }
  }

  void StopLookupService() {
    Process oldProc = proc;
    NodePipe oldPipe = pipe;
    proc = null;
    pipe = null;
    if (oldProc != null) {
      try { oldProc.StandardInput.Close(); } catch {}
      try { if (!oldProc.HasExited) oldProc.Kill(); } catch {}
      try { oldProc.WaitForExit(4000); } catch {}
      if (oldPipe != null) { try { oldPipe.Stop(); } catch {} }
      try { oldProc.StandardOutput.Close(); } catch {}
      try { oldProc.StandardError.Close(); } catch {}
      try { oldProc.Dispose(); } catch {}
    } else if (oldPipe != null) {
      try { oldPipe.Stop(); } catch {}
    }
    pending.Clear();
  }

  void StartLookupService() {
    StopLookupService();
    ProcessStartInfo psi = new ProcessStartInfo();
    psi.FileName = node;
    psi.Arguments = "\"" + service + "\"";
    psi.WorkingDirectory = root;
    psi.UseShellExecute = false;
    psi.RedirectStandardInput = true;
    psi.RedirectStandardOutput = true;
    psi.RedirectStandardError = true;
    psi.CreateNoWindow = true;
    psi.StandardOutputEncoding = new UTF8Encoding(false);
    psi.StandardErrorEncoding = new UTF8Encoding(false);
    proc = Process.Start(psi);
    pipe = new NodePipe();
    pipe.Start(proc.StandardOutput, proc.StandardError);
    pending.Clear();
  }

  void SendLeagueSettings() {
    if (string.IsNullOrEmpty(settings.league)) return;
    Dictionary<string, object> leagueBody = NewOp("league");
    leagueBody["league"] = settings.league;
    pending[SendRequest(leagueBody)] = true;
    Dictionary<string, object> slackBody = NewOp("slack");
    slackBody["allow"] = settings.allowSlack;
    pending[SendRequest(slackBody)] = true;
  }

  void EnsureLookupService() {
    if (proc != null) {
      try { if (!proc.HasExited) return; } catch {}
    }
    StartLookupService();
    if (serviceReady) SendLeagueSettings();
  }

  static Dictionary<string, object> NewOp(string op) {
    Dictionary<string, object> body = new Dictionary<string, object>();
    body["op"] = op;
    return body;
  }

  int SendRequest(Dictionary<string, object> body) {
    EnsureLookupService();
    int id = nextId++;
    body["id"] = id;
    string json = JsonUtil.Serialize(body);
    try {
      NodePipe.WriteLine(proc.StandardInput.BaseStream, json);
    } catch {
      StartLookupService();
      if (serviceReady) SendLeagueSettings();
      NodePipe.WriteLine(proc.StandardInput.BaseStream, json);
    }
    return id;
  }

  void ReadReplies() {
    if (pipe == null) return;
    string line;
    while (pipe.Lines.TryDequeue(out line)) {
      object reply;
      try { reply = JsonUtil.Parse(line); } catch { continue; }
      int id = JsonUtil.Int(JsonUtil.Get(reply, "id"), 0);
      if (id != 0 && pending.ContainsKey(id)) pending[id] = reply;
    }
  }

  bool UpdateHoldState(bool allowShow) {
    bool control = Native.KeyDown(0x11);
    bool cDown = Native.KeyDown(0x43);
    bool chord = control && cDown;
    if (chord) {
      if (!holdStart.HasValue) {
        holdStart = DateTime.UtcNow;
        holdFired = false;
      } else if (!holdFired && (DateTime.UtcNow - holdStart.Value).TotalSeconds >= 1) {
        holdFired = true;
        wantAdvanced = true;
        if (allowShow && Visible && conditions.Count > 0) ShowAdvanced();
      }
    } else {
      holdStart = null;
      holdFired = false;
    }
    return control;
  }

  object WaitReply(int id, int seconds) {
    waitingReplyId = id;
    try {
      DateTime until = DateTime.UtcNow.AddSeconds(seconds);
      while (DateTime.UtcNow < until) {
        ReadReplies();
        object found;
        if (pending.TryGetValue(id, out found) && !(found is bool)) {
          pending.Remove(id);
          return found;
        }
        UpdateHoldState(false);
        Application.DoEvents();
        System.Threading.Thread.Sleep(30);
      }
      if (pending.ContainsKey(id)) pending.Remove(id);
      return null;
    } finally {
      waitingReplyId = null;
    }
  }

  void ClearFinishedPending() {
    List<int> keys = new List<int>(pending.Keys);
    for (int i = 0; i < keys.Count; i++) {
      int key = keys[i];
      if (waitingReplyId.HasValue && waitingReplyId.Value == key) continue;
      object value = pending[key];
      if (!(value is bool)) pending.Remove(key);
    }
  }

  bool GameFocused() {
    IntPtr hwnd = Native.GetForegroundWindow();
    if (hwnd == IntPtr.Zero || (IsHandleCreated && hwnd == Handle)) return false;
    uint processId;
    Native.GetWindowThreadProcessId(hwnd, out processId);
    try {
      using (Process process = Process.GetProcessById((int)processId)) {
        string name = process.ProcessName ?? "";
        if (name.StartsWith("PathOfExile", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(name, "Client", StringComparison.OrdinalIgnoreCase)) {
          lastGameHwnd = hwnd;
          return true;
        }
      }
    } catch { return false; }
    return false;
  }

  void PlaceForm() {
    Point mouse = Cursor.Position;
    Rectangle screen = Screen.FromPoint(mouse).WorkingArea;
    int x = Math.Min(mouse.X + 18, screen.Right - Width - 8);
    int y = Math.Min(mouse.Y + 18, screen.Bottom - Height - 8);
    Left = Math.Max(screen.Left + 8, x);
    Top = Math.Max(screen.Top + 8, y);
  }

  void ClampToScreen() {
    Rectangle screen = Screen.FromRectangle(Bounds).WorkingArea;
    int x = Math.Min(Left, screen.Right - Width - 8);
    int y = Math.Min(Top, screen.Bottom - Height - 8);
    Left = Math.Max(screen.Left + 8, x);
    Top = Math.Max(screen.Top + 8, y);
  }

  Label AddWrapLabel(Control parent, string text, Font font, Color color, int top, int width) {
    Label label = new Label();
    label.AutoSize = true;
    label.MaximumSize = new Size(width, 0);
    label.Font = font;
    label.ForeColor = color;
    label.BackColor = Color.Transparent;
    label.Text = text;
    label.Left = 0;
    label.Top = top;
    parent.Controls.Add(label);
    return label;
  }

  void FitOverlay() {
    int top = 58;
    if (suggest.Visible) {
      suggest.Top = 54;
      top = suggest.Bottom + 8;
    }
    details.Top = top;
    int y = details.Visible ? details.Bottom + 8 : top;
    bool hasActions = trade.Visible || advanced.Visible;
    if (hasActions) {
      trade.Top = y;
      advanced.Top = y;
      trade.Left = 14;
      advanced.Left = ClientSize.Width - advanced.Width - 14;
      y += 36;
    }
    if (panel.Visible) {
      if (panel.Height > 168) panel.Height = 168;
      panel.Top = y;
      y = panel.Bottom + 8;
      if (slack.Visible) { slack.Top = y; slack.Left = 16; y += 26; }
      research.Top = y;
      research.Left = 14;
      y += 40;
    }
    Height = Math.Max(120, y + 8);
    if (Visible) ClampToScreen();
    Invalidate();
  }

  void ClearDetails() {
    UiDispose.ClearOwned(details, keepFonts);
    details.Height = 8;
  }

  void ShowNotice(string text) {
    suggest.Visible = false;
    UiDispose.ClearOwned(suggest, keepFonts);
    details.Visible = true;
    ClearDetails();
    Label label = AddWrapLabel(details, text, fonts.Ui(9), muted, 0, contentWidth);
    details.Height = Math.Max(28, label.Bottom + 4);
    advanced.Visible = false;
    trade.Visible = false;
    panel.Visible = false;
    slack.Visible = false;
    research.Visible = false;
    FitOverlay();
  }

  void RenderView(object nextView) {
    view = nextView;
    if (view == null) return;
    suggest.Visible = false;
    details.Visible = true;
    ClearDetails();
    int y = 0;
    string titleText = JsonUtil.Str(JsonUtil.Get(view, "title"));
    if (titleText.Length > 0) {
      Font titleFont = UiFonts.HasCjk(titleText) ? fonts.Title(14) : fonts.Latin(14, true);
      Label label = AddWrapLabel(details, titleText, titleFont, gold, y, contentWidth);
      y = label.Bottom + 2;
    }
    string subtitle = JsonUtil.Str(JsonUtil.Get(view, "subtitle"));
    if (subtitle.Length > 0) {
      Label label = AddWrapLabel(details, subtitle, fonts.Text(subtitle, 8, false), muted, y, contentWidth);
      y = label.Bottom + 8;
    }
    string priceText = JsonUtil.Str(JsonUtil.Get(view, "price"));
    if (priceText.Length > 0) {
      Label price = new Label();
      price.AutoSize = true;
      price.Font = fonts.Button(18);
      price.ForeColor = ink;
      price.BackColor = Color.Transparent;
      price.Text = priceText;
      price.Left = 0; price.Top = y;
      details.Controls.Add(price);
      if (JsonUtil.Get(view, "change") != null) {
        double change = JsonUtil.Number(JsonUtil.Get(view, "change")).GetValueOrDefault();
        Label badge = new Label();
        badge.AutoSize = true;
        badge.Font = fonts.Button(8);
        badge.ForeColor = change >= 0 ? Color.FromArgb(126, 196, 140) : Color.FromArgb(220, 120, 110);
        badge.BackColor = Color.Transparent;
        string sign = change >= 0 ? "+" : "";
        badge.Text = "7 天 " + sign + Math.Round(change) + "%";
        badge.Left = price.Right + 8;
        badge.Top = price.Top + 10;
        details.Controls.Add(badge);
      }
      y = price.Bottom + 2;
    }
    string equivalent = JsonUtil.Str(JsonUtil.Get(view, "equivalent"));
    if (equivalent.Length > 0) {
      Label label = AddWrapLabel(details, equivalent, fonts.Ui(9), muted, y, contentWidth);
      y = label.Bottom + 2;
    }
    string priceNote = JsonUtil.Str(JsonUtil.Get(view, "priceNote"));
    if (priceNote.Length > 0) {
      Label label = AddWrapLabel(details, priceNote, fonts.Ui(8), muted, y, contentWidth);
      y = label.Bottom + 8;
    }
    string listTitle = JsonUtil.Str(JsonUtil.Get(view, "listTitle"));
    if (listTitle.Length > 0) {
      Label label = AddWrapLabel(details, listTitle, fonts.Button(9), muted, y, contentWidth);
      y = label.Bottom + 2;
    }
    string listNote = JsonUtil.Str(JsonUtil.Get(view, "listNote"));
    if (listNote.Length > 0) {
      Label label = AddWrapLabel(details, listNote, fonts.Ui(8), muted, y, contentWidth);
      y = label.Bottom + 4;
    }
    IList rows = JsonUtil.AsList(JsonUtil.Get(view, "rows"));
    for (int i = 0; i < rows.Count; i++) {
      object row = rows[i];
      if (row == null) continue;
      string line = JsonUtil.Str(JsonUtil.Get(row, "left"));
      string converted = JsonUtil.Str(JsonUtil.Get(row, "converted"));
      if (converted.Length > 0) line += "   " + converted;
      Label left = AddWrapLabel(details, line, fonts.Text(line, 9, false), ink, y, 250);
      string rightText = JsonUtil.Str(JsonUtil.Get(row, "right"));
      if (rightText.Length > 0) {
        Label right = new Label();
        right.AutoSize = true;
        right.Font = fonts.Text(rightText, 8, false);
        right.ForeColor = muted;
        right.BackColor = Color.Transparent;
        right.Text = rightText;
        right.Top = y + 2;
        details.Controls.Add(right);
        right.Left = Math.Max(left.Right + 8, contentWidth - right.Width);
      }
      y = Math.Max(left.Bottom, y + 18) + 3;
    }
    string status = JsonUtil.Str(JsonUtil.Get(view, "status"));
    if (status.Length > 0) {
      Label label = AddWrapLabel(details, status, fonts.Ui(9), muted, y, contentWidth);
      y = label.Bottom + 2;
    }
    details.Height = Math.Max(24, y + 2);
    conditions = JsonUtil.AsList(JsonUtil.Get(view, "conditions"));
    advanced.Visible = conditions.Count > 0;
    advanced.Text = panel.Visible ? "收合進階" : "進階";
    trade.Visible = JsonUtil.Str(JsonUtil.Get(view, "page")).Length > 0;
    bool openAdvanced = (wantAdvanced || panel.Visible) && conditions.Count > 0;
    wantAdvanced = false;
    if (openAdvanced) ShowAdvanced();
    else FitOverlay();
  }

  int SelectedCount() {
    int count = 0;
    for (int i = 0; i < conditions.Count; i++) {
      if (JsonUtil.Bool(JsonUtil.Get(conditions[i], "selected"))) count++;
    }
    return count;
  }

  void UpdateResearchCount() {
    research.Text = "用所選 " + SelectedCount() + " 項條件搜尋";
    research.Refresh();
  }

  void SetConditionSelected(object id, bool on) {
    for (int i = 0; i < conditions.Count; i++) {
      Dictionary<string, object> item = JsonUtil.AsDict(conditions[i]);
      if (item == null) continue;
      if (JsonUtil.Str(JsonUtil.Get(item, "id")) == JsonUtil.Str(id)) item["selected"] = on;
    }
    UpdateResearchCount();
  }

  void SetConditionInput(object id, string text) {
    for (int i = 0; i < conditions.Count; i++) {
      Dictionary<string, object> item = JsonUtil.AsDict(conditions[i]);
      if (item == null) continue;
      if (JsonUtil.Str(JsonUtil.Get(item, "id")) != JsonUtil.Str(id)) continue;
      item["input"] = text;
      item["selected"] = true;
      if (text == null || text.Trim().Length == 0) item["bound"] = null;
      else {
        double parsed;
        if (double.TryParse(text, out parsed)) {
          object stat = JsonUtil.Get(item, "stat");
          bool negated = JsonUtil.Bool(JsonUtil.Get(stat, "negated"));
          item["bound"] = negated ? -parsed : parsed;
        }
      }
    }
    UpdateResearchCount();
  }

  int FillAdvancedRows(int width) {
    UiDispose.ClearOwned(panel.Content, keepFonts);
    int y = 0;
    Label hint = AddWrapLabel(panel.Content, "勾選搜尋條件，點數值可修改", fonts.Ui(8), muted, 0, width);
    y = hint.Bottom + 6;
    for (int i = 0; i < conditions.Count; i++) {
      object condition = conditions[i];
      object stat = JsonUtil.Get(condition, "stat");
      object misc = JsonUtil.Get(condition, "misc");
      bool editable = JsonUtil.Get(condition, "property") != null
        || JsonUtil.Get(condition, "map") != null
        || (misc != null && JsonUtil.Get(misc, "value") == null)
        || (stat != null && JsonUtil.Get(stat, "value") != null);
      int editWidth = 52;
      int editLeft = width - editWidth;
      int markLeft = editLeft - 18;
      int textWidth = editable ? Math.Max(80, markLeft - 26) : Math.Max(80, width - 24);
      PoeCheck box = new PoeCheck();
      box.Checked = JsonUtil.Bool(JsonUtil.Get(condition, "selected"));
      box.Tag = JsonUtil.Get(condition, "id");
      box.Left = 0; box.Top = y + 1; box.Width = 18; box.Height = 18;
      box.BoxSize = 15;
      box.ForeColor = ink;
      box.BackColor = panelBg;
      box.OnFill = gold;
      box.TickColor = Color.FromArgb(28, 24, 16);
      box.OffFill = panelBg;
      box.OffBorder = Color.FromArgb(168, 168, 172);
      box.DisableFocus();
      object conditionId = JsonUtil.Get(condition, "id");
      PoeCheck boxRef = box;
      box.CheckedChanged += delegate { SetConditionSelected(conditionId, boxRef.Checked); };
      panel.Content.Controls.Add(box);
      string labelText = JsonUtil.Str(JsonUtil.Get(condition, "label"));
      Color nameColor = JsonUtil.Bool(JsonUtil.Get(condition, "selected")) ? ink : muted;
      Label name = AddWrapLabel(panel.Content, labelText, fonts.Text(labelText, 8, false), nameColor, y, textWidth);
      name.Left = 22;
      name.Cursor = Cursors.Hand;
      Label nameRef = name;
      name.Click += delegate { boxRef.Checked = !boxRef.Checked; };
      box.CheckedChanged += delegate {
        if (nameRef != null) nameRef.ForeColor = boxRef.Checked ? ink : muted;
      };
      int rowBottom = Math.Max(box.Bottom, name.Bottom);
      if (editable) {
        Label mark = new Label();
        mark.AutoSize = true;
        mark.Text = JsonUtil.Bool(JsonUtil.Get(condition, "exact"))
          ? "="
          : (JsonUtil.Bool(JsonUtil.Get(condition, "shownAsMaximum")) ? "≤" : "≥");
        mark.ForeColor = muted;
        mark.BackColor = panelBg;
        mark.Font = fonts.Ui(8);
        mark.Left = markLeft; mark.Top = y + 2;
        panel.Content.Controls.Add(mark);
        TextBox edit = new TextBox();
        edit.Left = editLeft; edit.Top = y; edit.Width = editWidth;
        edit.BackColor = Color.FromArgb(40, 40, 44);
        edit.ForeColor = ink;
        edit.Font = fonts.Latin(8, false);
        edit.BorderStyle = BorderStyle.FixedSingle;
        string shown = "";
        if (JsonUtil.Str(JsonUtil.Get(condition, "input")).Length > 0) shown = JsonUtil.Str(JsonUtil.Get(condition, "input"));
        else if (JsonUtil.Get(condition, "bound") != null) {
          double value = JsonUtil.Number(JsonUtil.Get(condition, "bound")).GetValueOrDefault();
          if (stat != null && JsonUtil.Bool(JsonUtil.Get(stat, "negated"))) value = -value;
          shown = value.ToString();
        }
        edit.Text = shown;
        edit.Tag = conditionId;
        TextBox editRef = edit;
        edit.MouseDown += delegate { ActivateForInput(editRef); };
        edit.TextChanged += delegate { SetConditionInput(conditionId, editRef.Text); };
        edit.Leave += delegate { SetConditionInput(conditionId, editRef.Text); };
        panel.Content.Controls.Add(edit);
        rowBottom = Math.Max(rowBottom, edit.Bottom);
      }
      y = rowBottom + 6;
    }
    return y;
  }

  void ShowAdvanced() {
    panel.Visible = true;
    int maxHeight = 168;
    int fullWidth = panel.Width;
    int y = FillAdvancedRows(fullWidth);
    panel.Height = Math.Min(maxHeight, Math.Max(80, y + 4));
    if ((y + 4) > panel.Height) {
      y = FillAdvancedRows(fullWidth - panel.BarWidth);
      panel.Height = Math.Min(maxHeight, Math.Max(80, y + 4));
    }
    panel.MaximumSize = new Size(panel.Width, maxHeight);
    panel.LayoutContent(Math.Max(1, y + 4));
    int slackValue = JsonUtil.Int(JsonUtil.Get(view, "slack"), 0);
    slack.Visible = slackValue > 0;
    if (slackValue > 0) slack.Text = "允許少符合 " + slackValue + " 項詞綴";
    research.Visible = true;
    UpdateResearchCount();
    advanced.Text = "收合進階";
    FitOverlay();
  }

  void HideForm() {
    RestoreGameFocus();
    Hide();
    panel.Visible = false;
    slack.Visible = false;
    research.Visible = false;
    suggest.Visible = false;
    wantAdvanced = false;
    advanced.Text = "進階";
  }

  void SelectSuggestion(object chosen) {
    if (chosen == null) return;
    RestoreGameFocus();
    searchBusy = true;
    search.Text = "";
    searchBusy = false;
    ShowNotice("查價中…");
    ShowOverlayNoActivate();
    Dictionary<string, object> body = NewOp("select");
    body["name"] = chosen;
    int pick = SendRequest(body);
    pending[pick] = true;
    object reply = WaitReply(pick, 25);
    suggest.Visible = false;
    if (reply != null && JsonUtil.Get(reply, "view") != null) { RenderView(JsonUtil.Get(reply, "view")); ShowOverlayNoActivate(); }
    else if (reply != null && JsonUtil.Str(JsonUtil.Get(reply, "error")).Length > 0) ShowNotice(JsonUtil.Str(JsonUtil.Get(reply, "error")));
    else {
      ShowNotice("查價服務沒有回應，已重新啟動。請再搜尋一次。");
      StartLookupService();
      if (serviceReady) SendLeagueSettings();
    }
  }

  void ShowSuggestions(IList names) {
    UiDispose.ClearOwned(suggest, keepFonts);
    List<object> kept = new List<object>();
    if (names != null) {
      for (int i = 0; i < names.Count; i++) {
        if (names[i] != null) kept.Add(names[i]);
      }
    }
    suggestions = kept;
    int y = 0;
    if (suggestions.Count == 0) {
      Label empty = AddWrapLabel(suggest, "找不到符合的物品", fonts.Ui(9), muted, 0, contentWidth);
      y = empty.Bottom;
    } else {
      for (int i = 0; i < names.Count; i++) {
        object name = names[i];
        if (name == null) continue;
        string zh = JsonUtil.Str(JsonUtil.Get(name, "zh"));
        string en = JsonUtil.Str(JsonUtil.Get(name, "en"));
        Label zhLabel = new Label();
        zhLabel.AutoSize = false;
        zhLabel.Left = 0; zhLabel.Top = y; zhLabel.Width = 180; zhLabel.Height = 22;
        zhLabel.Text = zh.Length > 0 ? zh : en;
        zhLabel.ForeColor = JsonUtil.Bool(JsonUtil.Get(name, "unique")) ? Color.FromArgb(232, 168, 92) : ink;
        zhLabel.BackColor = panelBg;
        zhLabel.Font = fonts.Ui(9);
        zhLabel.Cursor = Cursors.Hand;
        object picked = name;
        Label enLabel = new Label();
        enLabel.AutoSize = false;
        enLabel.Left = 184; enLabel.Top = y; enLabel.Width = 180; enLabel.Height = 22;
        enLabel.Text = en;
        enLabel.TextAlign = ContentAlignment.MiddleRight;
        enLabel.ForeColor = muted;
        enLabel.BackColor = panelBg;
        enLabel.Font = fonts.Text(en, 8, false);
        enLabel.Cursor = Cursors.Hand;
        EventHandler choose = delegate { SelectSuggestion(picked); };
        zhLabel.Click += choose;
        enLabel.Click += choose;
        suggest.Controls.Add(zhLabel);
        suggest.Controls.Add(enLabel);
        y += 24;
      }
    }
    suggest.Height = Math.Max(24, y);
    suggest.Visible = true;
    FitOverlay();
  }

  void SearchNow() {
    if (!uiReady || searchBusy) return;
    searchBusy = true;
    try {
      string query = search.Text.Trim();
      if (query.Length == 0) {
        suggest.Visible = false;
        UiDispose.ClearOwned(suggest, keepFonts);
        if (view != null) { details.Visible = true; RenderView(view); }
        else { ShowNotice("輸入物品名稱，或在遊戲中指著物品按 Control + C。"); ShowOverlayNoActivate(); }
        return;
      }
      details.Visible = false;
      advanced.Visible = false;
      trade.Visible = false;
      panel.Visible = false;
      slack.Visible = false;
      research.Visible = false;
      Dictionary<string, object> body = NewOp("search");
      body["query"] = query;
      int id = SendRequest(body);
      pending[id] = true;
      object reply = WaitReply(id, 8);
      if (reply == null) {
        ShowNotice("查價服務沒有回應，已重新啟動。請再搜尋一次。");
        StartLookupService();
        if (serviceReady) SendLeagueSettings();
        return;
      }
      ShowSuggestions(JsonUtil.AsList(JsonUtil.Get(reply, "names")));
    } finally {
      searchBusy = false;
    }
  }

  void LoadLeagues() {
    Dictionary<string, object> body = NewOp("leagues");
    int id = SendRequest(body);
    pending[id] = true;
    object leagueReply = WaitReply(id, 15);
    IList leagues = JsonUtil.AsList(JsonUtil.Get(leagueReply, "leagues"));
    bool found = false;
    for (int i = 0; i < leagues.Count; i++) {
      if (JsonUtil.Str(leagues[i]) == settings.league) found = true;
    }
    if (string.IsNullOrEmpty(settings.league) || (leagues.Count > 0 && !found)) {
      settings.league = leagues.Count > 0 ? JsonUtil.Str(leagues[0]) : "Standard";
    }
    ToolStripMenuItem leagueItem = Tag as ToolStripMenuItem;
    if (leagueItem != null) {
      for (int i = 0; i < leagues.Count; i++) {
        string name = JsonUtil.Str(leagues[i]);
        ToolStripMenuItem item = new ToolStripMenuItem(name);
        item.Tag = name;
        item.Click += delegate(object sender, EventArgs e) {
          settings.league = JsonUtil.Str(((ToolStripMenuItem)sender).Tag);
          SaveSettings();
          Dictionary<string, object> req = NewOp("league");
          req["league"] = settings.league;
          pending[SendRequest(req)] = true;
        };
        leagueItem.DropDownItems.Add(item);
      }
    }
    Dictionary<string, object> leagueReq = NewOp("league");
    leagueReq["league"] = settings.league;
    pending[SendRequest(leagueReq)] = true;
    Dictionary<string, object> slackReq = NewOp("slack");
    slackReq["allow"] = settings.allowSlack;
    pending[SendRequest(slackReq)] = true;
    serviceReady = true;
  }

  void OnTick(object sender, EventArgs e) {
    if (tickBusy) return;
    tickBusy = true;
    try {
      ReadReplies();
      ClearFinishedPending();
      if (pipe != null) pipe.TrimErrors(8);
      if (Visible && Native.KeyDown(0x1B)) { HideForm(); return; }
      bool inGame = GameFocused();
      bool control = UpdateHoldState(true);
      bool cDown = Native.KeyDown(0x43);
      int seq = Native.GetClipboardSequenceNumber();
      if (seq == clipSeq) {
        if (inGame && control && cDown && !cWasDown) { copySeen = false; copyAt = DateTime.UtcNow; }
        if (copyAt.HasValue && !copySeen && (DateTime.UtcNow - copyAt.Value).TotalMilliseconds > 700 && inGame) {
          copyAt = null;
          PlaceForm();
          ShowNotice("遊戲沒有複製到物品。請確認滑鼠停在物品上，再按一次 Control + C。");
          ShowOverlayNoActivate();
        }
        cWasDown = cDown;
        return;
      }
      clipSeq = seq;
      copySeen = true;
      copyAt = null;
      if (!inGame && !ContainsFocus) return;
      string text = "";
      try { text = Clipboard.GetText(); } catch { return; }
      if (string.IsNullOrEmpty(text)) return;
      Dictionary<string, object> parseBody = NewOp("parse");
      parseBody["text"] = text;
      int parseId = SendRequest(parseBody);
      pending[parseId] = true;
      object parsed = WaitReply(parseId, 5);
      if (parsed == null) {
        PlaceForm();
        ShowNotice("查價服務沒有回應，已重新啟動。請再按一次 Control + C。");
        ShowOverlayNoActivate();
        StartLookupService();
        if (serviceReady) SendLeagueSettings();
        return;
      }
      if (JsonUtil.Get(parsed, "item") == null) return;
      if (control && text == lastCopy && holdStart.HasValue) return;
      lastCopy = text;
      if (control && cDown) { holdStart = DateTime.UtcNow; holdFired = false; }
      PlaceForm();
      ShowNotice("查價中…");
      ShowOverlayNoActivate();
      Dictionary<string, object> lookBody = NewOp("lookup");
      lookBody["text"] = text;
      int look = SendRequest(lookBody);
      pending[look] = true;
      object reply = WaitReply(look, 25);
      if (reply == null) {
        ShowNotice("查價服務沒有回應，已重新啟動。請再按一次 Control + C。");
        StartLookupService();
        if (serviceReady) SendLeagueSettings();
      } else if (JsonUtil.Str(JsonUtil.Get(reply, "error")).Length > 0) ShowNotice(JsonUtil.Str(JsonUtil.Get(reply, "error")));
      else if (JsonUtil.Get(reply, "view") != null) { RenderView(JsonUtil.Get(reply, "view")); ShowOverlayNoActivate(); }
    } catch (Exception ex) {
      try {
        PlaceForm();
        ShowNotice(ex.Message);
        ShowOverlayNoActivate();
      } catch {}
    } finally {
      tickBusy = false;
    }
  }
}
