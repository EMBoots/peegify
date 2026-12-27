// Talks to spotify_cli.exe, the control tool Spotify ships next to its own app.
// Nothing here touches Spotify's files, which is why Spotify updates have nothing of ours to break.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Peegify
{
    internal sealed class CliResult
    {
        public int Code;
        public string Out;
        public string Err;
    }

    internal static class Cli
    {
        // the page can only run these; anything else is refused
        private static readonly HashSet<string> Allowed = new HashSet<string> {
            "play", "pause", "resume", "next", "previous", "seek", "shuffle", "repeat", "volume", "now-playing",
            "devices", "queue", "search", "lookup", "library", "playlist", "folder", "history", "me", "status", "version", "open", "navigate"
        };
        // measured on CLI 1.3.14: with 5 at once, about one playlist read in six never returns; with 3, none
        private static readonly SemaphoreSlim Slots = new SemaphoreSlim(3);
        private const int TimeoutMs = 25000, ReadTimeoutMs = 9000, ShortTimeoutMs = 2500;

        public static string Folder
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Spotify"); }
        }
        public static string CliPath { get { return Path.Combine(Folder, "spotify_cli.exe"); } }
        public static string AppPath { get { return Path.Combine(Folder, "Spotify.exe"); } }

        public static bool SpotifyRunning()
        {
            Process[] all = Process.GetProcessesByName("Spotify");
            foreach (Process p in all) p.Dispose();
            return all.Length > 0;
        }

        public static void StartSpotify()
        {
            if (SpotifyRunning() || !File.Exists(AppPath)) return;
            ProcessStartInfo info = new ProcessStartInfo(AppPath, "--minimized");
            info.UseShellExecute = false;
            info.WorkingDirectory = Folder;
            using (Process.Start(info)) { }
        }

        // The streaming quality you picked in Spotify, from its settings file (only read): 0 automatic, 1 low, 2 normal, 3 high,
        // 4 very high, 5 lossless, 6 and up better lossless. -1 when it is not there.
        public static int Quality(string user)
        {
            try
            {
                string file = null;
                foreach (string dir in Directory.GetDirectories(Path.Combine(Folder, "Users")))
                    if (string.Equals(Path.GetFileName(dir), user + "-user", StringComparison.OrdinalIgnoreCase)) file = Path.Combine(dir, "prefs");
                if (file == null || !File.Exists(file)) return -1;
                using (FileStream s = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                using (StreamReader r = new StreamReader(s)) return QualityIn(r.ReadToEnd());
            }
            catch (IOException) { return -1; }
            catch (UnauthorizedAccessException) { return -1; }
        }

        internal static int QualityIn(string prefs)
        {
            foreach (string key in new[] { "audio.play_bitrate_non_metered_enumeration=", "audio.play_bitrate_enumeration=" })
                foreach (string line in prefs.Split('\n'))
                {
                    int n;
                    if (line.StartsWith(key, StringComparison.Ordinal) && int.TryParse(line.Substring(key.Length).Trim(), out n)) return n;
                }
            return prefs.Length > 0 ? 0 : -1;      // Spotify only writes it down once you change it
        }

        public static async Task<CliResult> Run(IList<string> args)
        {
            if (args.Count == 0 || !Allowed.Contains(args[0])) throw new InvalidOperationException("Command not allowed");
            if (!File.Exists(CliPath)) throw new FileNotFoundException("spotify_cli.exe was not found. Update the Spotify desktop app.");
            await Slots.WaitAsync().ConfigureAwait(false);
            try
            {
                // asking again is only safe for commands that change nothing
                if (IsRead(args))
                {
                    // a read that hangs never recovers, and a short list normally takes 0.3 seconds
                    foreach (int wait in IsShort(args) ? new[] { ShortTimeoutMs, ShortTimeoutMs } : new[] { ReadTimeoutMs })
                    {
                        try { return await Task.Run(() => RunNow(args, wait)).ConfigureAwait(false); }
                        catch (TimeoutException) { }
                    }
                }
                return await Task.Run(() => RunNow(args, TimeoutMs)).ConfigureAwait(false);
            }
            finally { Slots.Release(); }
        }

        internal static bool IsShort(IList<string> args)
        {
            int at = args.IndexOf("--limit"), n;
            return args[0] == "playlist" && at > 0 && at + 1 < args.Count && int.TryParse(args[at + 1], out n) && n <= 100;
        }

        private static bool IsRead(IList<string> args)
        {
            string sub = args.Count > 1 ? args[1] : "";
            switch (args[0])
            {
                case "search": case "lookup": case "now-playing": case "history": case "me": case "status": case "version": return true;
                case "devices": case "queue": case "folder": return sub == "list";
                case "library": return sub == "list" || sub == "contains";
                case "playlist": return sub == "get";
            }
            return false;
        }

        private static CliResult RunNow(IList<string> args, int timeout)
        {
            StringBuilder line = new StringBuilder();
            foreach (string a in args) { if (line.Length > 0) line.Append(' '); line.Append(Quote(a)); }
            ProcessStartInfo info = new ProcessStartInfo(CliPath, line.ToString());
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.StandardOutputEncoding = Encoding.UTF8;
            info.StandardErrorEncoding = Encoding.UTF8;
            using (Process p = Process.Start(info))
            {
                Task<string> o = p.StandardOutput.ReadToEndAsync();
                Task<string> e = p.StandardError.ReadToEndAsync();
                if (!p.WaitForExit(timeout))
                {
                    try { p.Kill(); } catch (InvalidOperationException) { }
                    throw new TimeoutException("Spotify took too long to answer");
                }
                return new CliResult { Code = p.ExitCode, Out = o.Result, Err = e.Result.Trim() };
            }
        }

        // the quoting rules of CommandLineToArgvW: backslashes only matter in front of a quote
        internal static string Quote(string arg)
        {
            if (arg.Length > 0 && arg.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return arg;
            StringBuilder s = new StringBuilder("\"");
            int slashes = 0;
            foreach (char c in arg)
            {
                if (c == '\\') { slashes++; continue; }
                if (c == '"') s.Append('\\', slashes * 2 + 1); else s.Append('\\', slashes);
                slashes = 0;
                s.Append(c);
            }
            return s.Append('\\', slashes * 2).Append('"').ToString();
        }
    }
}
