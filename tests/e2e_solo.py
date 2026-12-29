#!/usr/bin/env python3
"""같이 테트리스 — 기능 E2E: 모바일 패드 배치/멀티터치, 보드 제스처, DAS/ARR, 일시정지, BGM, AI 봇 대전, 랭킹/전적

  로컬:  python3 tests/mock_server.py 8765 &
         python3 tests/e2e_solo.py --base http://127.0.0.1:8765 --shots ../tmp/tt_solo_shots_local
  라이브: python3 tests/e2e_solo.py --base https://together-tetris.vercel.app --live --shots ../tmp/tt_solo_shots_live
"""
import argparse
import json
import os
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright

UID_M = "eeeeeeeeeeeeeee5"
UID_D = "ddddddddddddddd4"

PAD_IDS = ["bHold", "bLeft", "bRight", "bDown", "bRot", "bDrop"]


class Runner:
    def __init__(self, base, shots, live=False):
        self.base = base.rstrip("/")
        self.shots = shots
        os.makedirs(shots, exist_ok=True)
        self.live = live
        self.results = []
        self.console = []

    def shot(self, page, name):
        path = os.path.join(self.shots, name)
        try:
            page.screenshot(path=path, full_page=False)
        except Exception as e:
            print("  ! screenshot failed:", name, e)
            return None
        print("  [shot]", path)
        return path

    def check(self, name, ok, detail=""):
        self.results.append({"name": name, "ok": bool(ok), "detail": str(detail)})
        print(("  PASS  " if ok else "  FAIL  ") + name + ((" — " + str(detail)) if detail else ""))
        return ok

    def wait_until(self, fn, timeout=8.0, interval=0.12):
        t0 = time.time()
        while time.time() - t0 < timeout:
            try:
                v = fn()
                if v:
                    return v, time.time() - t0
            except Exception:
                pass
            time.sleep(interval)
        return None, time.time() - t0

    def st(self, page, expr):
        return page.evaluate("() => { const S = window.__tt.S; const G = S.G; return " + expr + "; }")

    def open(self, browser, name, uid, viewport, touch=False, size=None, speed=None):
        ctx = browser.new_context(viewport=viewport, locale="ko-KR", has_touch=touch, is_mobile=touch, ignore_https_errors=True)
        init = "try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(uid)
        if size is not None:
            init += " try { localStorage.setItem('tt-size', '%s'); } catch (e) {}" % size
        if speed is not None:
            init += " try { localStorage.setItem('tt-speed', '%s'); } catch (e) {}" % speed
        ctx.add_init_script(init)
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        page.goto(self.base + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=15000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
        page.fill("#nick", name)
        page.dispatch_event("#nick", "change")
        page.wait_for_timeout(200)
        return ctx, page

    # ---------- helpers ----------
    def start_solo(self, page, item=False):
        page.click("#btnSoloItem" if item else "#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
        page.wait_for_timeout(150)

    def to_menu(self, page):
        for _ in range(4):
            if page.is_visible("#pMenu:not([hidden])"):
                return
            if page.is_visible("#pOver:not([hidden])"):
                page.click("#btnMenu")
            elif page.is_visible("#btnExit"):
                page.click("#btnExit")
            else:
                page.evaluate("() => window.__tt.game.leaveToMenu()")
            page.wait_for_timeout(300)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=8000)

    @staticmethod
    def rects(page):
        return page.evaluate("""(ids) => ids.map((id) => { const el = document.getElementById(id); const r = el.getBoundingClientRect(); return { id, x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; })""", PAD_IDS)

    @staticmethod
    def overlaps(a, b, margin=0.0):
        return not (a["right"] + margin <= b["x"] or b["right"] + margin <= a["x"] or a["bottom"] + margin <= b["y"] or b["bottom"] + margin <= a["y"])

    # ---------- touch (CDP) ----------
    def touch(self, client, typ, points):
        client.send("Input.dispatchTouchEvent", {
            "type": typ,
            "touchPoints": [{"x": float(x), "y": float(y), "id": int(i), "radiusX": 10, "radiusY": 10, "force": 1} for (i, x, y) in points],
        })

    def center(self, page, sel):
        r = page.evaluate("(s) => { const r = (s.startsWith('#') ? document.querySelector(s) : document.getElementById(s)).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }", sel)
        return r["x"], r["y"]

    # ---------- layout ----------
    def layout_check(self, browser, label, vw, vh, size):
        ctx, page = self.open(browser, "모바일" + label, UID_M, {"width": vw, "height": vh}, touch=True, size=str(size))
        page.wait_for_timeout(300)
        page.click("#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
        page.wait_for_timeout(400)
        allr = self.rects(page)
        rs = [r for r in allr if r["w"] > 1 and r["h"] > 1]   # 기본 패드에서 숨겨진 #bHold 등은 제외
        by = {r["id"]: r for r in rs}
        min_gap = 1e9
        bad = []
        for i in range(len(rs)):
            for j in range(i + 1, len(rs)):
                a, b = rs[i], rs[j]
                if self.overlaps(a, b, 0):
                    bad.append((a["id"], b["id"]))
                # gap between rects (only meaningful when aligned on an axis)
                if not (a["right"] <= b["x"] or b["right"] <= a["x"]):
                    g = min(abs(a["bottom"] - b["y"]), abs(b["bottom"] - a["y"]))
                    if abs(a["bottom"] - b["y"]) < 200 or abs(b["bottom"] - a["y"]) < 200:
                        min_gap = min(min_gap, g)
                if not (a["bottom"] <= b["y"] or b["bottom"] <= a["y"]):
                    g = min(abs(a["right"] - b["x"]), abs(b["right"] - a["x"]))
                    min_gap = min(min_gap, g)
        inside = all(r["x"] >= 0 and r["y"] >= 0 and r["right"] <= vw + 0.5 and r["bottom"] <= vh + 0.5 for r in rs)
        sizes_ok = all(r["h"] >= 34 and r["w"] >= 48 for r in rs)
        # zone gap (left group right edge to right group left edge)
        zone_gap = round(by["bRot"]["x"] - by["bRight"]["right"], 1)
        self.check("모바일 패드 %s: 겹침 없음·화면 안·최소 간격 %.1fpx·좌우 그룹 간격 %.1fpx" % (label, min_gap, zone_gap),
                   (not bad) and inside and sizes_ok and min_gap >= 8 and zone_gap >= 18,
                   "overlaps=%s min_gap=%.1f inside=%s sizes_ok=%s rects=%s" % (bad, min_gap, inside, sizes_ok, json.dumps(rs, ensure_ascii=False)))
        # 기본 패드: 보관 버튼 없음(←·→·↓·회전·낙하만) · 보관 탭 박스는 레벨 아래에 있고 ≥44px · 탭하면 보관이 된다
        hold_vis = page.is_visible("#bHold")
        pad_ids = sorted(r["id"] for r in rs)
        box = page.evaluate("() => { const r = document.getElementById('holdBox').getBoundingClientRect(); const l = document.getElementById('stLevel').getBoundingClientRect(); return { w: r.width, h: r.height, x: r.x, y: r.y, right: r.right, bottom: r.bottom, levelBottom: l.bottom, scrollW: document.documentElement.scrollWidth }; }")
        cur_t = page.evaluate("() => window.__tt.S.G && window.__tt.S.G.cur ? window.__tt.S.G.cur.t : null")
        page.tap("#holdBox")
        page.wait_for_timeout(180)
        held = page.evaluate("(t) => { const G = window.__tt.S.G; return !!(G && G.hold && G.hold.t === t); }", cur_t)
        self.check("모바일 패드 %s: 기본 패드에 보관 버튼(#bHold) 숨김 — ←·→·↓·회전·낙하만(보관 오터치 방지)" % label,
                   (not hold_vis) and pad_ids == ["bDown", "bDrop", "bLeft", "bRight", "bRot"], "bHold=%s pad=%s" % (hold_vis, pad_ids))
        self.check("모바일 보관 탭 박스 %s: 레벨 아래 배치·%dx%d(≥44px·화면 안)·탭하면 현재 블록이 보관됨" % (label, round(box["w"]), round(box["h"])),
                   box["w"] >= 44 and box["h"] >= 44 and box["x"] >= 0 and box["right"] <= vw + 0.5 and box["bottom"] <= vh + 0.5 and box["y"] > box["levelBottom"] and bool(held),
                   "box=%s held=%s cur=%s" % (box, held, cur_t))
        self.shot(page, "m_pad_%s_size%s.png" % (label, size))
        ctx.close()

    # ---------- main ----------
    def run(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
            try:
                # ===== 0) 변동 없는 하트비트는 Blob 쓰기를 건너뛴다 (SKIP_FRESH_MS=30초, api/_lib/lobby-store.js) =====
                def api_post(body):
                    req = urllib.request.Request(self.base + "/api/lobby", data=json.dumps(body).encode(), method="POST", headers={"Content-Type": "application/json"})
                    with urllib.request.urlopen(req, timeout=20) as r:
                        return json.loads(r.read().decode())
                def api_get(uid):
                    with urllib.request.urlopen(self.base + "/api/lobby?uid=" + uid, timeout=20) as r:
                        return json.loads(r.read().decode())
                hb_uid = "hhhhhhhhhhhhhhh7"
                hb = {"op": "ping", "uid": hb_uid, "n": "하트비트", "w": ""}
                try:
                    r1 = api_post(hb); time.sleep(1.2); r2 = api_post(hb)
                    snap2 = api_get(hb_uid)
                    wrote_first = (snap2.get("rev") or 0) == (r1.get("rev") or 0) + 1   # 첫 ping 한 번만 기록(rev +1)
                    time.sleep(31.0)   # SKIP_FRESH_MS(30초)가 지난 뒤
                    r3 = api_post(hb)
                    snap3 = api_get(hb_uid)
                    if not self.live:
                        self.check("0. 변동 없는 하트비트(1.2초 뒤 동일 ping)는 Blob put 생략 → rev 그대로(첫 ping 1회만 +1)",
                                   r1.get("ok") and r2.get("ok") and wrote_first, "rev %s → GET %s (r2 후) " % (r1.get("rev"), snap2.get("rev")))
                        self.check("0b. 30초(SKIP_FRESH_MS)가 지난 하트비트는 실제로 기록 → rev +1", r3.get("ok") and (snap3.get("rev") or 0) == (snap2.get("rev") or 0) + 1,
                                   "GET rev %s → %s" % (snap2.get("rev"), snap3.get("rev")))
                    else:
                        self.check("0. 하트비트 API 응답 정상(live)", bool(r1.get("ok") and r2.get("ok") and r3.get("ok")))
                except Exception as e:
                    self.check("0. 하트비트 API 응답", False, str(e))

                # ===== 1) 모바일 뷰포트별 패드 배치 (360×780, 390×844 / 보통·크게) =====
                for (vw, vh) in [(360, 780), (390, 844)]:
                    for size in (1, 2):
                        self.layout_check(browser, "%dx%d" % (vw, vh), vw, vh, size)

                # ===== 1b) 패드 보관 버튼 설정: 기본 OFF · 설정에서 켜면 패드(← 위)에 나타남 · 다시 끄면 사라짐 =====
                ctxP, P = self.open(browser, "보관설정", "eeeeeeeeeeeeeee6", {"width": 360, "height": 780}, touch=True)
                P.wait_for_timeout(300)
                self.check("보관 버튼 설정) 기본값은 OFF(localStorage 없음·cfg.padHold=false)",
                           P.evaluate("() => localStorage.getItem('tt-padhold')") is None and P.evaluate("() => window.__tt.S.cfg.padHold") is False,
                           "ls=%s cfg=%s" % (P.evaluate("() => localStorage.getItem('tt-padhold')"), P.evaluate("() => window.__tt.S.cfg.padHold")))
                P.click("#btnCfg")
                P.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
                P.click("#cfPadHold button[data-v='1']")
                P.wait_for_timeout(100)
                on_saved = P.evaluate("() => ({ ls: localStorage.getItem('tt-padhold'), cfg: window.__tt.S.cfg.padHold })")
                self.shot(P, "s00_cfg_padhold.png")
                P.click("#btnCfgDone")
                P.click("#btnSolo")
                P.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                P.wait_for_timeout(400)
                hold_on = P.is_visible("#bHold")
                self.shot(P, "s00_pad_hold_on_360x780.png")
                P.click("#btnPause"); P.wait_for_timeout(150); P.click("#btnPauseQuit"); P.click("#btnPauseQuit"); P.wait_for_timeout(300)
                P.click("#btnCfg")
                P.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
                P.click("#cfPadHold button[data-v='0']")
                P.click("#btnCfgDone")
                P.click("#btnSolo")
                P.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                P.wait_for_timeout(400)
                hold_off = P.is_visible("#bHold")
                self.shot(P, "s00_pad_hold_off_360x780.png")
                self.check("보관 버튼 설정) 켜기 → tt-padhold=1·패드에 보관 버튼 표시 / 다시 끄기 → 패드에서 사라짐",
                           on_saved["ls"] == "1" and on_saved["cfg"] is True and hold_on and (not hold_off),
                           "saved=%s holdOn=%s holdOff=%s" % (on_saved, hold_on, hold_off))
                P.click("#btnPause"); P.wait_for_timeout(150); P.click("#btnPauseQuit"); P.click("#btnPauseQuit"); P.wait_for_timeout(300)
                P.close(); ctxP.close()

                # ===== 2) 모바일 390×844 터치 컨텍스트: 제스처·멀티터치 =====
                ctxM, M = self.open(browser, "터치폰", UID_M, {"width": 390, "height": 844}, touch=True)
                client = ctxM.new_cdp_session(M)

                # BGM 끄기 → 게임 중 dataset.bgm = 0, 켜기 → 1
                M.click("#btnCfg")
                M.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
                M.click("#cfBgm button[data-v='0']")
                self.check("설정 pCfg에 BGM 토글(끄기) → tt-bgm=0", M.evaluate("() => localStorage.getItem('tt-bgm')") == "0", M.evaluate("() => localStorage.getItem('tt-bgm')"))
                self.shot(M, "s01_cfg_bgm.png")
                M.click("#btnCfgDone")
                self.start_solo(M)
                self.check("BGM 끄면 게임 중 dataset.bgm=0", M.evaluate("() => document.documentElement.dataset.bgm") == "0", M.evaluate("() => document.documentElement.dataset.bgm"))
                self.check("모바일 게임 중 패드 보이고 일시정지 버튼 표시", M.is_visible("#btnPause") and M.is_visible("#pad"), "pause=%s pad=%s" % (M.is_visible("#btnPause"), M.is_visible("#pad")))
                self.shot(M, "s02_mobile_play_390x844.png")

                # ---- 멀티터치: 왼손 엄지 ← 유지 + 오른손 엄지 회전 ----
                lx, ly = self.center(M, "#bLeft")
                rx, ry = self.center(M, "#bRot")
                x0 = self.st(M, "G.cur.x")
                rot0 = self.st(M, "G.cur.rot")
                self.touch(client, "touchStart", [(1, lx, ly)])
                M.wait_for_timeout(420)
                x1 = self.st(M, "G.cur.x")
                left_on = M.evaluate("() => document.getElementById('bLeft').classList.contains('on')")
                self.check("멀티터치 1) ← 버튼 누르면 즉시+반복 이동", x1 < x0 and left_on, "x %s→%s on=%s" % (x0, x1, left_on))
                self.touch(client, "touchStart", [(1, lx, ly), (2, rx, ry)])
                M.wait_for_timeout(90)
                rot1 = self.st(M, "G.cur.rot")
                left_still = M.evaluate("() => document.getElementById('bLeft').classList.contains('on')")
                rot_on = M.evaluate("() => document.getElementById('bRot').classList.contains('on')")
                M.wait_for_timeout(260)
                x2 = self.st(M, "G.cur.x")
                self.check("멀티터치 2) ← 꾹 누른 채 회전 눌러도 회전만 발동·← 유지(서로 취소 없음)", rot1 != rot0 and left_still and rot_on and x2 <= x1,
                           "rot %s→%s left_on=%s rot_on=%s x %s→%s" % (rot0, rot1, left_still, rot_on, x1, x2))
                self.shot(M, "s03_multitouch_left_rot.png")
                # 오른손(회전)만 떼기 → 왼손 ← 계속 동작 (CDP touchEnd 는 '떼는 점'을 전달)
                self.touch(client, "touchEnd", [(2, rx, ry)])
                M.wait_for_timeout(120)
                rot_off = not M.evaluate("() => document.getElementById('bRot').classList.contains('on')")
                left_still2 = M.evaluate("() => document.getElementById('bLeft').classList.contains('on')")
                M.wait_for_timeout(240)
                x3 = self.st(M, "G.cur.x")
                self.check("멀티터치 3) 회전 손가락만 떼면 ← 는 계속 눌린 상태 유지", rot_off and left_still2 and x3 <= x2,
                           "rot_off=%s left_on=%s x %s→%s" % (rot_off, left_still2, x2, x3))
                self.touch(client, "touchEnd", [])
                M.wait_for_timeout(120)
                left_off = not M.evaluate("() => document.getElementById('bLeft').classList.contains('on')")
                self.check("멀티터치 4) 모두 떼면 버튼 on 해제", left_off)

                # ---- 같은 손가락이 bDown → bDrop 으로 미끄러져도 bDrop 이 중복 발동하지 않음 ----
                dx0, dy0 = self.center(M, "#bDown")
                bx, by = self.center(M, "#bDrop")
                s0 = self.st(M, "G.score")
                self.touch(client, "touchStart", [(3, dx0, dy0)])
                M.wait_for_timeout(40)
                for k in range(1, 6):
                    self.touch(client, "touchMove", [(3, dx0 + (bx - dx0) * k / 5.0, dy0 + (by - dy0) * k / 5.0)])
                    M.wait_for_timeout(25)
                M.wait_for_timeout(90)
                drop_on = M.evaluate("() => document.getElementById('bDrop').classList.contains('on')")
                down_on = M.evaluate("() => document.getElementById('bDown').classList.contains('on')")
                s1 = self.st(M, "G.score")
                board_empty = self.st(M, "G.board.every(r => r.every(v => !v))")
                still_play = self.st(M, "S.state === 'play' && !!G.cur")
                self.touch(client, "touchEnd", [])
                M.wait_for_timeout(80)
                self.check("오터치 1) bDown 누른 채 bDrop 위로 미끄러져도 bDrop(hardDrop) 은 발동하지 않음(포인터 캡처)",
                           (not drop_on) and board_empty and still_play,
                           "drop_on=%s down_on=%s board_empty=%s score %s→%s" % (drop_on, down_on, board_empty, s0, s1))

                # ===== 3) 보드 터치 제스처: 천천히 내리기(softStep) vs 빠른 플릭(hardDrop) =====
                cx, cy = self.center(M, "#cv")
                # 맨 위의 새 블록으로 초기화
                for _ in range(4):
                    if self.st(M, "!!(G.cur && G.cur.y <= 2)"):
                        break
                    M.keyboard.press("Space"); M.wait_for_timeout(300)
                # 천천히 아래로 누르며 내리기
                y0 = self.st(M, "G.cur ? G.cur.y : -99"); sc0 = self.st(M, "G.score"); c0 = self.st(M, "G.cur && G.cur.t + ':' + G.cur.rot")
                self.touch(client, "touchStart", [(5, cx, cy)])
                cur_y = cy
                for k in range(26):  # 5px × 26 ≈ 130px, 약 500ms (천천히)
                    cur_y += 5
                    self.touch(client, "touchMove", [(5, cx, cur_y)])
                    M.wait_for_timeout(20)
                mid = self.st(M, "({y: G.cur ? G.cur.y : null, s: G.score, over: G.over, st: S.state, c: G.cur && (G.cur.t + ':' + G.cur.rot)})")
                self.touch(client, "touchEnd", [])
                M.wait_for_timeout(120)
                after = self.st(M, "({y: G.cur ? G.cur.y : null, s: G.score, st: S.state, c: G.cur && (G.cur.t + ':' + G.cur.rot)})")
                mid_ok = mid["y"] is not None and mid["y"] > y0 and (mid["s"] - sc0) <= 14 and mid["c"] == c0 and after["c"] == c0 and after["st"] == "play"
                self.check("보드 제스처 1) 천천히 누르며 내리면 softStep 만(한 칸당 1점·hardDrop 아님)", mid_ok,
                           "y0=%s mid=%s after=%s score %s→%s" % (y0, mid, after, sc0, mid["s"]))
                # 빠른 아래 플릭 → hardDrop 한 번 (새 블록이 위에서 막 나온 상태로 초기화)
                M.keyboard.press("Space")
                M.wait_for_timeout(300)
                sc0 = self.st(M, "G.score"); c0 = self.st(M, "G.cur && G.cur.t + ':' + G.cur.rot")
                self.touch(client, "touchStart", [(6, cx, cy)])
                self.touch(client, "touchMove", [(6, cx, cy + 45)])
                M.wait_for_timeout(16)
                self.touch(client, "touchMove", [(6, cx, cy + 110)])
                M.wait_for_timeout(16)
                self.touch(client, "touchEnd", [])
                M.wait_for_timeout(120)
                fl = self.st(M, "({score: G.score, st: S.state, c: G.cur && (G.cur.t + ':' + G.cur.rot), y: G.cur && G.cur.y})")
                self.check("보드 제스처 2) 짧고 빠른 아래 플릭은 깔끔하게 hardDrop(점수 2×낙하칸수, 새 블록 스폰)",
                           fl["score"] - sc0 >= 16 and (fl["c"] != c0 or fl["st"] == "over"),
                           "score %s→%s c %s→%s y=%s" % (sc0, fl["score"], c0, fl["c"], fl["y"]))
                self.shot(M, "s04_after_flick.png")

                # ===== 4) 일시정지: 버튼 / P / Esc =====
                M.click("#btnPause")
                M.wait_for_timeout(200)
                p0 = self.st(M, "({paused: S.paused, clock: G.clock, y: G.cur && G.cur.y, x: G.cur && G.cur.x})")
                shown = M.is_visible("#pPause:not([hidden])")
                self.shot(M, "s05_paused.png")
                M.wait_for_timeout(700)
                p1 = self.st(M, "({paused: S.paused, clock: G.clock, y: G.cur && G.cur.y, x: G.cur && G.cur.x})")
                # 일시정지 중 입력 무시
                M.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowLeft', bubbles: true }))")
                M.wait_for_timeout(120)
                p2 = self.st(M, "G.cur ? G.cur.x : null")
                self.check("일시정지 1) ⏸ 버튼 → 패널 표시·시간/블록 정지·이동 입력 무시",
                           shown and p0["paused"] and abs(p1["clock"] - p0["clock"]) < 1 and p1["y"] == p0["y"] and p2 == p0["x"],
                           "shown=%s paused=%s clock %s→%s y %s→%s x %s→%s" % (shown, p0["paused"], p0["clock"], p1["clock"], p0["y"], p1["y"], p0["x"], p2))
                M.keyboard.press("KeyP")
                M.wait_for_timeout(250)
                r0 = self.st(M, "({paused: S.paused, clock: G.clock})")
                M.wait_for_timeout(350)
                r1 = self.st(M, "G.clock")
                self.check("일시정지 2) P 키로 재개 → 오버레이 닫힘·시간 진행 재개", (not r0["paused"]) and M.evaluate("() => document.getElementById('ov').hidden") and r1 > r0["clock"],
                           "paused=%s clock %s→%s" % (r0["paused"], r0["clock"], r1))
                M.keyboard.press("Escape")
                M.wait_for_timeout(200)
                e0 = self.st(M, "S.paused")
                M.click("#btnResume")
                M.wait_for_timeout(200)
                e1 = self.st(M, "S.paused")
                self.check("일시정지 3) Esc 로 일시정지 · 계속하기 버튼으로 재개", e0 is True and e1 is False, "paused %s→%s" % (e0, e1))

                # 게임오버 → 통계/랭킹 등록
                M.evaluate("""() => { const G = window.__tt.S.G; for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) G.board[y][x] = 8; }""")
                M.keyboard.press("Space")
                M.wait_for_timeout(500)
                over = self.st(M, "({st: S.state, score: G.score, lines: G.lines})")
                M.wait_for_selector("#pOver:not([hidden])", timeout=5000)
                self.shot(M, "s06_solo_over.png")
                stats = M.evaluate("() => JSON.parse(localStorage.getItem('tt-stats-v1') || '{}')")
                self.check("전적 저장) 게임오버 → 기기 전적(총 경기·최고·최대 콤보) 기록", over["st"] == "over" and stats.get("games", 0) >= 1 and stats.get("best", 0) >= over["score"],
                           "over=%s stats=%s" % (over, stats))
                # 서버 랭킹에 솔로 최고점 등록 (점수>0 이면 첫 판은 기록 갱신 → POST)
                got_lb, _ = self.wait_until(lambda: self.fetch_lb(UID_M), timeout=18)
                solo_me = ((got_lb or {}).get("me") or {}).get("solo") if got_lb else None
                if over["score"] > 0:
                    self.check("온라인 랭킹) 솔로 최고점이 /api/leaderboard 에 등록됨", bool(solo_me) and solo_me.get("s") == stats.get("best"),
                               "me.solo=%s stats.best=%s" % (solo_me, stats.get("best")))
                else:
                    self.check("온라인 랭킹) 점수 0 은 등록하지 않음(무료 쓰기 절약)", solo_me is None, "me.solo=%s" % solo_me)
                over_stats_txt = M.inner_text("#overStats")
                print("  [info] overStats:", over_stats_txt)

                # 메뉴 → 내 전적 표시 + 랭킹 모달
                self.to_menu(M)
                note = M.inner_text("#bestNote")
                self.check("대기실) 내 전적 문구 표시", "내 전적" in note and "총" in note, note)
                M.click("#btnRank")
                M.wait_for_selector("#pRank:not([hidden])", timeout=4000)
                self.wait_until(lambda: len(M.query_selector_all("#rkList li")) > 0 and "불러오는 중" not in M.inner_text("#rkNote"), timeout=6)
                solo_txt = M.inner_text("#rkList") + " || " + M.inner_text("#rkMine")
                self.shot(M, "s07_rank_solo.png")
                M.click("#rkTabs button[data-tab='multi']")
                M.wait_for_timeout(300)
                multi_note = M.inner_text("#rkNote")
                self.shot(M, "s08_rank_multi.png")
                M.click("#btnRankClose")
                self.check("랭킹 모달) 솔로/멀티 탭 전환·내 기록 표시", ("솔로" in M.inner_text("#rkMine") or "기록" in solo_txt) and "멀티 승수" in multi_note,
                           "solo_txt=%r multi_note=%r" % (solo_txt[:120], multi_note))

                # BGM 다시 켜기 → 게임 중 dataset.bgm=1
                M.click("#btnCfg")
                M.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
                M.click("#cfBgm button[data-v='1']")
                M.click("#btnCfgDone")
                self.start_solo(M)
                M.wait_for_timeout(350)
                self.check("BGM 켜면 게임 중 dataset.bgm=1 (AudioContext 재생)", M.evaluate("() => document.documentElement.dataset.bgm") == "1" and M.evaluate("() => window.__tt.S.cfg.bgm") is True,
                           "bgm=%s" % M.evaluate("() => document.documentElement.dataset.bgm"))
                # 일시정지 중엔 BGM 정지
                M.click("#btnPause")
                M.wait_for_timeout(250)
                self.check("일시정지 중 BGM 정지", M.evaluate("() => document.documentElement.dataset.bgm") == "0", M.evaluate("() => document.documentElement.dataset.bgm"))
                M.click("#btnResume")
                self.to_menu(M)
                ctxM.close()

                # ===== 5) 데스크톱: 키보드 DAS/ARR · 키 반복 무시 =====
                ctxD, D = self.open(browser, "데스크톱", UID_D, {"width": 1280, "height": 900})
                D.click("#btnCfg")
                D.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
                D.click("#cfSpeed button[data-v='1']")   # 보통
                D.click("#btnCfgDone")
                D.click("#btnSolo")  # countdown
                D.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                D.wait_for_timeout(100)
                # 왼쪽 벽까지 보내 두고 시작
                D.keyboard.down("ArrowLeft"); D.wait_for_timeout(800); D.keyboard.up("ArrowLeft")
                D.wait_for_timeout(60)
                xw = self.st(D, "G.cur.x")
                # 홀드 시간별 x 이동: 즉시 1칸 + DAS(160ms) 뒤 ARR(55ms) 반복
                D.keyboard.down("ArrowRight")
                D.wait_for_timeout(60)
                xa = self.st(D, "G.cur.x")
                D.wait_for_timeout(560)
                xb = self.st(D, "G.cur.x")
                D.keyboard.up("ArrowRight")
                self.check("PC DAS/ARR 1) → 즉시 1칸 이동 후 자체 반복(0.62초에 4칸 이상, OS 키 반복 아님)", xa == xw + 1 and xb >= xw + 4, "x %s→(+60ms)%s→(+620ms)%s" % (xw, xa, xb))
                # 좌우 동시 입력: 최신 키 우선 (벽에서 떨어진 위치로 옮겨 두고)
                D.keyboard.down("ArrowLeft"); D.wait_for_timeout(300); D.keyboard.up("ArrowLeft"); D.wait_for_timeout(60)
                xc = self.st(D, "G.cur.x")
                D.keyboard.down("ArrowLeft")
                D.wait_for_timeout(60)
                D.keyboard.down("ArrowRight")   # 최신 키 = 오른쪽
                D.wait_for_timeout(200)
                xd = self.st(D, "G.cur.x")
                D.keyboard.up("ArrowRight")     # 왼쪽은 아직 눌림 → 즉시 왼쪽으로
                D.wait_for_timeout(40)
                xe = self.st(D, "G.cur.x")
                D.keyboard.up("ArrowLeft")
                self.check("PC DAS/ARR 2) 좌우 동시 입력 시 최신 키(→) 우선, 떼면 남은 키(←)로 즉시 복귀", xd > xc and xe < xd, "x %s→(→우선)%s→(→뗌)%s" % (xc, xd, xe))
                # 느리게 설정이면 같은 시간에 더 적게 이동 (같은 시작 위치에서 비교)
                D.keyboard.down("ArrowLeft"); D.wait_for_timeout(800); D.keyboard.up("ArrowLeft"); D.wait_for_timeout(60)
                D.evaluate("() => { window.__tt.S.cfg.speed = 0; }")
                xf = self.st(D, "G.cur.x")
                D.keyboard.down("ArrowRight"); D.wait_for_timeout(350); D.keyboard.up("ArrowRight"); D.wait_for_timeout(40)
                xg = self.st(D, "G.cur.x")
                D.keyboard.down("ArrowLeft"); D.wait_for_timeout(800); D.keyboard.up("ArrowLeft"); D.wait_for_timeout(60)
                D.evaluate("() => { window.__tt.S.cfg.speed = 1; }")
                xh = self.st(D, "G.cur.x")
                D.keyboard.down("ArrowRight"); D.wait_for_timeout(350); D.keyboard.up("ArrowRight")
                xi = self.st(D, "G.cur.x")
                self.check("PC DAS/ARR 3) 설정 '느리게'(cfg.speed=0) 는 같은 시간(0.35초)에 더 적게 이동", 1 <= (xg - xf) < (xi - xh) and (xi - xh) >= 4,
                           "느리게 %d칸(%s→%s) vs 보통 %d칸(%s→%s)" % (xg - xf, xf, xg, xi - xh, xh, xi))
                D.evaluate("() => { window.__tt.S.cfg.speed = 1; }")
                # 키 반복(e.repeat) 무시: 회전/보관/낙하
                rot0 = self.st(D, "G.cur.rot"); t0 = self.st(D, "G.cur.t")
                D.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp', repeat: true, bubbles: true }))")
                D.wait_for_timeout(60)
                rot1 = self.st(D, "G.cur.rot")
                D.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX', repeat: true, bubbles: true }))")
                D.wait_for_timeout(60)
                rot2 = self.st(D, "G.cur.rot")
                self.check("PC 회전 키 반복 무시) ArrowUp/X 의 e.repeat=true 이벤트는 회전하지 않음", rot1 == rot0 and rot2 == rot0, "rot %s→%s→%s" % (rot0, rot1, rot2))
                # 보관: 한 번 보관 후 반복 이벤트/재입력은 무시 (canHold=false)
                D.keyboard.press("KeyC")
                D.wait_for_timeout(80)
                hold1 = self.st(D, "G.hold ? G.hold.t : null"); canh = self.st(D, "G.canHold")
                D.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft', repeat: true, bubbles: true }))")
                D.wait_for_timeout(60)
                hold2 = self.st(D, "G.hold ? G.hold.t : null")
                self.check("PC 보관 키 반복 무시) C 보관 후 Shift 반복 이벤트로 재보관되지 않음", hold1 == t0 and canh is False and hold2 == hold1, "hold %s→%s canHold=%s" % (hold1, hold2, canh))
                # Space 반복 이벤트 무시
                sc0 = self.st(D, "G.score")
                D.evaluate("() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', repeat: true, bubbles: true }))")
                D.wait_for_timeout(80)
                sc1 = self.st(D, "G.score")
                self.check("PC 낙하 키 반복 무시) Space e.repeat=true 는 hardDrop 하지 않음", sc1 == sc0, "score %s→%s" % (sc0, sc1))

                # 데스크톱에서 일시정지 버튼/키 확인 후 게임오버 경유 메뉴로
                D.click("#btnPause")
                D.wait_for_timeout(150)
                self.check("데스크톱 일시정지 버튼 동작", self.st(D, "S.paused") is True)
                D.click("#btnPauseQuit"); D.click("#btnPauseQuit")
                D.wait_for_timeout(300)
                self.check("일시정지 '그만하기' → 메뉴 복귀", D.is_visible("#pMenu:not([hidden])") and self.st(D, "S.state") == "menu")

                # ===== 6) AI 봇 대전 (기본전 · 어려움) =====
                D.click("#btnBot")
                D.wait_for_selector("#pBot:not([hidden])", timeout=4000)
                D.click("#mpBotMode button[data-mode='classic']")
                D.click("#mpBotDiff button[data-v='hard']")
                self.shot(D, "s09_bot_panel.png")
                D.click("#btnBotStart")
                D.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                D.wait_for_timeout(200)
                bot0 = self.st(D, "({botOn: S.botOn, n: S.others.length, name: S.others[0] && S.others[0].name, mode: S.G.mode, rail: !document.getElementById('rail').hidden, rival: document.querySelectorAll('#rail .rival').length})")
                self.check("봇 대전 1) AI 봇 대전 시작 → 우측 레일에 봇 미니보드 표시", bot0["botOn"] and bot0["n"] == 1 and "AI 봇" in (bot0["name"] or "") and bot0["mode"] == "classic" and bot0["rail"] and bot0["rival"] == 1, bot0)
                self.shot(D, "s10_bot_playing.png")
                # 봇이 실제로 블록을 쌓는지 (보드 문자열 변화·점수)
                b1 = self.st(D, "S.others[0].b")
                ok_move, dt_move = self.wait_until(lambda: (lambda b: (b and b != b1 and any(ch != '0' for ch in b)))(self.st(D, "S.others[0].b")), timeout=8)
                b2 = self.st(D, "S.others[0].b"); bs = self.st(D, "S.others[0].s"); bl = self.st(D, "S.others[0].l")
                self.check("봇 대전 2) 봇이 실제로 블록을 놓고 보드가 실시간 갱신됨", bool(ok_move), "%.1fs s=%s l=%s" % (dt_move, bs, bl))
                # 내 공격 → 봇에게 가비지 (targetSel 우선)
                D.evaluate("() => { const S = window.__tt.S; S.targetSel = 'bot'; }")
                pend0 = self.st(D, "S.bot.pend || 0")
                gseq0 = self.st(D, "S.bot.gSeq || 0")
                D.evaluate("() => window.__tt.game.sendAttack(3)")
                pend1 = self.st(D, "S.bot.pend || 0")
                self.check("봇 대전 3) 내 기본전 공격(3줄) → 봇에게 가비지 전달(대기 3)", pend1 == pend0 + 3, "bot.pend %s→%s" % (pend0, pend1))
                # 봇의 공격 → 나에게 가비지 (실제 플레이로)
                got_garb, dt_g = self.wait_until(lambda: self.st(D, "S.G.pend > 0 || (S.seen['bot'] || 0) > 0 || S.G.board.some(r => r.some(v => v === 8))"), timeout=50)
                self.check("봇 대전 4) 봇이 줄을 지워 나에게 가비지 공격을 보냄", bool(got_garb), "%.1fs seen=%s pend=%s" % (dt_g, self.st(D, "S.seen['bot'] || 0"), self.st(D, "S.G.pend")))
                self.shot(D, "s11_bot_attacking.png")
                # 봇에게 보낸 가비지가 실제로 처리되는지: 판에 방해 줄(8)로 쌓이거나, 봇의 공격과 상쇄되어 사라짐
                ok_g, dtg = self.wait_until(lambda: self.st(D, "(S.bot.board.some(r => r.some(v => v === 8)) || ((S.bot.pend || 0) === 0 && (S.bot.gSeq || 0) > %d))" % gseq0), timeout=14)
                landed = self.st(D, "S.bot.board.some(r => r.some(v => v === 8))")
                self.check("봇 대전 5) 보낸 가비지가 봇 판에 방해 줄(8)로 쌓이거나 봇 공격과 상쇄됨", bool(ok_g),
                           "%.1fs landed=%s botG=%s pend=%s board=%s" % (dtg, landed, self.st(D, "S.bot.gSeq || 0"), self.st(D, "S.bot.pend || 0"), self.st(D, "S.bot.board.slice(-2).map(r => r.join('')).join('|')")))

                # 내가 탈락 → 봇 우승 처리·전적 저장
                g_before = self.st(D, "JSON.parse(localStorage.getItem('tt-stats-v1')||'{}').games || 0")
                D.evaluate("""() => { const G = window.__tt.S.G; for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) G.board[y][x] = 8; }""")
                D.keyboard.press("Space")
                D.wait_for_selector("#pOver:not([hidden])", timeout=5000)
                D.wait_for_timeout(200)
                o1 = self.st(D, "({title: document.getElementById('overTitle').textContent, rank: document.querySelectorAll('#rank li').length, text: document.getElementById('rank').textContent, st: S.state})")
                g_after = self.st(D, "JSON.parse(localStorage.getItem('tt-stats-v1')||'{}').games || 0")
                self.check("봇 대전 6) 내가 탈락하면 '탈락' + 랭킹에 AI 봇 우승 표시·전적 저장", o1["title"] == "탈락" and o1["rank"] == 2 and "우승" in o1["text"] and g_after == g_before + 1, o1)
                self.shot(D, "s12_bot_gameover.png")
                # 다시 대결 → 봇 대전 재시작
                D.click("#btnAgain")
                D.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                self.check("봇 대전 7) 'AI와 다시 대결' → 새 봇 대전 시작", self.st(D, "S.botOn") is True and self.st(D, "S.others.length") == 1)
                # 사람 승리 처리(봇이 먼저 탈락한 상황을 만들어 확인)
                D.evaluate("() => { const S = window.__tt.S; S.others[0].st = 'over'; S.others[0].w = false; window.__tt.game.checkWin(); }")
                D.wait_for_selector("#pOver:not([hidden])", timeout=4000)
                D.wait_for_timeout(150)
                o2 = self.st(D, "({title: document.getElementById('overTitle').textContent, stats: JSON.parse(localStorage.getItem('tt-stats-v1')||'{}')})")
                self.check("봇 대전 8) 봇이 먼저 탈락하면 '우승!' + 봇 승리 수 저장", o2["title"] == "우승!" and o2["stats"].get("botWins", 0) >= 1, "title=%s botWins=%s" % (o2["title"], o2["stats"].get("botWins")))
                self.to_menu(D)

                # ===== 7) AI 봇 대전 (아이템전) + 내 아이템 → 봇 =====
                D.click("#btnBot")
                D.wait_for_selector("#pBot:not([hidden])", timeout=4000)
                D.click("#mpBotMode button[data-mode='item']")
                D.click("#mpBotDiff button[data-v='normal']")
                D.click("#btnBotStart")
                D.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                D.wait_for_timeout(200)
                it0 = self.st(D, "({mode: S.G.mode, tray: !document.getElementById('tray').hidden})")
                self.check("봇 대전 9) 아이템전 봇 대전 → 아이템 트레이 표시", it0["mode"] == "item" and it0["tray"], it0)
                D.evaluate("() => { const S = window.__tt.S; S.G.inv = [1]; window.__tt.S.armed = -1; }")  # 쓰레기 아이템 지급
                bp0 = self.st(D, "S.bot.pend || 0")
                D.evaluate("() => { const ev = window.__tt; /* useItem through the tray slot */ document.getElementById('slot0').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true })); }")
                D.wait_for_timeout(200)
                bp1 = self.st(D, "S.bot.pend || 0")
                self.check("봇 대전 10) 내 아이템(쓰레기) 사용 → 봇에게 방해 줄 3개", bp1 == bp0 + 3, "bot.pend %s→%s" % (bp0, bp1))
                self.to_menu(D)
                ctxD.close()

                # ===== 8) 2인 멀티에서는 일시정지 불가 (targeting 등은 e2e_lobby 에서) =====
            finally:
                browser.close()

        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== 기능 E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"] + ((" — " + r["detail"]) if r["detail"] else ""))
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        if errs:
            print("\n콘솔 오류(참고):")
            for name, typ, txt in errs[:20]:
                print("  ", name, typ, txt[:200])
        out = os.path.join(self.shots, "e2e_solo_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) else 1

    def fetch_lb(self, uid):
        try:
            with urllib.request.urlopen(self.base + "/api/leaderboard?uid=" + uid, timeout=15) as r:
                j = json.loads(r.read().decode())
            if j and j.get("me") and j["me"].get("solo"):
                return j
            return None
        except Exception:
            return None


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "shots_solo"))
    ap.add_argument("--live", action="store_true")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live).run())
