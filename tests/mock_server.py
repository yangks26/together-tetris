#!/usr/bin/env python3
"""Local mock of the Vercel lobby + leaderboard API + static file server (mirrors api/lobby.js & api/leaderboard.js).

Only for local Playwright runs (the Vercel serverless JS cannot run here because Node is unavailable).
Usage: python3 tests/mock_server.py [port]
"""
import json
import os
import re
import sys
import threading
import time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

USER_TTL_MS = 55_000
ROOM_TTL_MS = 55_000
SKIP_FRESH_MS = 30_000  # 변동 없는 하트비트 최적화: 30초 안에 이미 쓴 사용자/방은 저장 생략
CHAT_KEEP = 40
CHAT_RETURN = 20
CHAT_TTL_MS = 10 * 60 * 1000
GONE_MS = 15 * 1000  # leave 뒤 같은 페이지(sid)의 늦은 요청 무시

LOCK = threading.Lock()
DOC = {"v": 1, "rev": 0, "chatSeq": 0, "updatedAt": None, "users": {}, "rooms": {}, "chat": [], "gone": {}}
LB = {"v": 1, "rev": 0, "updatedAt": None, "solo": [], "multi": []}
WRITES = {"lobby": 0, "lobby_posts": 0, "leaderboard": 0}

UID_RE = re.compile(r"^[a-z0-9_-]{8,32}$")
CODE_RE = re.compile(r"^[a-z0-9]{2,8}$")

CTRL = re.compile(r"[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]")


def clean_text(raw, maxlen):
    if not isinstance(raw, str):
        return ""
    s = CTRL.sub("", raw)
    s = re.sub(r"\s+", " ", s).strip()
    return "".join(list(s)[:maxlen])


def clean_name(raw):
    return clean_text(raw, 10) or "친구"


def clean_title(raw):
    return clean_text(raw, 14)


def clean_chat(raw):
    return clean_text(raw, 80)


def clamp_int(raw, lo, hi, dflt):
    try:
        n = float(raw)
    except Exception:
        return dflt
    if n != n or n in (float("inf"), float("-inf")):
        return dflt
    return max(lo, min(hi, round(n)))


def clean_room(raw):
    if not isinstance(raw, dict):
        return None
    c = raw.get("c").lower() if isinstance(raw.get("c"), str) else ""
    if not CODE_RE.match(c):
        return None
    mx = clamp_int(raw.get("mx"), 2, 8, 4)
    h = clean_name(raw.get("h"))
    return {
        "c": c,
        "k": raw.get("k") if isinstance(raw.get("k"), str) and re.match(r"^[a-z0-9]{4,20}$", raw.get("k")) else "",
        "t": clean_title(raw.get("t")) or (h + "의 방"),
        "m": "item" if raw.get("m") == "item" else "classic",
        "p": clamp_int(raw.get("p"), 0,4, 0),
        "mx": mx,
        "pw": 1 if raw.get("pw") in (1, True) else 0,
        "n": clamp_int(raw.get("n"), 1, mx, 1),
        "st": "play" if raw.get("st") == "play" else "wait",
        "h": h,
    }


def prune(doc, now):
    for uid in list(doc["users"].keys()):
        u = doc["users"][uid]
        if not isinstance(u, dict) or not (now - int(u.get("at", 0)) <= USER_TTL_MS):
            del doc["users"][uid]
    for c in list(doc["rooms"].keys()):
        r = doc["rooms"][c]
        if (not isinstance(r, dict) or not (now - int(r.get("seen", 0)) <= ROOM_TTL_MS)
                or r.get("hu") not in doc["users"]):
            del doc["rooms"][c]
    doc["chat"] = [m for m in doc["chat"]
                   if isinstance(m, dict) and (now - int(m.get("at", 0))) <= CHAT_TTL_MS][-CHAT_KEEP:]
    gone = doc.get("gone") if isinstance(doc.get("gone"), dict) else {}
    for gid in list(gone.keys()):
        g = gone.get(gid)
        if not isinstance(g, dict) or not (now - int(g.get("at", 0)) <= GONE_MS):
            gone.pop(gid, None)
    doc["gone"] = gone


def snapshot(doc, uid, now):
    users_all = [u for u in doc["users"].values()
                 if isinstance(u, dict) and (now - int(u.get("at", 0))) <= USER_TTL_MS]
    active = {u["id"] for u in users_all}
    users = [{"id": u["id"], "n": clean_name(u.get("n")), "w": clean_title(u.get("w")), "ws": clamp_int(u.get("ws"), 0, 99999, 0)} for u in users_all]
    rooms = [{"c": r["c"], "k": r.get("k", ""), "t": r["t"], "m": r["m"], "p": r["p"], "mx": r["mx"], "pw": r["pw"],
              "n": r["n"], "st": r["st"], "h": r["h"], "mine": r.get("hu") == uid}
             for r in doc["rooms"].values()
             if isinstance(r, dict) and r.get("hu") in active and (now - int(r.get("seen", 0))) <= ROOM_TTL_MS]
    chat = [{"i": m["i"], "u": m.get("u"), "n": m.get("n"), "t": m["t"], "at": m.get("at")}
            for m in doc["chat"] if (now - int(m.get("at", 0))) <= CHAT_TTL_MS][-CHAT_RETURN:]
    return {"ok": True, "now": now, "online": len(users), "users": users, "rooms": rooms,
            "chat": chat, "chatSeq": doc.get("chatSeq", 0), "rev": doc.get("rev", 0)}


def own_room(doc, uid):
    for r in doc["rooms"].values():
        if isinstance(r, dict) and r.get("hu") == uid:
            return r
    return None


def lb_view(doc, uid, now):
    solo = [{"rank": i + 1, "n": e["n"], "s": e["s"], "l": e["l"], "m": e["m"], "me": e["u"] == uid} for i, e in enumerate(doc["solo"][:20])]
    multi = [{"rank": i + 1, "n": e["n"], "w": e["w"], "s": e["s"], "me": e["u"] == uid} for i, e in enumerate(doc["multi"][:20])]
    me = {"solo": None, "multi": None}
    if uid:
        for i, e in enumerate(doc["solo"]):
            if e["u"] == uid:
                me["solo"] = {"s": e["s"], "l": e["l"], "rank": i + 1, "m": e.get("m", "classic")}; break
        for i, e in enumerate(doc["multi"]):
            if e["u"] == uid:
                me["multi"] = {"w": e["w"], "s": e["s"], "rank": i + 1}; break
    return {"ok": True, "now": now, "rev": doc["rev"], "solo": solo, "multi": multi, "me": me}


def lb_post(body):
    uid = body.get("uid") if isinstance(body, dict) else None
    if not isinstance(uid, str) or not UID_RE.match(uid):
        return 400, {"ok": False, "error": "사용자 식별자가 올바르지 않습니다."}
    kind = body.get("kind")
    if kind not in ("solo", "multi"):
        return 400, {"ok": False, "error": "알 수 없는 랭킹 종류입니다."}
    name = clean_name(body.get("n"))
    try:
        score = max(0, min(9999999, int(round(float(body.get("score") or 0)))))
        lines = max(0, min(1000000, int(round(float(body.get("lines") or 0)))))
    except Exception:
        return 400, {"ok": False, "error": "요청 형식이 올바르지 않습니다."}
    mode = "item" if body.get("mode") == "item" else "classic"
    win = body.get("win") in (True, 1)
    if kind == "solo" and score <= 0:
        return 400, {"ok": False, "error": "기록할 점수가 없습니다."}
    if kind == "multi" and not win and score <= 0:
        return 400, {"ok": False, "error": "기록할 전적이 없습니다."}
    now = int(time.time() * 1000)
    with LOCK:
        lst = LB["solo"] if kind == "solo" else LB["multi"]
        e = next((x for x in lst if x["u"] == uid), None)
        if e is None:
            e = {"u": uid, "n": name, "s": 0, "l": 0, "m": mode, "at": now} if kind == "solo" else {"u": uid, "n": name, "w": 0, "s": 0, "at": now}
            lst.append(e)
        e["n"] = name
        changed = False
        if kind == "solo":
            if score > e["s"]:
                e["s"], e["l"], e["m"], e["at"] = score, lines, mode, now; changed = True
        else:
            if win:
                e["w"] += 1; changed = True
            if score > e["s"]:
                e["s"] = score; changed = True
            e["at"] = now
        if changed:
            LB["rev"] += 1
            LB["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            WRITES["leaderboard"] += 1
        for d in (LB["solo"], LB["multi"]):
            d.sort(key=lambda x: (-x["s"], x["at"]) if d is LB["solo"] else (-x["w"], -x["s"], x["at"]))
            del d[50:]
        return 200, lb_view(LB, uid, now)


def handle_post(body):
    op = body.get("op") if isinstance(body, dict) else None
    if op not in ("ping", "room", "chat", "leave"):
        return 400, {"ok": False, "error": "알 수 없는 요청입니다."}
    uid = body.get("uid")
    if not isinstance(uid, str) or not UID_RE.match(uid):
        return 400, {"ok": False, "error": "사용자 식별자가 올바르지 않습니다."}
    name = clean_name(body.get("n"))
    where = clean_title(body.get("w"))
    ws = clamp_int(body.get("ws"), 0, 99999, 0)
    sid = body.get("sid")[:24] if isinstance(body.get("sid"), str) else ""
    has_room = "room" in body
    room_raw = body.get("room")
    clean_r = None
    if op in ("ping", "room") and has_room and room_raw is not None:
        clean_r = clean_room(room_raw)
        if clean_r is None:
            return 400, {"ok": False, "error": "방 정보가 올바르지 않습니다."}
    text = clean_chat(body.get("text")) if op == "chat" else ""
    if op == "chat" and not text:
        return 400, {"ok": False, "error": "메시지를 입력해 주세요."}

    now = int(time.time() * 1000)
    with LOCK:
        prune(DOC, now)
        if op == "leave":
            DOC["users"].pop(uid, None)
            mine = own_room(DOC, uid)
            if mine:
                DOC["rooms"].pop(mine["c"], None)
            if sid:
                DOC["gone"][uid] = {"sid": sid, "at": now}
            DOC["rev"] += 1
            return 200, snapshot(DOC, uid, now)
        g = DOC["gone"].get(uid)
        if g:
            if sid and g.get("sid") == sid:
                return 200, snapshot(DOC, uid, now)   # 닫히는 페이지의 늦은 하트비트는 무시
            DOC["gone"].pop(uid, None)

        prev = DOC["users"].get(uid)
        had = own_room(DOC, uid)
        write = False
        user_fresh = bool(prev) and prev.get("n") == name and prev.get("w") == where and int(prev.get("ws") or 0) == ws and (now - int(prev.get("at", 0))) < SKIP_FRESH_MS
        if not user_fresh:
            write = True
        if op in ("ping", "room"):
            if has_room and room_raw is None:
                if had:
                    DOC["rooms"].pop(had["c"], None)
                    write = True
            elif clean_r:
                cur = DOC["rooms"].get(clean_r["c"])
                if cur is None or cur.get("hu") == uid:
                    if had and had["c"] != clean_r["c"]:
                        DOC["rooms"].pop(had["c"], None)
                        write = True
                    nxt = dict(clean_r, hu=uid, seen=now)
                    same = bool(cur) and all(cur.get(k2) == nxt[k2] for k2 in ("t", "m", "p", "mx", "pw", "n", "st", "h", "k"))
                    room_fresh = same and (now - int(cur.get("seen", 0))) < SKIP_FRESH_MS
                    if not room_fresh:
                        write = True
                    DOC["rooms"][clean_r["c"]] = nxt
        if op == "chat":
            DOC["chatSeq"] += 1
            DOC["chat"].append({"i": DOC["chatSeq"], "u": uid, "n": name, "t": text, "at": now})
            DOC["chat"] = DOC["chat"][-CHAT_KEEP:]
            write = True
        DOC["users"][uid] = {"id": uid, "n": name, "w": where, "ws": ws, "at": now}
        snap = snapshot(DOC, uid, now)
        WRITES["lobby_posts"] += 1
        if write:
            DOC["rev"] += 1
            DOC["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            WRITES["lobby"] += 1
        return 200, snap


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        if os.environ.get("MOCK_VERBOSE"):
            super().log_message(fmt, *args)

    def _json(self, code, obj):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        u = urlparse(self.path)
        if u.path == "/api/lobby":
            q = parse_qs(u.query)
            uid = (q.get("uid") or [""])[0]
            if not UID_RE.match(uid):
                uid = ""
            with LOCK:
                now = int(time.time() * 1000)
                self._json(200, snapshot(DOC, uid, now))
            return
        if u.path == "/__mock/state":
            with LOCK:
                self._json(200, {"doc": DOC, "leaderboard": LB, "writes": WRITES})
            return
        if u.path == "/api/leaderboard":
            q = parse_qs(u.query)
            uid = (q.get("uid") or [""])[0]
            if not UID_RE.match(uid):
                uid = ""
            with LOCK:
                self._json(200, lb_view(LB, uid, int(time.time() * 1000)))
            return
        return super().do_GET()

    def do_POST(self):
        u = urlparse(self.path)
        if u.path == "/api/lobby":
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n) if n else b""
            try:
                body = json.loads(raw.decode("utf-8") or "{}")
            except Exception:
                self._json(400, {"ok": False, "error": "요청 형식이 올바르지 않습니다."})
                return
            code, obj = handle_post(body)
            self._json(code, obj)
            return
        if u.path == "/api/leaderboard":
            n = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(n) if n else b""
            try:
                body = json.loads(raw.decode("utf-8") or "{}")
            except Exception:
                self._json(400, {"ok": False, "error": "요청 형식이 올바르지 않습니다."})
                return
            code, obj = lb_post(body)
            self._json(code, obj)
            return
        if u.path == "/__mock/age":
            # test helper: shift timestamps back (simulate silence)  {"ms": 45000}
            n = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(n).decode("utf-8") or "{}")
            ms = int(body.get("ms", 0))
            with LOCK:
                for x in list(DOC["users"].values()):
                    x["at"] = int(x.get("at", 0)) - ms
                for x in list(DOC["rooms"].values()):
                    x["seen"] = int(x.get("seen", 0)) - ms
            self._json(200, {"ok": True})
            return
        self.send_error(404)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    srv = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    print(f"mock server on http://127.0.0.1:{port} (root={ROOT})", flush=True)
    srv.serve_forever()
