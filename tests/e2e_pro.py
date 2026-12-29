#!/usr/bin/env python3
"""같이 테트리스 — AI 대전 PRO 난이도 E2E

  로컬:  python3 tests/mock_server.py 8765 &
         python3 tests/e2e_pro.py --base http://127.0.0.1:8765 --shots docs/e2e_pro_local
  라이브: python3 tests/e2e_pro.py --base https://together-tetris.vercel.app --live --shots docs/e2e_pro_live

검증 범위
  A) 로비 AI 대전 모달 — 난이도 3버튼(보통·어려움·PRO) 레이아웃(겹침/잘림 0, 360×780·390×844·1280×800), PRO 금빛 강조 스타일,
     PRO 선택 → S.botDiff='pro'·설명 문구, 새로고침 후에도 PRO 선택 유지(tt-botdiff)
  B) PRO 대전 시작 — 상대 카드 'AI 봇 · PRO', DIFF.pro 파라미터(fallMs 75·spawnDelay 25·mistake 0·item 450~950),
     실시간으로 20수 이상 플레이하며 프레임 버벅임 없음(rAF 간격), 줄 클리어·공격(botG/콤보), 구멍 최소화
  C) PRO 엔진 — 홀드(한 턴 1회 규칙), 2수 앞 탐색(상위 K개 + 다음 블록 최선 수 합산), 판정 비용(틱 지연), 폭탄블록(bomb:1) 홀드 속성 보존
  D) 시한폭탄(B.tbs) — 폭발 전 줄을 지워 해체(높은 가산점 → 실제 해체)
  E) 회전잠금(lockRotUntil) — 잠금 중 새로 나온 블록은 rot=0 만 사용, 잠금 해제 후 회전 재개
  F) 아이템전 PRO(360×780 모바일) — 아이템 트레이·정상 진행
  G) PC 1280×800 — 모달 3버튼·PRO 대전 화면
  +) 콘솔 오류 0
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

MODAL_PROBE = """() => {
  const g = document.getElementById('mpBotDiff');
  const pr = document.getElementById('pBot').getBoundingClientRect();
  const btns = Array.from(g.children).map((b) => { const r = b.getBoundingClientRect(); const c = getComputedStyle(b);
    return { v: b.dataset.v, text: b.textContent.trim(), on: b.classList.contains('on'),
      x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom,
      cw: b.clientWidth, sw: b.scrollWidth, ch: b.clientHeight, sh: b.scrollHeight,
      bg: c.backgroundImage, color: c.color, border: c.borderColor, shadow: c.boxShadow, font: c.fontFamily,
      cols: c.gridTemplateColumns }; });
  let overlap = false;
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
    const a = btns[i], b = btns[j];
    if (!(a.right <= b.x + 0.01 || b.right <= a.x + 0.01 || a.bottom <= b.y + 0.01 || b.bottom <= a.y + 0.01)) overlap = true;
  }
  const inside = btns.every((b) => b.x >= pr.x - 0.5 && b.right <= pr.right + 0.5 && b.y >= pr.y - 0.5 && b.bottom <= pr.bottom + 0.5
    && b.x >= 0 && b.right <= innerWidth + 0.5 && b.bottom <= innerHeight + 0.5);
  const clipped = btns.some((b) => b.sw > b.cw + 1 || b.sh > b.ch + 1);
  const cols = getComputedStyle(g).gridTemplateColumns.split(' ').filter(Boolean).length;
  return { cls: g.className, cols, btns, overlap, inside, clipped,
    panel: { x: pr.x, y: pr.y, w: pr.width, h: pr.height, right: pr.right, bottom: pr.bottom },
    win: { w: innerWidth, h: innerHeight }, noScroll: document.documentElement.scrollHeight <= innerHeight + 1,
    desc: document.getElementById('descBot').textContent, botDiff: window.__tt.S.botDiff };
}"""

GAME_INFO = """() => { const S = window.__tt.S, B = S.bot;
  const nm = document.querySelector('#rail .rival .nm');
  return { state: S.state, botOn: S.botOn, botDiff: S.botDiff, name: S.others[0] && S.others[0].name,
    railName: nm ? nm.textContent : null, rivals: document.querySelectorAll('#rail .rival').length,
    diff: B && { label: B.diff.label, fallMs: B.diff.fallMs, spawnDelay: B.diff.spawnDelay, mistake: B.diff.mistake, itemMin: B.diff.itemMin, itemMax: B.diff.itemMax, pro: !!B.diff.pro },
    mode: B && B.mode, ls: localStorage.getItem('tt-botdiff'), tray: !document.getElementById('tray').hidden,
    pieces: B ? B.pieces : 0, lines: B ? B.lines : 0, gSeq: B ? B.gSeq : 0, holdUses: B ? B.holdUses : 0,
    alive: B ? B.alive : false }; }"""

BOARD_METRICS = """() => { const B = window.__tt.S.bot; let holes = 0, maxH = 0, filled = 0;
  for (let x = 0; x < 10; x++) { let seen = false; for (let y = 0; y < 20; y++) { if (B.board[y][x]) { if (!seen) { seen = true; maxH = Math.max(maxH, 20 - y); } filled++; } else if (seen) holes++; } }
  let well = 0; for (let y = 0; y < 20; y++) if (B.board[y][9]) well++;
  return { holes, maxH, filled, well, lines: B.lines, score: B.score, gSeq: B.gSeq, combo: B.combo, b2b: B.b2b, pieces: B.pieces, holdUses: B.holdUses, alive: B.alive, level: B.level,
    botComboMax: window.__proMaxCombo || 0, seen: (window.__tt.S.seen && window.__tt.S.seen['bot']) || 0 }; }"""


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
        return page.evaluate("() => { const S = window.__tt.S; return " + expr + "; }")

    def guarded(self, page, fn):
        """유휴 플레이어(사람 쪽)는 가만히 있으므로, 대기 줄이 쌓여 사람 판이 먼저 끝나지 않게 pend 만 비워 가며 폴링한다."""
        def wrap():
            try:
                page.evaluate("() => { const S = window.__tt.S; if (S.G) S.G.pend = 0; }")
            except Exception:
                pass
            return fn()
        return wrap

    def ev(self, page, js, arg=None):
        return page.evaluate(js, arg) if arg is not None else page.evaluate(js)

    def open(self, browser, name, uid, vw, vh, touch=False):
        ctx = browser.new_context(viewport={"width": vw, "height": vh}, locale="ko-KR", has_touch=touch, is_mobile=touch, ignore_https_errors=True)
        ctx.add_init_script("try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(uid))
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        page.goto(self.base + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=15000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
        return ctx, page

    def to_menu(self, page):
        for _ in range(5):
            if page.is_visible("#pMenu:not([hidden])"):
                return
            if page.is_visible("#pOver:not([hidden])"):
                page.click("#btnMenu")
            elif page.is_visible("#btnPause"):
                page.click("#btnPause")
                page.wait_for_timeout(120)
                if page.is_visible("#pPause:not([hidden])"):
                    page.click("#btnPauseQuit")
                    page.wait_for_timeout(80)
                    page.click("#btnPauseQuit")
            else:
                page.evaluate("() => window.__tt.game.leaveToMenu()")
            page.wait_for_timeout(300)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=8000)

    def open_bot_modal(self, page, mode="classic"):
        page.click("#btnBot")
        page.wait_for_selector("#pBot:not([hidden])", timeout=4000)
        page.click("#mpBotMode button[data-mode='%s']" % mode)
        page.wait_for_timeout(80)

    def modal_checks(self, page, label):
        a0 = self.ev(page, MODAL_PROBE)
        kinds = [b["v"] for b in a0["btns"]]
        names = [b["text"] for b in a0["btns"]]
        self.check("A1 %s) AI 대전 모달 난이도 3버튼 — %s / 그리드 3열(.three)" % (label, names),
                   a0["cols"] == 3 and "three" in a0["cls"].split() and kinds == ["normal", "hard", "pro"] and names == ["보통", "어려움", "PRO"],
                   {"cols": a0["cols"], "cls": a0["cls"], "kinds": kinds, "names": names})
        btns = a0["btns"]
        minw = min(b["w"] for b in btns); minh = min(b["h"] for b in btns)
        self.check("A2 %s) 3버튼 레이아웃 — 겹침 0 · 패널/화면 안 · 글자 잘림 0 · 높이 %dpx 너비≥%dpx · 세로 스크롤 0" % (label, minh, minw),
                   (not a0["overlap"]) and a0["inside"] and (not a0["clipped"]) and minh >= 40 and minw >= 70 and a0["noScroll"]
                   and all(b["cw"] >= 60 for b in btns),
                   {"overlap": a0["overlap"], "inside": a0["inside"], "clipped": a0["clipped"], "minw": minw, "minh": minh,
                    "rects": [(round(b["x"], 1), round(b["w"], 1), round(b["h"], 1)) for b in btns], "noScroll": a0["noScroll"]})
        pro = [b for b in btns if b["v"] == "pro"][0]
        nrm = [b for b in btns if b["v"] == "normal"][0]
        self.check("A3 %s) PRO 버튼 금빛/네온 강조(선택 전) — 그라디언트 배경·금빛 테두리·글로우, 보통 버튼과 구분" % label,
                   ("linear-gradient" in pro["bg"]) and pro["border"] != nrm["border"] and pro["shadow"] != "none" and pro["on"] is False and nrm["shadow"] == "none",
                   {"proBg": pro["bg"][:56], "proBorder": pro["border"], "normalBorder": nrm["border"], "proShadow": pro["shadow"][:44], "proColor": pro["color"]})
        page.click("#mpBotDiff button[data-v='pro']")
        page.wait_for_timeout(120)
        a1 = self.ev(page, MODAL_PROBE)
        pro1 = [b for b in a1["btns"] if b["v"] == "pro"][0]
        others = [b for b in a1["btns"] if b["v"] != "pro"]
        self.check("A4 %s) PRO 선택 — S.botDiff='pro' · PRO만 .on · 선택 시 금빛 채움(어두운 글자) · 설명에 PRO 문구" % label,
                   a1["botDiff"] == "pro" and pro1["on"] and all(not b["on"] for b in others)
                   and pro1["bg"] != pro["bg"] and pro1["color"] == "rgb(26, 18, 0)" and "PRO —" in a1["desc"] and "프로게이머급" in a1["desc"],
                   {"botDiff": a1["botDiff"], "on": [b["v"] for b in a1["btns"] if b["on"]], "selBg": pro1["bg"][:56], "selColor": pro1["color"], "desc": a1["desc"][-44:]})
        return a1

    # ---------- 390×844 모바일: 모달 → PRO 대전 → 심층 검증 ----------
    def mobile_case(self, browser):
        ctx, page = self.open(browser, "모바일390", UID_M, 390, 844, touch=True)
        try:
            self.open_bot_modal(page, "classic")
            self.modal_checks(page, "390×844")
            self.shot(page, "pro_modal_390x844.png")
            page.click("#btnBotStart")
            page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
            page.wait_for_timeout(250)
            g0 = self.ev(page, GAME_INFO)
            self.check("B1) PRO 대전 시작 — 상대 카드 'AI 봇 · PRO' · DIFF.pro(fallMs 75·spawnDelay 25·mistake 0·item 450~950) · tt-botdiff='pro'",
                       g0["botOn"] and g0["name"] == "AI 봇 · PRO" and g0["railName"] == "AI 봇 · PRO" and g0["rivals"] == 1
                       and g0["diff"] and g0["diff"]["label"] == "PRO" and g0["diff"]["fallMs"] == 75 and g0["diff"]["spawnDelay"] == 25
                       and g0["diff"]["mistake"] == 0 and g0["diff"]["itemMin"] == 450 and g0["diff"]["itemMax"] == 950
                       and g0["diff"]["pro"] is True and g0["botDiff"] == "pro" and g0["ls"] == "pro",
                       {"name": g0["name"], "railName": g0["railName"], "diff": g0["diff"], "ls": g0["ls"]})
            # 실시간 프레임 모니터(rAF 간격) + 최대 콤보 기록
            page.evaluate("""() => { window.__proFrames = []; window.__proMaxCombo = 0; let last = performance.now();
              const loop = (t) => { const d = t - last; last = t; window.__proFrames.push(d);
                const B = window.__tt.S.bot; if (B && B.combo > window.__proMaxCombo) window.__proMaxCombo = B.combo;
                if (window.__proFrames.length < 30000) requestAnimationFrame(loop); };
              requestAnimationFrame(loop); }""")
            # 실시간으로 20수 이상 (사람 쪽은 가만히 두므로, 대기 줄이 쌓여 내 판이 먼저 끝나지 않게 pend 만 비워 준다 — 봇 동작과 무관)
            def poll_bot():
                try:
                    page.evaluate("() => { const S = window.__tt.S; if (S.G) S.G.pend = 0; }")
                except Exception:
                    pass
                return self.ev(page, GAME_INFO)
            ok20, dt20 = self.wait_until(lambda: (lambda g: g if (g["pieces"] >= 20 or g["state"] != "play") else None)(poll_bot()), timeout=45)
            g20 = self.ev(page, GAME_INFO)
            fr = page.evaluate("""() => { const a = window.__proFrames.slice(6); const s = a.slice().sort((x, y) => x - y); const n = s.length;
              return { n, p50: s[Math.floor(n * 0.5)], p95: s[Math.floor(n * 0.95)], max: s[n - 1], over50: s.filter((x) => x > 50).length }; }""")
            self.check("B2) PRO 봇이 실시간으로 20수 이상 플레이 — 프레임 버벅임 없음(rAF p95 ≤ 34ms · 최대 ≤ 120ms · 50ms 초과 ≤ 2%%)",
                       ok20 and g20["pieces"] >= 20 and g20["state"] == "play" and g20["alive"] and fr["n"] > 100
                       and fr["p95"] <= 34 and fr["max"] <= 120 and fr["over50"] <= max(2, fr["n"] * 0.02),
                       {"pieces": g20["pieces"], "sec": round(dt20, 1), "frames": fr})
            self.shot(page, "pro_play_390x844.png")
            # 줄 클리어 + 공격(botG 또는 콤보)
            def attack_ready():
                m = self.ev(page, BOARD_METRICS)
                if m["lines"] >= 2 and (m["gSeq"] >= 1 or m["seen"] >= 1 or m["botComboMax"] >= 1):
                    return m
                return None
            def attack_poll():
                try:
                    page.evaluate("() => { const S = window.__tt.S; if (S.G) S.G.pend = 0; }")
                except Exception:
                    pass
                return attack_ready()
            okatk, dtatk = self.wait_until(attack_poll, timeout=45)
            m1 = self.ev(page, BOARD_METRICS)
            self.check("B3) PRO 봇이 실제로 줄을 지우고 공격을 보냄 — lines ≥ 2 · 봇 공격(botG) 또는 콤보 · 판이 살아 있음",
                       bool(okatk) and m1["lines"] >= 2 and (m1["gSeq"] >= 1 or m1["seen"] >= 1) and m1["alive"],
                       {"lines": m1["lines"], "gSeq": m1["gSeq"], "seen": m1["seen"], "maxCombo": m1["botComboMax"], "score": m1["score"], "pieces": m1["pieces"], "sec": round(dtatk, 1)})
            self.check("B4) 구멍 최소화 — 실시간 구간 보드 구멍 ≤ 6 · 최대 높이 ≤ 12 · 9열 우물 활용(9열 블록 ≤ 4칸)",
                       m1["holes"] <= 6 and m1["maxH"] <= 12 and m1["well"] <= 4,
                       {"holes": m1["holes"], "maxH": m1["maxH"], "well": m1["well"], "filled": m1["filled"], "level": m1["level"]})
            self.shot(page, "pro_attack_390x844.png")

            # ---- C) 심층: 홀드(턴당 1회)·2수 앞 탐색·틱 지연·120수 품질 ----
            deep = self.ev(page, """async (N) => {
              const S = window.__tt.S; const m = await import('/src/bot/bot.js'); const E = m.__proEngine; const B = S.bot;
              const w = E.proWeights();
              let steps = 0, ticks = [], slowN = 0, maxTick = 0;
              let lastHold = B.holdUses, maxHoldPerPiece = 0, holdTurns = 0, holdViol = 0, holdNext = B.pieces;
              let laSamples = 0, laDiff = 0, laFormulaOk = 0, laFormulaBad = 0, laS2Finite = 0;
              const look = (t) => {
                const ctx = E.proContext(B, w);
                const nextT = B.queue[0] ? B.queue[0].t : null;
                const p1 = E.bestProPlan(B, t, false, null, w, ctx);
                const p2 = E.bestProPlan(B, t, false, nextT, w, ctx);
                if (!p1 || !p2) return;
                laSamples++;
                if (Number.isFinite(p2.s2)) { laS2Finite++; if (Math.abs(p2.total - (p2.s1 + w.nextW * p2.s2)) < 1e-6) laFormulaOk++; else laFormulaBad++; }
                if (p1.rot !== p2.rot || p1.x !== p2.x) laDiff++;
              };
              const p0 = B.pieces, l0 = B.lines;
              while (B.pieces < p0 + N && S.state === 'play' && B.alive && steps < 300000) {
                const a = performance.now(); m.botTick(16.7); const d = performance.now() - a; steps++;
                if (steps > 60) { ticks.push(d); if (d > maxTick) maxTick = d; if (d > 10) slowN++; }
                if (B.pieces !== holdNext) { holdNext = B.pieces; holdTurns++; const hd = B.holdUses - lastHold; if (hd > maxHoldPerPiece) maxHoldPerPiece = hd; if (hd > 1) holdViol++; lastHold = B.holdUses; }
                if (steps % 150 === 0 && B.cur) look(B.cur.t);
              }
              const a2 = performance.now();
              const p2 = E.bestProPlan(B, B.cur ? B.cur.t : B.queue[0].t, false, B.queue[0] ? B.queue[0].t : null, w, E.proContext(B, w));
              const decisionMs = performance.now() - a2;
              ticks.sort((x, y) => x - y);
              const n = ticks.length;
              let holes = 0, maxH = 0;
              for (let x = 0; x < 10; x++) { let seen = false; for (let y = 0; y < 20; y++) { if (B.board[y][x]) { if (!seen) { seen = true; maxH = Math.max(maxH, 20 - y); } } else if (seen) holes++; } }
              return { s2: { nextW: w.nextW, lookK: w.lookK, hasChoosePro: typeof E.choosePro === 'function' }, steps, tickN: n, tickP50: ticks[Math.floor(n * 0.5)], tickP99: ticks[Math.floor(n * 0.99)], maxTick, slowN, decisionMs,
                holdTurns, maxHoldPerPiece, holdViol, holdUses: B.holdUses, hold: B.hold,
                laSamples, laDiff, laS2Finite, laFormulaOk, laFormulaBad,
                pieces: B.pieces, lines: B.lines, linesGain: B.lines - l0, gSeq: B.gSeq, score: B.score, holes, maxH, alive: B.alive, state: S.state, level: B.level };
            }""", 120)
            self.check("C1) 홀드 시스템 — B.hold 상태 사용(holdUses ≥ 1) · 한 턴 1회 규칙 위반 0",
                       deep["holdUses"] >= 1 and deep["holdTurns"] > 0 and deep["maxHoldPerPiece"] <= 1 and deep["holdViol"] == 0,
                       {"holdUses": deep["holdUses"], "turns": deep["holdTurns"], "maxPerTurn": deep["maxHoldPerPiece"], "viol": deep["holdViol"], "hold": deep["hold"]})
            self.check("C2) 2수 앞 탐색 — nextW %.2f·상위 K=%s · 다음 블록 최선 수 합산(total = s1 + nextW×s2) · 1수 앞과 다른 수 선택 %d/%d" % (deep["s2"]["nextW"], deep["s2"]["lookK"], deep["laDiff"], deep["laSamples"]),
                       deep["s2"]["nextW"] > 0 and deep["s2"]["lookK"] >= 8 and deep["s2"]["hasChoosePro"]
                       and deep["laSamples"] >= 5 and deep["laS2Finite"] >= 5 and deep["laFormulaBad"] == 0 and deep["laFormulaOk"] >= 5 and deep["laDiff"] >= 1,
                       {k: deep[k] for k in ("laSamples", "laDiff", "laS2Finite", "laFormulaOk", "laFormulaBad", "s2")})
            self.check("C3) PRO 판정 비용 — 2수 앞 탐색 결정 %.1fms · 봇 틱 p99 ≤ 12ms · 최대 ≤ 25ms (프레임 예산 16.7ms)" % (deep["decisionMs"]),
                       deep["decisionMs"] <= 25 and deep["tickP99"] <= 12 and deep["maxTick"] <= 25,
                       {k: round(deep[k], 2) if isinstance(deep[k], float) else deep[k] for k in ("tickN", "tickP50", "tickP99", "maxTick", "slowN", "decisionMs")})
            self.check("C4) 120수 추가 진행 후에도 생존 — 구멍 ≤ 6 · 최대 높이 ≤ 12 · 추가 줄 ≥ 15",
                       deep["alive"] and deep["state"] == "play" and deep["holes"] <= 6 and deep["maxH"] <= 12 and deep["linesGain"] >= 15,
                       {k: deep[k] for k in ("pieces", "lines", "linesGain", "gSeq", "score", "holes", "maxH", "level", "alive")})

            # ---- C5) 폭탄블록(12) 홀드 속성 보존 — bomb: 1 블록을 B.hold 에 넣었다가 다음 턴에 다시 꺼내도 bomb === 1 ----
            # 실제 spawnBotPiece·choosePro 경로를 그대로 타되, 홀드를 항상 고르도록 실험용 가중치 훅(window.__ttBotWPro.holdMargin)만 낮춘다
            # (choosePro 의 e / B.hold 턴 처리 — 첫 홀드는 queue[0], 스왑은 B.hold — 는 그대로).
            bh = self.ev(page, """async () => {
              const S = window.__tt.S; const m = await import('/src/bot/bot.js'); const B = S.bot;
              const out = { alive0: B.alive, state0: S.state };
              if (!B.alive || S.state !== 'play') return out;
              const prevW = window.__ttBotWPro || null;
              window.__ttBotWPro = Object.assign({}, prevW || {}, { holdMargin: -1e9 });
              try {
                const waitSpawn = (prevPieces) => { let g = 0;
                  while (B.alive && S.state === 'play' && g < 4000) { m.botTick(16.7); g++;
                    if (B.pieces > prevPieces && B.cur) return true; }
                  return false;
                };
                const snap = (extra) => Object.assign({ curT: B.cur ? B.cur.t : null, curBomb: B.cur ? B.cur.bomb : null,
                  holdT: B.hold ? B.hold.t : null, holdBomb: B.hold ? B.hold.bomb : null, holdUses: B.holdUses, pieces: B.pieces }, extra || {});
                B.hold = null; B.cur = null; B.spawnWait = 0;
                B.queue[0] = Object.assign({}, B.queue[0], { bomb: 1 });
                const bombT1 = B.queue[0].t;
                m.botTick(16.7);   // 스폰 1: 빈 홀드에 bomb 블록 저장(first-hold 경로)
                const s1 = snap();
                const ok2 = waitSpawn(B.pieces);   // 스폰 2: 홀드에 있던 bomb 블록을 다시 꺼냄(스왑 경로)
                const s2 = snap({ ok: ok2 });
                const lb0 = B.lastBoom ? B.lastBoom.at : -1;
                B.queue[0] = Object.assign({}, B.queue[0], { bomb: 1 });
                const bombT2 = B.queue[0].t;
                const ok3 = waitSpawn(B.pieces);   // 꺼낸 bomb 블록이 착지·폭발한 뒤 스폰 3: 현재 bomb 블록이 홀드로 들어감(스왑 저장 경로)
                const s3 = snap({ ok: ok3, boomAt: (B.lastBoom && B.lastBoom.at !== lb0) ? B.lastBoom.at : null, boomRemoved: B.lastBoom ? B.lastBoom.removed : null });
                const ok4 = waitSpawn(B.pieces);   // 스폰 4: 홀드에 있던 bomb 블록을 다시 꺼냄
                const s4 = snap({ ok: ok4 });
                return Object.assign(out, { bombT1, bombT2, s1, s2, s3, s4, alive: B.alive, state: S.state });
              } finally { window.__ttBotWPro = prevW; }
            }""")
            self.check("C5) 폭탄블록(bomb:1) 홀드 속성 보존 — 빈 홀드 저장(B.hold.bomb=1) → 다음 턴 꺼낼 때 cur.bomb=1 → 스왑으로 홀드 저장(B.hold.bomb=1) → 다시 꺼낼 때 cur.bomb=1 · 착지 시 실제 폭발",
                       bool(bh.get("s1")) and bh["s1"]["holdBomb"] == 1 and bh["s1"]["holdT"] == bh["bombT1"] and bh["s1"]["curBomb"] == 0
                       and bh["s2"]["ok"] and bh["s2"]["curBomb"] == 1 and bh["s2"]["curT"] == bh["bombT1"] and bh["s2"]["holdBomb"] == 0
                       and bh["s3"]["ok"] and bh["s3"]["holdBomb"] == 1 and bh["s3"]["holdT"] == bh["bombT2"] and bh["s3"]["curBomb"] == 0
                       and bh["s4"]["ok"] and bh["s4"]["curBomb"] == 1 and bh["s4"]["curT"] == bh["bombT2"] and bh["s4"]["holdBomb"] == 0
                       and bh["s3"]["boomAt"] is not None and bh["alive"] and bh["state"] == "play",
                       {"bombT1": bh.get("bombT1"), "bombT2": bh.get("bombT2"), "s1": bh.get("s1"), "s2": bh.get("s2"), "s3": bh.get("s3"), "s4": bh.get("s4"), "alive": bh.get("alive")})

            # ---- D) 시한폭탄(B.tbs) 해체 ----
            # 실제 규칙(plantTimeBomb)으로 심되, 줄의 빈 칸이 위쪽 블록에 덮여 어떤 블록으로도 채울 수 없는 줄은 제외한다
            # (그런 줄은 사람도 해체 불가 — 봇의 해체 우선순위를 공정하게 검증하려면 채울 수 있는 줄에 심어야 한다).
            bomb = self.ev(page, """async () => {
              const S = window.__tt.S; const m = await import('/src/bot/bot.js'); const cfg = await import('/src/config.js'); const B = S.bot;
              const out = []; let tries = 0, skipped = 0;
              while (out.length < 4 && tries < 30 && B.alive && S.state === 'play') {
                tries++;
                for (let i = 0; i < 140 && S.state === 'play' && B.alive; i++) m.botTick(16.7);
                const cell = cfg.plantTimeBomb(B.board, B.items, B.tbs, B.clock + cfg.TIME_BOMB_MS);
                if (!cell) continue;
                const [bx, by] = cell;
                const empties = []; for (let x = 0; x < 10; x++) if (!B.board[by][x]) empties.push(x);
                const reachable = empties.length > 0 && empties.every((ex) => { for (let yy = 0; yy < by; yy++) if (B.board[yy][ex]) return false; return true; });
                if (!reachable) { B.tbs[by][bx] = 0; skipped++; continue; }
                const t0 = B.clock, p0 = B.pieces, def0 = B.lastTbDefuse ? B.lastTbDefuse.at : -1, boom0 = B.lastTbBoom ? B.lastTbBoom.at : -1;
                let defAt = null, boomAt = null, ticks = 0;
                while (B.alive && S.state === 'play' && ticks < 2400) {
                  m.botTick(16.7); ticks++;
                  if (!defAt && B.lastTbDefuse && B.lastTbDefuse.at !== def0 && B.lastTbDefuse.at >= t0) defAt = B.lastTbDefuse.at;
                  if (!boomAt && B.lastTbBoom && B.lastTbBoom.at !== boom0 && B.lastTbBoom.at >= t0) boomAt = B.lastTbBoom.at;
                  if (defAt || boomAt || !B.tbs.some((r) => r.some((v) => v > 0))) break;
                }
                out.push({ cell, empties, defused: !!defAt, boom: !!boomAt, afterMs: Math.round((defAt || boomAt || B.clock) - t0), pieces: B.pieces - p0, timerMs: cfg.TIME_BOMB_MS });
                for (let i = 0; i < 200 && S.state === 'play' && B.alive; i++) m.botTick(16.7);
              }
              return { planted: out.length, defused: out.filter((o) => o.defused).length, boom: out.filter((o) => o.boom).length, skipped, out, alive: B.alive, lines: B.lines, pieces: B.pieces, state: S.state };
            }""")
            self.check("D1) 시한폭탄 해체 — 봇 보드에 10초 시한폭탄 4회 삽입(채울 수 있는 줄) → 폭발 전 줄 삭제로 해체(긴급 시 가산점)",
                       bomb["planted"] >= 3 and bomb["defused"] >= 3 and bomb["defused"] >= bomb["planted"] - 1 and bomb["alive"],
                       {'planted': bomb["planted"], 'defused': bomb["defused"], 'boom': bomb["boom"], 'skippedUnreachable': bomb["skipped"],
                        'items': [(o.get("cell"), o.get("defused"), o.get("boom"), o.get("afterMs"), o.get("pieces")) for o in bomb["out"]]})

            # ---- E) 회전잠금 — 잠금 중 새 블록은 rot=0 유지, 해제 후 회전 재개 ----
            lock = self.ev(page, """async () => {
              const S = window.__tt.S; const m = await import('/src/bot/bot.js'); const B = S.bot;
              for (let i = 0; i < 300 && S.state === 'play' && B.alive; i++) m.botTick(16.7);
              const bad = []; let checked = 0, piecesDuring = 0, lastP = B.pieces, fresh = false, seen = false;
              B.lockRotUntil = B.clock + 6000;
              for (let i = 0; i < 1600 && S.state === 'play' && B.alive && B.clock < B.lockRotUntil - 1; i++) {
                m.botTick(16.7);
                if (B.pieces !== lastP) { lastP = B.pieces; piecesDuring++; fresh = true; seen = false; }
                if (fresh && B.cur && !seen) { seen = true; checked++; if (B.cur.rot !== 0) bad.push({ t: B.cur.t, rot: B.cur.rot }); }
              }
              const rotDuringLock = bad.length; let rotAfter = 0;
              for (let i = 0; i < 900 && S.state === 'play' && B.alive; i++) { m.botTick(16.7); if (B.cur && B.cur.rot !== 0) rotAfter++; }
              return { checked, piecesDuring, rotDuringLock, bad: bad.slice(0, 3), rotAfter, alive: B.alive, lines: B.lines, pieces: B.pieces, state: S.state };
            }""")
            self.check("E1) 회전잠금 중 — 잠금 뒤 나온 블록 %d수 모두 rot=0(회전 0 자세)만 사용 · 잠금 해제 뒤 회전 재개(%d틱)" % (lock["checked"], lock["rotAfter"]),
                       lock["checked"] >= 4 and lock["rotDuringLock"] == 0 and lock["rotAfter"] > 0 and lock["alive"] and lock["state"] == "play",
                       lock)
            self.to_menu(page)
            # 저장 유지: 새로고침 후에도 PRO 선택
            page.reload(wait_until="domcontentloaded")
            page.wait_for_selector("#pMenu:not([hidden])", timeout=15000)
            page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
            kept = page.evaluate("() => ({ botDiff: window.__tt.S.botDiff, ls: localStorage.getItem('tt-botdiff') })")
            page.click("#btnBot")
            page.wait_for_selector("#pBot:not([hidden])", timeout=4000)
            page.wait_for_timeout(100)
            onp = page.evaluate("() => Array.from(document.getElementById('mpBotDiff').children).filter((b) => b.classList.contains('on')).map((b) => b.dataset.v)")
            self.check("A5) 새로고침 후에도 난이도 PRO 유지 — S.botDiff='pro' · tt-botdiff='pro' · 모달에서 PRO 선택 표시",
                       kept["botDiff"] == "pro" and kept["ls"] == "pro" and onp == ["pro"], {"kept": kept, "on": onp})
        finally:
            ctx.close()

    # ---------- 360×780 모바일: 모달 레이아웃 + 아이템전 PRO ----------
    def mobile360_case(self, browser):
        ctx, page = self.open(browser, "모바일360", "eeeeeeeeeeeeeee6", 360, 780, touch=True)
        try:
            self.open_bot_modal(page, "item")
            self.modal_checks(page, "360×780")
            page.click("#mpBotDiff button[data-v='pro']")
            page.wait_for_timeout(100)
            self.shot(page, "pro_modal_360x780_item.png")
            page.click("#btnBotStart")
            page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
            ok, dtw = self.wait_until(self.guarded(page, lambda: (lambda g: g if (g["pieces"] >= 12 or g["state"] != "play") else None)(self.ev(page, GAME_INFO))), timeout=30)
            g = self.ev(page, GAME_INFO)
            m = self.ev(page, BOARD_METRICS)
            self.check("F1) 360×780 아이템전 PRO — 상대 카드 'AI 봇 · PRO' · 아이템 트레이 표시 · 12수 이상 진행 · 생존",
                       g["name"] == "AI 봇 · PRO" and g["railName"] == "AI 봇 · PRO" and g["mode"] == "item" and g["tray"] and ok and g["pieces"] >= 12 and g["alive"] and g["state"] == "play",
                       {"pieces": g["pieces"], "lines": m["lines"], "holes": m["holes"], "maxH": m["maxH"], "tray": g["tray"], "sec": round(dtw, 1)})
            self.shot(page, "pro_item_play_360x780.png")
            self.to_menu(page)
        finally:
            ctx.close()

    # ---------- PC 1280×800 ----------
    def desktop_case(self, browser):
        ctx, page = self.open(browser, "PC1280", "ddddddddddddddd1", 1280, 800, touch=False)
        try:
            self.open_bot_modal(page, "classic")
            self.modal_checks(page, "1280×800")
            self.shot(page, "pro_modal_1280x800.png")
            page.click("#btnBotStart")
            page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
            ok, dtw = self.wait_until(self.guarded(page, lambda: (lambda g: g if (g["pieces"] >= 10 or g["state"] != "play") else None)(self.ev(page, GAME_INFO))), timeout=30)
            g = self.ev(page, GAME_INFO)
            self.check("G1) PC 1280×800 PRO 대전 — 상대 카드 'AI 봇 · PRO' · 10수 이상 진행 · 생존",
                       g["name"] == "AI 봇 · PRO" and g["railName"] == "AI 봇 · PRO" and ok and g["pieces"] >= 10 and g["alive"] and g["state"] == "play",
                       {"pieces": g["pieces"], "lines": g["lines"], "sec": round(dtw, 1)})
            self.shot(page, "pro_play_1280x800.png")
            self.to_menu(page)
        finally:
            ctx.close()

    def run(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
            try:
                self.mobile_case(browser)
                self.mobile360_case(browser)
                self.desktop_case(browser)
            finally:
                browser.close()
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        self.check("H1) 콘솔 오류 0 · pageerror 0", len(errs) == 0, errs[:5])
        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== PRO E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"] + ((" — " + r["detail"]) if r["detail"] else ""))
        out = os.path.join(self.shots, "e2e_pro_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "shots_pro"))
    ap.add_argument("--live", action="store_true")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live).run())
