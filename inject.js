// SoundCloud Segment Looper — main-world interceptor.
//
// Runs in the PAGE's JavaScript context (not the isolated content-script
// world) at document_start. SoundCloud plays audio through a *detached*
// media element (`new Audio()` that is never added to the DOM), so no DOM
// query can find it. Instead we patch HTMLMediaElement.prototype.play to
// capture the element the instant SoundCloud plays it, then own the loop
// enforcement here (only this world can touch that element) and bridge to the
// UI (content.js) over window.postMessage.

(() => {
  "use strict";

  const EDGE = 0.05;      // seconds before `end` we snap back to `start`
  let media = null;       // the active media element, once captured
  const loop = { start: null, end: null, enabled: false };

  const consider = (el) => {
    if (el instanceof HTMLMediaElement) media = el;
  };

  // Capture on play() — works even for detached elements (prototype is global).
  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    consider(this);
    return origPlay.apply(this, arguments);
  };
  // Bonus capture for any element that is in the DOM tree.
  document.addEventListener("playing", (e) => consider(e.target), true);
  document.addEventListener("timeupdate", (e) => consider(e.target), true);

  // Enforce the loop and broadcast the current time to the UI, every 100 ms.
  setInterval(() => {
    const hasMedia = !!media;
    let t = null;
    let paused = true;
    if (media) {
      t = media.currentTime;
      paused = media.paused;
      if (loop.enabled && loop.start != null && loop.end != null && !paused) {
        // Only enforce the End boundary; never fight a manual scrub back.
        if (t >= loop.end - EDGE) {
          try { media.currentTime = loop.start; } catch (_) {}
        }
      }
    }
    window.postMessage({ __scl: "time", time: t, hasMedia, paused }, "*");
  }, 100);

  // Commands from the UI (content.js).
  window.addEventListener("message", (e) => {
    if (e.source !== window) return;
    const d = e.data;
    if (!d || d.__scl !== "cmd") return;
    if (d.action === "setLoop") {
      loop.start = d.start;
      loop.end = d.end;
      loop.enabled = d.enabled;
    } else if (d.action === "seek" && media && d.time != null) {
      try { media.currentTime = d.time; } catch (_) {}
    }
  });
})();
