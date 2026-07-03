# SoundCloud Segment Looper

Loop a chosen segment of a SoundCloud track. A small JavaScript shim (the
Chrome extension) does the actual looping on the page; a local **Python
backend** stores, lists, and exports your saved loop points per track.

```
soundcloud-looper/
├── server.py        # Python backend (storage/list/export) — no dependencies
├── manifest.json    # Chrome MV3 extension manifest
├── background.js    # service worker: the only thing that talks to the backend
├── content.js       # the JS shim: looping logic + floating UI panel
├── styles.css       # panel styling
└── loops.json       # created on first save (your loop library)
```

## Why this split?

Only JavaScript running on soundcloud.com can read/seek the audio, so the
looping itself has to be JS. Everything else — persisting loops, listing them,
exporting the library — is handled by Python. The extension never calls the
backend directly from the page (SoundCloud's security policy blocks that);
instead the content script messages the service worker, which makes the HTTP
call.

## Setup

### 1. Start the Python backend

```bash
cd soundcloud-looper
python server.py
```

You should see `SoundCloud Looper backend → http://127.0.0.1:8765`.
Use `--port 9000` to change the port (also update the two `8765` references in
`manifest.json` and `background.js` if you do).

> The extension still works with the backend **off** — saved loops just fall
> back to the browser's local storage. The backend is what gives you a single
> `loops.json` library you can list and export.

### 2. Load the extension

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select the `soundcloud-looper` folder
4. Open any track on https://soundcloud.com and press play

A small orange **🔁 Segment Looper** panel appears top-right (drag it anywhere).

## Using it

- **Set Start / Set End** — mark the loop boundaries at the current playback
  position while the track plays.
- **Time fields** — fine-tune by typing `M:SS` or `M:SS.cc` (e.g. `1:32.50`),
  or plain seconds. Press Enter / click away to apply.
- **Loop** — toggle looping on/off. When on, playback snaps back to Start each
  time it reaches End.
- **Save this track** — when checked, the loop is remembered for this exact
  track URL and re-loads automatically next time. When unchecked (the default),
  the loop resets when you leave the page.
- **Clear** — wipe the current loop (and its saved copy if saving was on).

The status line shows the current loop and whether it's stored in the backend
(`backend ✓`) or the local-storage fallback (`local only`).

## Managing your loop library (backend endpoints)

With the server running:

- List everything you've saved:
  ```bash
  curl http://127.0.0.1:8765/loops
  ```
- Export to a timestamped file (the response carries a download filename):
  ```bash
  curl -OJ http://127.0.0.1:8765/export
  ```
- A single track's loop:
  ```bash
  curl "http://127.0.0.1:8765/loop?track=/artist/track-name"
  ```

Tracks are keyed by their URL path (e.g. `/artist/track-name`).

## Notes & limits

- Looping precision is ~0.1s (the boundary is polled every 100 ms). Tighten
  `POLL_MS`/`EDGE` in `content.js` if you want it snappier.
- If SoundCloud restructures its player, the audio lookup
  (`document.querySelector("audio")`) may need revisiting — that's the one
  brittle point.
- The backend listens only on `127.0.0.1`, so it's not exposed to your network.
