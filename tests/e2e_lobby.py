#!/usr/bin/env python3
"""같이 테트리스 2인 멀티플레이 E2E 테스트 (Playwright, 서로 다른 브라우저 컨텍스트 A/B/C)

  로컬:   python3 tests/mock_server.py 8765 &  python3 tests/relay_broker.py 8888 &
          python3 tests/e2e_lobby.py --base http://127.0.0.1:8765 --relay ws://127.0.0.1:8888/mqtt --shots ../tmp/tt_shots_local
  라이브: python3 tests/e2e_lobby.py --base https://together-tetris.vercel.app --shots ../tmp/tt_shots_live --live

검증 흐름
  1) A·B·C 대기실 접속 → 접속자 3명 서로 보임
  2) A가 방 생성 → B/C 대기실 목록에 4초 이내 표시 + 서버가 소유자에게 mine=true
  3) B가 그 방 클릭 → 입장 → A 방 인원 2명
  4) 방 채팅 B→A, 준비 B→A, 게임 시작 A → 두 사람 모두 게임 화면
  5) A 나가기 → (P2P: B 방장 이어받음 / 중계: 방 닫힘 안내) → 방이 결국 목록에서 사라짐
  6) A 방 생성 후 탭 닫기(beacon leave) → C 목록에서 즉시 사라짐
  7) (라이브) API 로 만든 유령 방이 40초 뒤 자동 정리되는지 확인

--relay 를 주면 페이지 URL 에 ?relay=<브로커> 를 붙여 WebRTC 대신 중계 경로를 태운다
(샌드박스는 UDP 가 막혀 WebRTC 데이터 채널이 열리지 않음 — 실기기/일반 네트워크에서는 P2P 가 먼저 연결된다).
"""
import argparse
import json
import os
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright

UID_A = "aaaaaaaaaaaaaaa1"
UID_B = "bbbbbbbbbbbbbbb2"
UID_C = "ccccccccccccccc3"


def http_json(method, url, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method,
                                 headers={"Content-Type": "application/json"} if data else {})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode())


class Runner:
    def __init__(self, base, shots, live=False, relay=""):
        self.base = base.rstrip("/")
        self.shots = shots
        os.makedirs(shots, exist_ok=True)
        self.live = live
        self.relay = relay
        self.results = []
        self.console = []

    def page_url(self):
        u = self.base + "/"
        if self.relay:
            u += "?relay=" + urllib.parse.quote(self.relay, safe="")
        return u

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

    def wait_until(self, fn, timeout=8.0, interval=0.15):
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

    def open_player(self, browser, name, uid, viewport=None):
        ctx = browser.new_context(viewport=viewport or {"width": 1280, "height": 900}, locale="ko-KR",
                                  ignore_https_errors=True)
        ctx.add_init_script("try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(uid))
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        page.goto(self.page_url(), wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=20000)
        page.wait_for_timeout(200)
        page.fill("#nick", name)
        page.dispatch_event("#nick", "change")
        return ctx, page

    def lobby_stat(self, page):
        return page.inner_text("#lobbyStat")

    def lobby_count(self, page):
        import re
        m = re.search(r"(\d+)\s*명", self.lobby_stat(page))
        return int(m.group(1)) if m else 0

    def wait_lobby_online(self, page, n, timeout=12):
        # 라이브 서버에는 다른 접속자가 있을 수 있으니 'n명 이상'으로 확인한다
        return self.wait_until(lambda: self.lobby_count(page) >= n, timeout=timeout)

    def room_titles(self, page):
        return page.eval_on_selector_all("#rooms .room .c-title", "els => els.map(e => e.textContent)")

    def multi_wins(self, uid):
        try:
            with urllib.request.urlopen(self.base + "/api/leaderboard?uid=" + uid, timeout=15) as r:
                j = json.loads(r.read().decode())
            return int(((j.get("me") or {}).get("multi") or {}).get("w") or 0)
        except Exception:
            return 0

    def leave_room(self, page):
        """나가기 버튼(게임 중이면 두 번 눌러야 나감) → 대기실 복귀."""
        for _ in range(3):
            if not page.is_visible("#btnExit"):
                break
            page.click("#btnExit")
            page.wait_for_timeout(350)
            if page.is_visible("#pMenu:not([hidden])"):
                break
        page.wait_for_selector("#pMenu:not([hidden])", timeout=10000)

    def run(self):
        with sync_playwright() as p:
            args = ["--enable-webgl", "--ignore-gpu-blocklist"]
            if self.relay:
                # 테스트용 로컬 중계 브로커(127.0.0.1)로 붙을 때만: 자체서명 인증서 + 로컬 네트워크 접근 검사 해제
                args += ["--ignore-certificate-errors", "--disable-web-security",
                         "--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"]
            browser = p.chromium.launch(headless=True, args=args)
            try:
                ctxA, A = self.open_player(browser, "플레이어A", UID_A)
                ctxB, B = self.open_player(browser, "플레이어B", UID_B, viewport={"width": 420, "height": 900})
                ctxC, C = self.open_player(browser, "플레이어C", UID_C)

                # ---------- 1) 대기실 접속: 접속자 3명 서로 보임 ----------
                okA, _ = self.wait_lobby_online(A, 3, 15)
                okB, _ = self.wait_lobby_online(B, 3, 15)
                okC, _ = self.wait_lobby_online(C, 3, 15)
                self.check("1. 세 사람 대기실 접속 → 접속자 3명 이상 표시", okA and okB and okC,
                           "A=%s B=%s C=%s" % (self.lobby_stat(A), self.lobby_stat(B), self.lobby_stat(C)))
                def _names_seen():
                    us = C.eval_on_selector_all("#users li", "els => els.map(e => e.textContent)")
                    ok = len(us) >= 3 and any("플레이어A" in u for u in us) and any("플레이어B" in u for u in us) and any("플레이어C" in u for u in us)
                    return us if ok else None
                usersC, _ = self.wait_until(_names_seen, timeout=15, interval=0.3)
                usersC = usersC or C.eval_on_selector_all("#users li", "els => els.map(e => e.textContent)")
                self.check("1b. C 화면 접속자 목록에 A·B·C 모두 보임",
                           len(usersC) >= 3 and any("플레이어A" in u for u in usersC) and any("플레이어B" in u for u in usersC) and any("플레이어C" in u for u in usersC),
                           usersC)
                self.shot(A, "01_lobby_A.png")
                self.shot(C, "01_lobby_C.png")

                # ---------- 1c~1e) 새 로비 UI: PC 풀화면 2열 그리드 / 모바일 탭 / 빠른 입장(방 없음 안내) ----------
                pc_l = C.evaluate("() => ({ screen: document.body.dataset.screen, full: document.getElementById('ov').classList.contains('full'), cols: getComputedStyle(document.getElementById('rooms')).gridTemplateColumns.split(' ').length, tabs: getComputedStyle(document.querySelector('.ltabs')).display, chat: !!document.getElementById('lchatLog').offsetParent, users: !!document.getElementById('users').offsetParent, quick: !!document.getElementById('btnQuick').offsetParent, code: !!document.getElementById('code').offsetParent, acts: document.querySelectorAll('.lacts .btn').length, rect: (() => { const r = document.getElementById('pMenu').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), innerWidth, innerHeight]; })() })")
                self.check("1c. PC 로비: 풀화면(화면 전체)·방 카드 2열 그리드·탭 숨김·대기실 채팅/접속자 항상 표시·액션 버튼 7개(빠른 입장·도전 모드 포함)",
                           pc_l["screen"] == "menu" and pc_l["full"] and pc_l["cols"] == 2 and pc_l["tabs"] == "none" and pc_l["chat"] and pc_l["users"] and pc_l["quick"] and pc_l["code"] and pc_l["acts"] == 7 and pc_l["rect"][0] >= pc_l["rect"][2] - 1,
                           pc_l)
                mob_l = B.evaluate("() => ({ screen: document.body.dataset.screen, tabs: getComputedStyle(document.querySelector('.ltabs')).display, ltab: document.getElementById('pMenu').dataset.ltab, full: document.getElementById('ov').classList.contains('full') })")
                B.click(".ltab[data-ltab='users']"); B.wait_for_timeout(120)
                u_tab = B.evaluate("() => ({ users: !!document.getElementById('users').offsetParent, rooms: !!document.getElementById('rooms').offsetParent, chat: !!document.getElementById('lchatLog').offsetParent })")
                B.click(".ltab[data-ltab='chat']"); B.wait_for_timeout(120)
                c_tab = B.evaluate("() => ({ chat: !!document.getElementById('lchatLog').offsetParent, rooms: !!document.getElementById('rooms').offsetParent, users: !!document.getElementById('users').offsetParent })")
                self.shot(B, "01_lobby_B_mobile_chat_tab.png")
                B.click(".ltab[data-ltab='rooms']"); B.wait_for_timeout(120)
                r_tab = B.evaluate("() => ({ rooms: !!document.getElementById('rooms').offsetParent, chat: !!document.getElementById('lchatLog').offsetParent })")
                self.check("1d. 모바일 로비: 풀화면 + 하단 탭(방 목록|접속자|채팅) 전환",
                           mob_l["screen"] == "menu" and mob_l["full"] and mob_l["tabs"] == "flex" and u_tab["users"] and not u_tab["rooms"] and not u_tab["chat"] and c_tab["chat"] and not c_tab["rooms"] and not c_tab["users"] and r_tab["rooms"] and not r_tab["chat"],
                           "%s / users=%s / chat=%s / rooms=%s" % (mob_l, u_tab, c_tab, r_tab))
                C.click("#btnQuick")
                C.wait_for_timeout(600)
                quick_none = C.evaluate("() => ({ menu: !document.getElementById('pMenu').hidden, err: document.getElementById('err').textContent, state: window.__tt.S.state })")
                self.check("1e. 열린 방이 없을 때 '빠른 입장' → 입장하지 않고 안내 문구 표시(방 만들기 제안)",
                           quick_none["menu"] and quick_none["state"] == "menu" and ("방" in quick_none["err"]) and ("없어요" in quick_none["err"] or "만들" in quick_none["err"]), quick_none)

                # ---------- 2) A 방 생성 → B/C 목록에 4초 이내 노출 ----------
                A.click("#btnCreate")
                A.wait_for_selector("#pCreate:not([hidden])", timeout=5000)
                A.fill("#rTitle", "테스트방A")
                A.click("#btnMake")
                A.wait_for_selector("#pRoom:not([hidden])", timeout=20000)
                code = A.inner_text("#roomCode").strip()
                self.check("2a. A 방 생성 → 방 화면 진입", bool(code), "code=" + code)
                room_ui = A.evaluate("() => ({ screen: document.body.dataset.screen, full: document.getElementById('ov').classList.contains('full'), seats: document.querySelectorAll('#plist li.seat').length, filled: document.querySelectorAll('#plist li.seat:not(.empty)').length, empty: document.querySelectorAll('#plist li.seat.empty').length, host: document.querySelector('#plist li.seat .tag') ? document.querySelector('#plist li.seat .tag').textContent : '', mode: document.getElementById('rMode').textContent, map: document.getElementById('rMap').textContent, max: document.getElementById('rMax').textContent, lock: document.getElementById('rLock').textContent, codeVis: !!document.getElementById('roomCode').offsetParent, copy: !!document.getElementById('btnCopy').offsetParent, chat: !!document.getElementById('rchatLog').offsetParent, gear: !document.getElementById('btnGear').hidden, practice: !document.getElementById('btnPractice').hidden, rect: (() => { const r = document.getElementById('pRoom').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), innerWidth, innerHeight]; })() })")
                self.check("2a-2. PC 게임방: 풀화면 레이아웃·자리 카드(나 1명+빈 자리 3, 방장 표시)·방 정보(코드/모드/맵/정원/입장)·채팅·연습하기·방 설정 버튼",
                           room_ui["screen"] == "room" and room_ui["full"] and room_ui["seats"] == 4 and room_ui["filled"] == 1 and room_ui["empty"] == 3 and room_ui["host"] == "방장" and room_ui["mode"] == "기본전" and room_ui["map"] == "기본맵" and room_ui["max"] == "4명" and room_ui["lock"] == "누구나" and room_ui["codeVis"] and room_ui["copy"] and room_ui["chat"] and room_ui["gear"] and room_ui["practice"] and room_ui["rect"][0] >= room_ui["rect"][2] - 1,
                           room_ui)
                self.shot(A, "02_room_A.png")

                seenB, dtB = self.wait_until(lambda: "테스트방A" in self.room_titles(B), timeout=5.0, interval=0.1)
                self.check("2b. B 대기실 목록에 방이 4초 이내 표시", seenB is not None and dtB <= 4.2,
                           "%.2fs (방 %s)" % (dtB, self.room_titles(B)))
                seenC, dtC = self.wait_until(lambda: "테스트방A" in self.room_titles(C), timeout=5.0, interval=0.1)
                self.check("2c. C 대기실 목록에 방이 4초 이내 표시", seenC is not None and dtC <= 4.2, "%.2fs" % dtC)
                self.shot(B, "02_lobby_B_sees_room.png")
                self.shot(C, "02_lobby_C_sees_room.png")
                card = C.evaluate("() => { const r = document.querySelector('#rooms .room'); if (!r) return null; const t = (s) => { const e = r.querySelector(s); return e ? e.textContent.trim() : ''; }; return { no: t('.c-no'), title: t('.c-title'), kind: t('.c-kind'), map: t('.c-map'), host: t('.c-host'), cnt: t('.c-cnt'), st: t('.c-st'), code: t('.c-code'), lock: r.querySelector('.rc-lock.on') !== null, gridCols: getComputedStyle(document.getElementById('rooms')).gridTemplateColumns.split(' ').length }; }")
                self.check("2e. 방 카드(2열 그리드)에 번호 001·제목·방장·모드·맵·인원 1/4·상태 '대기 중'·방 코드 표시(잠금 아님)",
                           bool(card) and card["no"] == "001" and card["title"] == "테스트방A" and card["kind"] == "기본전" and card["map"] == "기본맵" and card["host"] == "플레이어A" and card["cnt"] == "1/4" and card["st"] == "대기 중" and card["code"] == "#" + code and card["lock"] is False and card["gridCols"] == 2, card)

                # 서버 상태: 방 소유자(A)에게는 mine=true, 다른 사람(B)에게는 false
                snapA = http_json("GET", self.base + "/api/lobby?uid=" + UID_A)
                snapB = http_json("GET", self.base + "/api/lobby?uid=" + UID_B)
                rA = next((r for r in snapA["rooms"] if r["c"] == code), None)
                rB = next((r for r in snapB["rooms"] if r["c"] == code), None)
                self.check("2d. 서버 방 목록에 방이 있고 '내 방(mine)' 구분", bool(rA and rA.get("mine") is True and rB and rB.get("mine") is False),
                           "A.mine=%s B.mine=%s room=%s" % (rA and rA.get("mine"), rB and rB.get("mine"), json.dumps(rA, ensure_ascii=False)))

                # ---------- 3) B·C가 방 클릭 → 입장 ----------
                B.click("#rooms .room")
                B.wait_for_selector("#pRoom:not([hidden])", timeout=30000)
                ok2, dt2 = self.wait_until(lambda: self._sub_count(A) == 2, timeout=12)
                self.check("3a. B 입장 → A 방 인원 2명", bool(ok2), "A roomSub=%s (%.2fs)" % (A.inner_text("#roomSub"), dt2))
                relayed = "중계" in A.inner_text("#toast") or "중계" in B.inner_text("#toast")
                print("  [info] 방 연결 방식:", "중계(relay)" if relayed else "P2P(또는 확인 불가)")
                self.shot(B, "03_room_B_joined.png")
                self.shot(A, "03_room_A_2players.png")
                C.click("#btnQuick")   # C 는 '빠른 입장'으로 대기 중인 공개 방에 바로 들어간다
                C.wait_for_selector("#pRoom:not([hidden])", timeout=30000)
                ok3, dt3 = self.wait_until(lambda: self._sub_count(A) == 3, timeout=12)
                self.check("3b. C '빠른 입장' → 대기 중인 공개 방 즉시 입장 → A 방 인원 3명", bool(ok3), "A roomSub=%s (%.2fs)" % (A.inner_text("#roomSub"), dt3))
                self.shot(A, "03_room_A_3players.png")

                # 3b-2. 모바일 게임방(B 420×900): 참여자·방 정보·버튼·채팅이 한 화면에 겹침 없이
                self.wait_until(lambda: "플레이어C" in B.inner_text("#plist"), timeout=6)
                mroom = B.evaluate("""() => { const ids = ['roomName','plist','btnReady','btnPractice','rchatLog','rchatIn','roomCode']; const out = {}; for (const id of ids) { const e = document.getElementById(id); const r = e.getBoundingClientRect(); out[id] = [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height), Math.round(r.bottom)]; } return { out, vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth, seats: document.querySelectorAll('#plist li.seat').length, filled: document.querySelectorAll('#plist li.seat:not(.empty)').length, full: document.getElementById('ov').classList.contains('full'), screen: document.body.dataset.screen, chatVis: !!document.getElementById('rchatLog').offsetParent, readyVis: !document.getElementById('btnReady').hidden, practiceVis: !document.getElementById('btnPractice').hidden }; }""")
                in_view = all(v[0] >= 0 and v[1] >= 0 and v[0] + v[2] <= mroom["vw"] + 0.5 and v[4] <= mroom["vh"] + 0.5 for v in mroom["out"].values())
                boxes = list(mroom["out"].items()); no_overlap = True
                for i in range(len(boxes)):
                    for j in range(i + 1, len(boxes)):
                        a2 = boxes[i][1]; b2 = boxes[j][1]
                        if not (a2[0] + a2[2] <= b2[0] or b2[0] + b2[2] <= a2[0] or a2[1] + a2[3] <= b2[1] or b2[1] + b2[3] <= a2[1]):
                            no_overlap = False
                self.check("3b-2. 모바일 게임방(B 420×900): 참여자 카드(3명+빈 자리 1)·방 코드·준비/연습 버튼·채팅이 한 화면에 겹침/잘림 없이 표시",
                           mroom["full"] and mroom["screen"] == "room" and mroom["seats"] == 4 and mroom["filled"] == 3 and mroom["chatVis"] and mroom["readyVis"] and mroom["practiceVis"] and mroom["sw"] <= mroom["vw"] + 0.5 and in_view and no_overlap,
                           "inView=%s noOverlap=%s vw=%s vh=%s seats=%s/%s boxes=%s" % (in_view, no_overlap, mroom["vw"], mroom["vh"], mroom["filled"], mroom["seats"], mroom["out"]))
                self.shot(B, "03_room_B_mobile.png")

                # ---------- 3c) 대기 중 연습 모드: 일시정지 가능 (호스트 A) ----------
                A.click("#btnPractice")
                A.wait_for_function("() => window.__tt.S.state === 'practice'", timeout=6000)
                A.wait_for_timeout(150)
                pause_btn = A.is_visible("#btnPause")
                A.keyboard.press("KeyP")
                A.wait_for_timeout(200)
                pr1 = A.evaluate("() => ({paused: window.__tt.S.paused, shown: !document.getElementById('pPause').hidden})")
                A.keyboard.press("KeyP")
                A.wait_for_timeout(200)
                pr2 = A.evaluate("() => window.__tt.S.paused")
                A.click("#pbStop")
                A.wait_for_timeout(300)
                prst = A.evaluate("() => window.__tt.S.state")
                self.check("3c. 대기 중 연습 모드: ⏸ 버튼 표시·P 키로 일시정지/재개·연습 끝 → 방 복귀", pause_btn and pr1["paused"] and pr1["shown"] and (pr2 is False) and prst == "room",
                           "btn=%s paused=%s→%s state=%s" % (pause_btn, pr1, pr2, prst))

                # ---------- 4) 방 채팅 / 준비 / 게임 시작 ----------
                B.fill("#rchatIn", "안녕 A!")
                B.click("#btnRchat")
                got_chat, dtc = self.wait_until(
                    lambda: any("안녕 A!" in t for t in A.eval_on_selector_all("#rchatLog li", "els => els.map(e => e.textContent)")),
                    timeout=8)
                self.check("4a. 방 채팅 B→A 전달", bool(got_chat), "%.2fs" % dtc)

                B.click("#btnReady")
                C.click("#btnReady")
                ok_ready, dtr = self.wait_until(lambda: A.is_visible("#btnStart"), timeout=8)
                self.check("4b. B·C 준비 → A 화면에 '게임 시작' 버튼", bool(ok_ready),
                           "readyStat=%s (%.2fs)" % (A.inner_text("#readyStat"), dtr))
                self.shot(A, "04_room_A_ready_start.png")

                A.click("#btnStart")
                ok_playA, _ = self.wait_until(lambda: A.evaluate("() => document.getElementById('ov').hidden === true && document.getElementById('pCount').hidden === true"), timeout=12)
                ok_playB, _ = self.wait_until(lambda: B.evaluate("() => document.getElementById('ov').hidden === true && document.getElementById('pCount').hidden === true"), timeout=12)
                ok_playC, _ = self.wait_until(lambda: C.evaluate("() => document.getElementById('ov').hidden === true && document.getElementById('pCount').hidden === true"), timeout=12)
                self.check("4c. A 게임 시작 → 세 사람 모두 게임 화면", ok_playA and ok_playB and ok_playC, "A=%s B=%s C=%s" % (ok_playA, ok_playB, ok_playC))
                A.wait_for_timeout(1200)
                self.shot(A, "04_game_A_playing.png")
                self.shot(B, "04_game_B_playing.png")

                # ---------- 4d) 멀티플레이 경기 중에는 일시정지 불가 ----------
                pb_hidden = not A.is_visible("#btnPause")
                A.keyboard.press("KeyP")
                A.wait_for_timeout(200)
                mp_paused = A.evaluate("() => window.__tt.S.paused")
                self.check("4d. 멀티플레이 경기 중에는 ⏸ 버튼 숨김·P 키로도 일시정지되지 않음", pb_hidden and (mp_paused is False), "btnHidden=%s paused=%s" % (pb_hidden, mp_paused))

                # ---------- 4e) 기본전 공격 타겟팅: 화면을 눌러 조준한 상대(targetSel) 우선 ----------
                a_peer = A.evaluate("() => window.__tt.S.myPeer")
                c_peer = A.evaluate("() => (window.__tt.S.others.find(o => o.name.includes('플레이어C')) || {}).peer")
                b_peer = A.evaluate("() => (window.__tt.S.others.find(o => o.name.includes('플레이어B')) || {}).peer")
                A.evaluate("""() => { const box = Array.from(document.querySelectorAll('#rail .rival')).find(el => (el.querySelector('.nm').textContent || '').includes('플레이어C')); if (box) box.click(); }""")
                A.wait_for_timeout(150)
                tsel = A.evaluate("() => window.__tt.S.targetSel")
                A.evaluate("() => window.__tt.game.sendAttack(2)")
                got_t, dtt = self.wait_until(lambda: C.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer) == 1, timeout=8)
                b_seen = B.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer)
                c_seen = C.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer)
                self.check("4e. 기본전 공격: 조준한 C만 공격받음(C.seen=1), B는 0", tsel == c_peer and bool(got_t) and b_seen == 0 and c_seen == 1,
                           "targetSel=%s c_peer=%s %.2fs C.seen=%s B.seen=%s" % (tsel, c_peer, dtt, c_seen, b_seen))
                self.shot(A, "04_game_A_target_C.png")
                # 조준이 없거나 탈락한 대상이면 생존자 중 한 명이 무작위로 공격받는다
                A.evaluate("() => { window.__tt.S.targetSel = 'zzz-not-alive'; window.__tt.game.sendAttack(1); }")
                got_rand, dtr2 = self.wait_until(lambda: (B.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer) == 2) or (C.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer) == 2), timeout=8)
                rb = B.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer); rc = C.evaluate("(p) => (window.__tt.S.seen[p] || 0)", a_peer)
                self.check("4e-2. 조준 대상이 없으면 생존자 중 한 명이 랜덤으로 공격받음(새 공격 i=2)", bool(got_rand) and (rb == 2 or rc == 2), "B.seen=%s C.seen=%s (%.2fs)" % (rb, rc, dtr2))

                # ---------- 4f) B·C 탈락 → A 우승 + 멀티 승수 랭킹 등록 ----------
                for P in (B, C):
                    P.evaluate("() => { const G = window.__tt.S.G; for (let y = 0; y < 6; y++) for (let x = 0; x < 9; x++) G.board[y][x] = 8; }")
                    P.keyboard.press("Space")
                ok_win, dtw = self.wait_until(lambda: A.evaluate("() => window.__tt.S.state === 'over' && document.getElementById('overTitle').textContent === '우승!'"), timeout=20)
                self.check("4f. B·C 탈락 → A 화면 '우승!'", bool(ok_win), "%.1fs overTitle=%s" % (dtw, A.inner_text("#overTitle")))
                self.shot(A, "04_game_A_win.png")
                self.shot(B, "04_game_B_over.png")
                ok_lb, dtl = self.wait_until(lambda: self.multi_wins(UID_A) >= 1, timeout=10)
                self.check("4g. A의 멀티 승수가 /api/leaderboard 멀티 랭킹에 등록됨", bool(ok_lb), "me.multi.w=%s (%.2fs)" % (self.multi_wins(UID_A), dtl))
                print("  [info] A overStats:", A.inner_text("#overStats"))

                # ---------- 5) A 나가기 ----------
                self.leave_room(A)
                self.check("5a. A 나가기 → 대기실 복귀", A.is_visible("#pMenu"))

                # P2P 면 B가 방장을 이어받고(방 유지), 중계면 방이 닫혀 B가 대기실로 돌아온다.
                def b_after_a_left():
                    try:
                        if B.is_visible("#pMenu"):
                            return "closed"
                        if "방장" in B.inner_text("#plist"):
                            return "host"
                    except Exception:
                        pass
                    return None

                outcome, dto = self.wait_until(b_after_a_left, timeout=25, interval=0.5)
                print("  [info] A 퇴장 뒤 B 상태: %s (%.1fs)" % (outcome, dto))
                if outcome == "host":
                    self.check("5b. (P2P) A가 나가면 B가 방장을 이어받아 방이 유지됨", True)
                    self.shot(B, "05_room_B_new_host.png")
                    B.wait_for_timeout(800)
                    self.leave_room(B)
                elif outcome == "closed":
                    self.check("5b. (중계) A가 나가면 방이 닫혀 B가 대기실로 돌아옴", True, "err=" + B.inner_text("#err"))
                    self.shot(B, "05_B_back_to_lobby.png")
                else:
                    self.check("5b. A 나가기 뒤 B 상태 확인", False, "B roomSub=%s err=%s" % (B.inner_text("#roomSub"), B.inner_text("#err")))

                gone, dtg = self.wait_until(lambda: "테스트방A" not in self.room_titles(C), timeout=8)
                self.check("5c. 방이 C 대기실 목록에서 사라짐", bool(gone), "%.2fs titles=%s" % (dtg, self.room_titles(C)))

                # ---------- 6) 방 만든 A 가 탭을 그냥 닫아도(beacon leave) 유령 방이 남지 않음 ----------
                A.click("#btnCreate")
                A.wait_for_selector("#pCreate:not([hidden])", timeout=5000)
                A.fill("#rTitle", "닫기방A")
                A.click("#btnMake")
                A.wait_for_selector("#pRoom:not([hidden])", timeout=20000)
                vis, dtv = self.wait_until(lambda: "닫기방A" in self.room_titles(C), timeout=6)
                self.check("6a. 새 방이 C 목록에 표시", bool(vis), "%.2fs" % dtv)
                A.close()  # pagehide → sendBeacon leave
                gone2, dtg2 = self.wait_until(lambda: "닫기방A" not in self.room_titles(C), timeout=8)
                self.check("6b. A 탭을 닫으니(beacon) 유령 방이 4초 내 정리", bool(gone2), "%.2fs titles=%s" % (dtg2, self.room_titles(C)))

                # ---------- 7) 서버 TTL 자동 정리 (40초) ----------
                if self.live:
                    fake_uid = "ttlcheck00000001"
                    fake_room = {"c": "ttlrm", "k": "ttltestkey1", "t": "TTL방", "m": "classic", "p": 0, "mx": 4, "pw": 0, "n": 1, "st": "wait", "h": "TTL테스터"}
                    http_json("POST", self.base + "/api/lobby", {"op": "room", "uid": fake_uid, "n": "TTL테스터", "w": "TTL방", "room": fake_room})
                    snap = http_json("GET", self.base + "/api/lobby?uid=" + fake_uid)
                    present = any(r["c"] == "ttlrm" for r in snap["rooms"])
                    self.check("7a. TTL용 방 등록됨", present)
                    print("  ... 42초 대기(하트비트 없음 → 서버 만료)")
                    time.sleep(42)
                    snap2 = http_json("GET", self.base + "/api/lobby?uid=" + fake_uid)
                    still = any(r["c"] == "ttlrm" for r in snap2["rooms"]) or any(u["id"] == fake_uid for u in snap2["users"])
                    self.check("7b. 40초 하트비트가 없으면 유령 방·접속자가 자동 정리됨", not still,
                               "rooms=%s users=%d" % ([r["c"] for r in snap2["rooms"]], len(snap2["users"])))

                # 8) 모바일 뷰포트에서 대기실 표시 확인 (B가 모바일 크기)
                self.shot(B, "08_lobby_B_mobile.png")
            finally:
                browser.close()

        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"] + ((" — " + r["detail"]) if r["detail"] else ""))
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        if errs:
            print("\n콘솔 오류(참고):")
            for name, typ, txt in errs[:20]:
                print("  ", name, typ, txt[:200])
        out = os.path.join(self.shots, "e2e_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) else 1

    @staticmethod
    def _sub_count(page):
        txt = page.inner_text("#roomSub")
        try:
            return int(txt.split("/")[0].strip())
        except Exception:
            return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "shots_local"))
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--relay", default="")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live, a.relay).run())
