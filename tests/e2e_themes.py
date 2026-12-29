#!/usr/bin/env python3
"""같이 테트리스 — 회전·낙하 버튼 분리(오터치 개선) + 맵 테마 5종 E2E (Playwright)

  로컬:   python3 tests/mock_server.py 8765 &
          python3 tests/e2e_themes.py --base http://127.0.0.1:8765 --shots docs/e2e_themes_local
  라이브: python3 tests/e2e_themes.py --base https://together-tetris.vercel.app --shots docs/e2e_themes_live --live

검증
  A) 모바일 회전(#bRot)·낙하(#bDrop) 오터치 개선
     - 360×780, 390×844 (패드 보통/크게, 기본전·AI 아이템전) + tight 모드(320×568·360×620 AI 아이템전):
       · #bRot 높이가 #bDrop 보다 확실히 크고(>= +10px, 비율 >= 1.15) 두 버튼 사이 세로 간격이 충분(>= 11.5px, tight 도 >= 10px)
       · 두 버튼 사이 빈 틈(gap)에 버튼이 없음(elementFromPoint) · 스크롤 0 · 버튼이 화면 안
     - 360×780 터치: #bRot 아래쪽 가장자리를 누른 채 아래로 미끄러져 #bDrop 위로 지나가도 회전만 되고 낙하(hardDrop)는 발동하지 않음
  B) 맵 테마 5종(0 기본맵 · 1 밤하늘 · 2 노을 · 3 숲속 · 4 바다)
     - 설정(#pCfg)의 #cfMap 으로 맵을 고르면 로컬 저장(tt-cfgmap)·S.cfg.map·html[data-map] 에 반영
     - 혼자하기·AI 대전에 고른 맵이 적용(S.roomMap) · 새로고침 후에도 유지
     - 보드 캔버스(#cv) 픽셀 시그니처가 맵마다 뚜렷하게 다름(서로 다른 맵 간 평균 채널 차이 >= 8)
     - 배경이 절제되어 있음(평균 밝기 < 90) · 떨어지는 블록은 밝게 보임(밝은 픽셀 >= 30, max(r,g,b)>=200)
     - 배경 연출: 테마 1~4 는 게임 진행을 멈춘 상태에서 520ms 간 캔버스 픽셀 변화 > 0.004(실제로 움직임)
       · 기본맵(0)은 반대로 차분·정적: 같은 측정값 <= 0.002(움직이는 스캔 웨이브·에너지 패킷 없음) 이고 #mapbg(#mapbg·.mx·::before/::after)에
         실행 중인 CSS 애니메이션이 0개(스캔 라인·빛 스윕·먼지 제거) — 줄 삭제 순간의 themeClear 파동만 살아 있음
     - (v2.6) 밤하늘 초승달 모양: 밝은 크레센트(왼쪽) 밝음(>=150) · 도려낸 그림자 원 안쪽은 어두움(<90, 두 원이 어긋난 고리 모양 아님)
     - (v2.6) 줄 삭제 반응: 아랫줄을 채우고 Space 하드드롭 → lock() 이 ui.themeClear(n=1, rows=[19]) 호출 · 지운 줄 주변 밴드 픽셀 변화가 기준선보다 뚜렷(테마별 별빛/노을빛/반딧불이/파문/네온 파동)
     - (v2.7) 줄 삭제 임팩트 강화: 4줄(테트리스) 삭제 시 ui.themeClear(n=4, rows=[16..19]) 호출 · 밴드 픽셀 변화가 1줄보다 훨씬 큼(>= max(12, 1줄×1.4)) · 260ms에도 잔향이 살아 있고 · 약 1초 뒤(0.95초 페이드아웃 후) 기준선 수준으로 깔끔히 사라짐 · 동결 시점 스크린샷(map*_impact1.png / map*_impact4.png)
     - 맵마다 스크린샷 저장
"""
import argparse
import json
import os
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright

MAPS = ["기본맵", "밤하늘", "노을", "숲속", "바다"]
MAP_SLUG = ["basic", "night", "sunset", "forest", "ocean"]

PAD_PROBE = """
() => {
  const rr = (id) => { const e = document.getElementById(id); const b = e.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), right:+b.right.toFixed(1), bottom:+b.bottom.toFixed(1) }; };
  const app = document.getElementById('app');
  const rot = rr('bRot'), drop = rr('bDrop');
  const midY = (rot.bottom + drop.y) / 2, midX = (rot.x + rot.right) / 2;
  const hitEl = document.elementFromPoint(midX, midY);
  const pad = document.getElementById('pad').getBoundingClientRect();
  return { rot, drop, tight: app.classList.contains('tight'),
    vw: innerWidth, vh: innerHeight, scrollH: document.documentElement.scrollHeight, scrollW: document.documentElement.scrollWidth,
    appSH: app.scrollHeight, appCH: app.clientHeight, padBottom: +pad.bottom.toFixed(1), cell: window.__tt.S.cell,
    ps: getComputedStyle(document.documentElement).getPropertyValue('--ps').trim(), state: window.__tt.S.state,
    gapHitId: hitEl ? (hitEl.id || hitEl.className || hitEl.tagName) : null };
}
"""

SIG_JS = """() => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d');
  const w = cv.width, h = cv.height; const d = c.getImageData(0, 0, w, h).data;
  const out = []; let sumL = 0, bright = 0, n = 0;
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) {
    const i = (y * w + x) * 4; const r = d[i], g = d[i+1], b = d[i+2];
    out.push(r, g, b); sumL += 0.2126*r + 0.7152*g + 0.0722*b; n++;
    if (Math.max(r, g, b) >= 200) bright++;
  }
  return { w, h, sig: out, meanL: sumL / n, bright, n };
}"""

# 게임 진행을 멈춘(updateGame 스킵) 상태에서 두 시점의 캔버스 픽셀 차이 — 순수하게 배경 연출만의 움직임
ANIM_JS = """async () => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d');
  const w = cv.width, h = cv.height;
  const S = window.__tt.S; S.paused = true;
  await new Promise((r) => setTimeout(r, 140));
  const a = c.getImageData(0, 0, w, h).data;
  await new Promise((r) => setTimeout(r, 520));
  const b = c.getImageData(0, 0, w, h).data;
  S.paused = false;
  let d = 0, n = 0;
  for (let i = 0; i < a.length; i += 12) { d += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]); n += 3; }
  return d / n;
}"""

# 기본맵(0)의 전면 배경 #mapbg 에서 움직이는 CSS 애니메이션이 하나도 없어야 한다(스캔 라인·빛 스윕·먼지·격자 펄스 제거 확인)
BG_ANIM_JS = """() => {
  const root = document.documentElement;
  const all = root.getAnimations ? root.getAnimations({ subtree: true }) : [];
  const hit = [];
  for (const a of all) {
    const eff = a.effect; if (!eff) continue;
    const t = eff.target; if (!t || !t.closest) continue;
    if (t.id === 'mapbg' || t.closest('#mapbg')) hit.push((a.animationName || 'anim') + '@' + (eff.pseudoElement || t.className || t.id || t.tagName));
  }
  return hit;
}"""

# 밤하늘 초승달 모양 검증: 밝은 부분(왼쪽 크레센트)은 밝고, 도려낸 그림자 원 안쪽은 배경처럼 어두워야 한다
MOON_JS = """() => {
  const S = window.__tt.S; const cell = S.cell; const W = cell * 10, H = cell * 20;
  const cv = document.getElementById('cv'); const c = cv.getContext('2d');
  const k = cv.width / cv.clientWidth;
  const mr = Math.max(8, W * 0.095), mx = W * 0.80, my = H * 0.115;
  const avg = (x, y, rad) => {
    const x0 = Math.max(0, Math.round((x - rad) * k)), x1 = Math.min(cv.width - 1, Math.round((x + rad) * k));
    const y0 = Math.max(0, Math.round((y - rad) * k)), y1 = Math.min(cv.height - 1, Math.round((y + rad) * k));
    const d = c.getImageData(x0, y0, x1 - x0 + 1, y1 - y0 + 1).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { sum += Math.max(d[i], d[i+1], d[i+2]); n++; }
    return Math.round(sum / n * 10) / 10;
  };
  return { mr: +mr.toFixed(1), lit: avg(mx - mr * 0.72, my + mr * 0.10, mr * 0.16), cut: avg(mx + mr * 0.46, my - mr * 0.10, mr * 0.30), cut2: avg(mx + mr * 0.30, my + mr * 0.30, mr * 0.14) };
}"""

# 줄 삭제 반응: (1) 밑에서부터 3칸 위까지의 밴드(새 블록이 나오는 윗줄·지워진 아랫줄 제외) 픽셀 변화를 기준선(d0)으로 재고,
# (2) 아랫줄을 가득 채운 뒤 Space 하드드롭 → lock() 이 ui.themeClear 를 부르는지 기록, (3) 반응 중 같은 밴드 변화(d1)를 잰다
CLEAR_PRE_JS = """async () => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d'); const S = window.__tt.S, G = S.G, ui = window.__tt.ui;
  const k = cv.width / cv.clientWidth, y0 = Math.round(13 * S.cell * k), y1 = Math.round(18.7 * S.cell * k);
  const grab = () => c.getImageData(0, y0, cv.width, y1 - y0).data;
  const dset = (a, b) => { let d = 0, n = 0; for (let i = 0; i < a.length; i += 16) { d += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]); n += 3; } return d / n; };
  window.__tpre = grab();
  await new Promise((r) => setTimeout(r, 110));
  const d0 = dset(window.__tpre, grab());
  window.__ttClearCall = null;
  const orig = ui.themeClear;
  ui.themeClear = (n, rows) => { window.__ttClearCall = { n, rows: (rows || []).slice(), t: performance.now() }; orig(n, rows); };
  for (let x = 0; x < 10; x++) G.board[19][x] = 1;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__tpre = grab();
  return d0;
}"""
CLEAR_POST_JS = """async () => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d'); const S = window.__tt.S;
  const k = cv.width / cv.clientWidth, y0 = Math.round(13 * S.cell * k), y1 = Math.round(18.7 * S.cell * k);
  const grab = () => c.getImageData(0, y0, cv.width, y1 - y0).data;
  const dset = (a, b) => { let d = 0, n = 0; for (let i = 0; i < a.length; i += 16) { d += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]); n += 3; } return d / n; };
  await new Promise((r) => setTimeout(r, 60));
  const d1 = dset(window.__tpre, grab());
  return { d1, call: window.__ttClearCall };
}"""

# (v2.7) 멀티라인(4줄·테트리스) 삭제 임팩트 검증 — 보드를 비우고 16~19행을 가득 채운 뒤 Space 하드드롭
#   · 기준선 d0(배경 애니메이션만) · 삭제 직후 60ms 변화 d4 · 260ms 잔향 d4b · 0.95초 페이드아웃 뒤 기준선 회귀 dEnd
CLEAR4_PRE_JS = """async () => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d'); const S = window.__tt.S, G = S.G, ui = window.__tt.ui;
  const k = cv.width / cv.clientWidth, y0 = Math.round(13 * S.cell * k), y1 = Math.round(18.7 * S.cell * k);
  const grab = () => c.getImageData(0, y0, cv.width, y1 - y0).data;
  const dset = (a, b) => { let d = 0, n = 0; for (let i = 0; i < a.length; i += 16) { d += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]); n += 3; } return d / n; };
  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) G.board[y][x] = 0;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const a0 = grab();
  await new Promise((r) => setTimeout(r, 110));
  const d0 = dset(a0, grab());
  window.__ttClearCall = null;
  const orig = ui.themeClear;
  ui.themeClear = (n, rows) => { window.__ttClearCall = { n, rows: (rows || []).slice(), t: performance.now() }; orig(n, rows); };
  for (let y = 16; y < 20; y++) for (let x = 0; x < 10; x++) G.board[y][x] = 1 + ((x + y) % 7);
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  window.__tpre = grab();
  return d0;
}"""
CLEAR4_POST_JS = """async () => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d'); const S = window.__tt.S;
  const k = cv.width / cv.clientWidth, y0 = Math.round(13 * S.cell * k), y1 = Math.round(18.7 * S.cell * k);
  const grab = () => c.getImageData(0, y0, cv.width, y1 - y0).data;
  const dset = (a, b) => { let d = 0, n = 0; for (let i = 0; i < a.length; i += 16) { d += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]); n += 3; } return d / n; };
  await new Promise((r) => setTimeout(r, 60));
  const d4 = dset(window.__tpre, grab());
  await new Promise((r) => setTimeout(r, 200));
  const d4b = dset(window.__tpre, grab());
  return { d4, d4b, call: window.__ttClearCall };
}"""
CLEAR_END_JS = """async () => {
  const cv = document.getElementById('cv'); const c = cv.getContext('2d'); const S = window.__tt.S;
  const k = cv.width / cv.clientWidth, y0 = Math.round(13 * S.cell * k), y1 = Math.round(18.7 * S.cell * k);
  const grab = () => c.getImageData(0, y0, cv.width, y1 - y0).data;
  const dset = (a, b) => { let d = 0, n = 0; for (let i = 0; i < a.length; i += 16) { d += Math.abs(a[i]-b[i]) + Math.abs(a[i+1]-b[i+1]) + Math.abs(a[i+2]-b[i+2]); n += 3; } return d / n; };
  const a = grab();
  await new Promise((r) => setTimeout(r, 90));
  return dset(a, grab());
}"""
# 스크린샷용 시간 동결: performance.now()만 고정해 반응 age(ms) 시점의 캔버스를 그대로 캡처한다(게임 루프 rAF 시각은 그대로)
FREEZE_JS = """(age) => { const t = (window.__ttClearCall && window.__ttClearCall.t) || performance.now(); if (!window.__realNow) window.__realNow = performance.now.bind(performance); Object.defineProperty(performance, 'now', { value: () => t + age, configurable: true }); }"""
UNFREEZE_JS = """() => { try { delete performance.now; } catch (e) { Object.defineProperty(performance, 'now', { value: window.__realNow, configurable: true }); } }"""


class Runner:
    def __init__(self, base, shots, live=False):
        self.base = base.rstrip("/")
        self.shots = shots
        os.makedirs(shots, exist_ok=True)
        self.live = live
        self.results = []
        self.console = []
        self._uid = 0

    def uid(self):
        self._uid += 1
        return "ttthemes%06d" % self._uid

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

    def open(self, browser, name, vw, vh, size=1, touch=True):
        ctx = browser.new_context(viewport={"width": vw, "height": vh}, locale="ko-KR", has_touch=touch, is_mobile=touch, ignore_https_errors=True)
        ctx.add_init_script("try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(self.uid()))
        ctx.add_init_script("try { localStorage.setItem('tt-size', '%d'); } catch (e) {}" % size)
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        page.goto(self.base + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
        page.wait_for_timeout(250)
        return ctx, page

    def start_game(self, page, mode):
        if mode.startswith("bot_"):
            page.click("#btnBot")
            page.wait_for_selector("#pBot:not([hidden])", timeout=5000)
            page.click("#mpBotMode button[data-mode='%s']" % ("item" if "item" in mode else "classic"))
            page.click("#btnBotStart")
        else:
            page.click("#btnSoloItem" if "item" in mode else "#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
        page.wait_for_timeout(400)

    def back_to_menu(self, page):
        page.click("#btnPause")
        page.wait_for_selector("#pPause:not([hidden])", timeout=4000)
        page.click("#btnPauseQuit")
        page.wait_for_timeout(80)
        page.click("#btnPauseQuit")
        page.wait_for_function("() => window.__tt.S.state === 'menu'", timeout=6000)
        page.wait_for_timeout(200)

    # ---------- A) 회전·낙하 버튼 ----------
    def pad_case(self, browser, label, vw, vh, size, mode):
        ctx, page = self.open(browser, label, vw, vh, size=size)
        try:
            self.start_game(page, mode)
            p = page.evaluate(PAD_PROBE)
            rot, drop = p["rot"], p["drop"]
            gap = round(drop["y"] - rot["bottom"], 1)
            diff = round(rot["h"] - drop["h"], 1)
            need_gap = 10.0 if p["tight"] else 13.0
            no_scroll = p["scrollH"] <= p["vh"] + 0.5 and p["scrollW"] <= p["vw"] + 0.5 and p["appSH"] <= p["appCH"] + 1
            in_view = drop["bottom"] <= p["vh"] + 0.5 and p["padBottom"] <= p["vh"] + 0.5 and rot["bottom"] <= drop["y"] + 0.5
            sizes = rot["h"] >= 34 and drop["h"] >= 34 and diff >= 10.0 and rot["h"] >= drop["h"] * 1.15
            gap_ok = gap >= need_gap and p["gapHitId"] not in ("bRot", "bDrop")
            self.check("%s (%s, 패드 %s%s): 회전 %.1fpx > 낙하 %.1fpx(+%.1f) · 세로 간격 %.1fpx · 스크롤 0" % (
                label, mode, {0: "작게", 1: "보통", 2: "크게"}[size], ", tight" if p["tight"] else "", rot["h"], drop["h"], diff, gap),
                sizes and gap_ok and no_scroll and in_view,
                "rot=%s drop=%s gap=%s gapHit=%s tight=%s scroll=%s/%s app=%s/%s padBottom=%s vh=%s ps=%s cell=%s" % (
                    rot["h"], drop["h"], gap, p["gapHitId"], p["tight"], p["scrollH"], p["vh"], p["appSH"], p["appCH"], p["padBottom"], p["vh"], p["ps"], p["cell"]))
            self.shot(page, "pad_%s_%s.png" % (label, mode))
            return p
        finally:
            ctx.close()

    def near_miss_case(self, browser):
        """#bRot 아래쪽 가장자리를 누른 손가락이 아래로 미끄러져 #bDrop 위를 지나가도 회전만 되고 낙하하지 않는다."""
        ctx, page = self.open(browser, "니어미스", 360, 780, size=1)
        client = ctx.new_cdp_session(page)
        try:
            self.start_game(page, "solo_classic")
            p = page.evaluate(PAD_PROBE)
            rot, drop = p["rot"], p["drop"]
            rx = (rot["x"] + rot["right"]) / 2
            sy = rot["bottom"] - 4

            def touch(typ, pts):
                client.send("Input.dispatchTouchEvent", {
                    "type": typ,
                    "touchPoints": [{"x": float(x), "y": float(y), "id": int(i), "radiusX": 10, "radiusY": 10, "force": 1} for (i, x, y) in pts],
                })

            def state():
                return page.evaluate("""() => { const S = window.__tt.S, G = S.G;
                  return { st: S.state, rot: G && G.cur ? G.cur.rot : -1, x: G && G.cur ? G.cur.x : -1,
                    boardEmpty: G ? G.board.every((r) => r.every((v) => !v)) : false,
                    dropOn: document.getElementById('bDrop').classList.contains('on'),
                    rotOn: document.getElementById('bRot').classList.contains('on'),
                    sfx: window.__tt.sfxLog.slice(-8).map((e) => e.n) }; }""")

            s0 = state()
            touch("touchStart", [(1, rx, sy)])
            page.wait_for_timeout(90)
            s1 = state()
            self.check("니어미스 1) #bRot 아래쪽 가장자리 터치 → 회전만 발동(#bRot on, #bDrop off)",
                       s1["rotOn"] and (not s1["dropOn"]) and ("rot" in s1["sfx"] or s1["rot"] != s0["rot"]) and s1["boardEmpty"],
                       "s0=%s s1=%s" % (s0, s1))
            # 손가락을 아래로 미끄러뜨려 간격(gap)을 지나 #bDrop 안까지 이동
            for k in range(1, 7):
                y = sy + (drop["y"] + drop["h"] * 0.5 - sy) * k / 6.0
                touch("touchMove", [(1, rx, y)])
                page.wait_for_timeout(25)
            page.wait_for_timeout(80)
            s2 = state()
            touch("touchEnd", [])
            page.wait_for_timeout(120)
            s3 = state()
            self.check("니어미스 2) 누른 채 #bDrop 위로 미끄러져도 낙하(hardDrop) 발동 안 함 — 판이 비어 있고 블록 진행 중",
                       (not s2["dropOn"]) and s2["boardEmpty"] and s2["st"] == "play" and s3["boardEmpty"] and s3["st"] == "play",
                       "s2=%s s3=%s" % (s2, s3))
        finally:
            ctx.close()

    # ---------- B) 맵 테마 5종 ----------
    def map_case(self, browser, vw, vh):
        ctx, page = self.open(browser, "맵테마", vw, vh, size=1)
        sigs = {}
        try:
            # 설정 패널의 맵 선택 버튼
            page.click("#btnCfg")
            page.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
            labels = page.evaluate("() => Array.from(document.querySelectorAll('#cfMap button')).map((b) => b.textContent.trim())")
            self.check("맵 설정) #pCfg 에 맵 테마 5종 버튼(기본맵·밤하늘·노을·숲속·바다)", labels == MAPS, str(labels))
            page.evaluate("() => document.getElementById('cfMap').scrollIntoView({ block: 'center' })")
            page.wait_for_timeout(120)
            self.shot(page, "map_cfg_panel.png")
            page.click("#btnCfgDone")
            page.wait_for_selector("#pCfg", state="hidden", timeout=4000)

            for k in range(5):
                page.click("#btnCfg")
                page.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
                page.click("#cfMap button[data-map='%d']" % k)
                page.wait_for_timeout(120)
                pick = page.evaluate("() => ({ ds: document.documentElement.dataset.map, cfg: window.__tt.S.cfg.map, ls: localStorage.getItem('tt-cfgmap'), on: Array.from(document.querySelectorAll('#cfMap button.on')).map((b) => b.dataset.map) })")
                page.click("#btnCfgDone")
                page.wait_for_selector("#pCfg", state="hidden", timeout=4000)
                page.click("#btnSolo")
                page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                page.wait_for_timeout(650)
                st = page.evaluate("() => ({ roomMap: window.__tt.S.roomMap, ds: document.documentElement.dataset.map, cell: window.__tt.S.cell })")
                s1 = page.evaluate(SIG_JS)
                anim = page.evaluate(ANIM_JS)
                page.wait_for_timeout(60)
                sigs[k] = s1["sig"]
                self.shot(page, "map%d_%s.png" % (k, MAP_SLUG[k]))
                # 캔버스만 따로 저장(보드 아트워크 확인용)
                try:
                    page.locator("#cv").screenshot(path=os.path.join(self.shots, "map%d_%s_board.png" % (k, MAP_SLUG[k])))
                except Exception as e:
                    print("  ! board shot failed:", e)

                bg_anim = page.evaluate(BG_ANIM_JS) if k == 0 else []
                # 기본맵(0)은 정적(움직이는 스캔 웨이브·패킷 없음), 테마 1~4 는 동적 요소가 실제로 움직임
                bg_ok = (anim <= 0.002 and len(bg_anim) == 0) if k == 0 else (anim > 0.004)
                bg_desc = "정적(<=0.002)·#mapbg CSS 애니메이션 %d개(0)" % len(bg_anim) if k == 0 else "움직임 >0.004"
                self.check("맵 %d %s) 설정 선택 → tt-cfgmap=%s·cfg.map=%d·data-map=%s / 혼자하기 적용(S.roomMap=%s) · 밝기 %.1f(<90) · 밝은 블록 픽셀 %d(>=30) · 배경 %s (실측 %.3f)" % (
                    k, MAPS[k], pick["ls"], k, pick["ds"], st["roomMap"], s1["meanL"], s1["bright"], bg_desc, anim),
                    pick["ds"] == str(k) and pick["cfg"] == k and pick["ls"] == str(k) and pick["on"] == [str(k)]
                    and st["roomMap"] == k and st["ds"] == str(k) and s1["w"] > 0
                    and s1["meanL"] < 90 and s1["bright"] >= 30 and bg_ok,
                    "pick=%s st=%s size=%sx%s meanL=%.1f bright=%d anim=%.3f bg_anim=%s" % (pick, st, s1["w"], s1["h"], s1["meanL"], s1["bright"], anim, bg_anim))

                if k == 1:
                    moon = page.evaluate(MOON_JS)
                    self.check("밤하늘 초승달 모양) 밝은 크레센트(왼쪽) %.1f(>=150) · 도려낸 그림자 안쪽 %.1f, %.1f(<90) — 두 원이 어긋난 고리 모양 아님" % (
                        moon["lit"], moon["cut"], moon["cut2"]),
                        moon["lit"] >= 150 and moon["cut"] < 90 and moon["cut2"] < 90, str(moon))

                # 줄 삭제 반응(테마별 이벤트 반응 + lock() → ui.themeClear 통합)
                d0 = page.evaluate(CLEAR_PRE_JS)
                page.keyboard.press("Space")
                try:
                    page.wait_for_function("() => !!window.__ttClearCall", timeout=3000)
                except Exception:
                    pass
                aft = page.evaluate(CLEAR_POST_JS)
                call = aft.get("call") or {}
                d1 = aft.get("d1", 0)
                react_ok = call.get("n") == 1 and call.get("rows") == [19] and d1 > max(0.4, d0 * 1.6 + 0.2)
                self.check("맵 %d %s) 줄 삭제 반응) 1줄 삭제 시 ui.themeClear(n=%s, rows=%s) 호출 · 지운 줄 주변 밴드 픽셀 변화 %.3f > 기준선 %.3f" % (
                    k, MAPS[k], call.get("n"), call.get("rows"), d1, d0), react_ok,
                    "call=%s d0=%.3f d1=%.3f" % (call, d0, d1))
                # 1줄 반응을 140ms 시점으로 동결해 증거 스크린샷 저장
                if call.get("t"):
                    page.evaluate(FREEZE_JS, 140)
                    page.wait_for_timeout(60)
                    self.shot(page, "map%d_%s_impact1.png" % (k, MAP_SLUG[k]))
                    page.evaluate(UNFREEZE_JS)

                # (v2.7) 멀티라인(4줄) 삭제 임팩트 — 1줄보다 훨씬 화려하고, 0.95초 안에 깔끔히 사라진다
                page.wait_for_timeout(1050)
                d0m = page.evaluate(CLEAR4_PRE_JS)
                page.keyboard.press("Space")
                try:
                    page.wait_for_function("() => !!window.__ttClearCall && window.__ttClearCall.n === 4", timeout=3000)
                except Exception:
                    pass
                aft4 = page.evaluate(CLEAR4_POST_JS)
                call4 = aft4.get("call") or {}
                d4 = aft4.get("d4", 0)
                d4b = aft4.get("d4b", 0)
                if call4.get("t"):
                    page.evaluate(FREEZE_JS, 140)
                    page.wait_for_timeout(60)
                    self.shot(page, "map%d_%s_impact4.png" % (k, MAP_SLUG[k]))
                    page.evaluate(UNFREEZE_JS)
                page.wait_for_timeout(950)      # 삭제 호출 후 약 1초 — 0.95초 페이드아웃 반드시 끝난 뒤
                dend = page.evaluate(CLEAR_END_JS)
                imp_ok = (call4.get("n") == 4 and call4.get("rows") == [16, 17, 18, 19]
                          and d4 > max(12.0, d1 * 1.4) and d4b > 2.0 and dend < max(1.5, d0m * 2.2 + 1.0))
                self.check("맵 %d %s) 4줄 임팩트) ui.themeClear(n=%s, rows=%s) · 60ms 변화 %.2f (1줄 %.2f 의 ×%.2f, >=12·×1.4) · 260ms 잔향 %.2f (>2) · 1초 뒤 %.2f 로 정리(기준선 %.2f)" % (
                    k, MAPS[k], call4.get("n"), call4.get("rows"), d4, d1, (d4 / d1 if d1 else 0), d4b, dend, d0m), imp_ok,
                    "call=%s d0m=%.3f d4=%.3f d4b=%.3f dend=%.3f" % (call4, d0m, d4, d4b, dend))

                # 설정을 열어 둔 채로 뒤로(설정 닫기) → 메뉴 → 다음 맵
                self.back_to_menu(page)
                page.wait_for_timeout(150)

            # 서로 다른 맵 간 픽셀 차이
            diffs = {}
            worst = (1e9, None)
            for i in range(5):
                for j in range(i + 1, 5):
                    a, b = sigs[i], sigs[j]
                    d = sum(abs(a[t] - b[t]) for t in range(len(a))) / len(a)
                    diffs["%d-%d" % (i, j)] = round(d, 1)
                    if d < worst[0]:
                        worst = (d, "%d-%d" % (i, j))
            self.check("맵 5종 픽셀 차별성) 모든 쌍(%d쌍) 보드 캔버스 평균 채널 차이 >= 8 (최소 %.1f, %s)" % (len(diffs), worst[0], worst[1]),
                       worst[0] >= 8.0, json.dumps(diffs, ensure_ascii=False))

            # 새로고침 후에도 마지막에 고른 맵(4 바다) 유지 · 혼자하기 적용
            page.reload(wait_until="domcontentloaded")
            page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
            page.wait_for_timeout(300)
            kept = page.evaluate("() => ({ cfg: window.__tt.S.cfg.map, ds: document.documentElement.dataset.map, ls: localStorage.getItem('tt-cfgmap') })")
            page.click("#btnSolo")
            page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
            page.wait_for_timeout(250)
            solo_map = page.evaluate("() => ({ roomMap: window.__tt.S.roomMap, ds: document.documentElement.dataset.map })")
            self.check("맵 설정 유지) 새로고침 후에도 cfg.map=%s·data-map=%s·혼자하기 S.roomMap=%s" % (kept["cfg"], kept["ds"], solo_map["roomMap"]),
                       kept["cfg"] == 4 and kept["ls"] == "4" and kept["ds"] == "4" and solo_map["roomMap"] == 4 and solo_map["ds"] == "4",
                       "kept=%s solo=%s" % (kept, solo_map))
            self.back_to_menu(page)

            # AI 대전에도 설정 맵 적용: 설정에서 3(숲속) 고르고 AI 대전 시작
            page.click("#btnCfg")
            page.wait_for_selector("#pCfg:not([hidden])", timeout=4000)
            page.click("#cfMap button[data-map='3']")
            page.click("#btnCfgDone")
            page.wait_for_selector("#pCfg", state="hidden", timeout=4000)
            page.click("#btnBot")
            page.wait_for_selector("#pBot:not([hidden])", timeout=4000)
            page.click("#btnBotStart")
            page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
            page.wait_for_timeout(600)
            bot = page.evaluate("() => ({ botOn: window.__tt.S.botOn, roomMap: window.__tt.S.roomMap, ds: document.documentElement.dataset.map })")
            bs = page.evaluate(SIG_JS)
            # AI 대전은 혼자하기와 보드 칸 크기(캔버스 크기)가 다를 수 있어 픽셀 1:1 비교 대신 평균 RGB 로 비교한다 —
            # 봇 보드의 평균 색이 5종 테마 중 숲속(3) 과 가장 가까워야 한다.
            def mean_rgb(sig):
                n = max(1, len(sig) // 3)
                return [sum(sig[c::3]) / n for c in range(3)]
            bm = mean_rgb(bs["sig"])
            dm = {i: sum(abs(bm[c] - mean_rgb(sigs[i])[c]) for c in range(3)) / 3.0 for i in range(5)}
            nearest = min(dm, key=dm.get)
            d3 = dm[3]
            self.shot(page, "map3_forest_bot.png")
            self.check("AI 대전 적용) 설정 맵 3(숲속) → AI 대전 S.roomMap=%s·data-map=%s · 보드 평균색이 5종 중 숲속과 가장 가까움(차이 %.1f, 가장 가까운 맵 %d)" % (
                bot["roomMap"], bot["ds"], d3, nearest),
                bot["botOn"] and bot["roomMap"] == 3 and bot["ds"] == "3" and nearest == 3,
                "bot=%s mean=%s nearest=%d dist=%s" % (bot, [round(x, 1) for x in bm], nearest, {k: round(v, 1) for k, v in dm.items()}))
        finally:
            ctx.close()

    def run(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
            try:
                # A) 회전·낙하 버튼
                tight_seen = False
                for (label, vw, vh, size, mode) in [
                    ("360x780", 360, 780, 1, "solo_classic"),
                    ("360x780", 360, 780, 2, "bot_item"),
                    ("390x844", 390, 844, 1, "solo_classic"),
                    ("390x844", 390, 844, 2, "bot_item"),
                    ("320x568", 320, 568, 2, "bot_item"),
                    ("360x620", 360, 620, 1, "bot_item"),
                ]:
                    pr = self.pad_case(browser, label, vw, vh, size, mode)
                    if pr["tight"]:
                        tight_seen = True
                self.check("A) tight 모드(작은 화면)에서도 회전·낙하 간격 유지 사례 확인", tight_seen, "tight_seen=%s" % tight_seen)
                self.near_miss_case(browser)
                # B) 맵 테마 5종
                self.map_case(browser, 390, 844)
            finally:
                browser.close()
        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== 테마·버튼 E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"])
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        if errs:
            print("\n콘솔 오류:")
            for name, typ, txt in errs[:20]:
                print("  ", name, typ, txt[:200])
        out = os.path.join(self.shots, "e2e_themes_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) and not errs else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "docs", "e2e_themes_local"))
    ap.add_argument("--live", action="store_true")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live).run())
