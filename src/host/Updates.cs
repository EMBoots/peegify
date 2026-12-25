// Updates, the way Peeg Browser does them: check, download in the background, "Restart to update".
//
// A new version is a GitHub release of EMBoots/peegify. Its installer has to match the release's SHA256SUMS.txt
// before it is kept, and again right before it runs.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Peegify
{
    internal sealed class Release
    {
        public string Version, SetupUrl, SumsUrl;
        public string FileName { get { return "Peegify-" + Version + "-setup.exe"; } }
    }

    internal sealed class Updates
    {
        public const string Repo = "EMBoots/peegify";
        private const string Site = "https://github.com/" + Repo + "/releases/";
        private readonly string folder, stateFile;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private readonly SemaphoreSlim one = new SemaphoreSlim(1);
        private Timer timer;

        // idle | checking | uptodate | available | downloading | ready | error
        public string Phase = "idle", Latest = "", Message = "", Setup = "", Hash = "", Tried = "";
        public int Percent;
        public event Action Changed;

        public Updates(string dataFolder)
        {
            folder = Path.Combine(dataFolder, "updates");
            stateFile = Path.Combine(folder, "state.json");
            // this compiler builds for an old .NET version, whose default is too old for GitHub
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            Load();
        }

        // only a copy the installer put there can be replaced by the installer
        public static bool Installed
        {
            get { return TestApi != null || File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "unins000.exe")); }
        }
        private static string TestApi { get { return Environment.GetEnvironmentVariable("PEEGIFY_RELEASES_API"); } }

        // ------------------------------------------------------------ what is known, kept between starts
        private void Load()
        {
            try
            {
                if (!File.Exists(stateFile)) return;
                Dictionary<string, object> d = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(stateFile));
                Latest = Text(d, "latest"); Setup = Text(d, "setup"); Hash = Text(d, "hash"); Tried = Text(d, "tried");
            }
            catch (Exception ex) { Program.Log(ex); } // a damaged file only means checking again
            if (Setup.Length > 0 && File.Exists(Setup) && Newer(Latest, Program.Version)) { Phase = "ready"; return; }
            Setup = Hash = "";
        }
        private static string Text(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

        private void Save()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["latest"] = Latest; d["setup"] = Setup; d["hash"] = Hash; d["tried"] = Tried;
            try { Directory.CreateDirectory(folder); File.WriteAllText(stateFile, json.Serialize(d)); }
            catch (Exception ex) { Program.Log(ex); }
        }

        private void Set(string phase, string message)
        {
            Phase = phase; Message = message;
            Action handler = Changed;
            if (handler != null) handler();
        }

        public Dictionary<string, object> State()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["phase"] = Phase; d["latest"] = Latest; d["message"] = Message; d["percent"] = Percent;
            d["version"] = Program.Version; d["installed"] = Installed;
            return d;
        }

        // ------------------------------------------------------------ check
        // shortly after the start, then every 6 hours, or 10 minutes after a check that failed
        public void Start()
        {
            if (!Installed) return;
            timer = new Timer(async _ =>
            {
                await Check();
                timer.Change(Phase == "error" ? TimeSpan.FromMinutes(10) : TimeSpan.FromHours(6), Timeout.InfiniteTimeSpan);
            }, null, TimeSpan.FromSeconds(TestApi != null ? 1 : 12), Timeout.InfiniteTimeSpan);
        }

        public async Task Check()
        {
            if (!await one.WaitAsync(0)) return; // a check or a download is already running
            try
            {
                if (Phase != "ready") Set("checking", "");
                Release r = await Task.Run(() => Find());
                if (r == null || !Newer(r.Version, Program.Version)) { Clean(); Latest = Program.Version; Save(); Set("uptodate", ""); return; }
                if (Phase == "ready" && r.Version == Latest) return;
                Clean(); Latest = r.Version; Save();
                Set("available", "");
            }
            catch (Exception ex)
            {
                // a finished download stays good when GitHub cannot be reached
                if (Phase != "ready") Set("error", "Could not check for updates: " + ex.Message);
            }
            finally { one.Release(); }
        }

        private static Release Find()
        {
            string api = TestApi ?? "https://api.github.com/repos/" + Repo + "/releases/latest";
            try { return FromApi(Get(api)); }
            catch (WebException ex)
            {
                HttpWebResponse r = ex.Response as HttpWebResponse;
                if (r != null && r.StatusCode == HttpStatusCode.NotFound) return null; // no release yet
                if (TestApi != null) throw;
            }
            // GitHub's API turns lookups down when a network has made too many; the checksum file has the same answer
            return FromSums(Get(Site + "latest/download/SHA256SUMS.txt"));
        }

        internal static Release FromApi(string text)
        {
            Dictionary<string, object> d = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(text);
            Release r = new Release { Version = CleanVersion(Text(d, "tag_name")) };
            if (r.Version == null || !d.ContainsKey("assets")) return null;
            foreach (object o in (ArrayList)d["assets"])
            {
                string url = Text((Dictionary<string, object>)o, "browser_download_url");
                if (!Trusted(url)) continue;
                if (url.EndsWith("/" + r.FileName, StringComparison.Ordinal)) r.SetupUrl = url;
                if (url.EndsWith("/SHA256SUMS.txt", StringComparison.Ordinal)) r.SumsUrl = url;
            }
            return r.SetupUrl != null && r.SumsUrl != null ? r : null; // still being published
        }

        internal static Release FromSums(string text)
        {
            Match m = Regex.Match(text, @"^[0-9a-f]{64}  Peegify-(\d+\.\d+\.\d+)-setup\.exe\s*$", RegexOptions.Multiline);
            if (!m.Success) return null;
            Release r = new Release { Version = m.Groups[1].Value };
            r.SetupUrl = Site + "download/v" + r.Version + "/" + r.FileName;
            r.SumsUrl = Site + "download/v" + r.Version + "/SHA256SUMS.txt";
            return r;
        }

        internal static bool Trusted(string url)
        {
            return url.StartsWith(Site + "download/", StringComparison.Ordinal)
                || (TestApi != null && url.StartsWith(new Uri(TestApi).GetLeftPart(UriPartial.Authority) + "/", StringComparison.Ordinal));
        }

        internal static string CleanVersion(string tag)
        {
            string v = tag.StartsWith("v", StringComparison.Ordinal) ? tag.Substring(1) : tag;
            return Regex.IsMatch(v, @"^\d+\.\d+\.\d+$") ? v : null;
        }

        internal static bool Newer(string a, string b)
        {
            Version x, y;
            return Version.TryParse(a, out x) && Version.TryParse(b, out y) && x > y;
        }

        // ------------------------------------------------------------ download
        public async Task Download()
        {
            if (!await one.WaitAsync(0)) return;
            try
            {
                Percent = 0; Set("downloading", "");
                Release r = await Task.Run(() => Find());
                if (r == null || !Newer(r.Version, Program.Version)) { Set("uptodate", ""); return; }
                Directory.CreateDirectory(folder);
                string file = Path.Combine(folder, r.FileName), part = file + ".part";
                string want = await Task.Run(() => HashFor(Get(r.SumsUrl), r.FileName));
                if (want == null) throw new InvalidDataException("the release has no checksum for its installer");
                using (WebClient web = Client())
                {
                    web.DownloadProgressChanged += (s, e) => { if (e.ProgressPercentage != Percent) { Percent = e.ProgressPercentage; Set("downloading", ""); } };
                    await web.DownloadFileTaskAsync(r.SetupUrl, part);
                }
                if (await Task.Run(() => HashOf(part)) != want) { File.Delete(part); throw new InvalidDataException("the download is damaged (its checksum does not match)"); }
                if (File.Exists(file)) File.Delete(file);
                File.Move(part, file);
                Latest = r.Version; Setup = file; Hash = want; Tried = ""; Save();
                Set("ready", "");
            }
            catch (Exception ex) { Program.Log(ex); Set("error", "The update did not download: " + ex.Message); }
            finally { one.Release(); }
        }

        // ------------------------------------------------------------ install
        // Starts the installer; the caller closes Peegify right after. The installer waits for that, and starts Peegify again.
        public bool Install()
        {
            if (Phase != "ready") return false;
            try
            {
                if (HashOf(Setup) != Hash) throw new InvalidDataException("the downloaded update changed on disk");
                Tried = Latest; Save();
                ProcessStartInfo info = new ProcessStartInfo(Setup, "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /CURRENTUSER /PEEGIFYRESTART=1 \"/DIR="
                    + AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\') + "\"");
                info.UseShellExecute = false;
                info.WorkingDirectory = folder;
                using (Process.Start(info)) { }
                return true;
            }
            catch (Exception ex)
            {
                Program.Log(ex); Clean(); Save();
                Set("error", "The update could not be installed: " + ex.Message);
                return false;
            }
        }

        // An update you downloaded but did not restart for is installed at the next start. One try: a failing installer must not
        // keep Peegify from opening.
        public bool InstallAtStart()
        {
            if (Phase != "ready" || !Installed) return false;
            if (Tried == Latest) { Clean(); Save(); Phase = "idle"; return false; }
            return Install();
        }

        private void Clean()
        {
            Setup = Hash = "";
            if (!Directory.Exists(folder)) return;
            foreach (string f in Directory.GetFiles(folder, "Peegify-*-setup.exe*"))
                try { File.Delete(f); } catch (IOException) { } catch (UnauthorizedAccessException) { } // still running; next time
        }

        // ------------------------------------------------------------ helpers
        private static WebClient Client()
        {
            WebClient w = new WebClient();
            w.Headers[HttpRequestHeader.UserAgent] = "Peegify/" + Program.Version;
            return w;
        }
        private static string Get(string url) { using (WebClient w = Client()) return w.DownloadString(url); }

        internal static string HashFor(string sums, string name)
        {
            Match m = Regex.Match(sums, @"^([0-9a-f]{64})  " + Regex.Escape(name) + @"\s*$", RegexOptions.Multiline);
            return m.Success ? m.Groups[1].Value : null;
        }
        internal static string HashOf(string file)
        {
            using (SHA256 h = SHA256.Create()) using (FileStream s = File.OpenRead(file))
                return BitConverter.ToString(h.ComputeHash(s)).Replace("-", "").ToLowerInvariant();
        }
    }
}
