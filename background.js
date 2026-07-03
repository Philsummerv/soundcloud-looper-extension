// Service worker: the only place allowed to talk to the Python backend.
//
// SoundCloud's page has a strict Content-Security-Policy that blocks the
// content script from fetching http://localhost directly. So the content
// script sends a message here, and the service worker (which is not bound by
// the page CSP) makes the actual HTTP call and returns the result.

const BACKEND = "http://127.0.0.1:8765";

async function callBackend(action, payload = {}) {
  try {
    let url = BACKEND;
    const opts = { method: "GET" };

    switch (action) {
      case "health":
        url += "/health";
        break;
      case "getLoop":
        url += "/loop?track=" + encodeURIComponent(payload.track);
        break;
      case "saveLoop":
        url += "/loop";
        opts.method = "POST";
        opts.headers = { "Content-Type": "application/json" };
        opts.body = JSON.stringify(payload);
        break;
      case "deleteLoop":
        url += "/loop?track=" + encodeURIComponent(payload.track);
        opts.method = "DELETE";
        break;
      case "listLoops":
        url += "/loops";
        break;
      default:
        return { ok: false, error: "unknown action: " + action };
    }

    const res = await fetch(url, opts);
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    // Almost always: backend not running.
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.action) return false;
  callBackend(msg.action, msg.payload || {}).then(sendResponse);
  return true; // keep the message channel open for the async response
});
