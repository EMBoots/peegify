using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

namespace Peegify
{
    internal static class Native
    {
        public const int WM_NCCALCSIZE = 0x83, WM_NCLBUTTONDOWN = 0xA1, HTTOP = 12, HTTOPLEFT = 13, HTTOPRIGHT = 14;
        private const int SM_CYSIZEFRAME = 33, SM_CXPADDEDBORDER = 92;
        public static readonly int WM_SHOWME = RegisterWindowMessage("Peegify.ShowMe");

        [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")] public static extern bool ReleaseCapture();
        [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
        public const int SW_HIDE = 0, SW_SHOWMINNOACTIVE = 7;
        [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
        [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
        [DllImport("kernel32.dll")] private static extern IntPtr OpenProcess(int access, bool inherit, int pid);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool QueryFullProcessImageName(IntPtr p, int flags, StringBuilder name, ref int size);
        [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] private static extern bool AllowSetForegroundWindow(int pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int RegisterWindowMessage(string s);
        [DllImport("user32.dll")] private static extern int GetSystemMetricsForDpi(int i, uint dpi);
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern int SetCurrentProcessExplicitAppUserModelID(string id);
        [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);

        public static IEnumerable<IntPtr> Windows(string cls)
        {
            List<IntPtr> all = new List<IntPtr>();
            for (IntPtr h = IntPtr.Zero; all.Count < 500 && (h = FindWindowEx(IntPtr.Zero, h, cls, null)) != IntPtr.Zero; ) all.Add(h);
            return all;
        }

        public static bool IsSpotify(IntPtr window)
        {
            int pid;
            if (GetWindowThreadProcessId(window, out pid) == 0) return false;
            IntPtr p = OpenProcess(0x1000, false, pid); // only allowed to ask for its name
            if (p == IntPtr.Zero) return false;
            try
            {
                StringBuilder name = new StringBuilder(1024);
                int size = name.Capacity;
                return QueryFullProcessImageName(p, 0, name, ref size) && string.Equals(name.ToString(), Cli.AppPath, StringComparison.OrdinalIgnoreCase);
            }
            finally { CloseHandle(p); }
        }

        public static int FrameHeight(int dpi)
        {
            return GetSystemMetricsForDpi(SM_CYSIZEFRAME, (uint)dpi) + GetSystemMetricsForDpi(SM_CXPADDEDBORDER, (uint)dpi);
        }

        public static void DarkFrame(IntPtr h)
        {
            int on = 1, round = 2, border = 0x002b2b2b; // Windows 10 ignores the last two
            DwmSetWindowAttribute(h, 20, ref on, 4);
            DwmSetWindowAttribute(h, 33, ref round, 4);
            DwmSetWindowAttribute(h, 34, ref border, 4);
        }

        public static void ShowExisting()
        {
            AllowSetForegroundWindow(-1);
            PostMessage((IntPtr)0xffff, WM_SHOWME, IntPtr.Zero, IntPtr.Zero);
        }
    }
}
