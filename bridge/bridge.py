#!/usr/bin/env python3
"""Metronode all-in-one local server.

Serves two things:

1. MIDI bridge — streams MIDI input (CoreMIDI/ALSA/JACK/WinMM) to browsers
   without the Web MIDI API (Firefox, Safari, ...) over a localhost
   WebSocket on ws://127.0.0.1:8765. The web app connects automatically
   when Web MIDI is unavailable.

2. --serve mode — serves the pre-built web app from dist/ over
   http://127.0.0.1:8787/metronode/ and proxies MIDI file search/download
   from BitMidi (https://bitmidi.com, 100k+ free MIDI files) via
   /api/search and /api/download, so the in-app search works without
   cross-origin restrictions.

Run:
    python3 bridge/bridge.py                 # MIDI bridge only
    python3 bridge/bridge.py --serve         # bridge + app server + search
    python3 bridge/bridge.py --serve --open  # ...and open a browser
    python3 bridge/bridge.py --fake          # synthetic MIDI input (no hw)

Dependencies: websockets (required), python-rtmidi (MIDI backend; optional
with --serve, in which case Chrome/Edge still work via Web MIDI but Firefox
will not see MIDI devices).

Protocol (server -> client):
    {"type":"hello","api":"metronode-bridge/1","fake":false}
    {"type":"ports","ports":[{"id":"0","name":"TD-1K ..."}, ...]}   (on change)
    {"type":"message","port":"0","data":[144,38,95]}                (raw bytes)
Client -> server:
    {"type":"rescan"}

HTTP API (when --serve):
    GET /api/search?q=<query>&page=<n>  -> {"results":[{"path","title"}],"total":N}
    GET /api/download?path=<song-slug>  -> audio/midi bytes (max 5 MB)
    GET /api/status                     -> bridge health
"""

import argparse
import asyncio
import html as html_mod
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

API = "metronode-bridge/1"
BITMIDI = "https://bitmidi.com"
UA = "MetronodeBridge/1.0 (local MIDI practice app)"
MAX_MIDI_BYTES = 5 * 1024 * 1024


# Only same-machine origins may read the local API or open the MIDI socket.
LOCAL_ORIGIN = re.compile(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$")


def log(*a):
    print(*a, file=sys.stderr, flush=True)


# --------------------------------------------------------------------------
# MIDI input (real or fake)
# --------------------------------------------------------------------------

class FakeInput:
    """Synthetic MIDI source: a fake TD-1K playing a basic groove.
    Mirrors the real python-rtmidi MidiIn API: get_ports() -> names,
    get_message() -> (msg_list_of_bytes, delta_seconds) or None, one
    message per call."""

    def __init__(self):
        self._ports = ["Fake TD-1K (bridge --fake)"]
        self._pattern = [36, 42, 42, 38, 42, 36, 42, 42]  # 8th-note groove
        self._i = 0
        self._next = time.monotonic()
        self._queue = []  # pending messages, delivered one per get_message()
        self._open = None

    def get_ports(self):
        return list(self._ports)

    # sync_open_port() drives these; without them --fake logs a spurious
    # "could not open MIDI input port" on every connect request.
    def open_port(self, port):
        if not 0 <= port < len(self._ports):
            raise IndexError(f"no fake port {port}")
        self._open = port

    def close_port(self):
        self._open = None

    def is_port_open(self):
        return self._open is not None

    def get_current_api(self):
        return "fake"

    def get_message(self):
        """Non-blocking: returns one message when the queue has one."""
        if not self._queue:
            now = time.monotonic()
            if now < self._next:
                return None
            self._next += 0.125
            note = self._pattern[self._i % len(self._pattern)]
            self._i += 1
            vel = 70 + (self._i * 37) % 57
            self._queue = [[0x90, note, vel], [0x80, note, 0]]
        return (self._queue.pop(0), 0.0)


def open_real_input():
    """Open a MidiIn, trying each RtMidi backend compiled into this build,
    preferring the platform-native one (CoreMIDI/ALSA/JACK/WinMM)."""
    import rtmidi

    try:
        apis = list(rtmidi.get_compiled_api())
    except Exception:
        apis = [rtmidi.API_UNSPECIFIED]

    priority = [
        rtmidi.API_MACOSX_CORE, rtmidi.API_LINUX_ALSA,
        rtmidi.API_UNIX_JACK, rtmidi.API_WINDOWS_MM,
    ]
    ordered = [a for a in priority if a in apis] + \
              [a for a in apis if a not in priority and
               a != rtmidi.API_RTMIDI_DUMMY]

    last_err = None
    for api in ordered:
        name = rtmidi.get_api_display_name(api)
        try:
            midiin = rtmidi.MidiIn(api, name="metronode-bridge")
        except Exception as e:
            last_err = e
            log(f"backend {name}: unavailable ({e})")
            continue
        try:
            midiin.ignore_types(sysex=False, timetimestamp=True, sense=False)
        except Exception:
            pass
        return midiin

    raise RuntimeError(
        "No usable MIDI backend "
        f"(tried: {', '.join(rtmidi.get_api_display_name(a) for a in ordered)}). "
        f"Last error: {last_err}"
    )


def port_list(midiin):
    if midiin is None:
        return []
    return [
        {"id": str(i), "name": name}
        for i, name in enumerate(midiin.get_ports())
    ]


def sync_open_port(midiin, port_state):
    """rtmidi only streams from an OPEN port. Real backends start closed, and
    close again when a device is unplugged, so keep the wanted port open:
    the user-selected index (from a {"type":"connect"} message) when valid,
    otherwise the first available input."""
    try:
        names = midiin.get_ports()
        prefer = port_state.get("prefer")

        def default_idx():
            # ALSA/DUMMY builds often expose a "Midi Through" loopback first;
            # skip it so a real kit becomes the default when one is present.
            for i, n in enumerate(names):
                if "midi through" not in str(n).lower():
                    return i
            return 0

        want = prefer if (prefer is not None and prefer < len(names)) \
            else (default_idx() if names else None)
        if want is None:
            try:
                if midiin.is_port_open():
                    midiin.close_port()
            except Exception:
                pass
            port_state["idx"] = None
            return
        if port_state.get("idx") == want and midiin.is_port_open():
            return
        try:
            midiin.open_port(want)
            port_state["idx"] = want
            log(f"opened MIDI input port {want}: {names[want]}")
        except Exception as e:
            log(f"could not open MIDI input port {want}: {e}")
    except Exception as e:
        log(f"MIDI port check failed: {e}")


# --------------------------------------------------------------------------
# BitMidi proxy (search + download)
# --------------------------------------------------------------------------

def http_get_text(url, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", errors="replace")


def http_get_bytes(url, max_bytes=MAX_MIDI_BYTES, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError("file too large")
    return data


def bitmidi_search(q, page=0):
    url = f"{BITMIDI}/search?q={urllib.parse.quote(q)}"
    if page:
        url += f"&page={int(page)}"
    page_html = http_get_text(url)

    seen = set()
    results = []
    for slug, title in re.findall(
            r'href="/([a-z0-9][a-z0-9_-]*)" title="([^"]+)"', page_html):
        if slug in seen:
            continue
        seen.add(slug)
        results.append({"path": slug, "title": html_mod.unescape(title)})

    total_m = re.search(r"([\d,]+) results", page_html)
    total = int(total_m.group(1).replace(",", "")) if total_m else None
    return {"results": results, "total": total}


def bitmidi_download(slug):
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,200}", slug):
        raise ValueError("bad song path")
    page_html = http_get_text(f"{BITMIDI}/{slug}")
    m = re.search(r'href="(/uploads/\d+\.mid)"', page_html)
    if not m:
        raise ValueError("no .mid file found on song page")
    return http_get_bytes(BITMIDI + m.group(1))


# --------------------------------------------------------------------------
# HTTP server: static app + API
# --------------------------------------------------------------------------

def make_handler(dist_dir, public_dir, get_status, verbose=False):
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, format, *args):
            if verbose:
                log(f"[http] {self.address_string()} {format % args}")

        def _send(self, code, body, ctype, extra=None):
            origin = self.headers.get("Origin")
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            if origin and LOCAL_ORIGIN.match(origin):
                self.send_header("Access-Control-Allow-Origin", origin)
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            try:
                self.end_headers()
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                # client vanished mid-response (tab closed, search aborted)
                self.close_connection = True

        def do_GET(self):
            path = self.path.split("?", 1)[0].split("#", 1)[0]

            # --- API: search
            if path == "/api/search":
                try:
                    qs = urllib.parse.parse_qs(
                        urllib.parse.urlparse(self.path).query)
                    q = (qs.get("q") or [""])[0].strip()
                    page = int((qs.get("page") or ["0"])[0])
                    if not q:
                        return self._send(400, b'{"error":"q required"}',
                                          "application/json")
                    data = json.dumps(bitmidi_search(q, page)).encode()
                    return self._send(200, data, "application/json")
                except Exception as e:
                    return self._send(502, json.dumps({"error": str(e)}).encode(),
                                      "application/json")

            # --- API: download
            if path == "/api/download":
                try:
                    qs = urllib.parse.parse_qs(
                        urllib.parse.urlparse(self.path).query)
                    slug = (qs.get("path") or [""])[0].strip("/")
                    data = bitmidi_download(slug)
                    return self._send(200, data, "audio/midi",
                                      {"Content-Disposition":
                                       f'attachment; filename="{slug}.mid"'})
                except Exception as e:
                    return self._send(502, json.dumps({"error": str(e)}).encode(),
                                      "application/json")

            # --- API: bridge status
            if path == "/api/status":
                return self._send(200, json.dumps(get_status()).encode(),
                                  "application/json")

            # --- static: app under /metronode/, everything else redirects
            if path in ("/", ""):
                self.send_response(302)
                self.send_header("Location", "/metronode/")
                self.end_headers()
                return

            if path.startswith("/metronode"):
                rel = path[len("/metronode"):].strip("/") or "index.html"
                served = None
                for base in (dist_dir, public_dir):
                    root = os.path.realpath(base)
                    cand = os.path.realpath(os.path.join(root, rel))
                    if (cand == root or cand.startswith(root + os.sep)) \
                            and os.path.isfile(cand):
                        served = cand
                        break
                if served:
                    ctype = self.guess_type(served)
                    if served.endswith(".mid"):
                        ctype = "audio/midi"
                    with open(served, "rb") as f:
                        return self._send(200, f.read(),
                                          ctype or "application/octet-stream")

            self._send(404, b"not found", "text/plain")

    return Handler


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

def main():
    ap = argparse.ArgumentParser(description="Metronode MIDI bridge + server")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765, help="WebSocket MIDI port")
    ap.add_argument("--fake", action="store_true", help="synthesize MIDI input")
    ap.add_argument("--serve", action="store_true",
                    help="also serve the built app + search API over HTTP")
    ap.add_argument("--http-port", type=int, default=8787)
    ap.add_argument("--open", action="store_true",
                    help="open the app in a browser (with --serve)")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    import websockets

    def ws_guard(connection, request):
        """Origin policy for the MIDI socket: browsers always send Origin —
        those must be local. Non-browser clients (CLI tests) may omit it.
        Without this any web page could open ws://127.0.0.1:<port> and watch
        the user's live MIDI input."""
        origin = request.headers.get("Origin")
        if origin and not LOCAL_ORIGIN.match(origin):
            return connection.respond(403, "forbidden\n")
        return None

    midiin = None
    port_state = {"idx": None, "prefer": None}
    if args.fake:
        midiin = FakeInput()
    else:
        try:
            midiin = open_real_input()
            sync_open_port(midiin, port_state)
        except Exception as e:
            if args.serve:
                log(f"WARNING: MIDI unavailable ({e}).")
                log("  The app server still works; Chrome/Edge can use Web "
                    "MIDI directly, but Firefox/Safari will have no MIDI.")
            else:
                raise SystemExit(f"FATAL: {e}")

    clients = set()
    last_ports_json = None

    log(f"Metronode bridge on ws://{args.host}:{args.port} "
        f"({'FAKE mode' if args.fake else (midiin.get_current_api() if midiin else 'no MIDI')})")

    async def handler(ws):
        clients.add(ws)
        try:
            await ws.send(json.dumps(
                {"type": "hello", "api": API, "fake": args.fake}))
            await ws.send(json.dumps(
                {"type": "ports", "ports": port_list(midiin)}))
            async for raw in ws:
                try:
                    msg = json.loads(raw)
                except (ValueError, TypeError):
                    continue
                if msg.get("type") == "rescan":
                    await ws.send(json.dumps(
                        {"type": "ports", "ports": port_list(midiin)}))
                elif msg.get("type") == "connect":
                    # Client picked a specific input port (e.g. the drum kit
                    # next to an audio interface's MIDI port).
                    try:
                        idx = int(msg.get("port"))
                    except (TypeError, ValueError):
                        continue
                    if midiin is not None and 0 <= idx < len(midiin.get_ports()):
                        port_state["prefer"] = idx
                        sync_open_port(midiin, port_state)
                    await ws.send(json.dumps(
                        {"type": "ports", "ports": port_list(midiin)}))
        except websockets.ConnectionClosed:
            pass
        finally:
            clients.discard(ws)

    async def broadcaster():
        """Poll MIDI input and fan out to all clients."""
        nonlocal last_ports_json
        if midiin is None:
            return
        # python-rtmidi renamed MidiIn.poll() to get_message(); both return
        # (message_bytes, delta_seconds) with ONE message per call.
        recv = getattr(midiin, "get_message", None) or getattr(midiin, "poll")
        last_port_check = 0.0
        while True:
            now = time.monotonic()
            if now - last_port_check > 1.0:
                last_port_check = now
                if not args.fake:
                    sync_open_port(midiin, port_state)
                pj = json.dumps(
                    {"type": "ports", "ports": port_list(midiin)})
                if pj != last_ports_json:
                    last_ports_json = pj
                    for c in list(clients):
                        try:
                            await c.send(pj)
                        except Exception:
                            clients.discard(c)

            event = recv()
            if event is None:
                await asyncio.sleep(0.002)
                continue
            msg, _delta = event
            if isinstance(msg, (str, bytes)):
                msg = list(msg.encode() if isinstance(msg, str) else msg)
            if clients and msg:
                active_port = str(port_state["idx"]
                                  if port_state["idx"] is not None else 0)
                payload = json.dumps(
                    {"type": "message", "port": active_port,
                     "data": [b & 0xFF for b in msg]})
                for c in list(clients):
                    try:
                        await c.send(payload)
                    except Exception:
                        clients.discard(c)
            await asyncio.sleep(0)  # always yield so the loop stays responsive

    if args.serve:
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        dist_dir = os.path.join(root, "dist")
        public_dir = os.path.join(root, "public")
        if not os.path.isfile(os.path.join(dist_dir, "index.html")):
            raise SystemExit(
                f"FATAL: {os.path.join(dist_dir, 'index.html')} not found.\n"
                "Build the app first: npm install && npm run build\n"
                "(or use a checkout that ships dist/ pre-built)")
        status = {
            "api": API,
            "midi": midiin is not None,
            "fake": bool(args.fake),
        }
        get_status = lambda: {**status, "ports": port_list(midiin)}
        httpd = ThreadingHTTPServer(
            (args.host, args.http_port),
            make_handler(dist_dir, public_dir, get_status, args.verbose))
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        url = f"http://{args.host}:{args.http_port}/metronode/"
        log(f"Metronode app on {url}")
        if args.open:
            try:
                import webbrowser
                threading.Timer(0.5, lambda: webbrowser.open(url)).start()
            except Exception:
                pass

    async def run_ws():
        async with websockets.serve(handler, args.host, args.port,
                                    max_size=4096, process_request=ws_guard):
            asyncio.ensure_future(broadcaster())
            await asyncio.Future()

    try:
        asyncio.run(run_ws())
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
