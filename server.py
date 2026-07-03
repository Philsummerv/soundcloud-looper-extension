#!/usr/bin/env python3
"""
SoundCloud Looper — local backend.

A tiny dependency-free HTTP server that stores per-track loop segments and
serves them back to the Chrome extension. Looping itself happens in the
browser (JS shim); this backend only persists, lists, and exports loops.

Run:
    python server.py            # listens on http://127.0.0.1:8765
    python server.py --port 9000

Data is stored next to this file in `loops.json`.

Endpoints (all JSON, CORS-open so the extension can reach them):
    GET    /health                  -> {"ok": true}
    GET    /loop?track=<id>         -> {"track","start","end","title",...} or {}
    POST   /loop                     -> save/update; body: {track,start,end,title}
    DELETE /loop?track=<id>         -> remove a track's loop
    GET    /loops                    -> {"loops": {...all...}, "count": N}
    GET    /export                   -> same data with a download header
"""

import argparse
import json
import os
import threading
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs

DATA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "loops.json")
_lock = threading.Lock()


def _now():
    return datetime.now(timezone.utc).isoformat()


def load_data():
    """Return the dict of {track_id: loop_record}. Tolerates a missing/bad file."""
    if not os.path.exists(DATA_FILE):
        return {}
    try:
        with open(DATA_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except (json.JSONDecodeError, OSError):
        return {}


def save_data(data):
    """Write atomically so a crash mid-write can't corrupt the store."""
    tmp = DATA_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(tmp, DATA_FILE)


def validate_loop(body):
    """Return (record, error). record is a clean dict ready to store."""
    track = (body.get("track") or "").strip()
    if not track:
        return None, "missing 'track'"
    try:
        start = float(body.get("start"))
        end = float(body.get("end"))
    except (TypeError, ValueError):
        return None, "'start' and 'end' must be numbers (seconds)"
    if start < 0 or end < 0:
        return None, "times must be >= 0"
    if end <= start:
        return None, "'end' must be greater than 'start'"
    return {
        "track": track,
        "start": round(start, 3),
        "end": round(end, 3),
        "title": (body.get("title") or "").strip(),
        "updated": _now(),
    }, None


class Handler(BaseHTTPRequestHandler):
    server_version = "SCLooper/1.0"

    # ---- helpers ---------------------------------------------------------
    def _send(self, status, payload, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        # CORS: the extension's service worker calls us from a different origin.
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length") or 0)
        if not length:
            return {}
        raw = self.rfile.read(length)
        try:
            return json.loads(raw.decode("utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            return None

    def log_message(self, fmt, *args):  # quieter, single-line logs
        print(f"[{datetime.now().strftime('%H:%M:%S')}] {fmt % args}")

    # ---- verbs -----------------------------------------------------------
    def do_OPTIONS(self):
        # A 204 must not carry a body; just send the CORS preflight headers.
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        qs = parse_qs(parsed.query)

        if path == "/health":
            return self._send(200, {"ok": True})

        if path == "/loop":
            track = (qs.get("track", [""])[0]).strip()
            if not track:
                return self._send(400, {"error": "missing 'track' query param"})
            with _lock:
                rec = load_data().get(track, {})
            return self._send(200, rec)

        if path == "/loops":
            with _lock:
                data = load_data()
            return self._send(200, {"loops": data, "count": len(data)})

        if path == "/export":
            with _lock:
                data = load_data()
            stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
            headers = {
                "Content-Disposition": f'attachment; filename="sc-loops-{stamp}.json"'
            }
            return self._send(200, {"loops": data, "exported": _now()}, headers)

        return self._send(404, {"error": "not found"})

    def do_POST(self):
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        if path != "/loop":
            return self._send(404, {"error": "not found"})

        body = self._read_json()
        if body is None:
            return self._send(400, {"error": "invalid JSON body"})

        record, err = validate_loop(body)
        if err:
            return self._send(400, {"error": err})

        with _lock:
            data = load_data()
            data[record["track"]] = record
            save_data(data)
        return self._send(200, {"saved": True, "loop": record})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = parsed.path.rstrip("/") or "/"
        qs = parse_qs(parsed.query)
        if path != "/loop":
            return self._send(404, {"error": "not found"})

        track = (qs.get("track", [""])[0]).strip()
        if not track:
            return self._send(400, {"error": "missing 'track' query param"})

        with _lock:
            data = load_data()
            existed = data.pop(track, None) is not None
            if existed:
                save_data(data)
        return self._send(200, {"deleted": existed})


def main():
    ap = argparse.ArgumentParser(description="SoundCloud Looper backend")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    args = ap.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"SoundCloud Looper backend -> http://{args.host}:{args.port}")
    print(f"Storing loops in: {DATA_FILE}")
    print("Press Ctrl+C to stop.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down.")
        server.shutdown()


if __name__ == "__main__":
    main()
