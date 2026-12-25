using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Peegify
{
    internal sealed class MainForm : Form
    {
        private const string Origin = "https://peegify.example/";
        private readonly WebView2 web = new WebView2();
        private readonly Media media = new Media();
        private readonly Updates updates;
        private readonly Account account = new Account(Program.DataFolder);
        private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue, RecursionLimit = 100 };
        private readonly string windowFile = Path.Combine(Program.DataFolder, "window.json");
        private Rectangle full, normal;
        private FormWindowState lastState;
        private bool mini, wasMax, handedOff, restoring, keys;
        private List<string> upcoming = new List<string>();

        public MainForm(Updates updates)
        {
            this.updates = updates;
            updates.Changed += () => Send("update", updates.State());
            Text = "Peegify";
            BackColor = Color.FromArgb(22, 22, 22);
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(Px(760), Px(520));
            RestoreWindow();
            web.Dock = DockStyle.Fill;
            web.DefaultBackgroundColor = BackColor;
            Controls.Add(web);
            Load += async (s, e) => { try { await StartWeb(); } catch (Exception ex) { Fail(ex); } };
            Resize += (s, e) => { KeepSize(); Send("window", WindowState_()); };
            Move += (s, e) => KeepSize();
            Activated += (s, e) => Send("focus", null);
        }

        private int Px(int v) { return v * DeviceDpi / 96; }

        private void Fail(Exception ex)
        {
            Program.Log(ex);
            if (ex is WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show(this, "Peegify needs Microsoft's WebView2 Runtime, which is missing on this PC. Open Microsoft's download page?",
                    "Peegify", MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes) OpenLink("https://developer.microsoft.com/microsoft-edge/webview2/");
            }
            else MessageBox.Show(this, "Peegify could not start its window.\n\n" + ex.Message, "Peegify", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }

        // ------------------------------------------------------------ page
        private async Task StartWeb()
        {
            CoreWebView2EnvironmentOptions options = new CoreWebView2EnvironmentOptions();
            string port = Environment.GetEnvironmentVariable("PEEGIFY_DEBUG_PORT");
            int n;
            // the music starts from a click in one frame and plays in another, which browsers count as playing by itself;
            // and the next song has to be lined up in time while the window is minimized
            options.AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling" + (int.TryParse(port, out n) ? " --remote-debugging-port=" + n : "");
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.DataFolder, "web"), options);
            await web.EnsureCoreWebView2Async(env);
            CoreWebView2 core = web.CoreWebView2;
            core.Settings.IsNonClientRegionSupportEnabled = true;
            core.Settings.AreDevToolsEnabled = n > 0;   // the page only lets the usual menu through on text fields, for Paste
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.SetVirtualHostNameToFolderMapping("peegify.example", Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui"),
                CoreWebView2HostResourceAccessKind.DenyCors);
            // Spotify's player script gets its own origin, so it cannot reach Peegify's page or the bridge below
            core.SetVirtualHostNameToFolderMapping("player.peegify.example", Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ui", "engine"),
                CoreWebView2HostResourceAccessKind.DenyCors);
            core.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(Origin, StringComparison.Ordinal)) e.Cancel = true; };
            core.NewWindowRequested += (s, e) => { e.Handled = true; OpenLink(e.Uri); };
            core.WebMessageReceived += OnMessage;
            core.ProcessFailed += (s, e) => Program.Log(new Exception("WebView2 " + e.ProcessFailedKind));
            media.Changed += d => Send("media", d);
            try { await media.Start(); } catch (Exception ex) { Program.Log(ex); } // the page falls back to asking the CLI
            core.Navigate(Origin + "index.html");
            updates.Start();
        }

        private void Send(string ev, object data)
        {
            if (IsDisposed || !IsHandleCreated) return;
            if (InvokeRequired) { try { BeginInvoke(new Action(() => Send(ev, data))); } catch (InvalidOperationException) { } return; }
            if (web.CoreWebView2 == null) return;
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["event"] = ev; m["data"] = data;
            web.CoreWebView2.PostWebMessageAsJson(json.Serialize(m));
        }

        private async void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(Origin, StringComparison.Ordinal)) return;
            Dictionary<string, object> reply = new Dictionary<string, object>();
            try
            {
                Dictionary<string, object> m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                reply["id"] = m["id"];
                object[] args = ((ArrayList)m["args"]).ToArray();
                reply["result"] = await Dispatch((string)m["method"], args);
            }
            catch (Exception ex) { reply["error"] = ex.Message; }
            if (!IsDisposed && web.CoreWebView2 != null) web.CoreWebView2.PostWebMessageAsJson(json.Serialize(reply));
        }

        private async Task<object> Dispatch(string method, object[] a)
        {
            switch (method)
            {
                case "cli":
                {
                    CliResult r = await Cli.Run(Strings(a));
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["code"] = r.Code; d["out"] = r.Out; d["err"] = r.Err;
                    return d;
                }
                case "media": return await media.Do((string)a[0], a.Length > 1 ? Convert.ToDouble(a[1]) : 0);
                case "media.state": return await media.State();
                case "spotify.start": Cli.StartSpotify(); return true;
                case "spotify.installed": return File.Exists(Cli.CliPath);
                case "spotify.running": return File.Exists(Cli.CliPath) && Cli.SpotifyRunning();
                case "account.state": return account.State();
                case "account.connect": await account.Connect((string)a[0]); Native.SetForegroundWindow(Handle); return account.State();
                case "account.cancel": account.Cancel(); return true;
                case "account.forget": account.Forget(); return true;
                case "account.token": return await account.Access(a.Length > 0 ? (string)a[0] : null);
                case "api": return await account.Call((string)a[0], (string)a[1], a.Length > 2 ? (string)a[2] : null);
                case "keys": MediaKeys((bool)a[0]); return true;
                case "update.state": return updates.State();
                case "update.check": await updates.Check(); return updates.State();
                case "update.download": Task ignored = updates.Download(); return true;
                case "update.install":
                    if (updates.Phase != "ready") return false;
                    Program.InstallOnExit = true;
                    BeginInvoke(new Action(Close));
                    return true;
                case "upcoming": upcoming = Strings(a); return true;
                case "link": OpenLink((string)a[0]); return true;
                case "win.min": WindowState = FormWindowState.Minimized; return true;
                case "win.max":
                    if (mini) SetMini(false);
                    else WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                    return true;
                case "win.close": BeginInvoke(new Action(Close)); return true;
                case "win.mini": SetMini((bool)a[0]); return mini;
                case "win.state": return WindowState_();
                case "win.resize": BeginInvoke(new Action(() => ResizeFromTop((string)a[0]))); return true;
            }
            throw new InvalidOperationException("Unknown method " + method);
        }

        private static List<string> Strings(object[] a)
        {
            List<string> s = new List<string>();
            foreach (object o in a) s.Add(Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture));
            return s;
        }

        private static void OpenLink(string url)
        {
            Uri u;
            if (Uri.TryCreate(url, UriKind.Absolute, out u) && u.Scheme == "https")
                using (Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true })) { }
        }

        // ------------------------------------------------------------ window: no title bar, but real Windows edges, shadow and snapping
        private Dictionary<string, object> WindowState_()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["max"] = WindowState == FormWindowState.Maximized; d["min"] = WindowState == FormWindowState.Minimized; d["mini"] = mini;
            return d;
        }

        // Windows Forms restores a window with room for a title bar, which this one does not have, so it would grow every time
        private void KeepSize()
        {
            FormWindowState now = WindowState;
            if (now == FormWindowState.Normal)
            {
                if (lastState != FormWindowState.Normal && !mini && !normal.IsEmpty)
                {
                    restoring = true;
                    BeginInvoke(new Action(() => { restoring = false; Size = normal.Size; }));
                }
                else if (!restoring && !mini) normal = Bounds;
            }
            lastState = now;
        }

        protected override void OnHandleCreated(EventArgs e) { base.OnHandleCreated(e); Native.DarkFrame(Handle); }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_NCCALCSIZE && m.WParam != IntPtr.Zero)
            {
                Native.RECT before = (Native.RECT)System.Runtime.InteropServices.Marshal.PtrToStructure(m.LParam, typeof(Native.RECT));
                base.WndProc(ref m);
                Native.RECT r = (Native.RECT)System.Runtime.InteropServices.Marshal.PtrToStructure(m.LParam, typeof(Native.RECT));
                r.Top = before.Top + (Native.IsZoomed(Handle) ? Native.FrameHeight(DeviceDpi) : 0);
                System.Runtime.InteropServices.Marshal.StructureToPtr(r, m.LParam, false);
                m.Result = IntPtr.Zero;
                return;
            }
            if (m.Msg == Native.WM_HOTKEY) { Send("key", (int)m.WParam == 1 ? "next" : "previous"); return; }
            if (m.Msg == Native.WM_SHOWME)
            {
                if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
                Native.SetForegroundWindow(Handle);
            }
            base.WndProc(ref m);
        }

        // the next and previous keys on the keyboard, only while the music comes from Peegify itself
        private void MediaKeys(bool on)
        {
            if (on == keys) return;
            keys = on;
            for (int id = 1; id <= 2; id++)
                if (on) Native.RegisterHotKey(Handle, id, 0x4000, id == 1 ? 0xB0u : 0xB1u); else Native.UnregisterHotKey(Handle, id);
        }

        private void ResizeFromTop(string edge)
        {
            if (WindowState != FormWindowState.Normal) return;
            Native.ReleaseCapture();
            int hit = edge == "left" ? Native.HTTOPLEFT : edge == "right" ? Native.HTTOPRIGHT : Native.HTTOP;
            Native.SendMessage(Handle, Native.WM_NCLBUTTONDOWN, (IntPtr)hit, IntPtr.Zero);
        }

        private void SetMini(bool on)
        {
            if (on == mini) return;
            mini = on;
            if (on)
            {
                wasMax = WindowState == FormWindowState.Maximized;
                full = wasMax ? normal : Bounds;
                WindowState = FormWindowState.Normal;
                MinimumSize = new Size(Px(320), Px(110));
                Rectangle area = Screen.FromControl(this).WorkingArea;
                int w = Px(400), h = Px(132);
                Bounds = new Rectangle(area.Right - w - Px(16), area.Bottom - h - Px(16), w, h);
                TopMost = true;
            }
            else
            {
                TopMost = false;
                Bounds = full;
                MinimumSize = new Size(Px(760), Px(520));
                if (wasMax) WindowState = FormWindowState.Maximized;
            }
            Send("window", WindowState_());
        }

        private void RestoreWindow()
        {
            Rectangle area = Screen.PrimaryScreen.WorkingArea;
            int w = Math.Min(Px(1320), area.Width - Px(60)), h = Math.Min(Px(840), area.Height - Px(60));
            Rectangle b = new Rectangle(area.X + (area.Width - w) / 2, area.Y + (area.Height - h) / 2, w, h);
            bool max = false;
            try
            {
                if (File.Exists(windowFile))
                {
                    Dictionary<string, object> d = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(windowFile));
                    Rectangle s = new Rectangle((int)d["x"], (int)d["y"], (int)d["w"], (int)d["h"]);
                    // only if it would still be on a screen that exists
                    foreach (Screen sc in Screen.AllScreens)
                        if (sc.WorkingArea.Contains(s.X + s.Width / 2, s.Y + 20)) { b = s; max = (bool)d["max"]; break; }
                }
            }
            catch (Exception ex) { Program.Log(ex); } // a damaged file only costs the window position
            Bounds = normal = b;
            if (max) WindowState = FormWindowState.Maximized;
        }

        private void SaveWindow()
        {
            Rectangle b = mini ? full : WindowState == FormWindowState.Normal || normal.IsEmpty ? Bounds : normal;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["x"] = b.X; d["y"] = b.Y; d["w"] = b.Width; d["h"] = b.Height;
            d["max"] = mini ? wasMax : WindowState == FormWindowState.Maximized;
            try { Directory.CreateDirectory(Program.DataFolder); File.WriteAllText(windowFile, json.Serialize(d)); }
            catch (IOException ex) { Program.Log(ex); }
        }

        // Peegify feeds Spotify a few songs at a time. On the way out it hands over the next batch, so the music carries on without it.
        protected override async void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (handedOff) return;
            SaveWindow();
            if (upcoming.Count == 0 || e.CloseReason == CloseReason.WindowsShutDown) return;
            e.Cancel = true;
            handedOff = true;
            Hide();
            foreach (string uri in upcoming)
            {
                try { await Cli.Run(new[] { "queue", "add", uri }); }
                catch (Exception ex) { Program.Log(ex); break; }
            }
            Close();
        }
    }
}
