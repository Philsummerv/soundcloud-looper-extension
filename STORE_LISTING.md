# Chrome Web Store listing — copy & answers

Paste these into the Web Store developer dashboard fields when you submit.

## Name
SoundCloud Segment Looper

## Summary (max 132 chars)
Loop any segment of a SoundCloud track. Set start/end on the fly, fine-tune by typing, and save loops per track.

## Description
Practicing an instrument, learning lyrics, transcribing a solo, or just want to
hear one part on repeat? SoundCloud Segment Looper lets you loop any section of
a SoundCloud track.

Features:
• Set Start / Set End live while the track plays — one click each.
• Fine-tune boundaries by typing an exact time (M:SS or M:SS.cc).
• Loop toggle — playback snaps back to your start point every time it reaches
  the end.
• Save this track — remember a loop per track; it reloads automatically and
  syncs across the Chrome browsers you're signed into.
• Export / Import your whole loop library as a JSON file for backup.
• A small, draggable panel that stays out of your way.

No account, no setup, no server — it just works on soundcloud.com. The extension
collects no personal data; saved loops stay in your own Chrome account.

## Category
Suggested: "Entertainment" (or "Productivity").

## Language
English

## Single purpose (required field)
This extension has one purpose: to let the user loop a chosen time segment of a
track on soundcloud.com.

## Permission justifications
- **storage**: Used to save the user's loop points (start/end times per track)
  via chrome.storage.sync so they persist across sessions and sync across the
  user's own Chrome browsers. No data leaves the user's account.
- **Host access to soundcloud.com** (via content scripts): Required to display
  the looping controls on SoundCloud pages and to read/seek the currently
  playing track so it can loop the chosen segment. The extension runs only on
  https://soundcloud.com/*.

## Data usage disclosures (Privacy practices tab)
- Does the extension collect user data? Answer: The only data stored is the
  user's own loop points, kept locally in chrome.storage.sync. It is NOT
  collected by or transmitted to the developer or any third party.
- Personally identifiable information: No
- Health information: No
- Financial information: No
- Authentication information: No
- Personal communications: No
- Location: No
- Web history: No
- User activity (clicks/mouse/keystrokes): No
- Website content: No
- Check the three certification checkboxes (no selling data, no unrelated use,
  no creditworthiness use) — all true here.

## Privacy policy URL
Use the raw URL of PRIVACY.md in the GitHub repo, e.g.:
https://github.com/Philsummerv/soundcloud-looper-extension/blob/main/PRIVACY.md

## Screenshots (required: at least one, 1280x800 or 640x400)
Take a screenshot of a SoundCloud track page with the 🔁 Segment Looper panel
visible and a loop set. Crop/scale to 1280x800. One or two is plenty.
