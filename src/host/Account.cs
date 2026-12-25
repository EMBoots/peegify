// Playing without the Spotify app: signing in to Spotify and asking its official Web API.
//
// Sign-in happens in your normal browser (OAuth with PKCE), so Peegify never sees your password. What comes back is kept in
// account.dat, encrypted by Windows for your user. The Client ID belongs to your own app on developer.spotify.com.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Peegify
{
    internal sealed class Account
    {
        public const int Port = 8377;       // the one in the redirect address people register; Spotify accepts any port for this kind of sign-in
        private const string Scopes = "streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-currently-playing "
            + "user-library-read user-library-modify user-follow-read user-follow-modify playlist-read-private playlist-read-collaborative playlist-modify-private playlist-modify-public";
        private readonly string file;
        private readonly HttpClient http = new HttpClient { Timeout = TimeSpan.FromSeconds(20) };
        private readonly SemaphoreSlim one = new SemaphoreSlim(1);
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private string clientId = "", refresh = "", access = "";
        private DateTime until;
        private CancellationTokenSource waiting;

        public Account(string folder)
        {
            file = Path.Combine(folder, "account.dat");
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
            try
            {
                if (!File.Exists(file)) return;
                byte[] open = ProtectedData.Unprotect(File.ReadAllBytes(file), null, DataProtectionScope.CurrentUser);
                Dictionary<string, object> d = json.Deserialize<Dictionary<string, object>>(Encoding.UTF8.GetString(open));
                clientId = Text(d, "client"); refresh = Text(d, "refresh");
            }
            catch (Exception ex) { Program.Log(ex); } // unreadable: sign in again
        }

        // a stand-in for Spotify on this PC, for testing; nothing but this PC is accepted
        private static string Test
        {
            get
            {
                string t = Environment.GetEnvironmentVariable("PEEGIFY_SPOTIFY_TEST");
                return t != null && Regex.IsMatch(t, @"^http://127\.0\.0\.1:\d+$") ? t : null;
            }
        }
        private static string Accounts { get { return Test ?? "https://accounts.spotify.com"; } }
        private static string Api { get { return (Test ?? "https://api.spotify.com") + "/v1"; } }
        private static string Text(Dictionary<string, object> d, string k) { object v; return d.TryGetValue(k, out v) && v != null ? v.ToString() : ""; }

        public Dictionary<string, object> State()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["client"] = clientId; d["connected"] = refresh.Length > 0; d["redirect"] = "http://127.0.0.1:" + Port + "/callback";
            return d;
        }

        private void Save()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["client"] = clientId; d["refresh"] = refresh;
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllBytes(file, ProtectedData.Protect(Encoding.UTF8.GetBytes(json.Serialize(d)), null, DataProtectionScope.CurrentUser));
        }

        public void Forget() { refresh = access = ""; Save(); }

        // ------------------------------------------------------------ sign in
        internal static bool GoodClient(string id) { return Regex.IsMatch(id ?? "", "^[0-9a-f]{32}$"); }
        internal static string Url64(byte[] b) { return Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_'); }
        private static string Random(int bytes)
        {
            byte[] b = new byte[bytes];
            using (RandomNumberGenerator r = RandomNumberGenerator.Create()) r.GetBytes(b);
            return Url64(b);
        }
        internal static string Challenge(string verifier)
        {
            using (SHA256 h = SHA256.Create()) return Url64(h.ComputeHash(Encoding.ASCII.GetBytes(verifier)));
        }

        public void Cancel() { if (waiting != null) waiting.Cancel(); }

        public async Task Connect(string id)
        {
            id = (id ?? "").Trim();
            if (!GoodClient(id)) throw new ArgumentException("That is not a Client ID. It is 32 letters and numbers, on your app's page in the Spotify dashboard.");
            Cancel();
            CancellationTokenSource mine = waiting = new CancellationTokenSource(TimeSpan.FromMinutes(10));
            string verifier = Random(64), state = Random(16);
            TcpListener listener = Listen();
            try
            {
                string back = "http://127.0.0.1:" + ((IPEndPoint)listener.LocalEndpoint).Port + "/callback";
                string url = Accounts + "/authorize?response_type=code&client_id=" + id + "&scope=" + Uri.EscapeDataString(Scopes) + "&redirect_uri=" + Uri.EscapeDataString(back)
                    + "&state=" + state + "&code_challenge_method=S256&code_challenge=" + Challenge(verifier);
                if (Test == null) using (Process.Start(new ProcessStartInfo(url) { UseShellExecute = true })) { }
                else { Task ignored = http.GetAsync(url); }
                string code;
                using (mine.Token.Register(listener.Stop)) code = await WaitForCode(listener, state, mine.Token);
                Dictionary<string, string> form = new Dictionary<string, string> {
                    { "grant_type", "authorization_code" }, { "code", code }, { "redirect_uri", back }, { "client_id", id }, { "code_verifier", verifier } };
                Dictionary<string, object> r = await Token(form);
                clientId = id; Take(r); Save();
            }
            finally { listener.Stop(); if (waiting == mine) waiting = null; mine.Dispose(); }
        }

        private static TcpListener Listen()
        {
            TcpListener l = new TcpListener(IPAddress.Loopback, Port);
            try { l.Start(); return l; }
            catch (SocketException) { l = new TcpListener(IPAddress.Loopback, 0); l.Start(); return l; } // something else uses that port
        }

        private static async Task<string> WaitForCode(TcpListener listener, string state, CancellationToken stop)
        {
            while (true)
            {
                TcpClient c;
                try { c = await listener.AcceptTcpClientAsync(); }
                catch (Exception) { if (stop.IsCancellationRequested) throw new OperationCanceledException("Signing in was cancelled"); throw; }
                using (c)
                {
                    c.ReceiveTimeout = c.SendTimeout = 5000;
                    string line = await Task.Run(() => FirstLine(c));
                    Dictionary<string, string> q = Query(line);
                    string code, st, error;
                    q.TryGetValue("code", out code); q.TryGetValue("state", out st); q.TryGetValue("error", out error);
                    bool ours = line.StartsWith("GET /callback?", StringComparison.Ordinal) && st == state; // anything else that knocks here is ignored
                    await Task.Run(() => Answer(c, !ours ? "404 Not Found" : "200 OK", !ours ? "" : error != null || code == null
                        ? "<h1>Peegify was not connected</h1><p>You can close this tab and try again in Peegify.</p>"
                        : "<h1>Peegify is connected</h1><p>You can close this tab.</p>"));
                    if (!ours) continue;
                    if (error != null || code == null) throw new InvalidOperationException(error == "access_denied" ? "You did not allow Peegify in the browser" : "Spotify said: " + error);
                    return code;
                }
            }
        }

        private static string FirstLine(TcpClient c)
        {
            try
            {
                NetworkStream s = c.GetStream();
                StringBuilder b = new StringBuilder();
                byte[] buf = new byte[4096];
                while (b.Length < 16384 && b.ToString().IndexOf("\r\n\r\n", StringComparison.Ordinal) < 0)
                {
                    int n = s.Read(buf, 0, buf.Length);
                    if (n == 0) break;
                    b.Append(Encoding.ASCII.GetString(buf, 0, n));
                }
                string all = b.ToString();
                int end = all.IndexOf("\r\n", StringComparison.Ordinal);
                return end < 0 ? all : all.Substring(0, end);
            }
            catch (IOException) { return ""; } // browsers open spare connections and drop them
        }
        private static void Answer(TcpClient c, string status, string body)
        {
            byte[] page = Encoding.UTF8.GetBytes("<!DOCTYPE html><meta charset=utf-8><title>Peegify</title><style>body{background:#161616;color:#e1e1e1;font:16px Segoe UI,sans-serif;text-align:center;padding-top:20vh}h1{color:#ffcd05}</style>" + body);
            byte[] head = Encoding.ASCII.GetBytes("HTTP/1.1 " + status + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + page.Length + "\r\nConnection: close\r\n\r\n");
            try { NetworkStream s = c.GetStream(); s.Write(head, 0, head.Length); s.Write(page, 0, page.Length); s.Flush(); } catch (IOException) { }
        }
        internal static Dictionary<string, string> Query(string line)
        {
            Dictionary<string, string> q = new Dictionary<string, string>();
            int a = line.IndexOf('?'), b = line.LastIndexOf(' ');
            if (a < 0) return q;
            foreach (string p in line.Substring(a + 1, (b > a ? b : line.Length) - a - 1).Split('&'))
            {
                int eq = p.IndexOf('=');
                if (eq > 0) q[p.Substring(0, eq)] = Uri.UnescapeDataString(p.Substring(eq + 1).Replace('+', ' '));
            }
            return q;
        }

        // ------------------------------------------------------------ tokens
        private async Task<Dictionary<string, object>> Token(Dictionary<string, string> form)
        {
            using (HttpResponseMessage r = await http.PostAsync(Accounts + "/api/token", new FormUrlEncodedContent(form)))
            {
                Dictionary<string, object> d;
                try { d = json.Deserialize<Dictionary<string, object>>(await r.Content.ReadAsStringAsync()) ?? new Dictionary<string, object>(); }
                catch (ArgumentException) { d = new Dictionary<string, object>(); }
                if (r.IsSuccessStatusCode && Text(d, "access_token").Length > 0) return d;
                if (Text(d, "error") == "invalid_grant") { Forget(); throw new UnauthorizedAccessException("signin"); }
                string why = Text(d, "error_description");
                throw new InvalidOperationException("Spotify did not sign Peegify in: " + (why.Length > 0 ? why : "HTTP " + (int)r.StatusCode));
            }
        }
        private void Take(Dictionary<string, object> d)
        {
            access = Text(d, "access_token");
            if (Text(d, "refresh_token").Length > 0) refresh = Text(d, "refresh_token");
            int seconds;
            until = DateTime.UtcNow.AddSeconds((int.TryParse(Text(d, "expires_in"), out seconds) ? seconds : 3600) - 120);
        }

        public async Task<string> Access(string stale)
        {
            await one.WaitAsync();
            try
            {
                if (refresh.Length == 0) throw new UnauthorizedAccessException("signin");
                if (access.Length > 0 && access != stale && DateTime.UtcNow < until) return access;
                string was = refresh;
                Take(await Token(new Dictionary<string, string> { { "grant_type", "refresh_token" }, { "refresh_token", refresh }, { "client_id", clientId } }));
                if (refresh != was) Save();
                return access;
            }
            finally { one.Release(); }
        }

        // ------------------------------------------------------------ the Web API
        internal static bool GoodPath(string p) { return Regex.IsMatch(p ?? "", @"^/[A-Za-z0-9/_-]+(\?[^\s#]*)?$") && p.IndexOf("//", StringComparison.Ordinal) != 0; }

        public async Task<Dictionary<string, object>> Call(string method, string path, string body)
        {
            if (!GoodPath(path) || Array.IndexOf(new[] { "GET", "PUT", "POST", "DELETE" }, method) < 0) throw new InvalidOperationException("Request not allowed");
            string token = await Access(null);
            for (int go = 0; ; go++)
            {
                using (HttpRequestMessage m = new HttpRequestMessage(new HttpMethod(method), Api + path))
                {
                    m.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    if (body != null) m.Content = new StringContent(body, Encoding.UTF8, "application/json");
                    else if (method != "GET") m.Content = new ByteArrayContent(new byte[0]);
                    using (HttpResponseMessage r = await http.SendAsync(m))
                    {
                        if (r.StatusCode == HttpStatusCode.Unauthorized && go == 0) { token = await Access(token); continue; }
                        Dictionary<string, object> d = new Dictionary<string, object>();
                        d["status"] = (int)r.StatusCode;
                        d["body"] = await r.Content.ReadAsStringAsync();
                        d["wait"] = r.Headers.RetryAfter != null && r.Headers.RetryAfter.Delta.HasValue ? r.Headers.RetryAfter.Delta.Value.TotalSeconds : 0;
                        return d;
                    }
                }
            }
        }
    }
}
