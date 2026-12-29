#!/usr/bin/env python3
"""로컬 테스트용 최소 MQTT 3.1.1 over WebSocket 브로커 (QoS 0 전용).

샌드박스에서는 UDP 가 막혀 WebRTC 데이터 채널이 열리지 않으므로,
E2E 테스트에서 중계(relay) 폴백 경로를 실제로 태우기 위해 쓴다.

  python3 tests/relay_broker.py [port=8888] [--cert cert.pem --key key.pem]
"""
import argparse
import asyncio
import ssl
import sys

from websockets.asyncio.server import serve

SUBSCRIBERS = {}   # topic -> set of websockets
RETAINED = {}      # topic -> payload bytes


def enc_len(n):
    out = bytearray()
    while True:
        d = n % 128
        n //= 128
        if n > 0:
            d |= 128
        out.append(d)
        if n == 0:
            break
    return bytes(out)


async def deliver(topic, payload):
    subs = list(SUBSCRIBERS.get(topic, ()))
    if not subs:
        return
    tb = topic.encode()
    pkt = b"\x30" + enc_len(2 + len(tb) + len(payload)) + len(tb).to_bytes(2, "big") + tb + payload
    for ws in subs:
        try:
            await ws.send(pkt)
        except Exception:
            pass


async def ws_handler(ws):
    """Header byte(패킷 타입 + flags)를 보존하려고 직접 파싱한다."""
    buf = bytearray()
    subs = set()
    try:
        async for msg in ws:
            if isinstance(msg, str):
                continue
            buf.extend(msg)
            while True:
                if len(buf) < 2:
                    break
                mult, length, i = 1, 0, 1
                ok = True
                while True:
                    if i >= len(buf):
                        ok = False
                        break
                    d = buf[i]; i += 1
                    length += (d & 127) * mult; mult *= 128
                    if not (d & 128):
                        break
                if not ok or len(buf) < i + length:
                    break
                head = buf[0]
                ptype = head >> 4
                flags = head & 15
                body = bytes(buf[i:i + length])
                del buf[:i + length]
                if ptype == 1:  # CONNECT
                    await ws.send(b"\x20\x02\x00\x00")
                elif ptype == 8:  # SUBSCRIBE
                    pid = body[:2]
                    pos = 2
                    topics = []
                    while pos < len(body):
                        tl = (body[pos] << 8) | body[pos + 1]
                        topics.append(body[pos + 2:pos + 2 + tl].decode())
                        pos += 2 + tl + 1
                    rc = []
                    for t in topics:
                        SUBSCRIBERS.setdefault(t, set()).add(ws)
                        subs.add(t)
                        if t in RETAINED:
                            tb = t.encode(); pl = RETAINED[t]
                            pkt = b"\x31" + enc_len(2 + len(tb) + len(pl)) + len(tb).to_bytes(2, "big") + tb + pl
                            try:
                                await ws.send(pkt)
                            except Exception:
                                pass
                        rc.append(0)
                    await ws.send(bytes([0x90]) + enc_len(len(pid) + len(rc)) + pid + bytes(rc))
                elif ptype == 3:  # PUBLISH
                    tl = (body[0] << 8) | body[1]
                    topic = body[2:2 + tl].decode()
                    payload = body[2 + tl:]
                    retain = bool(flags & 1)
                    if retain:
                        if payload:
                            RETAINED[topic] = payload
                        else:
                            RETAINED.pop(topic, None)
                    tb = topic.encode()
                    pkt = b"\x30" + enc_len(2 + len(tb) + len(payload)) + len(tb).to_bytes(2, "big") + tb + payload
                    for other in list(SUBSCRIBERS.get(topic, ())):
                        try:
                            await other.send(pkt)
                        except Exception:
                            pass
                elif ptype == 12:  # PINGREQ
                    await ws.send(b"\xd0\x00")
                elif ptype == 14:  # DISCONNECT
                    return
    except Exception:
        pass
    finally:
        for t in subs:
            s = SUBSCRIBERS.get(t)
            if s:
                s.discard(ws)
                if not s:
                    SUBSCRIBERS.pop(t, None)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("port", nargs="?", type=int, default=8888)
    ap.add_argument("--cert")
    ap.add_argument("--key")
    a = ap.parse_args()
    ssl_ctx = None
    if a.cert and a.key:
        ssl_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ssl_ctx.load_cert_chain(a.cert, a.key)
    async with serve(ws_handler, "127.0.0.1", a.port, subprotocols=["mqtt"], ssl=ssl_ctx, max_size=2 ** 20):
        print(f"relay broker on {'wss' if ssl_ctx else 'ws'}://127.0.0.1:{a.port}/mqtt", flush=True)
        await asyncio.Future()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        sys.exit(0)
