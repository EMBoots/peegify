// Drawing takes the graphics card away from a game. This tells the page when nobody can see Peegify (minimized, or behind other
// windows) and when a game or a video fills one of the screens, so that it stops moving.
using System;
using System.Windows.Forms;

namespace Peegify
{
    internal sealed class Rest : IDisposable
    {
        private readonly Timer timer = new Timer { Interval = 1000 };
        private readonly Form form;
        private IntPtr full;                // stays while that window is there, also when you click on Peegify next to the game
        public bool Away { get; private set; }
        public bool Game { get; private set; }
        public event Action Changed;

        public Rest(Form form) { this.form = form; timer.Tick += (s, e) => Look(); }

        public void Start() { timer.Start(); Look(); }

        public void Look()
        {
            if (!timer.Enabled || !form.IsHandleCreated) return;
            IntPtr front = Native.Front();
            if (front != form.Handle && Native.FillsScreen(front)) full = front;
            else if (full != IntPtr.Zero && !Native.FillsScreen(full)) full = IntPtr.Zero;
            bool away = form.WindowState == FormWindowState.Minimized || Native.IsCovered(form.Handle), game = full != IntPtr.Zero;
            if (away == Away && game == Game) return;
            Away = away; Game = game;
            if (Changed != null) Changed();
        }

        public void Dispose() { timer.Dispose(); }
    }
}
