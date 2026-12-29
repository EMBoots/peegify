# Peegify

<img src="src/ui/img/icon.png" alt="" width="96">

Spotify, without the Spotify app's looks. Peegify is its own window in Peeg's design language. The normal Spotify desktop app
plays the music in the background, and Peegify keeps it off your taskbar.

## Why it does not break like Spicetify

Spicetify rewrites Spotify's own files, so every Spotify update can break it. Peegify changes nothing in Spotify. It uses two
things that are meant to be used from outside:

- **`spotify_cli.exe`**, the control tool Spotify installs next to its app: search, library, playlists, queue, details.
- **Windows' media session** (what the volume flyout uses): position, play, pause, next.

A Spotify update can still change what the CLI can do. If that happens, one feature stops working, not your whole Spotify app.

## Where did Spotify go?

Peegify starts Spotify if it is not running, and hides its window: no taskbar button, nothing in Alt+Tab. It is only hidden, not changed.
To get it back, click the logo and choose **Show the Spotify window**, or open Spotify like you always do. Minimize it and it is gone again.
If Spotify needs you to sign in, it shows up by itself. To keep it on the taskbar, turn off **Keep Spotify off the taskbar** behind the logo.

Closing Peegify leaves the music running, with Spotify still hidden.

## Installing

Download `Peegify-<version>-setup.exe` from the [latest release](https://github.com/EMBoots/peegify/releases/latest) and run it.
It installs for your Windows user only (no admin needed) into `%LOCALAPPDATA%\Programs\Peegify` and adds a Start menu shortcut
and an optional desktop shortcut. The installer is not code-signed, so Windows may warn you the first time: choose
**More info → Run anyway**.

You need Windows 10 or 11 and the Spotify desktop app **from spotify.com**, version 1.3 or newer, signed in. Peegify was built and
tested with 1.3.14 on Premium.

In Spotify, turn on **Settings → Startup and window behaviour → Close
button should minimize the Spotify window**, so closing its window does not stop the music.

Uninstalling Peegify never touches Spotify. It asks whether to also delete Peegify's settings.

## On a Mac

You need macOS 13 or newer, on Apple silicon or Intel, and the Spotify app from spotify.com, signed in.

1. Download `Peegify-<version>-mac.zip` from the [latest release](https://github.com/EMBoots/peegify/releases/latest), unzip it, and drag
   **Peegify** into **Applications**.
2. Open it. Peegify has no paid Apple signature, so macOS stops it the first time. Go to **System Settings → Privacy & Security**, scroll
   down, and click **Open Anyway**.
3. macOS asks whether Peegify may control Spotify. That tells it where in the song you are, and whether shuffle and repeat are on. Without
   it the rest still works.

What is different there: ⌘ does what Ctrl does on Windows, and `K` plays and pauses. The red button only puts the window away, the Dock icon
brings it back, and ⌘Q quits. 
Peegify starts Spotify hidden and without a Dock icon. Open Spotify yourself and it is a normal app again. If Spotify was already running,
for example because it opens when you log in, Peegify offers to restart it, which takes the icon away. An icon you keep in the Dock
yourself stays: right-click it and choose **Options → Remove from Dock**.

Settings are in `~/Library/Application Support/Peegify` and the web view's own storage.

## Updates

Updates work like Peeg Browser's. Peegify checks this repo's releases shortly after it starts and then every 6 hours. When there is
a new version, a yellow **Update** button appears at the top:

1. Click **Update**. It downloads while you keep listening (**Updating 42%**).
2. Click **Restart to update**. Peegify closes, installs the update and opens again. The music keeps playing.

If you close Peegify instead, the update is installed the next time you start it. Every download is checked against the release's
`SHA256SUMS.txt`. To check right away, click the logo and choose **Check for updates**.

## What is in it

- **Tabs** you can drag into any order, back and forward, middle click for a new tab, like in Peeg Browser.
- **Search**: press `Space` anywhere (or `Ctrl+K`, or `/`). Your library answers at once. Play and pause is `K` or `Ctrl+Space`.
- **Make it fit**: drag the borders of the library, the queue and the columns of a song list. Double-click a border to reset it.
- **BPM, key and play counts** on every song. Click a column to sort by it.
- **Smooth mix**: plays any playlist in an order where tempo and key flow from one song to the next.
- **A real shuffle**: a switch, next to **Play** and in the player. Every order is equally likely, and songs by the same artist are spread out where possible.
- **Never listened to before**: the button at the top right of the home screen unfolds a dashboard with songs, artists and albums that
  are in none of your likes, playlists, albums or followed artists. Search for an artist, or pick one of your playlists, to get music
  like that. Filter by tempo, year, popularity and mood, then play it or save it as a playlist. Know an artist already? Click the x on
  the cover. **Find music like this** is also in the right-click menu of artists and playlists. Saved it all? Then it looks further out
  and comes back with the next set. **Niche** and **Ultra niche** (under 100K and 20K plays) dig through the songs of small artists.
- **Save as playlist** with your own name, description and picture, private unless you say otherwise.
- **Delete playlists and folders** from the right-click menu, or the ⋯ button of a playlist. A playlist can be brought back with Undo.
- **Profiles**: click the name of whoever made a playlist to see their playlists. Spotify does not hand Peegify the complete list, so a
  button opens the full profile in Spotify.
- **Recently played** at the top of the home screen, then Spotify's mixes for you and new releases by your artists.
- **Sound quality** next to the song and on the stage: **Lossless**, or what it is instead. Hover over it to see why.
- **Stage** (`F`): the cover, a record, and lyrics if you like.
- **A glow in the colors of the cover** behind everything, or plain Peeg grey: click the logo, **Colors from the cover**.
- **Easy on games**: while a full-screen or borderless game runs on any of your screens, Peegify holds still, and behind other windows
  it draws nothing at all. **Moving background** in the same menu turns the motion off for good.
- **Mini player** (`M`), always on top.
- **Lyrics** (`L`) that follow the song. Off until you turn them on, because they come from [lrclib.net](https://lrclib.net),
  which then gets the title, artist, album and length of the songs you play.
- **Find duplicates** in a playlist, drag songs onto playlists in the sidebar, drag to reorder the queue, other devices.
- The Christmas theme, on the same dates as Peeg Garage.

`?` shows all keyboard shortcuts. Settings are behind the logo.

## Good to know

- Spotify's CLI is unreliable at starting a list at a chosen song. Peegify keeps the order itself and always has the next three songs in
  Spotify's queue. When you close Peegify it hands over the next 25, so the music carries on.
- Playing something new clears what is left of the old list. Songs you added to the queue yourself stay and play first, as in Spotify.
- Peegify only removes a song from a playlist when it can be sure which one it is. If a playlist has songs Spotify hides, it asks
  you to do it in the Spotify window instead.
- Spotify often refuses to hand out your listening history. So "never listened to" means: not in your library or playlists, and not
  played in Peegify. The first time, Peegify needs a few minutes to read all your playlists. That list stays on your PC.
- For the same reason, "Recently played" is what Peegify noticed itself: everything you play in it, and what you play in Spotify or on
  your phone for at least half a minute while Peegify is open. Until there is enough, the albums from your On Repeat playlist fill it up.
- "Music like this" comes from the radio playlists Spotify makes for every artist. What turns up on several of them, and is close in
  tempo, year, popularity and key, comes first. Spotify does not give out genres.
- Spotify does not tell other apps the quality it streams right now. The tag is worked out from the streaming quality you picked in
  Spotify, whether the song exists in lossless, and what the device can play. On a slow connection the real quality can be lower.
- Peegify does not block ads or unlock anything. It can do what your account can do.
- When an album or playlist was started in Spotify itself, Spotify does not let Peegify change that list, only your own queue.

## Building it yourself

```powershell
.\build.ps1
```

This makes `dist\Peegify\Peegify.exe` with the C# compiler that is part of Windows, so there is nothing to install. Close that copy
of Peegify before you rebuild. `.\test.ps1` runs the tests (needs Node). A copy you built yourself does not update itself.

On a Mac, with Xcode's command line tools:

```
./build-mac.sh
```

This makes `dist/Peegify.app`, and `./tests/mac/run.sh` runs the tests, without needing Spotify.

### Publishing a release

Bump `Version` in `src/host/Program.cs`, commit and push, then tag:

```
git tag v<version>
git push origin v<version>
```

GitHub Actions builds and tries the Windows installer and the Mac app, and publishes them together. Every installed Peegify offers it within 6 hours.

## Files

| | |
|---|---|
| `src/host` | The window (C#, WebView2): runs the CLI and listens to the media session |
| `src/mac`, `tests/mac` | The same for Mac (Swift, WebKit), and its tests with a stand-in for Spotify |
| `src/ui` | Everything you see: plain HTML, CSS and JavaScript, no build step. Colors are at the top of `css/peegify.css` |
| `src/ui/js/player.js` | Playback and the queue |
| `src/ui/js/home.js`, `discover.js` | The home screen, and the dashboard for new music |
| `src/ui/js/taste.js` | What counts as new to you, and finding similar music |
| `lib` | Microsoft's WebView2 files, unchanged (1.0.4443.33) |
| `tools/make-icon.ps1` | Draws the icon |
| `installer`, `.github/workflows/release.yml` | The installer and the release build |

Your settings, window position, cache and `error.log` are in `%LOCALAPPDATA%\Peegify`, or in a `data` folder next to `Peegify.exe` if
there is one. Delete it to start over.

To look inside the running page, set `PEEGIFY_DEBUG_PORT` to a port number before you start Peegify, then open `edge://inspect`.

Peegify is a personal project. It is not made or endorsed by Spotify.
