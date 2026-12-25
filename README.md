# 🎬 Scarab Player

![Scarab Player logo](logo.png)

### Episode queue player — paste episode links and watch them back-to-back, with multi-server support

Black basalt and gold pharaonic interface matching the Gold Edition mockup: full-width header with the scarab wordmark and top navigation, a sidebar below it (Home / Browse / Episodes / Collections / Bookmarks / Downloads / History, Libraries, storage), a large hero player with an Up Next queue panel beside it, an Episode Library with five poster cards and filter pills (All / Season 1 / Documentaries / Most Watched / Newest), and a status bar.

Scarab Player is a small Windows program for watching a series without opening every episode yourself. Paste the link of each episode on its own line, in order, and it plays them one after another online from their original source. It remembers where you stopped, so you can close it and continue from the same episode.

## 🆕 v1.6.5

- **Scarab Remote pairing fixed** — fixed port **9334**, server starts with the app, correct wired-LAN address shown first (virtual adapters skipped, alternatives listed), PIN stays valid for the session, installer adds a Private-profile Windows Firewall rule for port 9334. Phone on Wi-Fi + PC on cable (same router) works.
- **Ad blocker forced to Strong** (one-time migration over a saved Light setting) and now also kills click-hijack layers, betting video overlays and popunders inside episode pages; the header counter counts those too.
- **Website player controls work** — play/pause, ±10s seek, volume and progress drive the website's own video; the site's fullscreen button truly enlarges; controls and cursor auto-hide when idle.
- **Floating website toolbar** — labelled Back to Library, Back/Forward, Reload, Prev/Next episode, Switch server, Fullscreen, Ads and Open in browser; auto-hides, reappears on mouse move/top edge, **Esc** returns to the library.

## ✨ Features

- **Back-to-back playback** — episodes play in order; YouTube, Vimeo and direct mp4/webm links advance automatically when an episode ends, and other sites use a timer you set in minutes.
- **Multi-server episodes** — if an episode is hosted on several servers, put all its links on one line separated by ` | `. Server buttons appear under the player so you can switch if one server is slow or down, and your choice is remembered per episode.
- **Resume** — your playlist and current episode are saved on your PC.
- **Episode list** — click any episode to jump to it; previous/next buttons and keyboard shortcuts included.
- **Your own profile** — first run asks for your name and avatar; profiles, library and progress are saved on your device only. Online sync is optional and uses your own GitHub Gist token (nothing is sent by default, no account or credentials are built in).
- **No blank white screens** — if a site blocks embedding, Scarab Player shows a dark message with Open in browser / Try another server / Next episode instead of a white frame. Press Enter to play a single pasted link (Shift+Enter for a new line, Ctrl+Enter to play the whole queue).
- **Update check** — the program checks `version.json` in this repository and tells you when a newer version is available, with a download link. You can also check manually from the header button.

## 📥 Install

1. Download `ScarabPlayer-Setup.zip` from the latest release (or from wherever you received it) and unzip it.
2. Run `ScarabPlayer-Setup.exe` and click Next until Finish. No admin rights needed.
3. A **Scarab Player** icon appears on your Desktop — double-click it and the real desktop program opens in its own window (Electron, not a browser).

## ▶️ How to use

Paste one episode link per line, in order:

```text
https://www.youtube.com/watch?v=EPISODE1
https://www.youtube.com/watch?v=EPISODE2
```

Multi-server format — optional title, then every server link for that episode on the same line:

```text
Episode 1 | https://server1.example/ep1 | https://server2.example/ep1 | https://server3.example/ep1
Episode 2 | https://server1.example/ep2 | https://server2.example/ep2
```

The first link is Server 1. If it does not work, tap the Server 2 button under the player.

> Scarab Player does not extract streams from any site. It only plays the links you paste yourself, on sites that allow embedding; if a site blocks embedding, use the "open in browser" button.

## 🔄 Updates

The current version is in [`version.json`](version.json). When a new version is published here, the program shows an update banner with a download link to the latest release. Download the new setup and run it over the old install — your playlist and progress stay saved.

## 🛠 Source

- `app/index.html` — player UI (logo embedded), `app/features.js` — library/profiles/tools layer
- `app/main.js` / `app/preload.js` — Electron shell and bridge
- `app/installer.nsi` — NSIS installer script, `app/package.json` — Electron build config
- `logo.png` — program logo
- `version.json` — latest version, used by the in-app update check


## 📱 Mobile remote API (local network)

Tap **📱 Phone remote** in the Tools tab. The app serves a remote page on your LAN and shows its URL + QR code. A future mobile remote app can use the same stable HTTP API:

| Endpoint | Action |
|---|---|
| `GET /` | Remote control web page |
| `GET /api/playpause` | Toggle play/pause |
| `GET /api/next` / `GET /api/prev` | Next / previous episode |
| `GET /api/skip` | Skip intro (configured seconds) |
| `GET /api/seek+10` / `GET /api/seek-10` | Seek ±10s |
| `GET /api/volup` / `GET /api/voldown` | Volume ±10% |
| `GET /api/server` | Switch to next server |
| `GET /api/fullscreen` | Toggle fullscreen |
| `GET /api/status` | JSON: `{title, playing, time, duration, volume, series}` |

All command endpoints return `{"ok":true,"cmd":"..."}`. The port is chosen at runtime and shown in the app with the QR code; phone and PC must be on the same Wi-Fi.

## 🧰 More features (v1.5.0)

Series library with posters, profiles, continue watching, ratings/notes, custom lists, watch statistics, marathon mode, skip intro/credits, cinema + audio-only modes, sleep timer, playback speed, local video files, external .srt subtitles, screenshot + quote/clip saving, difficult-scene markers, dialogue search, recommendations, kids mode, dark/light theme, English interface, always-on-top mini window, second-screen window, global hotkey (Ctrl+Shift+Space), window position memory, backup export/import, optional Gist sync, TMDB/TVMaze metadata, watch-together sync codes, recaps, weekly reminders, data-saver server preference, and in-app update download from GitHub releases.

## Scarab Remote protocol (v1)

The PC app exposes a local-network HTTP API for the **Scarab Remote** mobile app.

**Pairing:** In Scarab Player open Tools → Phone remote. A QR code encodes JSON:
`{"app":"scarab-remote","v":1,"ip":"192.168.1.10","port":54321,"token":"<pairing-token>","pin":"123456"}`
PIN entry is the fallback (user types IP, port and PIN in the mobile app).

`POST /api/pair` with JSON `{"token":"<pairing-token>","deviceName":"My Phone"}` (or `{"pin":"123456","deviceName":"..."}`).
The PC shows an approval dialog; on Allow it returns `{"ok":true,"deviceToken":"...","deviceId":"..."}`.
Store `deviceToken` on the phone and send it as header `x-scarab-token` on every request.
Trusted devices can be revoked in the PC Remote panel.

**Status:** `GET /api/status` → `{"ok":true,"title":"...","playing":true,"time":123,"duration":2700,"index":2}`

**Controls:** `GET /api/<cmd>` where cmd is one of:
`playpause`, `next`, `prev`, `skip`, `seek+10`, `seek-10`, `volup`, `voldown`, `server`, `fullscreen`.
Returns `{"ok":true,"cmd":"next"}`. Unpaired requests return HTTP 401.
