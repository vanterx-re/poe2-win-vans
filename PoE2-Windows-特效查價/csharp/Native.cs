using System;
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Native {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern int GetClipboardSequenceNumber();
  [DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow();
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, string lParam);

  public static bool KeyDown(int code) {
    return (GetAsyncKeyState(code) & 0x8000) != 0;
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
