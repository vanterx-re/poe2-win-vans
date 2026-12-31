using System;
using System.IO;
using System.Text;
using System.Windows.Forms;

static class Program {
  [STAThread]
  static int Main(string[] args) {
    bool overlay = false;
    if (args != null) {
      for (int i = 0; i < args.Length; i++) {
        if (string.Equals(args[i], "--overlay", StringComparison.OrdinalIgnoreCase)) overlay = true;
      }
    }
    string root = FindRoot();
    try {
      Application.EnableVisualStyles();
      Application.SetCompatibleTextRenderingDefault(false);
      if (overlay) OverlayApp.Run(root);
      else LauncherApp.Run(root);
      return 0;
    } catch (Exception ex) {
      string detail = ex.Message;
      if (!string.IsNullOrEmpty(ex.StackTrace)) detail = detail + "\r\n" + ex.StackTrace;
      try {
        string log = Path.Combine(root, overlay ? "overlay-error.log" : "launcher-error.log");
        File.WriteAllText(log, detail + "\r\n", new UTF8Encoding(true));
      } catch {}
      try {
        MessageBox.Show(ex.Message, overlay ? "PoE2 查價啟動失敗" : "PoE2 啟動失敗");
      } catch {
        try { Console.Error.WriteLine(detail); } catch {}
      }
      return 1;
    }
  }

  static string FindRoot() {
    string dir = AppDomain.CurrentDomain.BaseDirectory;
    if (!string.IsNullOrEmpty(dir)) return dir.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
    return Environment.CurrentDirectory;
  }
}
