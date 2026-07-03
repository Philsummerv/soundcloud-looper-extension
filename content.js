// SoundCloud Segment Looper — content script (the JS shim).
//
// Responsibilities:
//   * Find SoundCloud's <audio> element and enforce a loop on it.
//   * Render a small floating panel: set-start/end live, typed MM:SS, toggles.
//   * Persist loop points per track via the Python backend (with a
//     chrome.storage.local fallback so saving still works if the backend
//     happens to be offline). Default behavior: reset on leave (save OFF).
//
// Only the JS layer can touch SoundCloud audio, so the actual looping lives
// here; the backend just stores/serves the points.

(() => {
  "use strict";

  const POLL_MS = 100;      // how often we enforce the loop boundary
  const EDGE = 0.05;        // seconds before `end` we snap back to `start`

  const state = {
    start: null,            // seconds
    end: null,              // seconds
    enabled: false,         // looping active?
    save: false,            // remember this track's loop?
    track: location.pathname,
    backendOk: false,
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

  const send = (action, payload) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage({ action, payload }, (resp) =>
          resolve(resp || { ok: false, error: "no response" })
        );
      } catch (e) {
        resolve({ ok: false, error: String(e) });
      }
    });

  // ---- persistence ------------------------------------------------------
  async function persist() {
    if (!state.save || state.start == null || state.end == null) return;
    const payload = {
      track: state.track,
      start: state.start,
      end: state.end,
      title: document.title.replace(/\s*\|\s*SoundCloud.*$/i, "").trim(),
    };
    const resp = await send("saveLoop", payload);
    if (resp && resp.ok) {
      state.backendOk = true;
    } else {
      // Backend offline — keep saving working via local storage.
      state.backendOk = false;
      try {
        await chrome.storage.local.set({ ["loop:" + state.track]: payload });
      } catch (_) {}
    }
    renderStatus();
  }

  async function removeSaved() {
    await send("deleteLoop", { track: state.track });
    try {
      await chrome.storage.local.remove("loop:" + state.track);
    } catch (_) {}
  }

  async function loadSaved() {
    // Try backend first, then local fallback.
    const resp = await send("getLoop", { track: state.track });
    let rec = null;
    if (resp && resp.ok && resp.data && resp.data.start != null) {
      rec = resp.data;
      state.backendOk = true;
    } else {
      if (resp && resp.ok) state.backendOk = true;
      try {
        const got = await chrome.storage.local.get("loop:" + state.track);
        rec = got["loop:" + state.track] || null;
      } catch (_) {}
    }
    if (rec && rec.start != null && rec.end != null) {
      state.start = Number(rec.start);
      state.end = Number(rec.end);
      state.save = true;
      state.enabled = true;
      syncInputs();
      renderStatus();
    }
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
          <span id="scl-status">backend: …</span>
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

  function renderStatus() {
    if (!els.status) return;
    const where = state.backendOk ? "backend ✓" : "local only";
    const have = state.start != null && state.end != null
      ? `${fmt(state.start)} → ${fmt(state.end)}`
      : "no loop set";
    els.status.textContent = `${have} · ${state.save ? where : "not saved"}`;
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
    // Probe backend so the status line is honest from the start.
    send("health").then((r) => {
      state.backendOk = !!(r && r.ok);
      renderStatus();
    });
    loadSaved();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
