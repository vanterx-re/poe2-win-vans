using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Native {
  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  public const uint SWP_NOSIZE = 0x0001;
  public const uint SWP_NOMOVE = 0x0002;
  public const uint SWP_NOACTIVATE = 0x0010;
  public const uint SWP_SHOWWINDOW = 0x0040;
  public const int SW_SHOWNOACTIVATE = 4;
  const uint TH32CS_SNAPPROCESS = 0x00000002;

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32 {
    public uint dwSize;
    public uint cntUsage;
    public uint th32ProcessID;
    public IntPtr th32DefaultHeapID;
    public uint th32ModuleID;
    public uint cntThreads;
    public uint th32ParentProcessID;
    public int pcPriClassBase;
    public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
    public string szExeFile;
  }

  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern int GetClipboardSequenceNumber();
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "Process32FirstW")]
  static extern bool Process32First(IntPtr hSnapshot, ref PROCESSENTRY32 lppe);
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "Process32NextW")]
  static extern bool Process32Next(IntPtr hSnapshot, ref PROCESSENTRY32 lppe);
  [DllImport("kernel32.dll", SetLastError = true)]
  static extern bool CloseHandle(IntPtr hObject);

  public static bool KeyDown(int code) {
    return (GetAsyncKeyState(code) & 0x8000) != 0;
  }

  public static void KillChildProcesses(int parentPid, string exeName) {
    if (parentPid <= 0) return;
    IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return;
    try {
      PROCESSENTRY32 pe = new PROCESSENTRY32();
      pe.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32));
      if (!Process32First(snap, ref pe)) return;
      do {
        if ((int)pe.th32ParentProcessID == parentPid &&
            string.Equals(pe.szExeFile, exeName, StringComparison.OrdinalIgnoreCase)) {
          try {
            using (Process child = Process.GetProcessById((int)pe.th32ProcessID)) {
              if (!child.HasExited) child.Kill();
            }
          } catch {}
        }
      } while (Process32Next(snap, ref pe));
    } finally {
      CloseHandle(snap);
    }
  }
}

sealed class NodePipe {
  public readonly ConcurrentQueue<string> Lines = new ConcurrentQueue<string>();
  public readonly ConcurrentQueue<string> Errors = new ConcurrentQueue<string>();
  Thread outputThread;
  Thread errorThread;

  public void Start(StreamReader output, StreamReader error) {
    outputThread = StartOne(output, Lines);
    errorThread = StartOne(error, Errors);
  }

  static Thread StartOne(StreamReader reader, ConcurrentQueue<string> queue) {
    Thread thread = new Thread(delegate() {
      try {
        string line;
        while ((line = reader.ReadLine()) != null) queue.Enqueue(line);
      } catch {}
    });
    thread.IsBackground = true;
    thread.Start();
    return thread;
  }

  public void Stop() {
    try { if (outputThread != null) outputThread.Join(1500); } catch {}
    try { if (errorThread != null) errorThread.Join(1500); } catch {}
    outputThread = null;
    errorThread = null;
  }

  public static void WriteLine(Stream stdin, string text) {
    byte[] bytes = Encoding.UTF8.GetBytes(text + "\n");
    stdin.Write(bytes, 0, bytes.Length);
    stdin.Flush();
  }

  public void TrimErrors(int keep) {
    string drop;
    while (Errors.Count > keep) Errors.TryDequeue(out drop);
  }
}
