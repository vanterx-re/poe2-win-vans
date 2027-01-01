using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Cache;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

sealed class LauncherSettings {
  public string gameDir = "";
  public string edition = "";
  public bool priceCheck;
  public string custom = "";
}

sealed class GameInstall {
  public string edition;
  public string path;
}

sealed class LauncherVersion {
  public int Major;
  public int Minor;
  public int Patch;
  public string Text;
}

sealed class AvailableUpdate {
  public LauncherVersion Version;
  public string Tag;
  public string Title;
  public string Url;
  public long Size;
  public string Sha256;
}

sealed class NodeResult {
  public int ExitCode;
  public string Text;
  public string[] Lines;
}

static class LauncherApp {
  public static void Run(string root) {
    LauncherForm form = new LauncherForm(root);
    Application.Run(form);
  }
}

sealed class LauncherForm : PoeForm {
  readonly string root;
  readonly string node;
  readonly string apply;
  readonly string logPath;
  readonly string settingsPath;
  readonly UiFonts fonts;
  readonly Color ink = Color.FromArgb(0x14, 0x35, 0x2f);
  readonly Color inkSoft = Color.FromArgb(0x2a, 0x53, 0x4a);
  readonly Color jade = Color.FromArgb(0x1f, 0x6b, 0x5a);
  readonly Color jadeBright = Color.FromArgb(0x2a, 0x8f, 0x76);
  readonly Color brass = Color.FromArgb(0xb8, 0x89, 0x3d);
  readonly Color brassDeep = Color.FromArgb(0x8f, 0x6a, 0x2a);
  readonly Color macBlue = Color.FromArgb(0x00, 0x7a, 0xff);
  readonly Color macBlueDeep = Color.FromArgb(0x00, 0x66, 0xd6);
  readonly Color mist = Color.FromArgb(0xe8, 0xf0, 0xea);
  readonly Color danger = Color.FromArgb(0x8a, 0x4a, 0x3a);
  readonly Color cream = Color.FromArgb(255, 247, 235);
  readonly Color page = Color.FromArgb(0xf4, 0xf7, 0xf3);
  readonly List<GameInstall> installs = new List<GameInstall>();
  readonly string[] customSceneIds = new string[] { "delirium", "blood", "bloom", "environment", "darkness" };
  readonly string[] customSceneLabels = new string[] {
    "關閉譫妄迷霧", "減少血跡噴濺", "關閉泛光（Bloom）", "關閉環境微粒與天氣", "關閉地城暗角與暗霧（Darkness）"
  };
  readonly string[] customSceneDetails = new string[] {
    "移除譫妄的迷霧、灰階畫面與灰燼，保留指示方向的效果。",
    "大幅減少擊中與死亡時的血跡噴濺。",
    "強制移除畫面中的泛光效果。",
    "移除飄浮灰塵、雨雪、火焰與餘燼等環境效果。",
    "移除畫面邊緣的暗角，以及遮蔽地城視野的霧。"
  };
  readonly string[] customAdditionalIds = new string[] {
    "cosmetics", "trails", "hits", "distortion", "league", "character", "moderate", "decals", "floors", "vegetation", "wind", "lights"
  };
  readonly string[] customAdditionalLabels = new string[] {
    "減少外觀特效", "減少技能拖尾與裝飾模型", "減少命中閃光與碎屑", "關閉畫面扭曲與模糊",
    "減少裂隙、深淵等玩法的環境裝飾", "減少角色增益與日常小效果", "溫和減少技能裝飾粒子",
    "減少玩家技能的地面痕跡", "減少地面效果", "減少場景裝飾草地與小植物", "關閉玩家技能的風場效果",
    "減少場景裝飾火光的動態光源"
  };
  readonly string[] customAdditionalDetails = new string[] {
    "精簡外觀道具、技能外觀與裝備上的粒子效果。",
    "縮短技能拖尾，隱藏部分裝飾模型，保留主要技能形狀。",
    "減少擊中時的閃光、火花與碎屑，保留少量命中效果。",
    "關閉畫面扭曲、景深模糊與放射狀模糊。",
    "減少裂隙、深淵等玩法的背景粒子，保留範圍與危險提示。",
    "精簡增益、升級與水花效果，並關閉腳步粒子。",
    "適度減少煙霧、火花與碎屑，保留技能主體和範圍提示。",
    "減少燒焦、刮痕等裝飾痕跡，保留怪物的攻擊提示。",
    "減少燃燒、冰緩等地面與火焰牆的多餘粒子，保留範圍提示。與技能粒子分開。",
    "隱藏部分不影響通行的草地、花朵與落葉。",
    "關閉玩家技能使周圍草地與裝飾物晃動的效果。",
    "移除小蠟燭的微弱光源，縮小火把、火盆等裝飾光源的範圍；保留角色與怪物攻擊的照明。"
  };
  readonly string[] customPreset = new string[] {
    "delirium", "blood", "bloom", "environment", "darkness", "distortion", "league", "vegetation", "lights"
  };
  const string customDefault = "delirium,blood,bloom,environment,darkness,distortion,league,vegetation,lights,floors,basic";
  const string updateRepo = "vanterx-re/poe2-win-vans";
  const string updateAsset = "PoE2-Windows-Effects.zip";
  const string updateFolder = "PoE2-Windows-特效查價";
  const string exeName = "PoE2Launcher.exe";

  LauncherSettings settings;
  Process overlay;
  readonly object applyLock = new object();
  Process activeApply;
  bool busy;
  bool overlayStarting;
  TextBox log;
  Label status;
  PoeRoundButton pick;
  PoeRoundButton check;
  PoeRoundButton updateBtn;
  PoeRoundButton restoreBtn;
  PoeRoundButton customBtn;
  PoeRoundButton applyBtn;
  PoeCheck price;
  ToolTip pathTip;
  Dictionary<string, PoeCheck> customBoxes;
  PoeRoundButton skillNone;
  PoeRoundButton skillBasic;
  PoeRoundButton skillOutline;
  PoeRoundButton customSave;
  PoeRoundButton customApply;
  Label customHint;
  bool updatingCustomChecks;
  int[] customDetailHeights;
  string skillMode = "none";
  string updatePhase = "idle";
  AvailableUpdate updateAvailable;
  AvailableUpdate pendingUpdateOffer;
  LauncherVersion pendingUpdateCurrent;
  bool updateManual;
  bool updatePresenting;
  WebClient updateClient;
  WebClient updateDownload;
  string updateWork;
  LauncherVersion updateCurrent;

  public LauncherForm(string root) {
    this.root = root;
    node = Path.Combine(root, "runtime", "node.exe");
    apply = Path.Combine(root, "apply.mjs");
    logPath = Path.Combine(root, "launcher-error.log");
    settingsPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "PoE2WinEffects", "launcher.json");
    Directory.CreateDirectory(Path.GetDirectoryName(settingsPath));
    fonts = new UiFonts(root);
    settings = LoadSettings();
    BuildUi();
  }

  void WriteStartupLog(string text) {
    try {
      string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + text + "\r\n";
      File.AppendAllText(logPath, line, new UTF8Encoding(true));
    } catch {}
  }

  LauncherSettings LoadSettings() {
    LauncherSettings loaded = new LauncherSettings();
    if (!File.Exists(settingsPath)) return loaded;
    try {
      object parsed = JsonUtil.Parse(File.ReadAllText(settingsPath, Encoding.UTF8));
      loaded.gameDir = JsonUtil.Str(JsonUtil.Get(parsed, "gameDir"));
      loaded.edition = JsonUtil.Str(JsonUtil.Get(parsed, "edition"));
      loaded.priceCheck = JsonUtil.Bool(JsonUtil.Get(parsed, "priceCheck"));
      loaded.custom = JsonUtil.Str(JsonUtil.Get(parsed, "custom"));
    } catch {}
    return loaded;
  }

  void SaveSettings() {
    StringBuilder builder = new StringBuilder();
    builder.Append("{\r\n");
    builder.Append("    \"gameDir\":  ").Append(JsonUtil.Quote(settings.gameDir ?? "")).Append(",\r\n");
    builder.Append("    \"edition\":  ").Append(JsonUtil.Quote(settings.edition ?? "")).Append(",\r\n");
    builder.Append("    \"priceCheck\":  ").Append(settings.priceCheck ? "true" : "false").Append(",\r\n");
    builder.Append("    \"custom\":  ").Append(JsonUtil.Quote(settings.custom ?? "")).Append("\r\n");
    builder.Append("}\r\n");
    File.WriteAllText(settingsPath, builder.ToString(), new UTF8Encoding(true));
  }

  static string QuoteArg(string value) {
    if (value == null) value = "";
    if (value.Length > 0 && value.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return value;
    string escaped = Regex.Replace(value, @"(\\*)""", "$1$1\\\"");
    escaped = Regex.Replace(escaped, @"(\\+)$", "$1$1");
    return "\"" + escaped + "\"";
  }

  ProcessStartInfo CreateNodeStartInfo(string[] nodeArguments) {
    ProcessStartInfo psi = new ProcessStartInfo();
    psi.FileName = node;
    StringBuilder args = new StringBuilder();
    for (int i = 0; i < nodeArguments.Length; i++) {
      if (i > 0) args.Append(' ');
      args.Append(QuoteArg(nodeArguments[i]));
    }
    psi.Arguments = args.ToString();
    psi.WorkingDirectory = root;
    psi.UseShellExecute = false;
    psi.RedirectStandardOutput = true;
    psi.RedirectStandardError = true;
    psi.CreateNoWindow = true;
    psi.StandardOutputEncoding = new UTF8Encoding(false);
    psi.StandardErrorEncoding = new UTF8Encoding(false);
    return psi;
  }

  NodeResult InvokeNode(string[] nodeArguments) {
    ProcessStartInfo psi = CreateNodeStartInfo(nodeArguments);
    Process process = null;
    try {
      process = Process.Start(psi);
      string stderr = "";
      System.Threading.Thread errThread = new System.Threading.Thread(delegate() {
        try {
          stderr = process.StandardError.ReadToEnd();
        } catch {}
      });
      errThread.IsBackground = true;
      errThread.Start();
      string stdout = process.StandardOutput.ReadToEnd();
      errThread.Join();
      process.WaitForExit();
      if (stdout == null) stdout = "";
      if (stderr == null) stderr = "";
      string text = stdout + stderr;
      string[] lines = new string[0];
      if (text.Length > 0) {
        lines = Regex.Split(text, "\r?\n");
        if (lines.Length > 0 && lines[lines.Length - 1] == "") {
          if (lines.Length == 1) lines = new string[0];
          else {
            string[] trimmed = new string[lines.Length - 1];
            Array.Copy(lines, trimmed, trimmed.Length);
            lines = trimmed;
          }
        }
      }
      NodeResult result = new NodeResult();
      result.ExitCode = process.ExitCode;
      result.Text = text;
      result.Lines = lines;
      return result;
    } finally {
      if (process != null) {
        try { process.Dispose(); } catch {}
      }
    }
  }

  void BuildUi() {
    SuspendLayout();
    Text = "PoE2 Windows 特效與查價";
    AutoScaleMode = AutoScaleMode.None;
    ClientSize = new Size(560, 720);
    MinimumSize = new Size(576, 760);
    StartPosition = FormStartPosition.CenterScreen;
    BackColor = page;
    GradientTop = page;
    GradientBottom = mist;
    Font = fonts.Ui(10);
    ForeColor = ink;

    Panel mark = new Panel();
    mark.Left = 256; mark.Top = 18; mark.Width = 48; mark.Height = 48;
    mark.BackColor = page;
    mark.Paint += delegate(object sender, PaintEventArgs e) {
      try {
        PaintGradientSlice(e.Graphics, mark);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        e.Graphics.PixelOffsetMode = PixelOffsetMode.HighQuality;
        Rectangle box = new Rectangle(0, 0, 48, 48);
        using (LinearGradientBrush brush = new LinearGradientBrush(box, jadeBright, jade, 45f)) {
          e.Graphics.FillEllipse(brush, 1.5f, 1.5f, 45f, 45f);
        }
        using (Pen pen = new Pen(brass, 1.5f)) {
          e.Graphics.DrawEllipse(pen, 1.5f, 1.5f, 45f, 45f);
        }
      } catch (Exception ex) {
        WriteStartupLog("paint mark: " + ex.Message);
      }
    };
    Controls.Add(mark);

    check = StyleGhostButton("檢查遊戲檔案", 16, 16, 148, 30, 14, 10);
    Controls.Add(check);

    updateBtn = StyleGhostButton("更新", ClientSize.Width - 16 - 78, 16, 78, 30, 14, 10);
    updateBtn.Anchor = AnchorStyles.Top | AnchorStyles.Right;
    Controls.Add(updateBtn);

    Label title = new Label();
    title.Text = "PoE2 特效與查價";
    title.Font = fonts.Title(28);
    title.ForeColor = ink;
    title.BackColor = Color.Transparent;
    title.TextAlign = ContentAlignment.MiddleCenter;
    title.Left = 28; title.Top = 64; title.Width = 504; title.Height = 58;
    title.AutoSize = false;
    Controls.Add(title);

    Label subtitle = new Label();
    subtitle.Text = "Windows 專用";
    subtitle.Font = fonts.TitleItalic(11);
    subtitle.ForeColor = brassDeep;
    subtitle.BackColor = Color.Transparent;
    subtitle.TextAlign = ContentAlignment.MiddleCenter;
    subtitle.Left = 28; subtitle.Top = 122; subtitle.Width = 504; subtitle.Height = 26;
    subtitle.AutoSize = false;
    Controls.Add(subtitle);

    status = new Label();
    status.Left = 28; status.Top = 154; status.Width = 220; status.Height = 26;
    status.ForeColor = ink;
    status.BackColor = Color.Transparent;
    status.Font = fonts.Button(11);
    status.TextAlign = ContentAlignment.MiddleLeft;
    Controls.Add(status);

    pathTip = new ToolTip();

    pick = StyleGhostButton("切換 ▾", 400, 152, 78, 28, 14, 10);
    Controls.Add(pick);

    restoreBtn = AddAction("還原原版（更新遊戲用）", 192, "restore", delegate { RunApply(new string[] { "--restore", "--launch" }); });
    customBtn = AddAction("自訂特效優化…", 240, "restore", delegate { ShowCustomDialog(); });
    applyBtn = AddAction("自訂特效優化並啟動", 288, "play", delegate {
      if (string.IsNullOrEmpty(settings.custom)) {
        MessageBox.Show("請先開啟「自訂特效優化…」，選擇項目後按「儲存設定」。");
        return;
      }
      RunApply(new string[] { "--custom-effects", settings.custom, "--launch" });
    });
    check.Click += delegate { RunApply(new string[] { "--check", "--optimize-effects" }); };

    Label logTitle = new Label();
    logTitle.Text = "執行日誌";
    logTitle.Left = 28; logTitle.Top = 460; logTitle.Width = 200; logTitle.Height = 20;
    logTitle.ForeColor = inkSoft;
    logTitle.BackColor = Color.Transparent;
    logTitle.Font = fonts.Button(9);
    Controls.Add(logTitle);

    PoeRoundCard logCard = new PoeRoundCard();
    logCard.Left = 28; logCard.Top = 484; logCard.Width = 504; logCard.Height = 212;
    logCard.FillColor = Color.FromArgb(0xf3, 0xf6, 0xf3);
    logCard.BackColor = Color.FromArgb(0xf3, 0xf6, 0xf3);
    logCard.GradientTop = page;
    logCard.GradientBottom = mist;
    Controls.Add(logCard);

    log = new TextBox();
    log.Multiline = true;
    log.ScrollBars = ScrollBars.Vertical;
    log.ReadOnly = true;
    log.BorderStyle = BorderStyle.None;
    log.Left = 14; log.Top = 12; log.Width = 476; log.Height = 188;
    log.BackColor = Color.FromArgb(0xf3, 0xf6, 0xf3);
    log.ForeColor = ink;
    log.Font = fonts.Ui(9);
    logCard.Controls.Add(log);

    PoeRoundCard priceCard = new PoeRoundCard();
    priceCard.Left = 28; priceCard.Top = 340; priceCard.Width = 504; priceCard.Height = 108;
    priceCard.FillColor = Color.FromArgb(236, 255, 255, 255);
    priceCard.BackColor = Color.White;
    priceCard.GradientTop = page;
    priceCard.GradientBottom = mist;
    Controls.Add(priceCard);

    price = new PoeCheck();
    price.Text = "開啟遊戲內查價";
    price.Left = 16; price.Top = 12; price.Width = 188; price.Height = 26;
    price.ForeColor = ink;
    price.BackColor = Color.FromArgb(236, 255, 255, 255);
    price.Font = fonts.Button(10);
    price.OnFill = ink;
    price.TickColor = cream;
    price.Checked = settings.priceCheck;
    priceCard.Controls.Add(price);

    Label badge = new Label();
    badge.Text = "測試中";
    badge.AutoSize = true;
    badge.Left = 214; badge.Top = 16;
    badge.ForeColor = brassDeep;
    badge.BackColor = Color.Transparent;
    badge.Font = fonts.Button(8);
    priceCard.Controls.Add(badge);

    Label hint = new Label();
    hint.Text = "滑鼠停在物品上按 Control + C。長按一秒或按「進階」可改搜尋條件。Esc 關閉。";
    hint.Left = 16; hint.Top = 44; hint.Width = 472; hint.Height = 52;
    hint.ForeColor = inkSoft;
    hint.BackColor = Color.Transparent;
    hint.Font = fonts.Ui(9);
    priceCard.Controls.Add(hint);

    pick.Click += delegate {
      bool hasValidDir = settings.gameDir.Length > 0 && Directory.Exists(settings.gameDir);
      if (!hasValidDir && installs.Count == 0) RefreshInstalls();
      bool missing = !hasValidDir && installs.Count == 0;
      if (missing) PickGameFolder(true);
      else ShowInstallMenu();
    };

    price.CheckedChanged += delegate {
      settings.priceCheck = price.Checked;
      SaveSettings();
      if (price.Checked) StartOverlay();
      else StopOverlay(false);
    };

    pathTip.SetToolTip(updateBtn, "檢查並安裝啟動器的新版本");
    updateBtn.Click += delegate { InvokeUpdateButton(); };
    Resize += delegate { PlaceUpdateButton(); };
    PlaceUpdateButton();

    Shown += delegate {
      try {
        IntPtr console = Native.GetConsoleWindow();
        if (console != IntPtr.Zero) Native.ShowWindow(console, 0);
      } catch {}
      try {
        DetectGame();
        if (price.Checked) StartOverlay();
        StartUpdateCheck(false);
      } catch (Exception ex) {
        WriteLog(ex.Message);
        WriteStartupLog(ex.Message);
      }
    };
    FormClosing += delegate(object sender, FormClosingEventArgs e) {
      if (!busy) return;
      DialogResult answer = MessageBox.Show(
        this,
        "正在處理遊戲檔案，現在關閉可能導致套用中斷，確定要強制關閉嗎？",
        "確認關閉",
        MessageBoxButtons.YesNo,
        MessageBoxIcon.Warning,
        MessageBoxDefaultButton.Button2
      );
      if (answer != DialogResult.Yes) {
        e.Cancel = true;
        return;
      }
      TerminateActiveApply();
    };
    FormClosed += delegate {
      TerminateActiveApply();
      bool keepOverlay = price.Checked && overlay != null;
      try { keepOverlay = keepOverlay && !overlay.HasExited; } catch { keepOverlay = false; }
      if (!keepOverlay) StopOverlay();
      else {
        try { overlay.Dispose(); } catch {}
        overlay = null;
      }
      DisposeUpdateClients();
      if (fonts != null) fonts.Dispose();
    };

    try { if (File.Exists(logPath)) File.Delete(logPath); } catch {}
    ResumeLayout(false);
  }

  PoeRoundButton StyleGhostButton(string text, int left, int top, int width, int height, int radius, float fontSize) {
    PoeRoundButton button = new PoeRoundButton();
    button.Text = text;
    button.Left = left; button.Top = top; button.Width = width; button.Height = height;
    button.Radius = radius;
    button.BackColor = Color.FromArgb(242, 255, 255, 255);
    button.ForeColor = jade;
    button.BorderColor = Color.FromArgb(80, jade);
    button.HoverColor = Color.FromArgb(255, 232, 240, 234);
    button.PressedColor = Color.FromArgb(255, 206, 222, 214);
    button.Font = fonts.Button(fontSize);
    return button;
  }

  PoeRoundButton AddAction(string text, int top, string kind, EventHandler handler) {
    PoeRoundButton button = new PoeRoundButton();
    button.Text = text;
    button.Left = 28; button.Top = top; button.Width = 504; button.Height = 40;
    button.Radius = 18;
    button.Font = fonts.Button(13);
    if (kind == "play") {
      button.BackColor = brass;
      button.ForeColor = cream;
      button.HoverColor = brassDeep;
      button.PressedColor = Color.FromArgb(0x74, 0x54, 0x1e);
    } else {
      button.BackColor = Color.FromArgb(190, 255, 255, 255);
      button.ForeColor = ink;
      button.BorderColor = Color.FromArgb(36, ink);
      button.HoverColor = Color.FromArgb(255, 232, 240, 234);
      button.PressedColor = Color.FromArgb(255, 198, 216, 208);
    }
    button.Click += handler;
    Controls.Add(button);
    return button;
  }

  void WriteLog(string text) {
    if (text == null) text = "";
    log.AppendText(text + "\r\n");
    const int maxChars = 80000;
    const int keepChars = 48000;
    if (log.TextLength <= maxChars) return;
    int keepFrom = Math.Max(0, log.TextLength - keepChars);
    int cut = log.Text.IndexOf('\n', keepFrom);
    if (cut < 0) cut = keepFrom;
    else cut++;
    log.Text = log.Text.Substring(cut);
    log.SelectionStart = log.TextLength;
    log.ScrollToCaret();
  }

  string[] CurrentArgs() {
    if (string.IsNullOrEmpty(settings.gameDir)) throw new InvalidOperationException("請先選擇遊戲資料夾。");
    return new string[] { "--game-dir", settings.gameDir, "--edition", settings.edition };
  }

  void SyncActionButtons() {
    bool canAct = !busy;
    if (restoreBtn != null) restoreBtn.Enabled = canAct;
    if (customBtn != null) customBtn.Enabled = canAct;
    if (applyBtn != null) applyBtn.Enabled = canAct;
    if (pick != null) pick.Enabled = canAct;
    if (check != null) check.Enabled = canAct && updatePhase == "idle";
  }

  void SetBusy(bool value) {
    busy = value;
    UseWaitCursor = value;
    SyncActionButtons();
  }

  void AppendLogAsync(string line) {
    if (line == null || IsDisposed || !IsHandleCreated) return;
    try {
      BeginInvoke((MethodInvoker)delegate {
        if (IsDisposed || log == null || log.IsDisposed) return;
        WriteLog(line);
      });
    } catch (ObjectDisposedException) {
    } catch (InvalidOperationException) {
    }
  }

  void OfferPendingUpdate() {
    AvailableUpdate pending = pendingUpdateOffer;
    LauncherVersion current = pendingUpdateCurrent;
    pendingUpdateOffer = null;
    pendingUpdateCurrent = null;
    if (pending == null || current == null) return;
    if (IsDisposed || busy || updatePhase != "idle" || updatePresenting) return;
    OfferAvailableUpdate(pending, current);
  }

  void FinishApply(string errorMessage) {
    if (IsDisposed || !IsHandleCreated) return;
    try {
      BeginInvoke((MethodInvoker)delegate {
        if (IsDisposed) return;
        if (!string.IsNullOrEmpty(errorMessage)) WriteLog(errorMessage);
        SetBusy(false);
        RefreshStatus();
        OfferPendingUpdate();
      });
    } catch (ObjectDisposedException) {
    } catch (InvalidOperationException) {
    }
  }

  void TerminateActiveApply() {
    lock (applyLock) {
      if (activeApply == null) return;
      try {
        if (!activeApply.HasExited) activeApply.Kill();
      } catch {}
      activeApply = null;
    }
  }

  void RunApply(string[] extra) {
    if (busy) return;
    SetBusy(true);
    Process process = null;
    bool started = false;
    try {
      string[] current = CurrentArgs();
      string[] applyArgs = new string[current.Length + extra.Length];
      Array.Copy(current, applyArgs, current.Length);
      Array.Copy(extra, 0, applyArgs, current.Length, extra.Length);
      WriteLog("> " + string.Join(" ", applyArgs));
      string[] nodeArgs = new string[applyArgs.Length + 1];
      nodeArgs[0] = apply;
      Array.Copy(applyArgs, 0, nodeArgs, 1, applyArgs.Length);

      process = new Process();
      process.StartInfo = CreateNodeStartInfo(nodeArgs);
      process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) {
        if (e.Data != null) AppendLogAsync(e.Data);
      };
      process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
        if (e.Data != null) AppendLogAsync(e.Data);
      };
      process.Start();
      started = true;
      lock (applyLock) {
        activeApply = process;
      }
      process.BeginOutputReadLine();
      process.BeginErrorReadLine();

      Process running = process;
      System.Threading.Thread waiter = new System.Threading.Thread(delegate() {
        string errorMessage = null;
        try {
          running.WaitForExit();
        } catch (Exception ex) {
          errorMessage = ex.Message;
        } finally {
          lock (applyLock) {
            if (activeApply == running) activeApply = null;
            try { running.Dispose(); } catch {}
          }
          FinishApply(errorMessage);
        }
      });
      waiter.IsBackground = true;
      waiter.Start();
    } catch (Exception ex) {
      if (process != null) {
        lock (applyLock) {
          if (activeApply == process) activeApply = null;
          if (started) {
            try { if (!process.HasExited) process.Kill(); } catch {}
          }
          try { process.Dispose(); } catch {}
        }
      }
      WriteLog(ex.Message);
      SetBusy(false);
      RefreshStatus();
      OfferPendingUpdate();
    }
  }

  static string EditionLabel(string edition) {
    if (edition == "steam") return "Steam 版";
    return "官網版";
  }

  static bool SameGamePath(string left, string right) {
    if (string.IsNullOrEmpty(left) || string.IsNullOrEmpty(right)) return false;
    try {
      string a = Path.GetFullPath(left).TrimEnd('\\');
      string b = Path.GetFullPath(right).TrimEnd('\\');
      return string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
    } catch {
      return string.Equals(left, right, StringComparison.OrdinalIgnoreCase);
    }
  }

  string InstallTitle(GameInstall item) {
    string label = EditionLabel(item.edition);
    int count = 0;
    for (int i = 0; i < installs.Count; i++) {
      if (installs[i].edition == item.edition) count++;
    }
    if (count > 1) return label + "（" + item.path + "）";
    return label;
  }

  void PlaceVersionRow() {
    Size textSize = TextRenderer.MeasureText(status.Text, status.Font);
    Size buttonSize = TextRenderer.MeasureText(pick.Text, pick.Font);
    int textWidth = Math.Max(80, textSize.Width + 4);
    int buttonWidth = Math.Max(64, buttonSize.Width + 22);
    int total = textWidth + 8 + buttonWidth;
    int left = Math.Max(28, (ClientSize.Width - total) / 2);
    status.Left = left;
    status.Top = 154;
    status.Width = textWidth;
    status.Height = 26;
    pick.Left = left + textWidth + 8;
    pick.Top = 152;
    pick.Width = buttonWidth;
    pick.Height = 28;
  }

  void RefreshInstalls() {
    installs.Clear();
    if (File.Exists(node)) {
      NodeResult detect = InvokeNode(new string[] { apply, "--detect" });
      for (int i = 0; i < detect.Lines.Length; i++) {
        Match match = Regex.Match(detect.Lines[i] ?? "", @"^(standalone|steam)\t(.+)$");
        if (match.Success) {
          GameInstall item = new GameInstall();
          item.edition = match.Groups[1].Value;
          item.path = match.Groups[2].Value;
          installs.Add(item);
        }
      }
    }
  }

  void RefreshStatus() {
    if (!string.IsNullOrEmpty(settings.gameDir) && Directory.Exists(settings.gameDir)) {
      status.Text = "目前版本：" + EditionLabel(settings.edition);
      status.ForeColor = ink;
      pick.Text = "切換 ▾";
      pathTip.SetToolTip(status, settings.gameDir);
      pathTip.SetToolTip(pick, "切換官網版或 Steam 版，或選擇其他遊戲資料夾");
    } else if (installs.Count > 0) {
      status.Text = "請選擇遊戲版本";
      status.ForeColor = ink;
      pick.Text = "選擇 ▾";
      pathTip.SetToolTip(status, "");
      pathTip.SetToolTip(pick, "切換官網版或 Steam 版，或選擇其他遊戲資料夾");
    } else {
      status.Text = "找不到 Path of Exile 2";
      status.ForeColor = danger;
      pick.Text = "選擇資料夾…";
      pathTip.SetToolTip(status, "");
      pathTip.SetToolTip(pick, "選擇遊戲資料夾");
    }
    PlaceVersionRow();
  }

  void SelectInstall(GameInstall item) {
    settings.edition = item.edition;
    settings.gameDir = item.path;
    SaveSettings();
    RefreshStatus();
  }

  void PickGameFolder(bool missing) {
    FolderBrowserDialog dialog = new FolderBrowserDialog();
    if (missing) dialog.Description = "找不到 Path of Exile 2。請選擇遊戲資料夾：官網版內有 Content.ggpk，Steam 版內有 Bundles2。";
    else dialog.Description = "請選擇遊戲資料夾：官網版內有 Content.ggpk，Steam 版內有 Bundles2。";
    while (dialog.ShowDialog() == DialogResult.OK) {
      string folder = dialog.SelectedPath;
      if (File.Exists(Path.Combine(folder, "Bundles2", "_.index.bin"))) {
        GameInstall item = new GameInstall();
        item.edition = "steam";
        item.path = folder;
        SelectInstall(item);
        return;
      }
      if (File.Exists(Path.Combine(folder, "Content.ggpk"))) {
        GameInstall item = new GameInstall();
        item.edition = "standalone";
        item.path = folder;
        SelectInstall(item);
        return;
      }
      DialogResult retry = MessageBox.Show(
        "這個資料夾不是可用的 PoE 2 遊戲資料夾。\n官網版需要 Content.ggpk。\nSteam 版需要 Bundles2\\_.index.bin。",
        "選擇遊戲資料夾", MessageBoxButtons.RetryCancel);
      if (retry != DialogResult.Retry) return;
    }
  }

  bool ChooseInstall() {
    if (installs.Count == 0) return false;
    if (installs.Count == 1) {
      SelectInstall(installs[0]);
      return true;
    }
    PoeForm dialog = new PoeForm();
    dialog.SuspendLayout();
    dialog.Text = "選擇遊戲版本";
    dialog.AutoScaleMode = AutoScaleMode.None;
    dialog.ClientSize = new Size(420, 120 + installs.Count * 44);
    dialog.StartPosition = FormStartPosition.CenterParent;
    dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
    dialog.MaximizeBox = false;
    dialog.MinimizeBox = false;
    dialog.BackColor = page;
    dialog.Font = fonts.Ui(10);
    Label prompt = new Label();
    prompt.Text = "這台電腦找到多個安裝。選擇後會記住，之後可以隨時按「切換」更改。";
    prompt.Left = 20; prompt.Top = 16; prompt.Width = 380; prompt.Height = 40;
    prompt.ForeColor = ink;
    prompt.BackColor = page;
    dialog.Controls.Add(prompt);
    int top = 64;
    for (int i = 0; i < installs.Count; i++) {
      GameInstall chosen = installs[i];
      PoeRoundButton button = new PoeRoundButton();
      button.Text = InstallTitle(chosen);
      button.Left = 20; button.Top = top; button.Width = 380; button.Height = 36;
      button.Radius = 14;
      button.BackColor = Color.FromArgb(236, 255, 255, 255);
      button.ForeColor = ink;
      button.BorderColor = Color.FromArgb(50, ink);
      button.HoverColor = Color.FromArgb(255, 232, 240, 234);
      button.PressedColor = Color.FromArgb(255, 198, 216, 208);
      button.Font = fonts.Button(10);
      button.Click += delegate {
        SelectInstall(chosen);
        dialog.DialogResult = DialogResult.OK;
        dialog.Close();
      };
      dialog.Controls.Add(button);
      top += 44;
    }
    PoeRoundButton later = new PoeRoundButton();
    later.Text = "稍後再選";
    later.Left = 20; later.Top = top; later.Width = 380; later.Height = 36;
    later.Radius = 14;
    later.BackColor = Color.FromArgb(236, 255, 255, 255);
    later.ForeColor = ink;
    later.BorderColor = Color.FromArgb(50, ink);
    later.HoverColor = Color.FromArgb(255, 232, 240, 234);
    later.PressedColor = Color.FromArgb(255, 198, 216, 208);
    later.Font = fonts.Button(10);
    later.Click += delegate { dialog.DialogResult = DialogResult.Cancel; dialog.Close(); };
    dialog.Controls.Add(later);
    dialog.ClientSize = new Size(420, top + 56);
    dialog.ResumeLayout(false);
    dialog.ShowDialog(this);
    dialog.Dispose();
    return !string.IsNullOrEmpty(settings.gameDir);
  }

  void ShowInstallMenu() {
    RefreshStatus();
    ContextMenuStrip menu = new ContextMenuStrip();
    menu.Font = fonts.Ui(9);
    menu.ShowImageMargin = true;
    for (int i = 0; i < installs.Count; i++) {
      GameInstall item = installs[i];
      ToolStripMenuItem entry = new ToolStripMenuItem(InstallTitle(item));
      entry.Tag = item;
      entry.ToolTipText = item.path;
      entry.Checked = settings.edition == item.edition && SameGamePath(settings.gameDir, item.path);
      entry.Click += delegate(object sender, EventArgs e) {
        SelectInstall((GameInstall)((ToolStripMenuItem)sender).Tag);
      };
      menu.Items.Add(entry);
    }
    bool listed = false;
    for (int i = 0; i < installs.Count; i++) {
      if (SameGamePath(settings.gameDir, installs[i].path)) listed = true;
    }
    if (!string.IsNullOrEmpty(settings.gameDir) && !listed) {
      ToolStripMenuItem current = new ToolStripMenuItem(EditionLabel(settings.edition) + "（" + settings.gameDir + "）");
      current.Checked = true;
      current.Enabled = false;
      menu.Items.Add(current);
    }
    if (menu.Items.Count > 0) menu.Items.Add(new ToolStripSeparator());
    ToolStripMenuItem other = new ToolStripMenuItem("選擇其他資料夾…");
    other.Click += delegate { PickGameFolder(false); };
    menu.Items.Add(other);
    ToolStripMenuItem again = new ToolStripMenuItem("重新偵測");
    again.Click += delegate {
      RefreshInstalls();
      if (!( !string.IsNullOrEmpty(settings.gameDir) && Directory.Exists(settings.gameDir) )) {
        if (installs.Count == 1) SelectInstall(installs[0]);
      }
      RefreshStatus();
    };
    menu.Items.Add(again);
    menu.Show(pick, 0, pick.Height);
  }

  void DetectGame() {
    if (!File.Exists(node)) {
      WriteLog("找不到 runtime\\node.exe。請重新複製完整資料夾。");
      RefreshStatus();
      return;
    }
    RefreshInstalls();
    if (!string.IsNullOrEmpty(settings.gameDir) && Directory.Exists(settings.gameDir)) { RefreshStatus(); return; }
    if (installs.Count == 1) {
      SelectInstall(installs[0]);
      return;
    }
    if (installs.Count > 1) ChooseInstall();
    RefreshStatus();
  }

  string[] CustomOptionIds() {
    string[] ids = new string[customSceneIds.Length + customAdditionalIds.Length];
    Array.Copy(customSceneIds, ids, customSceneIds.Length);
    Array.Copy(customAdditionalIds, 0, ids, customSceneIds.Length, customAdditionalIds.Length);
    return ids;
  }

  List<string> GetCustomChoice() {
    List<string> chosen = new List<string>();
    string[] ids = CustomOptionIds();
    for (int i = 0; i < ids.Length; i++) {
      if (customBoxes[ids[i]].Checked) chosen.Add(ids[i]);
    }
    if (skillMode == "basic" || skillMode == "skills") chosen.Add(skillMode);
    return chosen;
  }

  void SetCustomChecks(string[] ids) {
    updatingCustomChecks = true;
    try {
      string[] options = CustomOptionIds();
      for (int i = 0; i < options.Length; i++) {
        customBoxes[options[i]].Checked = Contains(ids, options[i]);
      }
      if (Contains(ids, "skills")) skillMode = "skills";
      else if (Contains(ids, "basic")) skillMode = "basic";
      else skillMode = "none";
    } finally {
      updatingCustomChecks = false;
    }
    UpdateSkillButtons();
    UpdateCustomActions();
  }

  static bool Contains(string[] ids, string value) {
    if (ids == null) return false;
    for (int i = 0; i < ids.Length; i++) {
      if (ids[i] == value) return true;
    }
    return false;
  }

  static bool Contains(string[] ids, string[] extra) {
    return false;
  }

  void SetSkillMode(string mode) {
    skillMode = mode;
    UpdateSkillButtons();
    UpdateCustomActions();
  }

  void StyleSkillButton(PoeRoundButton button, bool on) {
    Color targetBack = on ? macBlue : Color.FromArgb(236, 255, 255, 255);
    Color targetFore = on ? Color.White : ink;
    Color targetBorder = on ? Color.Transparent : Color.FromArgb(50, ink);
    Color targetHover = on ? macBlueDeep : Color.FromArgb(255, 232, 240, 234);
    Color targetPressed = on ? Color.FromArgb(0x00, 0x55, 0xb8) : Color.FromArgb(255, 198, 216, 208);
    if (button.BackColor != targetBack) button.BackColor = targetBack;
    if (button.ForeColor != targetFore) button.ForeColor = targetFore;
    if (button.BorderColor != targetBorder) { button.BorderColor = targetBorder; button.Invalidate(); }
    button.HoverColor = targetHover;
    button.PressedColor = targetPressed;
  }

  void UpdateSkillButtons() {
    StyleSkillButton(skillNone, skillMode == "none");
    StyleSkillButton(skillBasic, skillMode == "basic");
    StyleSkillButton(skillOutline, skillMode == "skills");
  }

  void UpdateCustomActions() {
    bool ready = GetCustomChoice().Count > 0;
    if (customSave.Enabled != ready) customSave.Enabled = ready;
    if (customApply.Enabled != ready) customApply.Enabled = ready;
    if (customHint.Visible != !ready) customHint.Visible = !ready;
  }

  bool SaveCustomChoice() {
    List<string> chosen = GetCustomChoice();
    if (chosen.Count == 0) return false;
    settings.custom = string.Join(",", chosen.ToArray());
    SaveSettings();
    return true;
  }

  int MeasureWrapHeight(string text, Font font, int width) {
    Size size = TextRenderer.MeasureText(text, font, new Size(Math.Max(20, width), int.MaxValue), TextFormatFlags.WordBreak | TextFormatFlags.TextBoxControl);
    return Math.Max(font.Height + 2, size.Height + 2);
  }

  Panel MakeDialogRule(int left, int top, int width) {
    Panel rule = new Panel();
    rule.Left = left;
    rule.Top = top;
    rule.Width = width;
    rule.Height = 1;
    rule.BackColor = Color.FromArgb(36, ink);
    return rule;
  }

  void ShowCustomDialog() {
    PoeForm dialog = new PoeForm();
    dialog.SuspendLayout();
    dialog.Text = "自訂特效優化";
    dialog.AutoScaleMode = AutoScaleMode.None;
    dialog.StartPosition = FormStartPosition.CenterParent;
    dialog.Font = fonts.Ui(10, FontStyle.Bold);
    dialog.BackColor = page;
    dialog.ForeColor = ink;
    dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
    dialog.MaximizeBox = false;
    dialog.MinimizeBox = false;
    dialog.AutoScroll = false;

    int margin = 28;
    int dialogWidth = 1000;
    int columnGap = 28;
    int columnWidth = (dialogWidth - margin * 2 - columnGap) / 2;
    int textInset = 32;
    int textWidth = columnWidth - textInset;
    Font optionTitleFont = fonts.Ui(11, FontStyle.Bold);
    Font optionDetailFont = fonts.Ui(11, FontStyle.Regular);
    Font noteFont = fonts.Ui(10, FontStyle.Regular);
    Color detailInk = Color.FromArgb(0x4d, 0x64, 0x5c);
    int titleLine = 24;
    int detailGap = 3;
    int rowGap = 12;

    Label dialogTitle = new Label();
    dialogTitle.Text = "自訂特效優化";
    dialogTitle.Font = fonts.Title(18);
    dialogTitle.ForeColor = ink;
    dialogTitle.BackColor = page;
    dialogTitle.Left = margin; dialogTitle.Top = 16; dialogTitle.Width = 400; dialogTitle.Height = 36;
    dialogTitle.AutoSize = false;
    dialog.Controls.Add(dialogTitle);

    string[] allIds = CustomOptionIds();
    string[] allWithSkills = new string[allIds.Length + 1];
    Array.Copy(allIds, allWithSkills, allIds.Length);
    allWithSkills[allIds.Length] = "skills";
    string[] suggested = new string[customPreset.Length + 2];
    Array.Copy(customPreset, suggested, customPreset.Length);
    suggested[customPreset.Length] = "floors";
    suggested[customPreset.Length + 1] = "basic";

    string[] presetTexts = new string[] { "全部優化", "建議優化", "只優化場景", "基本優化", "全部取消" };
    string[][] presetIds = new string[][] {
      allWithSkills, suggested, customPreset, new string[] { "basic", "floors" }, new string[0]
    };
    int px = margin;
    int presetWidth = 132;
    int presetGap = 10;
    for (int i = 0; i < presetTexts.Length; i++) {
      PoeRoundButton button = new PoeRoundButton();
      button.Text = presetTexts[i];
      button.Left = px; button.Top = 60; button.Width = presetWidth; button.Height = 36;
      button.Radius = 16;
      button.BackColor = Color.FromArgb(236, 255, 255, 255);
      button.ForeColor = ink;
      button.BorderColor = Color.FromArgb(50, ink);
      button.HoverColor = Color.FromArgb(255, 232, 240, 234);
      button.PressedColor = Color.FromArgb(255, 198, 216, 208);
      button.Font = fonts.Ui(10, FontStyle.Bold);
      string[] ids = presetIds[i];
      button.Click += delegate { SetCustomChecks(ids); };
      dialog.Controls.Add(button);
      px += presetWidth + presetGap;
    }
    dialog.Controls.Add(MakeDialogRule(margin, 110, dialogWidth - margin * 2));

    customBoxes = new Dictionary<string, PoeCheck>();
    string savedText = !string.IsNullOrEmpty(settings.custom) ? settings.custom : customDefault;
    string[] saved = savedText.Split(',');
    string[] optionIds = CustomOptionIds();
    string[] optionLabels = new string[optionIds.Length];
    string[] optionDetails = new string[optionIds.Length];
    Array.Copy(customSceneLabels, optionLabels, customSceneLabels.Length);
    Array.Copy(customAdditionalLabels, 0, optionLabels, customSceneLabels.Length, customAdditionalLabels.Length);
    Array.Copy(customSceneDetails, optionDetails, customSceneDetails.Length);
    Array.Copy(customAdditionalDetails, 0, optionDetails, customSceneDetails.Length, customAdditionalDetails.Length);

    int[] detailHeights = customDetailHeights;
    if (detailHeights == null || detailHeights.Length != optionIds.Length) {
      detailHeights = new int[optionIds.Length];
      for (int index = 0; index < optionIds.Length; index++) {
        detailHeights[index] = MeasureWrapHeight(optionDetails[index], optionDetailFont, textWidth);
      }
      customDetailHeights = detailHeights;
    }
    List<int> leftIndices = new List<int>();
    List<int> rightIndices = new List<int>();
    int lightsIndex = -1;
    for (int index = 0; index < optionIds.Length; index++) {
      if (optionIds[index] == "lights") lightsIndex = index;
      else if (index < 8) leftIndices.Add(index);
      else rightIndices.Add(index);
    }
    if (lightsIndex >= 0) leftIndices.Add(lightsIndex);

    int rowCount = Math.Max(leftIndices.Count, rightIndices.Count);
    int[] rowTops = new int[rowCount];
    int rowTop = 126;
    for (int row = 0; row < rowCount; row++) {
      rowTops[row] = rowTop;
      int leftHeight = row < leftIndices.Count ? detailHeights[leftIndices[row]] : 0;
      int rightHeight = row < rightIndices.Count ? detailHeights[rightIndices[row]] : 0;
      int detailHeight = Math.Max(leftHeight, rightHeight);
      rowTop += titleLine + detailGap + detailHeight + rowGap;
    }

    List<int>[] columns = new List<int>[] { leftIndices, rightIndices };
    for (int column = 0; column < columns.Length; column++) {
      int left = margin + (column * (columnWidth + columnGap));
      for (int row = 0; row < columns[column].Count; row++) {
        int index = columns[column][row];
        int top = rowTops[row];
        PoeCheck box = new PoeCheck();
        box.Tag = optionIds[index];
        box.Left = left; box.Top = top + 1; box.Width = 22; box.Height = 22;
        box.BackColor = page;
        box.OnFill = macBlue;
        box.TickColor = Color.White;
        box.Checked = Contains(saved, optionIds[index]);
        Label optionTitle = new Label();
        optionTitle.Text = optionLabels[index];
        optionTitle.Font = optionTitleFont;
        optionTitle.ForeColor = ink;
        optionTitle.BackColor = page;
        optionTitle.Left = left + textInset; optionTitle.Top = top; optionTitle.Width = textWidth; optionTitle.Height = titleLine;
        optionTitle.AutoSize = false;
        optionTitle.TextAlign = ContentAlignment.MiddleLeft;
        Label detail = new Label();
        detail.Text = optionDetails[index];
        detail.Font = optionDetailFont;
        detail.ForeColor = detailInk;
        detail.BackColor = page;
        detail.Left = left + textInset; detail.Top = top + titleLine + detailGap; detail.Width = textWidth; detail.Height = detailHeights[index];
        detail.AutoSize = false;
        PoeCheck boxRef = box;
        optionTitle.Click += delegate { boxRef.Checked = !boxRef.Checked; };
        detail.Click += delegate { boxRef.Checked = !boxRef.Checked; };
        box.CheckedChanged += delegate { if (!updatingCustomChecks) UpdateCustomActions(); };
        dialog.Controls.Add(box);
        dialog.Controls.Add(optionTitle);
        dialog.Controls.Add(detail);
        customBoxes[optionIds[index]] = box;
      }
    }

    int skillTop = rowTop + 6;
    dialog.Controls.Add(MakeDialogRule(margin, skillTop, dialogWidth - margin * 2));
    skillTop += 16;

    int skillButtonHeight = 36;
    Label skillLabel = new Label();
    skillLabel.Text = "技能粒子";
    skillLabel.Font = optionTitleFont;
    skillLabel.ForeColor = ink;
    skillLabel.BackColor = page;
    skillLabel.AutoSize = false;
    skillLabel.TextAlign = ContentAlignment.MiddleLeft;
    skillLabel.Left = margin; skillLabel.Top = skillTop; skillLabel.Width = 96; skillLabel.Height = skillButtonHeight;
    dialog.Controls.Add(skillLabel);

    int skillX = margin + 108;
    skillNone = MakeSkillButton("保留原樣", skillX, skillTop, 116, skillButtonHeight);
    skillX += 124;
    skillBasic = MakeSkillButton("基本優化", skillX, skillTop, 116, skillButtonHeight);
    skillX += 124;
    skillOutline = MakeSkillButton("只保留主要輪廓", skillX, skillTop, 168, skillButtonHeight);
    skillNone.Click += delegate { SetSkillMode("none"); };
    skillBasic.Click += delegate { SetSkillMode("basic"); };
    skillOutline.Click += delegate { SetSkillMode("skills"); };
    dialog.Controls.Add(skillNone);
    dialog.Controls.Add(skillBasic);
    dialog.Controls.Add(skillOutline);

    int noteWidth = dialogWidth - margin * 2;
    int noteTop = skillTop + skillButtonHeight + 12;
    Label skillNote = new Label();
    skillNote.Text = "技能粒子不包含地面效果。地面效果請勾選「減少地面效果」。精簡時會保留主要形狀、範圍提示，以及怪物專用特效。";
    skillNote.Font = noteFont;
    skillNote.ForeColor = detailInk;
    skillNote.BackColor = page;
    skillNote.AutoSize = false;
    skillNote.Left = margin; skillNote.Top = noteTop; skillNote.Width = noteWidth;
    skillNote.Height = MeasureWrapHeight(skillNote.Text, noteFont, noteWidth);
    dialog.Controls.Add(skillNote);

    Label applyNote = new Label();
    applyNote.Text = "套用時會從原始遊戲檔重新建立所選設定。要恢復全部原始畫面，可使用「還原原版（更新遊戲用）」。";
    applyNote.Font = noteFont;
    applyNote.ForeColor = detailInk;
    applyNote.BackColor = page;
    applyNote.AutoSize = false;
    applyNote.Left = margin; applyNote.Top = skillNote.Top + skillNote.Height + 6; applyNote.Width = noteWidth;
    applyNote.Height = MeasureWrapHeight(applyNote.Text, noteFont, noteWidth);
    dialog.Controls.Add(applyNote);

    int footerTop = applyNote.Top + applyNote.Height + 16;
    dialog.Controls.Add(MakeDialogRule(margin, footerTop, noteWidth));
    footerTop += 16;

    customHint = new Label();
    customHint.Text = "請至少選擇一項優化。";
    customHint.Font = fonts.Ui(9, FontStyle.Bold);
    customHint.ForeColor = inkSoft;
    customHint.BackColor = page;
    customHint.AutoSize = false;
    customHint.TextAlign = ContentAlignment.MiddleLeft;
    customHint.Left = margin; customHint.Top = footerTop; customHint.Width = 220; customHint.Height = 36;
    dialog.Controls.Add(customHint);

    int applyWidth = 168;
    int saveWidth = 120;
    int cancelWidth = 88;
    int actionGap = 10;
    int applyLeft = dialogWidth - margin - applyWidth;
    int saveLeft = applyLeft - actionGap - saveWidth;
    int cancelLeft = saveLeft - actionGap - cancelWidth;

    PoeRoundButton cancel = new PoeRoundButton();
    cancel.Text = "取消"; cancel.Left = cancelLeft; cancel.Top = footerTop; cancel.Width = cancelWidth; cancel.Height = 36;
    cancel.Radius = 16;
    cancel.BackColor = Color.FromArgb(236, 255, 255, 255);
    cancel.ForeColor = ink;
    cancel.BorderColor = Color.FromArgb(50, ink);
    cancel.HoverColor = Color.FromArgb(255, 232, 240, 234);
    cancel.PressedColor = Color.FromArgb(255, 198, 216, 208);
    cancel.Font = fonts.Ui(10, FontStyle.Bold);
    cancel.Click += delegate { dialog.DialogResult = DialogResult.Cancel; dialog.Close(); };
    dialog.Controls.Add(cancel);

    customSave = new PoeRoundButton();
    customSave.Text = "儲存設定"; customSave.Left = saveLeft; customSave.Top = footerTop; customSave.Width = saveWidth; customSave.Height = 36;
    customSave.Radius = 16;
    customSave.BackColor = Color.FromArgb(236, 255, 255, 255);
    customSave.ForeColor = ink;
    customSave.BorderColor = Color.FromArgb(50, ink);
    customSave.HoverColor = Color.FromArgb(255, 232, 240, 234);
    customSave.PressedColor = Color.FromArgb(255, 198, 216, 208);
    customSave.Font = fonts.Ui(10, FontStyle.Bold);
    customSave.Click += delegate {
      if (SaveCustomChoice()) { dialog.DialogResult = DialogResult.OK; dialog.Close(); }
    };
    dialog.Controls.Add(customSave);

    customApply = new PoeRoundButton();
    customApply.Text = "套用並啟動遊戲"; customApply.Left = applyLeft; customApply.Top = footerTop; customApply.Width = applyWidth; customApply.Height = 36;
    customApply.Radius = 16;
    customApply.BackColor = brass;
    customApply.ForeColor = cream;
    customApply.HoverColor = brassDeep;
    customApply.PressedColor = Color.FromArgb(0x74, 0x54, 0x1e);
    customApply.Font = fonts.Ui(10, FontStyle.Bold);
    customApply.Click += delegate {
      if (SaveCustomChoice()) { dialog.DialogResult = DialogResult.Yes; dialog.Close(); }
    };
    dialog.Controls.Add(customApply);

    dialog.ClientSize = new Size(dialogWidth, footerTop + 36 + 20);

    if (Contains(saved, "skills")) skillMode = "skills";
    else if (Contains(saved, "basic")) skillMode = "basic";
    else skillMode = "none";
    UpdateSkillButtons();
    UpdateCustomActions();

    dialog.ResumeLayout(false);
    DialogResult result = dialog.ShowDialog(this);
    dialog.Dispose();
    if (result == DialogResult.Yes) RunApply(new string[] { "--custom-effects", settings.custom, "--launch" });
  }

  PoeRoundButton MakeSkillButton(string text, int left, int top, int width, int height) {
    PoeRoundButton button = new PoeRoundButton();
    button.Text = text;
    button.Left = left; button.Top = top; button.Width = width; button.Height = height;
    button.Radius = 16;
    button.Font = fonts.Ui(10, FontStyle.Bold);
    button.BorderColor = Color.FromArgb(50, ink);
    return button;
  }

  static void TerminateOverlayProcess(Process proc) {
    if (proc == null) return;
    int overlayPid = 0;
    try { overlayPid = proc.Id; } catch {}
    try {
      if (!proc.HasExited) {
        try { proc.CloseMainWindow(); } catch {}
        try { proc.WaitForExit(350); } catch {}
        try { if (!proc.HasExited) proc.Kill(); } catch {}
        try { proc.WaitForExit(1500); } catch {}
      }
    } catch {}
    if (overlayPid != 0) Native.KillChildProcesses(overlayPid, "node.exe");
    try { proc.Dispose(); } catch {}
  }

  void StopOverlay() {
    StopOverlay(true);
  }

  void StopOverlay(bool wait) {
    Process old = overlay;
    overlay = null;
    if (old == null) return;
    if (wait) {
      TerminateOverlayProcess(old);
      return;
    }
    System.Threading.Thread cleaner = new System.Threading.Thread(delegate() {
      TerminateOverlayProcess(old);
    });
    cleaner.IsBackground = true;
    cleaner.Start();
  }

  void StartOverlay() {
    if (overlayStarting) return;
    overlayStarting = true;
    try {
      StopOverlay(false);
      string exe = Application.ExecutablePath;
      ProcessStartInfo psi = new ProcessStartInfo();
      psi.FileName = exe;
      psi.Arguments = "--overlay";
      psi.WorkingDirectory = root;
      psi.UseShellExecute = false;
      psi.CreateNoWindow = true;
      Process started = Process.Start(psi);
      overlay = started;
      System.Threading.Thread monitor = new System.Threading.Thread(delegate() {
        try {
          System.Threading.Thread.Sleep(800);
          if (overlay != started || started == null || !started.HasExited) return;
          int code = 0;
          try { code = started.ExitCode; } catch {}
          string detail = "查價器啟動後立刻結束，結束代碼 " + code + "。";
          string overlayLog = Path.Combine(root, "overlay-error.log");
          try {
            if (File.Exists(overlayLog)) detail = detail + "\r\n" + File.ReadAllText(overlayLog);
          } catch {}
          WriteStartupLog(detail);
          AppendLogAsync(detail);
        } catch {}
      });
      monitor.IsBackground = true;
      monitor.Start();
    } finally {
      overlayStarting = false;
    }
  }

  void DisposeUpdateClients() {
    if (updateClient != null) {
      try { updateClient.Dispose(); } catch {}
      updateClient = null;
    }
    if (updateDownload != null) {
      try { updateDownload.Dispose(); } catch {}
      updateDownload = null;
    }
  }

  static void EnableUpdateTls() {
    try { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12; } catch {}
  }

  static LauncherVersion ParseLauncherVersion(string raw) {
    if (string.IsNullOrEmpty(raw)) return null;
    string value = raw.Trim();
    if (value.Length > 0 && (value[0] == 'v' || value[0] == 'V')) value = value.Substring(1);
    string[] pieces = value.Split('.');
    if (pieces.Length != 3) return null;
    int[] nums = new int[3];
    for (int i = 0; i < 3; i++) {
      if (!Regex.IsMatch(pieces[i], @"^\d{1,9}$")) return null;
      nums[i] = int.Parse(pieces[i]);
    }
    LauncherVersion version = new LauncherVersion();
    version.Major = nums[0];
    version.Minor = nums[1];
    version.Patch = nums[2];
    version.Text = nums[0] + "." + nums[1] + "." + nums[2];
    return version;
  }

  static int CompareLauncherVersion(LauncherVersion left, LauncherVersion right) {
    if (left.Major != right.Major) return left.Major.CompareTo(right.Major);
    if (left.Minor != right.Minor) return left.Minor.CompareTo(right.Minor);
    return left.Patch.CompareTo(right.Patch);
  }

  LauncherVersion ReadInstalledVersion() {
    string path = Path.Combine(root, "VERSION.txt");
    if (!File.Exists(path)) return null;
    string text = File.ReadAllText(path);
    string first = Regex.Split(text, "\r?\n")[0];
    return ParseLauncherVersion(first);
  }

  void PlaceUpdateButton() {
    if (updateBtn == null) return;
    Size measured = TextRenderer.MeasureText(updateBtn.Text, updateBtn.Font);
    int width = Math.Max(78, measured.Width + 28);
    int maxWidth = Math.Max(78, ClientSize.Width - 16 - 176);
    if (width > maxWidth) width = maxWidth;
    updateBtn.Width = width;
    updateBtn.Height = 30;
    updateBtn.Top = 16;
    updateBtn.Left = ClientSize.Width - 16 - width;
  }

  void SetUpdateIdleStyle() {
    bool highlighted = updateAvailable != null;
    if (highlighted) {
      updateBtn.BackColor = jade;
      updateBtn.ForeColor = cream;
      updateBtn.BorderColor = Color.FromArgb(0, jade);
      updateBtn.HoverColor = jadeBright;
      updateBtn.PressedColor = inkSoft;
    } else {
      updateBtn.BackColor = Color.FromArgb(242, 255, 255, 255);
      updateBtn.ForeColor = jade;
      updateBtn.BorderColor = Color.FromArgb(80, jade);
      updateBtn.HoverColor = Color.FromArgb(255, 232, 240, 234);
      updateBtn.PressedColor = Color.FromArgb(255, 206, 222, 214);
    }
  }

  void SetUpdatePhase(string phase, int percent) {
    updatePhase = phase;
    if (phase == "checking") updateBtn.Text = "檢查中…";
    else if (phase == "downloading") updateBtn.Text = "下載中 " + percent + "%";
    else if (phase == "installing") updateBtn.Text = "安裝中…";
    else if (phase == "restarting") updateBtn.Text = "重新啟動中…";
    else {
      if (updateAvailable != null) updateBtn.Text = "更新至 " + updateAvailable.Version.Text;
      else updateBtn.Text = "更新";
    }
    bool idle = phase == "idle";
    updateBtn.Enabled = idle;
    SyncActionButtons();
    if (idle) SetUpdateIdleStyle();
    PlaceUpdateButton();
  }

  void ShowUpdateMessage(string title, string detail, bool warning) {
    updatePresenting = true;
    try {
      MessageBoxIcon icon = warning ? MessageBoxIcon.Warning : MessageBoxIcon.Information;
      MessageBox.Show(this, detail, title, MessageBoxButtons.OK, icon);
    } finally {
      updatePresenting = false;
    }
  }

  static string HttpErrorText(Exception errorValue) {
    Exception ex = errorValue;
    while (ex != null && ex.InnerException != null) ex = ex.InnerException;
    WebException web = ex as WebException;
    if (web != null && web.Response != null) {
      HttpWebResponse response = web.Response as HttpWebResponse;
      int code = response != null ? (int)response.StatusCode : 0;
      if (code == 403 || code == 429) return "GitHub 暫時限制了檢查次數，請稍後再試。";
      return "無法取得版本資訊（HTTP " + code + "）。";
    }
    if (ex != null && !string.IsNullOrEmpty(ex.Message)) return ex.Message;
    return "無法取得版本資訊。";
  }

  AvailableUpdate SelectAvailableUpdate(object json, LauncherVersion current) {
    IList releases = JsonUtil.AsList(json);
    AvailableUpdate best = null;
    for (int i = 0; i < releases.Count; i++) {
      object release = releases[i];
      if (JsonUtil.Bool(JsonUtil.Get(release, "draft")) || JsonUtil.Bool(JsonUtil.Get(release, "prerelease"))) continue;
      LauncherVersion version = ParseLauncherVersion(JsonUtil.Str(JsonUtil.Get(release, "tag_name")));
      if (version == null) continue;
      if (CompareLauncherVersion(version, current) <= 0) continue;
      if (best != null && CompareLauncherVersion(best.Version, version) >= 0) continue;
      object asset = null;
      IList assets = JsonUtil.AsList(JsonUtil.Get(release, "assets"));
      for (int a = 0; a < assets.Count; a++) {
        if (JsonUtil.Str(JsonUtil.Get(assets[a], "name")) == updateAsset) { asset = assets[a]; break; }
      }
      if (asset == null) continue;
      string state = JsonUtil.Str(JsonUtil.Get(asset, "state"));
      if (state.Length > 0 && state != "uploaded") continue;
      string urlText = JsonUtil.Str(JsonUtil.Get(asset, "browser_download_url"));
      Uri uri = null;
      try { uri = new Uri(urlText); } catch { uri = null; }
      string expectedPath = "/" + updateRepo + "/releases/download/" + JsonUtil.Str(JsonUtil.Get(release, "tag_name")) + "/" + updateAsset;
      long size = JsonUtil.Long(JsonUtil.Get(asset, "size"), 0);
      bool badPort = uri != null && uri.Port != 443 && uri.Port != -1;
      if (uri == null || uri.Scheme != "https" || uri.Host != "github.com" || !string.IsNullOrEmpty(uri.UserInfo) || badPort) {
        throw new InvalidOperationException("新版本的下載資訊無效，請稍後再試。");
      }
      if (!string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment)) throw new InvalidOperationException("新版本的下載資訊無效，請稍後再試。");
      string path = Uri.UnescapeDataString(uri.AbsolutePath);
      if (path != expectedPath) throw new InvalidOperationException("新版本的下載資訊無效，請稍後再試。");
      if (size <= 0 || size > 524288000) throw new InvalidOperationException("新版本的下載資訊無效，請稍後再試。");
      string digest = JsonUtil.Str(JsonUtil.Get(asset, "digest"));
      if (string.IsNullOrEmpty(digest) || !digest.StartsWith("sha256:")) throw new InvalidOperationException("新版本缺少檔案校驗資訊，請稍後再試。");
      string hash = digest.Substring(7).ToLowerInvariant();
      if (!Regex.IsMatch(hash, "^[0-9a-f]{64}$")) throw new InvalidOperationException("新版本的檔案校驗資訊無效。");
      string title = JsonUtil.Str(JsonUtil.Get(release, "name"));
      if (string.IsNullOrEmpty(title)) title = JsonUtil.Str(JsonUtil.Get(release, "tag_name"));
      best = new AvailableUpdate();
      best.Version = version;
      best.Tag = JsonUtil.Str(JsonUtil.Get(release, "tag_name"));
      best.Title = title;
      best.Url = uri.AbsoluteUri;
      best.Size = size;
      best.Sha256 = hash;
    }
    return best;
  }

  static string FileSha256(string path) {
    using (SHA256 sha = SHA256.Create())
    using (FileStream stream = File.OpenRead(path)) {
      byte[] hash = sha.ComputeHash(stream);
      StringBuilder builder = new StringBuilder(hash.Length * 2);
      for (int i = 0; i < hash.Length; i++) builder.Append(hash[i].ToString("x2"));
      return builder.ToString();
    }
  }

  static void TestUpdateZipPath(string name) {
    if (string.IsNullOrEmpty(name)) throw new InvalidOperationException("更新壓縮檔包含不安全的路徑。");
    string value = name.Replace('\\', '/');
    if (value.IndexOf('\0') >= 0) throw new InvalidOperationException("更新壓縮檔包含不安全的路徑。");
    if (value.StartsWith("/") || Regex.IsMatch(value, "^[A-Za-z]:")) throw new InvalidOperationException("更新壓縮檔包含不安全的路徑。");
    if (value.EndsWith("/")) value = value.TrimEnd('/');
    string[] parts = value.Split('/');
    if (parts[0] != updateFolder) throw new InvalidOperationException("更新壓縮檔包含不安全的路徑。");
    for (int i = 0; i < parts.Length; i++) {
      if (string.IsNullOrEmpty(parts[i]) || parts[i] == "." || parts[i] == "..") throw new InvalidOperationException("更新壓縮檔包含不安全的路徑。");
    }
    if (parts.Length >= 2) {
      string top = parts[1];
      if ((top.StartsWith(".") && top != ".gitignore") || top == "dist") {
        throw new InvalidOperationException("更新壓縮檔包含不允許的檔案：" + top);
      }
    }
    for (int i = 0; i < parts.Length; i++) {
      string lower = parts[i].ToLowerInvariant();
      if (lower == ".git" || lower.Contains(".ggpk") || lower == "poe2_production_config.ini" || lower.StartsWith(".poe2-update")) {
        throw new InvalidOperationException("更新壓縮檔包含不允許的檔案：" + parts[i]);
      }
    }
  }

  void TestUpdateArchive(string zipPath, AvailableUpdate update) {
    FileInfo info = new FileInfo(zipPath);
    if (info.Length != update.Size) throw new InvalidOperationException("下載的更新檔大小不符，未變更任何檔案。");
    string hash = FileSha256(zipPath);
    if (hash != update.Sha256) throw new InvalidOperationException("下載的更新檔校驗失敗，未變更任何檔案。請重新檢查更新。");
    using (ZipArchive zip = ZipFile.OpenRead(zipPath)) {
      Dictionary<string, bool> seen = new Dictionary<string, bool>();
      long total = 0;
      foreach (ZipArchiveEntry entry in zip.Entries) {
        TestUpdateZipPath(entry.FullName);
        string key = entry.FullName.Replace('\\', '/').TrimEnd('/').ToLowerInvariant();
        if (seen.ContainsKey(key)) throw new InvalidOperationException("更新壓縮檔格式無效。");
        seen[key] = true;
        total += entry.Length;
        if (total > 1073741824) throw new InvalidOperationException("更新壓縮檔格式無效。");
      }
    }
  }

  string ExpandUpdateArchive(string zipPath, string work) {
    string extracted = Path.Combine(work, "extracted");
    Directory.CreateDirectory(extracted);
    ZipFile.ExtractToDirectory(zipPath, extracted);
    string[] children = Directory.GetFileSystemEntries(extracted);
    if (children.Length != 1 || !Directory.Exists(children[0]) || Path.GetFileName(children[0]) != updateFolder) {
      throw new InvalidOperationException("更新壓縮檔的資料夾結構不正確。");
    }
    return children[0];
  }

  void TestUpdatePackage(string package, AvailableUpdate update) {
    string[] required = new string[] { "VERSION.txt", "apply.mjs", exeName, "啟動.bat", Path.Combine("runtime", "node.exe") };
    for (int i = 0; i < required.Length; i++) {
      string path = Path.Combine(package, required[i]);
      if (!File.Exists(path)) throw new InvalidOperationException("更新內容缺少檔案：" + required[i]);
    }
    string text = File.ReadAllText(Path.Combine(package, "VERSION.txt"));
    string first = Regex.Split(text, "\r?\n")[0];
    LauncherVersion version = ParseLauncherVersion(first);
    if (version == null || CompareLauncherVersion(version, update.Version) != 0) {
      throw new InvalidOperationException("更新內容的版本與發布版本不一致。");
    }
  }

  void WriteUpdateHelper(string helperPath) {
    string[] lines = new string[] {
      "param([int]$WaitPid, [string]$ToolRoot, [string]$PackageRoot, [string]$WorkRoot)",
      "$ErrorActionPreference = 'Stop'",
      "function Write-UpdateLog([string]$text) {",
      "  try {",
      "    $log = Join-Path $env:TEMP 'PoE2WinEffects-update.log'",
      "    $line = \"$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text`r`n\"",
      "    [System.IO.File]::AppendAllText($log, $line, (New-Object System.Text.UTF8Encoding $true))",
      "  } catch {}",
      "}",
      "try {",
      "  $deadline = (Get-Date).AddMinutes(2)",
      "  while (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) {",
      "    if ((Get-Date) -gt $deadline) { throw '等待啟動器結束逾時。' }",
      "    Start-Sleep -Milliseconds 200",
      "  }",
      "  Start-Sleep -Milliseconds 500",
      "  $toolFull = [System.IO.Path]::GetFullPath($ToolRoot).TrimEnd('\\')",
      "  $packageFull = [System.IO.Path]::GetFullPath($PackageRoot).TrimEnd('\\')",
      "  if (-not (Test-Path -LiteralPath $toolFull -PathType Container)) { throw '找不到工具資料夾。' }",
      "  if (-not (Test-Path -LiteralPath $packageFull -PathType Container)) { throw '找不到更新內容。' }",
      "  $files = @(Get-ChildItem -LiteralPath $packageFull -Recurse -Force -File)",
      "  foreach ($file in $files) {",
      "    $relative = $file.FullName.Substring($packageFull.Length).TrimStart('\\')",
      "    if ($relative -match '(^|\\\\)\\.\\.(\\\\|$)') { throw '更新內容包含不安全的路徑。' }",
      "    $destination = [System.IO.Path]::GetFullPath((Join-Path $toolFull $relative))",
      "    if (-not $destination.StartsWith($toolFull + '\\', [System.StringComparison]::OrdinalIgnoreCase)) {",
      "      throw '更新只能寫入工具資料夾。'",
      "    }",
      "    $parent = Split-Path -Parent $destination",
      "    if (-not (Test-Path -LiteralPath $parent)) { New-Item -ItemType Directory -Force -Path $parent | Out-Null }",
      "    $copied = $false",
      "    for ($i = 0; $i -lt 20; $i++) {",
      "      try {",
      "        Copy-Item -LiteralPath $file.FullName -Destination $destination -Force",
      "        $copied = $true",
      "        break",
      "      } catch {",
      "        Start-Sleep -Milliseconds 250",
      "      }",
      "    }",
      "    if (-not $copied) { throw \"無法取代檔案：$relative\" }",
      "  }",
      "  $launcher = Join-Path $toolFull 'PoE2Launcher.exe'",
      "  Start-Process -FilePath $launcher -WorkingDirectory $toolFull",
      "  try { if ($WorkRoot -and (Test-Path -LiteralPath $WorkRoot)) { Remove-Item -LiteralPath $WorkRoot -Recurse -Force -ErrorAction SilentlyContinue } } catch {}",
      "} catch {",
      "  Write-UpdateLog $_.Exception.Message",
      "  try {",
      "    $launcher = Join-Path $ToolRoot 'PoE2Launcher.exe'",
      "    if (Test-Path -LiteralPath $launcher) {",
      "      Start-Process -FilePath $launcher -WorkingDirectory $ToolRoot",
      "    }",
      "  } catch {}",
      "}"
    };
    File.WriteAllText(helperPath, string.Join("\r\n", lines) + "\r\n", new UTF8Encoding(true));
  }

  void CompleteUpdateCheck(DownloadStringCompletedEventArgs async) {
    if (IsDisposed) return;
    bool manual = updateManual;
    try {
      if (async.Error != null) throw async.Error;
      if (async.Cancelled) throw new InvalidOperationException("檢查更新已取消。");
      LauncherVersion current = updateCurrent;
      if (current == null) throw new InvalidOperationException("無法讀取目前的啟動器版本。");
      object json = JsonUtil.Parse(async.Result);
      AvailableUpdate update = SelectAvailableUpdate(json, current);
      updateAvailable = update;
      SetUpdatePhase("idle", 0);
      if (update != null) {
        if (!manual && busy) {
          pendingUpdateOffer = update;
          pendingUpdateCurrent = current;
          return;
        }
        if (IsDisposed || updatePhase != "idle" || updatePresenting) return;
        OfferAvailableUpdate(update, current);
      } else if (manual) {
        ShowUpdateMessage("目前已是最新版本", "目前版本：" + current.Text, false);
      }
    } catch (Exception ex) {
      updateAvailable = null;
      SetUpdatePhase("idle", 0);
      if (manual) {
        string detail = HttpErrorText(ex);
        ShowUpdateMessage("檢查更新失敗", detail, true);
      }
    } finally {
      if (updateClient != null) {
        try { updateClient.Dispose(); } catch {}
        updateClient = null;
      }
    }
  }

  void OfferAvailableUpdate(AvailableUpdate update, LauncherVersion current) {
    updatePresenting = true;
    bool accepted = false;
    try {
      PoeForm dialog = new PoeForm();
      dialog.SuspendLayout();
      dialog.Text = "發現新版本 " + update.Version.Text;
      dialog.AutoScaleMode = AutoScaleMode.None;
      dialog.ClientSize = new Size(420, 230);
      dialog.StartPosition = FormStartPosition.CenterParent;
      dialog.FormBorderStyle = FormBorderStyle.FixedDialog;
      dialog.MaximizeBox = false;
      dialog.MinimizeBox = false;
      dialog.BackColor = page;
      dialog.Font = fonts.Ui(10);
      dialog.ForeColor = ink;

      Label heading = new Label();
      heading.Text = "發現新版本 " + update.Version.Text;
      heading.Font = fonts.Button(12);
      heading.ForeColor = ink;
      heading.BackColor = page;
      heading.Left = 20; heading.Top = 16; heading.Width = 380; heading.Height = 28;
      dialog.Controls.Add(heading);

      Label detail = new Label();
      List<string> lines = new List<string>();
      lines.Add("目前版本：" + current.Text);
      if (!string.IsNullOrEmpty(update.Title)) lines.Add("更新內容：" + update.Title);
      lines.Add("啟動器會自動下載並安裝更新，完成後重新開啟。已儲存的自訂設定會保留。");
      detail.Text = string.Join("\r\n\r\n", lines.ToArray());
      detail.Font = fonts.Ui(9);
      detail.ForeColor = inkSoft;
      detail.BackColor = page;
      detail.Left = 20; detail.Top = 50; detail.Width = 380; detail.Height = 110;
      dialog.Controls.Add(detail);

      PoeRoundButton later = new PoeRoundButton();
      later.Text = "稍後";
      later.Left = 176; later.Top = 176; later.Width = 88; later.Height = 34;
      later.Radius = 14;
      later.BackColor = Color.FromArgb(236, 255, 255, 255);
      later.ForeColor = ink;
      later.BorderColor = Color.FromArgb(50, ink);
      later.HoverColor = Color.FromArgb(255, 232, 240, 234);
      later.PressedColor = Color.FromArgb(255, 198, 216, 208);
      later.Font = fonts.Button(10);
      later.Click += delegate { dialog.DialogResult = DialogResult.Cancel; dialog.Close(); };
      dialog.Controls.Add(later);

      PoeRoundButton now = new PoeRoundButton();
      now.Text = "立即更新";
      now.Left = 272; now.Top = 176; now.Width = 128; now.Height = 34;
      now.Radius = 14;
      now.BackColor = brass;
      now.ForeColor = cream;
      now.HoverColor = brassDeep;
      now.PressedColor = Color.FromArgb(0x74, 0x54, 0x1e);
      now.Font = fonts.Button(10);
      now.Click += delegate { dialog.DialogResult = DialogResult.OK; dialog.Close(); };
      dialog.Controls.Add(now);

      dialog.ResumeLayout(false);
      accepted = dialog.ShowDialog(this) == DialogResult.OK;
      dialog.Dispose();
    } finally {
      updatePresenting = false;
    }
    if (accepted) StartUpdateInstall(update);
  }

  void StartUpdateCheck(bool manual) {
    if (updatePhase != "idle" || updatePresenting) return;
    if (manual && busy) {
      ShowUpdateMessage("暫時無法更新", "請等目前的操作完成後，再按右上角的更新按鈕。", true);
      return;
    }
    LauncherVersion current = ReadInstalledVersion();
    if (current == null) {
      if (manual) ShowUpdateMessage("檢查更新失敗", "無法讀取目前的啟動器版本。", true);
      return;
    }
    updateManual = manual;
    updateCurrent = current;
    SetUpdatePhase("checking", 0);
    try {
      EnableUpdateTls();
      if (updateClient != null) { try { updateClient.Dispose(); } catch {} }
      WebClient client = new WebClient();
      client.Encoding = Encoding.UTF8;
      client.Headers.Add("User-Agent", "PoE2-Win-ZhHant-Launcher");
      client.Headers.Add("Accept", "application/vnd.github+json");
      client.CachePolicy = new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);
      client.DownloadStringCompleted += delegate(object sender, DownloadStringCompletedEventArgs e) {
        CompleteUpdateCheck(e);
      };
      updateClient = client;
      string url = "https://api.github.com/repos/" + updateRepo + "/releases?per_page=30";
      client.DownloadStringAsync(new Uri(url));
    } catch (Exception ex) {
      SetUpdatePhase("idle", 0);
      if (manual) ShowUpdateMessage("檢查更新失敗", ex.Message, true);
    }
  }

  void InvokeUpdateButton() {
    if (updatePhase != "idle") return;
    if (updateAvailable != null) {
      if (busy) {
        ShowUpdateMessage("暫時無法更新", "請等目前的操作完成後，再按右上角的更新按鈕。", true);
        return;
      }
      pendingUpdateOffer = null;
      pendingUpdateCurrent = null;
      LauncherVersion current = ReadInstalledVersion();
      if (current == null) current = updateCurrent;
      if (current != null) OfferAvailableUpdate(updateAvailable, current);
      return;
    }
    StartUpdateCheck(true);
  }

  void CompleteUpdateDownload(AsyncCompletedEventArgs async) {
    if (IsDisposed) return;
    AvailableUpdate update = updateAvailable;
    try {
      if (async.Error != null) throw async.Error;
      if (async.Cancelled) throw new InvalidOperationException("下載更新檔未完成。");
      if (update == null || string.IsNullOrEmpty(updateWork)) throw new InvalidOperationException("下載更新檔未完成。");
      SetUpdatePhase("installing", 0);
      string zipPath = Path.Combine(updateWork, "download.zip");
      TestUpdateArchive(zipPath, update);
      string package = ExpandUpdateArchive(zipPath, updateWork);
      TestUpdatePackage(package, update);
      LauncherVersion current = ReadInstalledVersion();
      if (current != null && CompareLauncherVersion(update.Version, current) <= 0) {
        throw new InvalidOperationException("這個工具資料夾已經是相同或較新的版本，請重新檢查更新。");
      }
      StopOverlay();
      string helper = Path.Combine(updateWork, "apply-update.ps1");
      WriteUpdateHelper(helper);
      string powershell = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      ProcessStartInfo psi = new ProcessStartInfo();
      psi.FileName = powershell;
      psi.Arguments = "-NoProfile -STA -ExecutionPolicy Bypass -File " + QuoteArg(helper)
        + " -WaitPid " + Process.GetCurrentProcess().Id
        + " -ToolRoot " + QuoteArg(root)
        + " -PackageRoot " + QuoteArg(package)
        + " -WorkRoot " + QuoteArg(updateWork);
      psi.WorkingDirectory = Path.GetTempPath();
      psi.UseShellExecute = false;
      psi.CreateNoWindow = true;
      Process.Start(psi);
      SetUpdatePhase("restarting", 0);
      Close();
    } catch (Exception ex) {
      string detail = HttpErrorText(ex);
      if (!string.IsNullOrEmpty(updateWork) && Directory.Exists(updateWork)) {
        try { Directory.Delete(updateWork, true); } catch {}
      }
      updateWork = null;
      SetUpdatePhase("idle", 0);
      WriteLog("更新失敗：" + detail);
      ShowUpdateMessage("更新失敗", detail, true);
    } finally {
      if (updateDownload != null) {
        try { updateDownload.Dispose(); } catch {}
        updateDownload = null;
      }
    }
  }

  void StartUpdateInstall(AvailableUpdate update) {
    if (updatePhase != "idle") return;
    if (busy) {
      ShowUpdateMessage("暫時無法更新", "請等目前的操作完成後，再按右上角的更新按鈕。", true);
      return;
    }
    try {
      string work = Path.Combine(Path.GetTempPath(), "PoE2WinEffects-update-" + Guid.NewGuid().ToString());
      Directory.CreateDirectory(work);
      updateWork = work;
      updateAvailable = update;
      SetUpdatePhase("downloading", 0);
      WriteLog("—— 開始下載更新：" + update.Version.Text + " ——");
      EnableUpdateTls();
      WebClient client = new WebClient();
      client.Headers.Add("User-Agent", "PoE2-Win-ZhHant-Launcher");
      client.DownloadProgressChanged += delegate(object sender, DownloadProgressChangedEventArgs e) {
        if (updatePhase == "downloading") {
          int percent = e.ProgressPercentage;
          if (percent < 0) percent = 0;
          if (percent > 100) percent = 100;
          SetUpdatePhase("downloading", percent);
        }
      };
      client.DownloadFileCompleted += delegate(object sender, AsyncCompletedEventArgs e) {
        CompleteUpdateDownload(e);
      };
      updateDownload = client;
      client.DownloadFileAsync(new Uri(update.Url), Path.Combine(work, "download.zip"));
    } catch (Exception ex) {
      if (!string.IsNullOrEmpty(updateWork) && Directory.Exists(updateWork)) {
        try { Directory.Delete(updateWork, true); } catch {}
      }
      updateWork = null;
      SetUpdatePhase("idle", 0);
      ShowUpdateMessage("更新失敗", ex.Message, true);
    }
  }
}
