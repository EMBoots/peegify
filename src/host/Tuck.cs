// Keeps Spotify's own window off the taskbar while it plays for Peegify. The window is only hidden, the way Windows lets any program
// do it. Spotify runs on, and opening Spotify, or "Show the Spotify window" in Peegify, brings it back.
using System;
using System.Collections.Generic;
using System.Windows.Forms;

namespace Peegify
{
    internal sealed class Tuck : IDisposable
    {
        private readonly Timer timer = new Timer { Interval = 300 };
        private readonly List<IntPtr> hidden = new List<IntPtr>();

        public Tuck() { timer.Tick += (s, e) => Look(false); }

        public void Set(bool on)
        {
            if (on == timer.Enabled) return;
            timer.Enabled = on;
            if (on) { Look(true); return; }
            foreach (IntPtr h in hidden) if (Native.IsSpotify(h) && !Native.IsWindowVisible(h)) Native.ShowWindow(h, Native.SW_SHOWMINNOACTIVE);
            hidden.Clear();
        }

        // When this starts, Spotify's window goes away, open or not. After that only when it is minimized, so you can still use it.
        private void Look(bool openToo)
        {
            foreach (IntPtr h in Native.Windows("Chrome_WidgetWin_1"))
            {
                if (!Native.IsWindowVisible(h) || !(openToo || Native.IsIconic(h)) || !Native.IsSpotify(h)) continue;
                Native.ShowWindow(h, Native.SW_HIDE);
                if (!hidden.Contains(h)) hidden.Add(h);
            }
        }

        public void Dispose() { timer.Dispose(); }
    }
}
