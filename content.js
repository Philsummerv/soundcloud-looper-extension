// SoundCloud Segment Looper — content script (the whole extension).
//
// Responsibilities:
//   * Find SoundCloud's active <audio> element and enforce a loop on it.
//   * Render a small floating panel: set-start/end live, typed MM:SS, toggles.
//   * Persist loop points per track in chrome.storage.sync so they sync across
//     the user's signed-in Chrome browsers and survive reloads.
//   * Export / import the whole loop library as a JSON file — no server needed.
//
// This is self-contained: no backend, no host permissions. Everything the
// extension needs lives in the browser, which is what the Chrome Web Store
// requires. Default behavior: reset on leave (Save OFF).

(() => {
  "use strict";

  const POLL_MS = 100;      // how often we enforce the loop boundary
  const EDGE = 0.05;        // seconds before `end` we snap back to `start`
  const KEY = (track) => "loop:" + track;

  const state = {
    start: null,            // seconds
    end: null,              // seconds
    enabled: false,         // looping active?
    save: false,            // remember this track's loop?
    track: location.pathname,
  };

  // ---- utilities --------------------------------------------------------
  const fmt = (s) => {
    if (s == null || isNaN(s)) return "--:--";
    s = Math.max(0, s);
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const cs = Math.floor((s % 1) * 100);
    return `${m}:${String(sec).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
  };

  // Parse "M:SS", "M:SS.cc", or plain seconds -> number (or null).
  const parseTime = (txt) => {
    if (txt == null) return null;
    txt = String(txt).trim();
    if (txt === "") return null;
    if (txt.includes(":")) {
      const parts = txt.split(":");
      const m = parseFloat(parts[0]);
      const s = parseFloat(parts[1]);
      if (isNaN(m) || isNaN(s)) return null;
      return m * 60 + s;
    }
    const v = parseFloat(txt);
    return isNaN(v) ? null : v;
  };

  // SoundCloud's SPA can hold several <audio> elements (current track, a
  // preloaded next track, etc.), and the first one in the DOM is not
  // necessarily the one playing. Prefer the element that's actually active:
  // playing over paused, then whichever has advanced furthest / is most ready.
  const getAudio = () => {
    const audios = document.querySelectorAll("audio");
    if (audios.length === 0) return null;
    if (audios.length === 1) return audios[0];
    let best = null;
    let bestScore = -Infinity;
    for (const a of audios) {
      // Rank: playing (+1e6) dominates; then readiness; then progress.
      const score =
        (a.paused ? 0 : 1e6) + (a.readyState || 0) * 1e3 + (a.currentTime || 0);
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    return best || audios[0];
  };

  // ---- persistence (chrome.storage.sync) --------------------------------
  async function persist() {
    if (!state.save || state.start == null || state.end == null) return;
    const record = {
      track: state.track,
      start: state.start,
      end: state.end,
      title: document.title.replace(/\s*\|\s*SoundCloud.*$/i, "").trim(),
      updated: new Date().toISOString(),
    };
    try {
      await chrome.storage.sync.set({ [KEY(state.track)]: record });
    } catch (_) {}
    renderStatus();
  }

  async function removeSaved() {
    try {
      await chrome.storage.sync.remove(KEY(state.track));
    } catch (_) {}
  }

  async function loadSaved() {
    let rec = null;
    try {
      const got = await chrome.storage.sync.get(KEY(state.track));
      rec = got[KEY(state.track)] || null;
    } catch (_) {}
    if (rec && rec.start != null && rec.end != null) {
      state.start = Number(rec.start);
      state.end = Number(rec.end);
      state.save = true;
      state.enabled = true;
      syncInputs();
      renderStatus();
    }
  }

  // ---- export / import --------------------------------------------------
  async function exportLoops() {
    let all = {};
    try {
      all = await chrome.storage.sync.get(null);
    } catch (_) {}
    const loops = {};
    for (const [k, v] of Object.entries(all)) {
      if (k.startsWith("loop:") && v && v.start != null) loops[v.track || k.slice(5)] = v;
    }
    const blob = new Blob(
      [JSON.stringify({ loops, exported: new Date().toISOString() }, null, 2)],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sc-loops.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function importLoops() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.addEventListener("change", async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const loops = parsed.loops || parsed; // tolerate raw {track: rec} too
        const toSet = {};
        for (const [track, rec] of Object.entries(loops)) {
          if (rec && rec.start != null && rec.end != null) {
            toSet[KEY(track)] = {
              track,
              start: Number(rec.start),
              end: Number(rec.end),
              title: rec.title || "",
              updated: rec.updated || new Date().toISOString(),
            };
          }
        }
        if (Object.keys(toSet).length) {
          await chrome.storage.sync.set(toSet);
          // If the current track was imported, reflect it immediately.
          await loadSaved();
        }
        setStatus(`imported ${Object.keys(toSet).length} loop(s)`);
      } catch (e) {
        setStatus("import failed: bad file");
      }
    });
    input.click();
  }

  // ---- the loop enforcer ------------------------------------------------
  setInterval(() => {
    if (!state.enabled || state.start == null || state.end == null) return;
    const audio = getAudio();
    if (!audio || audio.paused) return;
    const t = audio.currentTime;
    // Only enforce the End boundary. We deliberately do NOT yank playback back
    // when the user scrubs to before Start — that fights manual seeking. The
    // loop simply repeats each time playback reaches End.
    if (t >= state.end - EDGE) {
      try {
        audio.currentTime = state.start;
      } catch (_) {}
    }
  }, POLL_MS);

  // ---- detect track changes (SoundCloud is a single-page app) -----------
  setInterval(() => {
    if (location.pathname !== state.track) {
      state.track = location.pathname;
      // Reset transient state; saved loops re-load below.
      state.start = state.end = null;
      state.enabled = false;
      state.save = false;
      syncInputs();
      renderStatus();
      loadSaved();
    }
  }, 700);

  // ---- UI ---------------------------------------------------------------
  let els = {};
  let statusOverride = null; // transient message shown briefly

  function buildPanel() {
    const panel = document.createElement("div");
    panel.id = "scl-panel";
    panel.innerHTML = `
      <div id="scl-head">
        <span id="scl-title">🔁 Segment Looper</span>
        <button id="scl-collapse" title="Collapse">–</button>
      </div>
      <div id="scl-body">
        <div class="scl-row">
          <button id="scl-set-start" class="scl-btn">Set Start</button>
          <input id="scl-start" class="scl-time" placeholder="0:00" />
        </div>
        <div class="scl-row">
          <button id="scl-set-end" class="scl-btn">Set End</button>
          <input id="scl-end" class="scl-time" placeholder="0:00" />
        </div>
        <div class="scl-row scl-toggles">
          <label><input type="checkbox" id="scl-enabled" /> Loop</label>
          <label><input type="checkbox" id="scl-save" /> Save this track</label>
        </div>
        <div class="scl-row">
          <button id="scl-clear" class="scl-btn scl-ghost">Clear</button>
          <button id="scl-export" class="scl-btn scl-ghost" title="Download all saved loops">Export</button>
          <button id="scl-import" class="scl-btn scl-ghost" title="Load loops from a file">Import</button>
        </div>
        <div class="scl-row">
          <span id="scl-status">no loop set</span>
        </div>
      </div>
    `;
    document.body.appendChild(panel);

    els = {
      panel,
      body: panel.querySelector("#scl-body"),
      collapse: panel.querySelector("#scl-collapse"),
      head: panel.querySelector("#scl-head"),
      setStart: panel.querySelector("#scl-set-start"),
      setEnd: panel.querySelector("#scl-set-end"),
      start: panel.querySelector("#scl-start"),
      end: panel.querySelector("#scl-end"),
      enabled: panel.querySelector("#scl-enabled"),
      save: panel.querySelector("#scl-save"),
      clear: panel.querySelector("#scl-clear"),
      export: panel.querySelector("#scl-export"),
      import: panel.querySelector("#scl-import"),
      status: panel.querySelector("#scl-status"),
    };

    // Live "mark current position" buttons.
    els.setStart.addEventListener("click", () => {
      const a = getAudio();
      if (!a) return;
      state.start = a.currentTime;
      if (state.end == null) state.enabled = els.enabled.checked;
      syncInputs();
      persist();
    });
    els.setEnd.addEventListener("click", () => {
      const a = getAudio();
      if (!a) return;
      state.end = a.currentTime;
      syncInputs();
      persist();
    });

    // Typed fine-tuning.
    els.start.addEventListener("change", () => {
      const v = parseTime(els.start.value);
      if (v != null) state.start = v;
      syncInputs();
      persist();
    });
    els.end.addEventListener("change", () => {
      const v = parseTime(els.end.value);
      if (v != null) state.end = v;
      syncInputs();
      persist();
    });

    els.enabled.addEventListener("change", () => {
      state.enabled = els.enabled.checked;
      if (state.enabled) {
        const a = getAudio();
        if (a && state.start != null) {
          try { a.currentTime = state.start; } catch (_) {}
        }
      }
    });

    els.save.addEventListener("change", () => {
      state.save = els.save.checked;
      if (state.save) persist();
      else removeSaved();
      renderStatus();
    });

    els.clear.addEventListener("click", () => {
      state.start = state.end = null;
      state.enabled = false;
      syncInputs();
      if (state.save) removeSaved();
      renderStatus();
    });

    els.export.addEventListener("click", exportLoops);
    els.import.addEventListener("click", importLoops);

    els.collapse.addEventListener("click", () => {
      const hidden = els.body.style.display === "none";
      els.body.style.display = hidden ? "" : "none";
      els.collapse.textContent = hidden ? "–" : "+";
    });

    makeDraggable(panel, els.head);
    syncInputs();
    renderStatus();
  }

  function syncInputs() {
    if (!els.start) return;
    if (document.activeElement !== els.start)
      els.start.value = state.start == null ? "" : fmt(state.start);
    if (document.activeElement !== els.end)
      els.end.value = state.end == null ? "" : fmt(state.end);
    els.enabled.checked = state.enabled;
    els.save.checked = state.save;
  }

  // Show a transient message (import result, etc.) then fall back to status.
  function setStatus(msg) {
    statusOverride = msg;
    renderStatus();
    setTimeout(() => {
      statusOverride = null;
      renderStatus();
    }, 2500);
  }

  function renderStatus() {
    if (!els.status) return;
    if (statusOverride) {
      els.status.textContent = statusOverride;
      return;
    }
    const have = state.start != null && state.end != null
      ? `${fmt(state.start)} → ${fmt(state.end)}`
      : "no loop set";
    els.status.textContent = `${have} · ${state.save ? "saved (synced)" : "not saved"}`;
  }

  function makeDraggable(panel, handle) {
    let ox = 0, oy = 0, dragging = false;
    handle.addEventListener("mousedown", (e) => {
      if (e.target.id === "scl-collapse") return;
      dragging = true;
      const r = panel.getBoundingClientRect();
      ox = e.clientX - r.left;
      oy = e.clientY - r.top;
      e.preventDefault();
    });
    document.addEventListener("mousemove", (e) => {
      if (!dragging) return;
      panel.style.left = e.clientX - ox + "px";
      panel.style.top = e.clientY - oy + "px";
      panel.style.right = "auto";
      panel.style.bottom = "auto";
    });
    document.addEventListener("mouseup", () => (dragging = false));
  }

  // ---- boot -------------------------------------------------------------
  function boot() {
    if (document.getElementById("scl-panel")) return;
    buildPanel();
    loadSaved();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
