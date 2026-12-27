using System;
using System.IO;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("Peegify")]
[assembly: AssemblyProduct("Peegify")]
[assembly: AssemblyCompany("EMBoots")]
[assembly: AssemblyVersion(Peegify.Program.Version + ".0")]
[assembly: AssemblyFileVersion(Peegify.Program.Version + ".0")]

namespace Peegify
{
    internal static class Program
    {
        // The one place the version is written. A release tag has to match it (v + this).
        public const string Version = "0.4.3";

        [STAThread]
        private static void Main()
        {
            bool first;
            using (Mutex one = new Mutex(true, MutexName, out first))
            {
                if (!first) { Native.ShowExisting(); return; }
                Native.SetCurrentProcessExplicitAppUserModelID("EMBoots.Peegify"); // the same as the shortcut's, so pins and windows group
                Updates updates = new Updates(DataFolder);
                if (updates.InstallAtStart()) return;
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.ThreadException += (s, e) => Log(e.Exception);
                AppDomain.CurrentDomain.UnhandledException += (s, e) => Log(e.ExceptionObject as Exception);
                Application.Run(new MainForm(updates));
                if (InstallOnExit) updates.Install();
                GC.KeepAlive(one);
            }
        }

        internal static bool InstallOnExit;

        // the installer waits for this name to go away. A test copy with its own data folder can run next to the real one.
        private static string MutexName
        {
            get
            {
                string test = Environment.GetEnvironmentVariable("PEEGIFY_DATA");
                return string.IsNullOrEmpty(test) ? "Peegify.SingleInstance" : "Peegify.Test." + (uint)test.ToLowerInvariant().GetHashCode();
            }
        }

        // %LOCALAPPDATA%\Peegify, unless there is a "data" folder next to the exe: then that one, so a copy can be portable
        internal static readonly string DataFolder = FindData();
        private static string FindData()
        {
            string test = Environment.GetEnvironmentVariable("PEEGIFY_DATA");
            if (!string.IsNullOrEmpty(test)) return test;
            string near = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "data");
            return Directory.Exists(near) ? near : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Peegify");
        }

        internal static void Log(Exception e)
        {
            if (e == null) return;
            try
            {
                Directory.CreateDirectory(DataFolder);
                File.AppendAllText(Path.Combine(DataFolder, "error.log"), DateTime.Now.ToString("s") + " " + e + Environment.NewLine);
            }
            catch (IOException) { }
        }
    }
}
