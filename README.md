# SoundCloud Segment Looper

A Chrome extension that loops a chosen segment of a SoundCloud track. Set the
start and end points live while a track plays, fine-tune them by typing, and
optionally save loops per track — everything runs in the browser, no server
required.

```
soundcloud-looper/
├── manifest.json      # Chrome MV3 extension manifest
├── inject.js          # main-world interceptor: captures the audio element, loops it
├── content.js         # floating UI panel, storage, export/import
├── styles.css         # panel styling
├── icons/             # extension icons (16/48/128)
├── make_icons.py      # regenerates the icons
├── PRIVACY.md         # privacy policy (used for the Web Store listing)
├── STORE_LISTING.md   # copy/answers for the Web Store submission
└── README.md
```

## Install (developer mode)

1. Open `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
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
  track URL and re-loads automatically next time. Saved loops sync across the
  Chrome browsers you're signed into (via `chrome.storage.sync`). When
  unchecked (the default), the loop resets when you leave the page.
- **Clear** — wipe the current loop (and its saved copy if saving was on).
- **Export / Import** — download your whole loop library as a JSON file, or
  load one back in (handy for backup or moving between machines).

The status line shows the current loop and whether it's saved.

## How it works

SoundCloud plays audio through a **detached** media element (`new Audio()` that
is never added to the page), so no DOM query can find it. `inject.js` runs in
the page's own JavaScript context and patches `HTMLMediaElement.prototype.play`
to capture that element the moment it starts, then handles the loop enforcement.
`content.js` is the floating UI and talks to `inject.js` over `postMessage`.
Loop points are stored in `chrome.storage.sync`, so there's no backend and
nothing to run — the extension is fully self-contained and ready for the Chrome
Web Store.

## Notes & limits

- Loops are keyed by the track's URL path (e.g. `/artist/track-name`).
- Looping precision is ~0.1s (the boundary is polled every 100 ms). Tighten
  `EDGE` / the interval in `inject.js` if you want it snappier.
- The one brittle point is capturing the media element in `inject.js`. It relies
  on SoundCloud calling `.play()` on an `HTMLMediaElement`. If they ever switch
  to pure Web Audio (no media element), that hook would need revisiting.
- `chrome.storage.sync` limits: ~100 KB total, 8 KB per item, 512 items — far
  more than enough for loop points. If you somehow exceed it, use Export to back
  up and prune.
