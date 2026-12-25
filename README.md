# Peegify

<img src="src/ui/img/icon.png" alt="" width="96">

Spotify, without the Spotify app's looks. Peegify is its own window in Peeg's design language. It can play by itself, so the Spotify
app does not have to be running, or even installed. Or it can sit on top of the Spotify app and let that do the playing.

## Two ways to play

| | Peegify itself | The Spotify app |
|---|---|---|
| Spotify app | not needed | has to stay open in the background |
| Setup | once, a few minutes (below) | none |
| Account | Premium | made and tested with Premium |
| BPM, key and play counts | only for songs Peegify already looked up while the Spotify app was open | on every song |
| Playlist folders | as they were when the Spotify app was last used with Peegify | yes |
| Playlists made by Spotify (Discover Weekly and so on) | not available | the ones in your library |
| Closing Peegify | stops the music; next time it opens at the same spot | the music carries on |

Peegify asks at the first start. You can change it later: click the logo, **Music comes from**.

### Setting up "Peegify itself"

Spotify wants everyone who plays music in their own program to register it. It is free:

1. Open the [Spotify dashboard](https://developer.spotify.com/dashboard), sign in and choose **Create app**. Any name and description will do.
2. Redirect URI: `http://127.0.0.1:8377/callback`
3. Tick **Web API** and **Web Playback SDK**, and save.
4. Copy the **Client ID** into Peegify and click **Connect**. Say yes in your browser.

You sign in on Spotify's own page, so Peegify never sees your password. The key it gets back is encrypted by Windows for your user and
stays on this PC. No client secret is needed; do not paste it anywhere.

## Why it does not break like Spicetify

Spicetify rewrites Spotify's own files, so every Spotify update can break it. Peegify changes nothing in Spotify. It only uses things
that are meant to be used from outside:

- By itself: Spotify's official **Web Playback SDK** for the sound and its **Web API** for everything else.
- With the Spotify app: **`spotify_cli.exe`**, the control tool Spotify installs next to its app, and **Windows' media session** (what
  the volume flyout uses).

Spotify can still change what these can do. If that happens, one feature stops working, not your whole Spotify app.

## Installing

Download `Peegify-<version>-setup.exe` from the [latest release](https://github.com/EMBoots/peegify/releases/latest) and run it.
It installs for your Windows user only (no admin needed) into `%LOCALAPPDATA%\Programs\Peegify` and adds a Start menu shortcut
and an optional desktop shortcut. The installer is not code-signed, so Windows may warn you the first time: choose
**More info → Run anyway**.

You need Windows 10 or 11.

To play through the Spotify app you need the one **from spotify.com**, version 1.3 or newer, signed in (tested with 1.3.14). If it is
not running, Peegify starts it minimized. In Spotify, turn on **Settings → Startup and window behaviour → Close
button should minimize the Spotify window**, so closing its window does not stop the music.

Uninstalling Peegify never touches Spotify. It asks whether to also delete Peegify's settings.

## Updates

Updates work like Peeg Browser's. Peegify checks this repo's releases shortly after it starts and then every 6 hours. When there is
a new version, a yellow **Update** button appears at the top:

1. Click **Update**. It downloads while you keep listening (**Updating 42%**).
2. Click **Restart to update**. Peegify closes, installs the update and opens again.
   Through the Spotify app the music keeps playing; by itself, Peegify opens at the same spot.

If you close Peegify instead, the update is installed the next time you start it. Every download is checked against the release's
`SHA256SUMS.txt`. To check right away, click the logo and choose **Check for updates**.

## What is in it

- **Tabs**, back and forward, middle click for a new tab, like in Peeg Browser.
- **Search**: press `Space` anywhere (or `Ctrl+K`, or `/`). Your library answers at once. Play and pause is `K` or `Ctrl+Space`.
- **Make it fit**: drag the borders of the library, the queue and the columns of a song list. Double-click a border to reset it.
- **BPM, key and play counts** (see the table above). Click a column to sort by it.
- **Smooth mix**: plays any playlist in an order where tempo and key flow from one song to the next.
- **A real shuffle**: every order is equally likely, and songs by the same artist are spread out where possible.
- **Roll the dice**: something at random from your library.
- **Stage** (`F`): the cover, a record, and lyrics if you like. The cover pulses at the song's BPM.
- **A starburst** in the colors of the cover behind everything, or plain Peeg grey: click the logo, **Starburst from the cover**.
- **Mini player** (`M`), always on top.
- **Lyrics** (`L`) that follow the song. Off until you turn them on, because they come from [lrclib.net](https://lrclib.net),
  which then gets the title, artist, album and length of the songs you play.
- **Find duplicates** in a playlist, drag songs onto playlists in the sidebar, drag to reorder the queue, other devices.
- The Christmas theme, on the same dates as Peeg Garage.

`?` shows all keyboard shortcuts. Settings are behind the logo.

## Good to know

- With the Spotify app: its CLI is unreliable at starting a list at a chosen song. Peegify keeps the order itself and always has the next three songs in
  Spotify's queue. When you close Peegify it hands over the next 25, so the music carries on.
- With the Spotify app, Peegify only removes a song from a playlist when it can be sure which one it is. If a playlist has songs Spotify
  hides, it asks you to do it in the Spotify window instead.
- By itself, removing one of several copies of a song takes them all out and puts the others back, because Spotify only offers it that way.
- Spotify's home feed is not available from outside.
- Peegify does not block ads or unlock anything. It can do what your account can do.

## Building it yourself

```powershell
.\build.ps1
```

This makes `dist\Peegify\Peegify.exe` with the C# compiler that is part of Windows, so there is nothing to install. Close that copy
of Peegify before you rebuild. `.\test.ps1` runs the tests (needs Node). A copy you built yourself does not update itself.

### Publishing a release

Bump `Version` in `src/host/Program.cs`, commit and push, then tag:

```
git tag v<version>
git push origin v<version>
```

GitHub Actions builds the installer, tries it, and publishes the release. Every installed Peegify offers it within 6 hours.

## Files

| | |
|---|---|
| `src/host` | The window (C#, WebView2): signs in, talks to the Web API, runs the CLI and listens to the media session |
| `src/ui` | Everything you see: plain HTML, CSS and JavaScript, no build step. Colors are at the top of `css/peegify.css` |
| `src/ui/js/player.js` | Playback and the queue through the Spotify app |
| `src/ui/js/solo.js`, `webplayer.js`, `web.js`, `src/ui/engine` | Playback without it: the order of songs, the player, the Web API |
| `lib` | Microsoft's WebView2 files, unchanged (1.0.4443.33) |
| `tools/make-icon.ps1` | Draws the icon |
| `installer`, `.github/workflows/release.yml` | The installer and the release build |

Your settings, window position, cache and `error.log` are in `%LOCALAPPDATA%\Peegify`, or in a `data` folder next to `Peegify.exe` if
there is one. Delete it to start over.

To look inside the running page, set `PEEGIFY_DEBUG_PORT` to a port number before you start Peegify, then open `edge://inspect`.

Peegify is a personal project. It is not made or endorsed by Spotify.
