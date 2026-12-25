// Position, length, shuffle, repeat and the transport buttons come from Windows' own media session,
// the same thing the volume flyout uses. It pushes changes at once, so there is nothing to poll.
using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Windows.Foundation;
using Windows.Media;
using Windows.Media.Control;

namespace Peegify
{
    internal sealed class Media
    {
        private GlobalSystemMediaTransportControlsSessionManager manager;
        private GlobalSystemMediaTransportControlsSession session;
        private readonly object gate = new object();
        public event Action<Dictionary<string, object>> Changed;

        public async Task Start()
        {
            manager = await Wait(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
            manager.SessionsChanged += (s, e) => Attach();
            Attach();
        }

        // the compiler in Windows cannot await a WinRT operation by itself
        private static Task<T> Wait<T>(IAsyncOperation<T> op)
        {
            TaskCompletionSource<T> done = new TaskCompletionSource<T>();
            op.Completed = (o, status) =>
            {
                try { done.TrySetResult(o.GetResults()); } catch (Exception ex) { done.TrySetException(ex); }
            };
            return done.Task;
        }

        private void Attach()
        {
            lock (gate)
            {
                GlobalSystemMediaTransportControlsSession found = null;
                foreach (GlobalSystemMediaTransportControlsSession s in manager.GetSessions())
                    if (s.SourceAppUserModelId.IndexOf("Spotify", StringComparison.OrdinalIgnoreCase) >= 0) { found = s; break; }
                bool isNew = found != null && !ReferenceEquals(found, session);
                session = found;
                if (isNew)
                {
                    found.MediaPropertiesChanged += (s, e) => Push();
                    found.PlaybackInfoChanged += (s, e) => Push();
                    found.TimelinePropertiesChanged += (s, e) => Push();
                }
            }
            Push();
        }

        private async void Push()
        {
            Action<Dictionary<string, object>> handler = Changed;
            if (handler != null) handler(await State());
        }

        public async Task<Dictionary<string, object>> State()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["has"] = false;
            GlobalSystemMediaTransportControlsSession s = session;
            if (s == null) return d;
            try
            {
                GlobalSystemMediaTransportControlsSessionMediaProperties m = await Wait(s.TryGetMediaPropertiesAsync());
                GlobalSystemMediaTransportControlsSessionPlaybackInfo p = s.GetPlaybackInfo();
                GlobalSystemMediaTransportControlsSessionTimelineProperties t = s.GetTimelineProperties();
                d["title"] = m.Title;
                d["artist"] = m.Artist;
                d["album"] = m.AlbumTitle;
                d["playing"] = p.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                d["shuffle"] = p.IsShuffleActive == true;
                d["repeat"] = p.AutoRepeatMode == MediaPlaybackAutoRepeatMode.List ? "context"
                    : p.AutoRepeatMode == MediaPlaybackAutoRepeatMode.Track ? "track" : "off";
                d["position"] = t.Position.TotalMilliseconds;
                d["duration"] = t.EndTime.TotalMilliseconds;
                d["updated"] = (t.LastUpdatedTime.UtcDateTime - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
                d["has"] = !string.IsNullOrEmpty(m.Title);
            }
            catch (Exception) { d["has"] = false; } // the session closed between two calls: same as no session
            return d;
        }

        public async Task<bool> Do(string what, double value)
        {
            GlobalSystemMediaTransportControlsSession s = session;
            if (s == null) return false;
            switch (what)
            {
                case "play": return await Wait(s.TryPlayAsync());
                case "pause": return await Wait(s.TryPauseAsync());
                case "toggle": return await Wait(s.TryTogglePlayPauseAsync());
                case "next": return await Wait(s.TrySkipNextAsync());
                case "previous": return await Wait(s.TrySkipPreviousAsync());
                case "seek": return await Wait(s.TryChangePlaybackPositionAsync((long)(value * 10000)));
                case "shuffle": return await Wait(s.TryChangeShuffleActiveAsync(value > 0));
                case "repeat":
                    return await Wait(s.TryChangeAutoRepeatModeAsync(value == 2 ? MediaPlaybackAutoRepeatMode.Track
                        : value == 1 ? MediaPlaybackAutoRepeatMode.List : MediaPlaybackAutoRepeatMode.None));
            }
            return false;
        }
    }
}
