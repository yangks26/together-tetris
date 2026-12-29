#!/usr/bin/env python3
"""같이 테트리스 — 상대 미니 보드(레일) 실시간 렌더링 검증 E2E (Playwright)

  로컬:   python3 tests/mock_server.py 8765 &
          python3 tests/relay_broker.py 8888 &
          python3 tests/e2e_rail.py --base http://127.0.0.1:8765 --relay ws://127.0.0.1:8888/mqtt --shots docs/e2e_rail_local
  라이브: python3 tests/e2e_rail.py --base https://together-tetris.vercel.app --shots docs/e2e_rail_live --live

검증
  A) AI 봇 대전(모바일 360×780 / 390×844, PC 1280×900):
     - 봇이 블록을 내려놓고 쌓은 뒤 `#rail .rival canvas` 픽셀(getImageData)에 블록이 실제로 그려졌는지
     - 레일이 한 번만이 아니라 계속 갱신되는지(픽셀 서명이 시간에 따라 변함)
     - 레일·메인 보드·패드가 겹치지 않고 화면 밖으로 잘리지 않는지, 메인 보드 칸 크기가 줄지 않았는지
     - '크게' 토글 시에도 레이아웃이 깨지지 않는지
  B) 멀티플레이 2인(중계 경로, 모바일 360×780 + 390×844): 양쪽 레일에 서로의 블록이 그려지는지
"""
import argparse
import json
import os
import sys
import time
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright

UID_BOT_M360 = "rrrrrrrrrrrrrr01"
UID_BOT_M390 = "rrrrrrrrrrrrrr02"
UID_BOT_PC = "rrrrrrrrrrrrrr03"
UID_MP_A = "rrrrrrrrrrrrrr04"
UID_MP_B = "rrrrrrrrrrrrrr05"

RAIL_PROBE = """
() => {
  const rail = document.getElementById('rail');
  const rival = rail.querySelector('.rival');
  const cv = rival ? rival.querySelector('canvas') : null;
  const rr = (e) => { const b = e.getBoundingClientRect(); return { x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), right:+b.right.toFixed(1), bottom:+b.bottom.toFixed(1) }; };
  let px = null;
  if (cv) {
    const c = cv.getContext('2d');
    const d = c.getImageData(0, 0, cv.width, cv.height).data;
    let block = 0, bg = 0, total = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      total++;
      const r = d[i], g = d[i+1], b = d[i+2];
      const mx = Math.max(r,g,b), mn = Math.min(r,g,b);
      if (Math.abs(r-10) < 8 && Math.abs(g-16) < 8 && Math.abs(b-28) < 10) bg++;
      if (mx > 100 && (mx - mn) > 40) block++;
      sum = (sum * 31 + r + g * 3 + b * 7) % 1000003;
    }
    px = { total, block, bg, sig: sum, cw: cv.width, ch: cv.height, sw: cv.style.width, sh: cv.style.height };
  }
  const st = document.getElementById('stage'), pad = document.getElementById('pad'), top = document.querySelector('.top');
  const others = window.__tt.S.others.map(o => ({ s:o.s, l:o.l, st:o.st, cells: (o.b || '').replace(/0/g, '').length, name: o.name }));
  return {
    vw: innerWidth, vh: innerHeight, state: window.__tt.S.state,
    railHidden: rail.hidden, rail: rr(rail), rival: rival ? rr(rival) : null, cv: cv ? rr(cv) : null, px,
    stage: rr(st), pad: rr(pad), top: rr(top), mainCv: rr(document.getElementById('cv')), cell: window.__tt.S.cell,
    railBig: window.__tt.S.railBig, zoomShown: !document.getElementById('rzoom').hidden,
    scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight, others
  };
}
"""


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

    def shot(self, page, name, clip=None):
        path = os.path.join(self.shots, name)
        try:
            page.screenshot(path=path, full_page=False, clip=clip) if clip else page.screenshot(path=path, full_page=False)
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

    def open(self, browser, name, uid, vw, vh, touch=True):
        ctx = browser.new_context(viewport={"width": vw, "height": vh}, locale="ko-KR",
                                  has_touch=touch, is_mobile=touch, ignore_https_errors=True)
        ctx.add_init_script("try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(uid))
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        page.goto(self.page_url(), wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=15000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
        page.fill("#nick", name)
        page.dispatch_event("#nick", "change")
        page.wait_for_timeout(200)
        return ctx, page

    # ---------- layout sanity for the rail screen ----------
    def layout_ok(self, p):
        """레일·메인보드·패드가 서로 겹치지 않고 화면 안에 있으며 가로 스크롤이 없다(PC는 레일이 오른쪽 기둥)."""
        rail, stage, pad, cv, main = p["rail"], p["stage"], p["pad"], p["cv"], p["mainCv"]
        wide_side = rail["x"] >= stage["right"] - 0.5
        def rects_hit(a, b):
            return not (a["right"] <= b["x"] or b["right"] <= a["x"] or a["bottom"] <= b["y"] or b["bottom"] <= a["y"])
        cv_in = cv["x"] >= 0 and cv["y"] >= 0 and cv["right"] <= p["vw"] + 0.5 and cv["bottom"] <= p["vh"] + 0.5
        rail_in = rail["x"] >= 0 and rail["y"] >= 0 and rail["right"] <= p["vw"] + 0.5 and rail["bottom"] <= p["vh"] + 0.5
        main_in = main["x"] >= 0 and main["y"] >= 0 and main["right"] <= p["vw"] + 0.5 and main["bottom"] <= p["vh"] + 0.5
        inside = cv_in and rail_in and main_in
        rail_above = wide_side or (rail["bottom"] <= stage["y"] + 0.5 and cv["bottom"] <= stage["y"] + 0.5)
        pad_shown = pad["w"] > 1 and pad["h"] > 1
        pad_below = (not pad_shown) or (stage["bottom"] <= pad["y"] + 0.5 and main["bottom"] <= pad["y"] + 0.5 and pad["bottom"] <= p["vh"] + 0.5)
        no_scroll = p["scrollW"] <= p["vw"] + 0.5
        overlap = rects_hit(rail, stage) or (pad_shown and (rects_hit(rail, pad) or rects_hit(main, pad) or rects_hit(stage, pad)))
        return inside and rail_above and pad_below and no_scroll and not overlap, {
            "inside": inside, "railSide": wide_side, "railAboveStage": rail_above, "padBelowStage": pad_below, "padShown": pad_shown,
            "noHScroll": no_scroll, "overlap": overlap,
            "rail": rail, "stage": stage, "pad": pad, "cv": cv, "mainCv": main, "scrollW": p["scrollW"], "cell": p["cell"]}

    # ---------- A) AI 봇 대전 ----------
    def bot_case(self, browser, label, vw, vh, uid, touch, diff, min_cell):
        ctx, page = self.open(browser, "봇" + label, uid, vw, vh, touch=touch)
        page.click("#btnBot")
        page.wait_for_selector("#pBot:not([hidden])", timeout=4000)
        page.click("#mpBotMode button[data-mode='classic']")
        page.click("#mpBotDiff button[data-v='%s']" % diff)
        page.click("#btnBotStart")
        page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
        page.wait_for_timeout(300)

        # 봇이 실제로 블록을 쌓고, 그 픽셀이 레일 캔버스에 그려질 때까지
        def bot_has_blocks():
            p = page.evaluate(RAIL_PROBE)
            o = p["others"][0] if p["others"] else None
            if not o or o["cells"] < 8: return None
            if not p["px"] or p["px"]["bg"] < p["px"]["total"] * 0.5: return None
            if p["px"]["block"] < 120: return None
            return p
        p1, dt1 = self.wait_until(bot_has_blocks, timeout=14, interval=0.2)
        p_any = page.evaluate(RAIL_PROBE)
        p_show = p1 or p_any
        ok1 = bool(p1)
        self.check("A1 %s: 봇 블록이 레일 캔버스에 실제로 그려짐(블록 픽셀 %s개 / 전체 %s, %s)" % (label, p_show["px"]["block"] if p_show["px"] else "?", p_show["px"]["total"] if p_show["px"] else "?", "%.1fs" % dt1),
                   ok1 and p1["px"]["block"] > 0 and p1["others"][0]["cells"] >= 8,
                   "others=%s px=%s cv=%s" % (p_show["others"], p_show["px"], p_show["cv"]))
        self.shot(page, "rail_bot_%s_1.png" % label)

        # 한 번 그린 뒤 멈추지 않고 계속 갱신되는지: 픽셀 서명이 바뀐다
        if p1:
            sig0 = p1["px"]["sig"]; blk0 = p1["px"]["block"]
            def rail_changed():
                p = page.evaluate(RAIL_PROBE)
                return p if (p["px"] and (p["px"]["sig"] != sig0 or p["px"]["block"] != blk0)) else None
            ch, dtc = self.wait_until(rail_changed, timeout=3.0, interval=0.1)
            self.check("A2 %s: 레일이 실시간으로 계속 갱신됨(픽셀 서명 변화, %.1fs)" % (label, dtc), bool(ch),
                       "block %s→%s sig %s→%s" % (blk0, ch["px"]["block"] if ch else "?", sig0, ch["px"]["sig"] if ch else "?"))
            p2 = ch or page.evaluate(RAIL_PROBE)
        else:
            p2 = p_any

        # 레이아웃: 겹침 없음·잘림 없음·메인 보드 칸 크기
        ok_l, det = self.layout_ok(p2)
        self.check("A3 %s: 레일·메인보드·패드 겹침/잘림 없음, 메인보드 칸 %s≥%s" % (label, p2["cell"], min_cell),
                   ok_l and p2["cell"] >= min_cell, det)
        # 모바일에서는 기본 크기에서도 레일이 보이고 '크게' 버튼이 보인다
        if touch:
            self.check("A4 %s: 기본 레일 캔버스 %s×%s(칸 %s), '크게' 버튼 표시" % (label, p2["px"]["sw"], p2["px"]["sh"], int(round(p2["px"]["cw"] / 10))),
                       p2["zoomShown"] and p2["px"]["cw"] == p2["px"]["ch"] / 2,
                       "zoom=%s cw=%s ch=%s railBig=%s" % (p2["zoomShown"], p2["px"]["cw"], p2["px"]["ch"], p2["railBig"]))
            # '크게' 토글 후에도 레이아웃 유지 + 픽셀 유지
            page.click("#rzoom")
            page.wait_for_timeout(500)
            pb = page.evaluate(RAIL_PROBE)
            ok_lb, detb = self.layout_ok(pb)
            self.check("A5 %s: '크게' 토글 → 캔버스 %s×%s, 레이아웃 유지·블록 픽셀 유지" % (label, pb["px"]["sw"], pb["px"]["sh"]),
                       ok_lb and pb["railBig"] and pb["px"]["cw"] > p2["px"]["cw"] and pb["px"]["block"] > 0,
                       "px=%s layout=%s" % (pb["px"], detb))
            self.shot(page, "rail_bot_%s_big.png" % label)
        ctx.close()

    # ---------- B) 멀티플레이 2인 ----------
    def multi_case(self, browser):
        ctxA, A = self.open(browser, "멀티A", UID_MP_A, 360, 780, touch=True)
        ctxB, B = self.open(browser, "멀티B", UID_MP_B, 390, 844, touch=True)
        try:
            A.click("#btnCreate")
            A.wait_for_selector("#pCreate:not([hidden])", timeout=5000)
            A.fill("#rTitle", "레일방")
            A.click("#btnMake")
            A.wait_for_selector("#pRoom:not([hidden])", timeout=20000)
            code = A.inner_text("#roomCode").strip()
            self.check("B0. 방 생성", bool(code), "code=" + code)
            seenB, _ = self.wait_until(lambda: any("레일방" in t for t in B.eval_on_selector_all("#rooms .room .c-title", "els => els.map(e => e.textContent)")), timeout=6)
            B.click("#rooms .room")
            B.wait_for_selector("#pRoom:not([hidden])", timeout=30000)
            ok2, dt2 = self.wait_until(lambda: A.inner_text("#roomSub").strip().startswith("2/"), timeout=15)
            self.check("B1. 2인 입장", bool(ok2 and seenB), "A roomSub=%s (%.1fs)" % (A.inner_text("#roomSub"), dt2))
            B.click("#btnReady")
            ok_r, _ = self.wait_until(lambda: A.is_visible("#btnStart"), timeout=10)
            A.click("#btnStart")
            for pg in (A, B):
                pg.wait_for_function("() => window.__tt.S.state === 'play' && document.getElementById('ov').hidden === true", timeout=12000)
            self.check("B2. 게임 시작 → 두 사람 모두 play", True)

            # 두 사람 모두 아래쪽에 블록을 쌓는다 (Space = 바로 내리기)
            for _ in range(7):
                A.keyboard.press("Space"); B.keyboard.press("Space")
                time.sleep(0.28)

            def both_rails():
                pa = A.evaluate(RAIL_PROBE); pb = B.evaluate(RAIL_PROBE)
                def ok(p):
                    return (p["px"] and p["px"]["block"] >= 80 and p["others"] and p["others"][0]["cells"] >= 4
                            and not p["railHidden"] and p["cv"] is not None)
                return (pa, pb) if (ok(pa) and ok(pb)) else None
            got, dtg = self.wait_until(both_rails, timeout=12, interval=0.25)
            pa, pb = got if got else (A.evaluate(RAIL_PROBE), B.evaluate(RAIL_PROBE))
            self.check("B3. 멀티 2인: A 레일에 B의 블록 픽셀(%s개), B 레일에 A의 블록 픽셀(%s개)" % (pa["px"]["block"] if pa["px"] else "?", pb["px"]["block"] if pb["px"] else "?"),
                       bool(got), "%.1fs A px=%s B px=%s" % (dtg, pa["px"], pb["px"]))
            self.shot(A, "rail_mp_A_360x780.png")
            self.shot(B, "rail_mp_B_390x844.png")
            okA, detA = self.layout_ok(pa); okB, detB = self.layout_ok(pb)
            self.check("B4. 멀티 모바일 레이아웃: A(360×780)·B(390×844) 겹침/잘림 없음", okA and okB,
                       "A=%s | B=%s" % (detA, detB))
            # 양쪽 레일이 실시간 갱신되는지: A가 계속 내리면 B 레일 픽셀 서명이 바뀐다
            sig_b0 = pb["px"]["sig"] if pb["px"] else None
            for _ in range(4):
                A.keyboard.press("Space")
                time.sleep(0.3)
            def b_changed():
                p = B.evaluate(RAIL_PROBE)
                return p if p["px"] and p["px"]["sig"] != sig_b0 else None
            ch, dtc = self.wait_until(b_changed, timeout=4.0, interval=0.15)
            self.check("B5. B 화면 레일이 A의 진행에 따라 실시간 갱신(%.1fs)" % dtc, bool(ch),
                       "sig %s→%s" % (sig_b0, ch["px"]["sig"] if ch else "?"))
        finally:
            ctxA.close(); ctxB.close()

    def run(self):
        with sync_playwright() as p:
            args = ["--enable-webgl", "--ignore-gpu-blocklist"]
            if self.relay:
                args += ["--ignore-certificate-errors", "--disable-web-security",
                         "--disable-features=LocalNetworkAccessCheck,LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults,BlockInsecurePrivateNetworkRequests"]
            browser = p.chromium.launch(headless=True, args=args)
            try:
                self.bot_case(browser, "mobile_360x780", 360, 780, UID_BOT_M360, True, "hard", 17)
                self.bot_case(browser, "mobile_390x844", 390, 844, UID_BOT_M390, True, "hard", 20)
                self.bot_case(browser, "pc_1280x900", 1280, 900, UID_BOT_PC, False, "hard", 20)
                if self.relay:
                    self.multi_case(browser)
            finally:
                browser.close()
        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== 레일 E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"] + ((" — " + r["detail"]) if r["detail"] else ""))
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        if errs:
            print("\n콘솔 오류(참고):")
            for name, typ, txt in errs[:20]:
                print("  ", name, typ, txt[:200])
        out = os.path.join(self.shots, "e2e_rail_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "docs", "e2e_rail_local"))
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--relay", default="")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live, a.relay).run())
