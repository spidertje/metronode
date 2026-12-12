#!/usr/bin/env python3
"""DrumTutor MIDI bridge.

Streams MIDI input from USB devices (e.g. a Roland TD-1K) to browsers that
have no Web MIDI API (Firefox, Safari, ...) over a localhost WebSocket.

Run next to the app:
    python3 bridge/bridge.py            # needs python-rtmidi + websockets
    python3 bridge/bridge.py --fake     # synthetic port, for testing without hardware

The web app connects automatically to ws://127.0.0.1:8765 when Web MIDI
is unavailable.

Protocol (JSON messages, server -> client):
    {"type":"hello","api":"drumtutor-bridge/1","fake":false}
    {"type":"ports","ports":[{"id":"0","name":"TD-1K ..."}, ...]}   (sent on change)
    {"type":"message","port":"0","data":[144,38,95]}                (raw MIDI bytes)

Client -> server:
    {"type":"rescan"}   (re-enumerate ports immediately)
"""

import argparse
import asyncio
import json
import sys
import time

API = "drumtutor-bridge/1"


def log(*a):
    print(*a, file=sys.stderr, flush=True)


class FakeInput:
    """Synthetic MIDI source: a fake TD-1K playing a basic groove."""

    def __init__(self):
        self._ports = ["Fake TD-1K (bridge --fake)"]
        self._pattern = [36, 42, 42, 38, 42, 36, 42, 42]  # 8th-note groove
        self._i = 0
        self._next = time.monotonic()

    def get_ports(self):
        return list(self._ports)

    def get_current_api(self):
        return "fake"

    def poll(self):
        """Non-blocking: returns an event only when the next hit is due."""
        now = time.monotonic()
        if now < self._next:
            return None
        self._next += 0.125
        note = self._pattern[self._i % len(self._pattern)]
        self._i += 1
        vel = 70 + (self._i * 37) % 57
        return (0.0, [[0x90, note, vel], [0x80, note, 0]])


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
            midiin = rtmidi.MidiIn(api, name="drumtutor-bridge")
        except Exception as e:
            last_err = e
            log(f"backend {name}: unavailable ({e})")
            continue
        try:
            midiin.ignore_types(sysex=False, timetimestamp=True, sense=False)
        except Exception:
            pass
        return midiin

    raise SystemExit(
        "No usable MIDI backend on this system "
        f"(tried: {', '.join(rtmidi.get_api_display_name(a) for a in ordered)}). "
        f"Last error: {last_err}"
    )


def port_list(midiin):
    return [
        {"id": str(i), "name": name}
        for i, name in enumerate(midiin.get_ports())
    ]


async def main():
    ap = argparse.ArgumentParser(description="DrumTutor MIDI bridge")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--fake", action="store_true", help="synthesize MIDI input")
    args = ap.parse_args()

    import websockets

    midiin = FakeInput() if args.fake else open_real_input()
    clients = set()
    last_ports_json = None

    log(f"DrumTutor MIDI bridge on ws://{args.host}:{args.port} "
        f"({'FAKE mode' if args.fake else midiin.get_current_api()})")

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
        except websockets.ConnectionClosed:
            pass
        finally:
            clients.discard(ws)

    async def broadcaster():
        """Poll MIDI input and fan out to all clients."""
        nonlocal last_ports_json
        last_port_check = 0.0
        while True:
            now = time.monotonic()
            if now - last_port_check > 1.0:
                last_port_check = now
                pj = json.dumps({"type": "ports", "ports": port_list(midiin)})
                if pj != last_ports_json:
                    last_ports_json = pj
                    for c in list(clients):
                        try:
                            await c.send(pj)
                        except Exception:
                            clients.discard(c)

            event = midiin.poll()
            if event is None:
                await asyncio.sleep(0.002)
                continue
            delta, data = event
            if isinstance(data, (str, bytes)):
                data = [data]
            if clients:
                for m in data:
                    payload = json.dumps(
                        {"type": "message", "port": "0",
                         "data": [b & 0xFF for b in m]})
                    for c in list(clients):
                        try:
                            await c.send(payload)
                        except Exception:
                            clients.discard(c)
            await asyncio.sleep(0)  # always yield so the loop stays responsive

    async with websockets.serve(handler, args.host, args.port, max_size=4096):
        asyncio.ensure_future(broadcaster())
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
