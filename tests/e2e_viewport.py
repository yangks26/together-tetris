#!/usr/bin/env python3
"""같이 테트리스 — 모바일 뷰포트 자동 맞춤 E2E (Playwright)

  로컬:   python3 tests/mock_server.py 8765 &
          python3 tests/e2e_viewport.py --base http://127.0.0.1:8765 --shots docs/e2e_viewport_local
  라이브: python3 tests/e2e_viewport.py --base https://together-tetris.vercel.app --shots docs/e2e_viewport_live --live

검증
  A) 작은/주소창 포함 모바일 뷰포트(320×568, 360×620, 360×780, 390×844, 412×915) + 태블릿(768×1024)
     × AI 대전(상대 레일) × 아이템전(트레이) × 패드 크기 '크게':
     - document.documentElement.scrollHeight <= window.innerHeight (스크롤 없음), 가로 스크롤 없음
     - #app.scrollHeight <= #app.clientHeight
     - #pad 와 모든 보이는 .pbtn 의 bottom <= window.innerHeight (잘림 없음), 버튼 최소 크기(높이 34·너비 48)
     - 상단 바·레일·보드(stage)·트레이·패드가 서로 겹치지 않고, 보드·사이드바가 stage 안에 들어옴
     - 보드 칸 크기(S.cell)와 캔버스 높이(20칸) 일치
  B) safe-area(노치·홈 인디케이터) 환경: CDP Emulation.setSafeAreaInsetsOverride 로 top 47 / bottom 34 주입
     → 스크롤 없음, 조작키가 safe-area 위에 있음
  C) 플레이 중 주소창이 열리고 닫히는 상황(뷰포트 높이 변화 390×844 → 390×700 → 390×844):
     visualViewport/window resize 즉시 재계산되어 보드 칸이 다시 커지고 조작키가 잘리지 않음
  D) 상대 미니보드 '크게'(railBig) + 아이템전 + 좁은 화면(360×620): 레일 자동 축소로 한 화면 유지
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

PHONE_VIEWPORTS = [(320, 568), (360, 620), (360, 780), (390, 844), (412, 915)]
TABLEt_VIEWPORTS = [(768, 1024)]
PAD_IDS = ["bLeft", "bRight", "bDown", "bRot", "bDrop"]

VIEW_PROBE = """
() => {
  const rr = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), right:+b.right.toFixed(1), bottom:+b.bottom.toFixed(1) }; };
  const byId = (id) => document.getElementById(id);
  const flow = (e) => { if (!e || e.hidden) return false; const cs = getComputedStyle(e); return cs.display !== 'none' && cs.position !== 'fixed' && cs.position !== 'absolute' && cs.position !== 'sticky'; };
  const app = byId('app'), pad = byId('pad'), rail = byId('rail'), tray = byId('tray'), stage = byId('stage'), cv = byId('cv');
  const btns = Array.from(document.querySelectorAll('.pbtn')).filter((b) => b.offsetWidth > 0 && getComputedStyle(b).display !== 'none')
    .map((b) => ({ id: b.id, ...rr(b) }));
  const sides = Array.from(stage.querySelectorAll(':scope > .side')).filter((s) => s.offsetWidth > 0).map(rr);
  const rival = rail.querySelector('.rival canvas');
  const cs = getComputedStyle(document.documentElement);
  return {
    vw: innerWidth, vh: innerHeight, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight,
    appSH: app.scrollHeight, appCH: app.clientHeight,
    app: rr(app), top: rr(document.querySelector('.top')),
    railShown: flow(rail), rail: rr(rail), rival: rr(rival),
    stage: rr(stage), cv: rr(cv), sides, holdBox: rr(byId('holdBox')), cvNext: rr(byId('cvNext')),
    trayShown: flow(tray), tray: rr(tray), traySlot: rr(byId('slot0')),
    pbarShown: flow(byId('pbar')), pbar: rr(byId('pbar')),
    pad: rr(pad), padPos: getComputedStyle(pad).display === 'contents' ? 'contents' : 'flex', btns,
    cell: window.__tt.S.cell, ps: cs.getPropertyValue('--ps').trim(), padFit: window.__tt.S.padFit || 1,
    tight: app.classList.contains('tight'), railCompact: !!window.__tt.S.railCompact, railBig: !!window.__tt.S.railBig,
    state: window.__tt.S.state, railHidden: rail.hidden, trayHidden: tray.hidden, ovHidden: byId('ov').hidden,
    bodyPB: getComputedStyle(document.body).paddingBottom, bodyPT: getComputedStyle(document.body).paddingTop,
    safeBottom: (() => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:0;top:0;height:0;padding-bottom:env(safe-area-inset-bottom,0px);visibility:hidden'; document.body.appendChild(d); const v = parseFloat(getComputedStyle(d).paddingBottom) || 0; d.remove(); return v; })(),
  };
}
"""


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
        return "vvvvvvvvvvvvvv%02d" % self._uid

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

    def open(self, browser, name, vw, vh, size=1, insets=None, init_extra=""):
        ctx = browser.new_context(viewport={"width": vw, "height": vh}, locale="ko-KR",
                                  has_touch=True, is_mobile=True, ignore_https_errors=True)
        ctx.add_init_script("try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(self.uid()))
        ctx.add_init_script("try { localStorage.setItem('tt-size', '%d'); } catch (e) {}" % size)
        if init_extra:
            ctx.add_init_script(init_extra)
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        if insets:
            cdp = ctx.new_cdp_session(page)
            try:
                cdp.send("Emulation.setSafeAreaInsetsOverride", {"insets": {"top": insets[0], "bottom": insets[1], "left": 0, "right": 0}})
            except Exception as e:
                print("  ! safe-area override failed:", e)
        page.goto(self.base + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=15000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
        return ctx, page

    def start_game(self, page, mode):
        """mode: bot_classic | bot_item | solo_item | solo_classic"""
        if mode.startswith("bot_"):
            page.click("#btnBot")
            page.wait_for_selector("#pBot:not([hidden])", timeout=5000)
            page.click("#mpBotMode button[data-mode='%s']" % ("item" if "item" in mode else "classic"))
            page.click("#btnBotStart")
        else:
            page.click("#btnSoloItem" if "item" in mode else "#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
        page.wait_for_timeout(450)

    # ---------- geometry checks ----------
    @staticmethod
    def hit(a, b):
        return not (a["right"] <= b["x"] + 0.5 or b["right"] <= a["x"] + 0.5 or a["bottom"] <= b["y"] + 0.5 or b["bottom"] <= a["y"] + 0.5)

    def fit_check(self, label, p, max_bottom=None):
        """스크롤 없음 · 조작키 잘림 없음 · 겹침 없음 · 보드/사이드바가 stage 안 · 버튼 최소 크기."""
        vh = p["vh"]
        limit = vh if max_bottom is None else max_bottom
        rows = [("top", p["top"]), ("stage", p["stage"]), ("pad", p["pad"])]
        if p["railShown"]:
            rows.append(("rail", p["rail"]))
        if p["trayShown"]:
            rows.append(("tray", p["tray"]))
        if p["pbarShown"]:
            rows.append(("pbar", p["pbar"]))
        # 1) 스크롤 없음
        no_scroll = (p["scrollH"] <= vh + 0.5) and (p["scrollW"] <= p["vw"] + 0.5) and (p["appSH"] <= p["appCH"] + 1)
        # 2) 조작키 잘림 없음
        btns = p["btns"]
        bt_in = bool(btns) and all(b["bottom"] <= limit + 0.5 and b["right"] <= p["vw"] + 0.5 and b["x"] >= -0.5 for b in btns)
        pad_in = p["pad"]["bottom"] <= limit + 0.5 and p["pad"]["x"] >= -0.5 and p["pad"]["right"] <= p["vw"] + 0.5
        sizes_ok = all(b["h"] >= 34 and b["w"] >= 48 for b in btns) and sorted(b["id"] for b in btns) == sorted(PAD_IDS)
        # 3) 행끼리 겹침 없음
        overlaps = []
        for i in range(len(rows)):
            for j in range(i + 1, len(rows)):
                if self.hit(rows[i][1], rows[j][1]):
                    overlaps.append((rows[i][0], rows[j][0]))
        # 4) stage 안: 보드·사이드바가 stage 를 넘지 않고 서로 겹치지 않음
        st, cv = p["stage"], p["cv"]
        inside_stage = (cv["bottom"] <= st["bottom"] + 0.5 and cv["y"] >= st["y"] - 0.5
                        and all(s["bottom"] <= st["bottom"] + 0.5 and s["y"] >= st["y"] - 0.5 for s in p["sides"])
                        and p["holdBox"]["bottom"] <= st["bottom"] + 0.5 and p["cvNext"]["bottom"] <= st["bottom"] + 0.5)
        side_hit = (len(p["sides"]) >= 2 and (self.hit(p["sides"][0], cv) or self.hit(p["sides"][-1], cv)))
        # 5) 보드 칸과 캔버스 높이 일치
        board_ok = abs(cv["h"] - p["cell"] * 20) <= 1.0 and abs(cv["w"] - p["cell"] * 10) <= 1.0
        ok = no_scroll and bt_in and pad_in and sizes_ok and not overlaps and inside_stage and not side_hit and board_ok
        detail = {
            "vw": p["vw"], "vh": vh, "scrollH": p["scrollH"], "app": [p["appSH"], p["appCH"]],
            "padBottom": p["pad"]["bottom"], "maxBtnBottom": max((b["bottom"] for b in btns), default=None),
            "cell": p["cell"], "ps": p["ps"], "padFit": p["padFit"], "tight": p["tight"], "railCompact": p["railCompact"],
            "railH": p["rail"]["h"] if p["railShown"] else 0, "trayH": p["tray"]["h"] if p["trayShown"] else 0,
            "stageH": st["h"], "sideH": [s["h"] for s in p["sides"]],
            "noScroll": no_scroll, "btnsIn": bt_in, "padIn": pad_in, "sizesOk": sizes_ok,
            "overlaps": overlaps, "insideStage": inside_stage, "sideHit": side_hit, "boardOk": board_ok,
        }
        return ok, detail

    def combo(self, browser, label, vw, vh, mode, size, shot=None, insets=None):
        ctx, page = self.open(browser, label, vw, vh, size=size, insets=insets)
        try:
            self.start_game(page, mode)
            page.wait_for_timeout(250)
            p = page.evaluate(VIEW_PROBE)
            limit = vh - (p["safeBottom"] if insets else 0)
            ok, det = self.fit_check(label, p, max_bottom=limit if insets else None)
            self.check("%s (%s, 패드 %s%s): 스크롤 0·조작키 잘림 없음·겹침 없음·보드 %dpx(칸 %d)" % (
                label, mode, {0: "작게", 1: "보통", 2: "크게"}[size], ", safe-area" if insets else "", p["cell"] * 20, p["cell"]),
                ok and p["cell"] >= 8, det)
            # 상태 조건도 확인: AI 대전은 레일이, 아이템전은 트레이가 실제로 떠 있어야 조합 검증이 의미 있다
            if mode.startswith("bot_"):
                if not p["railShown"] or p["rival"] is None:
                    self.check("%s %s: 상대 레일 표시됨" % (label, mode), False, "railShown=%s rival=%s" % (p["railShown"], p["rival"]))
            if "item" in mode:
                if not p["trayShown"]:
                    self.check("%s %s: 아이템 트레이 표시됨" % (label, mode), False, "trayShown=%s" % p["trayShown"])
            if shot:
                self.shot(page, shot)
            return p
        finally:
            ctx.close()

    def safe_area_case(self, browser):
        # 노치(상단 47) + 홈 인디케이터(하단 34) — 아이폰류 세로 화면에서 주소창(360×620 가정)과 함께
        for (vw, vh, ins, tag) in [(390, 844, (47, 34), "safe_390x844"), (360, 620, (24, 16), "safe_360x620")]:
            p = self.combo(browser, tag, vw, vh, "bot_item", 2, shot=tag + "_bot_item_big.png", insets=ins)
            self.check("%s: safe-area 안쪽(body padding-top %s / bottom %s)·조작키가 홈 인디케이터 위" % (tag, p["bodyPT"], p["bodyPB"]),
                       p["safeBottom"] > 0 and p["pad"]["bottom"] <= vh - p["safeBottom"] + 0.5,
                       "padBottom=%s safeBottom=%s vh=%s" % (p["pad"]["bottom"], p["safeBottom"], vh))

    def resize_case(self, browser):
        """주소창이 열리고 닫힐 때(높이 844 → 700 → 844) 플레이 중 레이아웃이 즉시 다시 맞춰진다."""
        ctx, page = self.open(browser, "resize", 390, 844, size=2)
        try:
            self.start_game(page, "bot_item")
            p0 = page.evaluate(VIEW_PROBE)
            page.set_viewport_size({"width": 390, "height": 700})
            page.wait_for_timeout(400)
            p1 = page.evaluate(VIEW_PROBE)
            ok1, det1 = self.fit_check("390×700", p1)
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_timeout(400)
            p2 = page.evaluate(VIEW_PROBE)
            ok2, det2 = self.fit_check("390×844", p2)
            self.check("주소창 여닫힘(390×844 → 700 → 844): 높이가 줄면 보드도 줄고(칸 %d→%d) 늘면 복귀(칸 %d), 두 경우 모두 스크롤 0·잘림 없음" % (p0["cell"], p1["cell"], p2["cell"]),
                       ok1 and ok2 and p1["cell"] < p0["cell"] and p2["cell"] >= p0["cell"], "700=%s | 844=%s" % (det1, det2))
            # visualViewport 이벤트를 직접 발생시켜도 재계산되는지 (주소창 애니메이션 대응)
            cell_before = p2["cell"]
            page.evaluate("() => { window.dispatchEvent(new Event('resize')); if (window.visualViewport) window.visualViewport.dispatchEvent(new Event('resize')); }")
            page.wait_for_timeout(250)
            p3 = page.evaluate(VIEW_PROBE)
            self.check("visualViewport resize 이벤트 → 레이아웃 재계산(칸 %d 유지, 스크롤 0)" % cell_before,
                       p3["cell"] == cell_before and p3["scrollH"] <= p3["vh"] + 0.5 and p3["pad"]["bottom"] <= p3["vh"] + 0.5,
                       "cell=%s scrollH=%s vh=%s" % (p3["cell"], p3["scrollH"], p3["vh"]))
        finally:
            ctx.close()

    def rail_big_case(self, browser):
        """상대 미니보드 '크게' + 아이템전: 넓은 폰에서는 크게 토글이 되고, 좁은 화면에서는 자동 축소로 한 화면 유지."""
        ctx, page = self.open(browser, "railbig", 390, 844, size=1)
        try:
            self.start_game(page, "bot_item")
            zoom_visible = page.is_visible("#rzoom")
            if zoom_visible:
                page.click("#rzoom")
                page.wait_for_timeout(450)
            p = page.evaluate(VIEW_PROBE)
            ok, det = self.fit_check("390×844 railBig", p)
            self.check("390×844 AI 대전 아이템전 + 미니보드 크게: 한 화면 유지(크게 버튼 표시=%s, railBig=%s, 칸 %d)" % (zoom_visible, p["railBig"], p["cell"]),
                       ok and zoom_visible and p["railBig"] and p["cell"] >= 8, det)
            self.shot(page, "390x844_bot_item_railbig.png")
        finally:
            ctx.close()
        # 좁은 화면(360×620)에서 미니보드 크게가 켜져 있으면 레일을 자동 축소해 한 화면을 지킨다
        ctx, page = self.open(browser, "railbig620", 360, 620, size=2, init_extra="try { localStorage.setItem('tt-zoom', '1'); } catch (e) {}")
        try:
            self.start_game(page, "bot_item")
            p = page.evaluate(VIEW_PROBE)
            ok, det = self.fit_check("360×620 railBig", p)
            self.check("360×620 AI 대전 아이템전 + 패드 크게 + 미니보드 크게: 한 화면 유지(레일 자동 축소=%s, 칸 %d)" % (p["railCompact"], p["cell"]),
                       ok and p["railBig"] and p["cell"] >= 8, det)
            self.shot(page, "360x620_bot_item_big_railbig.png")
        finally:
            ctx.close()

    def run(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--ignore-certificate-errors"])
            try:
                for (vw, vh) in PHONE_VIEWPORTS + TABLEt_VIEWPORTS:
                    tag = "%dx%d" % (vw, vh)
                    self.combo(browser, tag, vw, vh, "bot_classic", 1)
                    self.combo(browser, tag, vw, vh, "bot_item", 1)
                    self.combo(browser, tag, vw, vh, "bot_item", 2,
                               shot=("%s_bot_item_big.png" % tag) if (vw, vh) in ((320, 568), (360, 620), (390, 844)) else None)
                    self.combo(browser, tag, vw, vh, "solo_item", 2)
                self.safe_area_case(browser)
                self.resize_case(browser)
                self.rail_big_case(browser)
            finally:
                browser.close()
        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== 뷰포트 자동 맞춤 E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"])
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        if errs:
            print("\n콘솔 오류(참고):")
            for name, typ, txt in errs[:20]:
                print("  ", name, typ, txt[:200])
        out = os.path.join(self.shots, "e2e_viewport_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "docs", "e2e_viewport_local"))
    ap.add_argument("--live", action="store_true")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live).run())
