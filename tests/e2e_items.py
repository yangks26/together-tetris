#!/usr/bin/env python3
"""같이 테트리스 — v3.0 아이템 13종(… + 시한폭탄) + 발사·착탄·고유 이펙트/사운드 E2E

  로컬:  python3 tests/mock_server.py 8765 &
         python3 tests/e2e_items.py --base http://127.0.0.1:8765 --shots docs/e2e_items_local
  라이브: python3 tests/e2e_items.py --base https://together-tetris.vercel.app --live --shots docs/e2e_items_live

검증 항목
  A. 설정: ITEMS 14종(9~13 이름/종류), ITEM_W 14개 가중치·pickItem 이 1~13 모두 뽑힘, drawIcon 9~13 픽셀, 도움말 13줄
  B. 혼자 아이템전: 트레이 아이콘 5종 · 일자러시(queue[0..2] I) · 폭탄블록(폭탄 배지→착지 3×3 폭발·점수·item 제거)
     · 청소(아래 2줄+스윕) · 방패(막기·푸른 파동·garbage 착탄 흔들림) · 회전잠금(6초·회전 차단·잠금 배지·boost 1.5배)
     · 회오리(줄 안 무작위 섞기·보존) · 먹물/반전/가속/감속 고유 연출·사운드
     · 시한폭탄(13): 블록 칸 삽입(10초/boost 7초·빈 보드는 바닥 회색 블록·지우기 쉬운 줄 우선) · 방패 막기
       · 카운트다운 숫자 캔버스 표시·3초 이하 점멸 · 줄 삭제 해체 · 시간 만료 시 정확히 2줄 상승(행 이동 동기화)
  C. AI 봇 아이템전: 슬롯→봇 카드로 날아가는 빔/착탄 플래시·카드 흔들림 · 한방 다중 빔 · 봇이 9/10/11/12 사용·피격
     · 시한폭탄(13) 봇 보드 삽입·레일 'm' 점멸 · 봇 폭발(2줄 상승) · 봇 줄 삭제 해체
  D. 레이아웃: #fxcv 오버레이가 pointer-events:none·스크롤 0 유지, 콘솔 오류 0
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

UID_IT = "iiiiiiiiiiiiiii7"


def rows_sig(s):
    return [sorted(r.split(",")) for r in s.split("|")]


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

    def ev(self, page, js):
        return page.evaluate(js)

    def wait_js(self, page, js, timeout=3.0):
        try:
            page.wait_for_function(js, timeout=int(timeout * 1000))
            return True
        except Exception:
            return False

    def open(self, browser, name, uid, viewport, touch=False):
        ctx = browser.new_context(viewport=viewport, locale="ko-KR", has_touch=touch, is_mobile=touch, ignore_https_errors=True)
        # 테스트 점수가 랭킹에 남지 않도록 POST /api/leaderboard 는 응답만 돌려준다
        def _lb(route):
            if route.request.method == "POST":
                route.fulfill(status=200, content_type="application/json", body='{"ok":true}')
            else:
                route.continue_()
        ctx.route("**/api/leaderboard*", _lb)
        init = "try { sessionStorage.setItem('tt-uid', %s); } catch (e) {}" % json.dumps(uid)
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

    def start_solo(self, page, item=False):
        page.click("#btnSoloItem" if item else "#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
        page.wait_for_timeout(150)

    def to_menu(self, page):
        for _ in range(4):
            if page.is_visible("#pMenu:not([hidden])"):
                return
            page.evaluate("() => window.__tt.game.leaveToMenu()")
            page.wait_for_timeout(350)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=8000)

    # ---------- main ----------
    def run(self):
        with sync_playwright() as p:
            browser = p.chromium.launch()
            try:
                ctx, page = self.open(browser, "아이템", UID_IT, {"width": 390, "height": 844}, touch=True)

                # ===== A. 설정 · 아이콘 · 도움말 =====
                a = self.ev(page, """() => {
                  const t = window.__tt, I = t.ITEMS, W = t.ITEM_W;
                  const names = [9,10,11,12,13].map(i => I[i] && I[i].name);
                  const kinds = [9,10,11,12,13].map(i => I[i] && I[i].kind);
                  const seen = new Set(); for (let i = 0; i < 1000; i++) seen.add(t.pickItem((i + 0.5) / 1000));
                  const all = []; for (let i = 1; i <= 13; i++) all.push(seen.has(i));
                  return { len: I.length, wlen: W.length, names, kinds, all, wpos: W.slice(1).every(v => v > 0),
                    desc: I[13] && I[13].desc, ch: I[13] && I[13].ch, color: I[13] && I[13].color,
                    old: [1,2,3,4,5,6,7,8].map(i => I[i].kind).join(',') };
                }""")
                self.check("A1) ITEMS 14종 — 9:회오리, 10:회전잠금, 11:일자러시, 12:폭탄블록, 13:시한폭탄 (atk/atk/self/self/atk)",
                           a["len"] == 14 and a["names"] == ["회오리", "회전잠금", "일자러시", "폭탄블록", "시한폭탄"]
                           and a["kinds"] == ["atk", "atk", "self", "self", "atk"] and a["old"] == "atk,atk,atk,atk,atk,self,self,self"
                           and a["ch"] == "시" and a["color"].lower() == "#ff3b30" and "2줄" in a["desc"], a)
                self.check("A2) ITEM_W 14개 가중치 양수 + pickItem 이 1~13 모두 뽑음",
                           a["wlen"] == 14 and a["wpos"] and all(a["all"]), a["all"])

                ic = self.ev(page, """() => {
                  const out = {};
                  for (let id = 9; id <= 13; id++) {
                    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
                    const c = cv.getContext('2d'); window.__tt.ui.drawIcon(c, id, 32, 32, 26);
                    const d = c.getImageData(0, 0, 64, 64).data; let n = 0;
                    for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
                    out[id] = n;
                  }
                  const g = document.querySelectorAll('#guideRoom li');
                  return { px: out, guide: g.length, guideText: Array.from(g).map(x => x.textContent).join('|') };
                }""")
                self.check("A3) drawIcon 9~13 전용 아이콘이 실제로 픽셀을 그림",
                           all(ic["px"][str(k)] > 120 for k in (9, 10, 11, 12, 13)), ic["px"])
                self.check("A4) 아이템 도움말 목록이 13종(새 5종 포함)",
                           ic["guide"] == 13 and all(n in ic["guideText"] for n in ["회오리", "회전잠금", "일자러시", "폭탄블록", "시한폭탄"]),
                           "guide li=%d" % ic["guide"])

                # ===== B. 혼자 아이템전 =====
                self.start_solo(page, item=True)
                RESET = """() => {
                  const S = window.__tt.S, G = S.G;
                  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) { G.board[y][x] = 0; G.items[y][x] = 0; if (G.tbs && G.tbs[y]) G.tbs[y][x] = 0; }
                  G.cur = { t: 2, it: 0, ci: 0, rot: 0, x: 4, y: -2, bomb: 0 };
                  G.acc = 0; G.lockT = 0; G.pend = 0; G.tbHit = null; G.tbBoom = null;
                  G.fx = { fast: 0, rev: 0, fog: 0, slow: 0, shield: false, lockRot: 0, swirl: 0, lockFlash: 0, fogT0: 0, shieldFlash: 0 };
                  S.armed = -1;
                  return true;
                }"""

                # B0) 트레이 아이콘 5종
                page.evaluate("() => { const S = window.__tt.S; S.G.inv = [9, 10, 11, 12, 13]; S.armed = -1; }")
                page.wait_for_timeout(160)
                tray = self.ev(page, """() => {
                  const out = [];
                  for (let i = 0; i < 5; i++) {
                    const b = document.getElementById('slot' + i);
                    const cv = b.querySelector('canvas');
                    let n = 0;
                    if (cv) { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let k = 3; k < d.length; k += 4) if (d[k] > 40) n++; }
                    out.push({ label: b.getAttribute('aria-label'), px: n, cls: b.className });
                  }
                  return out;
                }""")
                self.check("B0) 아이템 슬롯에 9~13 아이콘·공격/자가 색 구분",
                           [t["label"] for t in tray] == ["회오리", "회전잠금", "일자러시", "폭탄블록", "시한폭탄"]
                           and all(t["px"] > 60 for t in tray) and "atk" in tray[0]["cls"] and "def" in tray[2]["cls"] and "atk" in tray[4]["cls"], tray)
                self.shot(page, "s00_tray_icons.png")

                # B1) 일자러시(11)
                page.evaluate(RESET)
                page.evaluate("""() => { const S = window.__tt.S, G = S.G;
                  G.queue[0] = { t: 3, it: 0, ci: 0 }; G.queue[1] = { t: 4, it: 0, ci: 0 }; G.queue[2] = { t: 5, it: 0, ci: 0 };
                  G.inv = [11]; S.prevDirty = true;
                }""")
                page.click("#slot0")
                page.wait_for_timeout(90)
                self.shot(page, "s01_rush.png")
                r1 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { q: G.queue.slice(0, 3).map(e => e.t), q3: G.queue[3] && G.queue[3].t, inv: G.inv.length,
                    fx: t.ui.fx.log.slice(-5).map(e => e.kind), sfx: t.sfxLog.slice(-6).map(e => e.n),
                    shots: (t.ui.fx.state().parts + t.ui.fx.state().rings) };
                }""")
                self.check("B1) 일자러시 — 다음 블록 3개가 모두 I(t:0), 슬롯 소모, 청록 빛줄기 fx·rush 사운드",
                           r1["q"] == [0, 0, 0] and r1["inv"] == 0 and "rush" in r1["fx"] and "rush" in r1["sfx"] and r1["shots"] > 0, r1)

                # B2) 폭탄블록(12)
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 17; y <= 19; y++) for (let x = 4; x <= 6; x++) if (!(y === 19 && x === 4)) G.board[y][x] = ((x + y) % 7) + 1;
                  G.items[17][6] = 6;
                  G.cur = { t: 2, it: 0, ci: 0, rot: 0, x: 4, y: 12, bomb: 0 };
                  G.inv = [12]; G.score = 0; G.acc = 0; G.lockT = 0;
                }""")
                page.click("#slot0")
                page.wait_for_timeout(90)
                self.shot(page, "s02_bomb_badge.png")
                b0 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { bomb: !!(G.cur && G.cur.bomb), inv: G.inv.length, fx: t.ui.fx.log.slice(-4).map(e => e.kind),
                    sfx: t.sfxLog.slice(-5).map(e => e.n), fxbar: document.getElementById('fxbar').children.length };
                }""")
                self.check("B2a) 폭탄블록 — 현재 블록에 bomb 부여·폭탄 배지·fxbar·fuse 사운드",
                           b0["bomb"] and b0["inv"] == 0 and "fuse" in b0["fx"] and "fuse" in b0["sfx"] and b0["fxbar"] >= 1, b0)
                page.keyboard.press("Space")
                page.wait_for_timeout(90)
                self.shot(page, "s03_bomb_boom.png")
                page.wait_for_timeout(420)
                b1 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  const cnt = (y, a, b) => { let s = 0; for (let x = a; x <= b; x++) if (G.board[y][x]) s++; return s; };
                  return { row17: cnt(17, 4, 6), item17: G.items[17][6], below: cnt(18, 4, 6) + cnt(19, 4, 6), score: G.score,
                    fx: t.ui.fx.log.slice(-6).map(e => e.kind), sfx: t.sfxLog.slice(-8).map(e => e.n), over: G.over };
                }""")
                self.check("B2b) 폭탄 착지 — 중심 3×3 블록·아이템 제거, 아래 줄은 유지, 점수 보너스·boom 폭발 연출",
                           b1["row17"] == 0 and b1["item17"] == 0 and b1["below"] == 5 and b1["score"] >= 300
                           and "boom" in b1["fx"] and "boom" in b1["sfx"] and not b1["over"], b1)

                # B3) 청소(6)
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let x = 0; x < 10; x++) { G.board[18][x] = 2; G.board[19][x] = 3; }
                  G.board[19][2] = 4; G.items[19][2] = 5; G.inv = [6];
                }""")
                page.click("#slot0")
                page.wait_for_timeout(80)
                self.shot(page, "s04_sweep.png")
                c1 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  const sum = (y) => G.board[y].reduce((a, v) => a + v, 0) + G.items[y].reduce((a, v) => a + v, 0);
                  return { s18: sum(18), s19: sum(19), inv: G.inv.length, fx: t.ui.fx.log.slice(-4).map(e => e.kind),
                    sfx: t.sfxLog.slice(-6).map(e => e.n), bands: t.ui.fx.state().bands };
                }""")
                self.check("B3) 청소 — 아래 2줄(아이템 포함) 제거 + 흰 스윕 밴드·파편·sweep 사운드",
                           c1["s18"] == 0 and c1["s19"] == 0 and c1["inv"] == 0 and "sweep" in c1["fx"] and "sweep" in c1["sfx"]
                           and c1["bands"] >= 1, c1)

                # B4) 방패(7) + 공격 막기 + 쓰레기 착탄 흔들림
                page.evaluate(RESET)
                page.evaluate("() => { window.__tt.S.G.inv = [7]; window.__tt.S.armed = -1; }")
                page.click("#slot0")
                page.wait_for_timeout(90)
                self.shot(page, "s05_shield.png")
                d0 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { shield: G.fx.shield, inv: G.inv.length, fx: t.ui.fx.log.slice(-3).map(e => e.kind),
                    sfx: t.sfxLog.slice(-5).map(e => e.n), fxbar: document.getElementById('fxbar').children.length };
                }""")
                self.check("B4a) 방패 — 활성화(푸른 에너지 막·fxbar·방패 사운드)",
                           d0["shield"] and d0["inv"] == 0 and "shieldOn" in d0["fx"] and "shield" in d0["sfx"] and d0["fxbar"] >= 1, d0)
                page.evaluate("() => { window.__tt.hooks.applyAttack(1, '테스터', false); }")
                page.wait_for_timeout(80)
                self.shot(page, "s06_shield_block.png")
                d1 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { shield: G.fx.shield, pend: G.pend, flash: G.fx.shieldFlash > G.clock,
                    fx: t.ui.fx.log.slice(-4).map(e => e.kind), sfx: t.sfxLog.slice(-5).map(e => e.n) };
                }""")
                self.check("B4b) 방패 막기 — 공격 무효(pend 0)·푸른 파동 shieldBlock·shield 사운드",
                           not d1["shield"] and d1["pend"] == 0 and d1["flash"] and "shieldBlock" in d1["fx"] and "shield" in d1["sfx"], d1)
                d2 = self.ev(page, """() => { const t = window.__tt;
                  t.hooks.applyAttack(1, '테스터', false);
                  return { pend: t.S.G.pend, anims: document.querySelector('.well').getAnimations().length,
                    fx: t.ui.fx.log.slice(-2).map(e => e.kind), sfx: t.sfxLog.slice(-2).map(e => e.n) };
                }""")
                page.wait_for_timeout(50)
                self.shot(page, "s07_garbage_hit.png")
                self.check("B4c) 방패 없이 쓰레기 피격 — pend +3, 보드 흔들림(transform 애니메이션)·hit 사운드",
                           d2["pend"] == 3 and d2["anims"] >= 1 and "boardHit" in d2["fx"] and "hit" in d2["sfx"], d2)
                page.evaluate("""() => { const S = window.__tt.S, G = S.G;
                  G.pend = 2; G.cur = { t: 1, it: 0, ci: 0, rot: 0, x: 0, y: 2, bomb: 0 }; G.acc = 0; G.lockT = 0;
                }""")
                page.keyboard.press("Space")
                page.wait_for_timeout(170)
                d3 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { garb: G.board.reduce((a, r) => a + r.filter(v => v === 8).length, 0), pend: G.pend,
                    fx: t.ui.fx.log.slice(-4).map(e => e.kind), sfx: t.sfxLog.slice(-8).map(e => e.n) };
                }""")
                self.check("B4d) 쓰레기 착탄 — 방해 줄 2개 생성, 보드 흔들림·hit 사운드",
                           d3["garb"] == 18 and d3["pend"] == 0 and "garbageLanded" in d3["fx"] and "hit" in d3["sfx"], d3)

                # B5) 회전잠금(10)
                page.evaluate(RESET)
                page.evaluate("() => { window.__tt.hooks.applyAttack(10, '테스터', false); }")
                page.wait_for_timeout(1250)   # 토스트가 사라진 뒤 잠금 배지·남은 초가 잘 보이게
                self.shot(page, "s08_lockrot.png")
                e0 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { left: G.fx.lockRot - G.clock, rot: G.cur.rot, fx: t.ui.fx.log.slice(-3).map(e => e.kind),
                    sfx: t.sfxLog.slice(-5).map(e => e.n), fxbar: document.getElementById('fxbar').children.length };
                }""")
                self.check("B5a) 회전잠금 — 6초 타이머 설정·fxbar 아이콘·lockrot 사운드·잠금 배지",
                           3500 < e0["left"] <= 6000 and "boardHit" in e0["fx"] and "lockrot" in e0["sfx"] and e0["fxbar"] >= 1, e0)
                page.keyboard.press("ArrowUp")
                page.wait_for_timeout(50)
                self.shot(page, "s09_lock_denied.png")
                e1 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { rot: G.cur.rot, flash: G.fx.lockFlash > G.clock, fx: t.ui.fx.log.slice(-2).map(e => e.kind),
                    sfx: t.sfxLog.slice(-3).map(e => e.n) };
                }""")
                self.check("B5b) 회전잠금 중 회전 시도 차단 — rot 유지·붉은 플래시·lockDenied",
                           e1["rot"] == 0 and e1["flash"] and "lockDenied" in e1["fx"] and "lockrot" in e1["sfx"], e1)
                e2 = self.ev(page, """() => { const S = window.__tt.S, G = S.G;
                  window.__tt.hooks.applyAttack(10, '테스터', true);
                  return { left: G.fx.lockRot - G.clock };
                }""")
                self.check("B5c) 회전잠금 콤보(boost) — 1.5배(9초) 지속", 8000 < e2["left"] <= 9000, e2)
                page.evaluate("() => { const G = window.__tt.S.G; G.fx.lockRot = G.clock - 1; }")
                page.keyboard.press("ArrowUp")
                page.wait_for_timeout(70)
                e3 = self.ev(page, "() => { const G = window.__tt.S.G; return { rot: G.cur.rot }; }")
                self.check("B5d) 잠금 해제 후에는 회전이 다시 동작", e3["rot"] == 1, e3)

                # B6) 회오리(9)
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 15; y < 19; y++) for (let x = 0; x < 10; x++) { G.board[y][x] = (x < 6) ? ((x * 3 + y) % 6) + 1 : 0; G.items[y][x] = (x === 2 && y === 16) ? 4 : 0; }
                  G.board[18][9] = 5; G.board[15][8] = 1;
                  G.cur = { t: 2, it: 0, ci: 0, rot: 0, x: 0, y: -2, bomb: 0 };
                }""")
                snap_js = "() => { const G = window.__tt.S.G; return G.board.map((r, y) => r.map((v, x) => v + ':' + G.items[y][x]).join(',')).join('|'); }"
                before = self.ev(page, snap_js)
                page.evaluate("() => { window.__tt.hooks.applyAttack(9, '테스터', false); }")
                page.wait_for_timeout(110)
                self.shot(page, "s10_swirl.png")
                f0 = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  return { swirl: G.fx.swirl - G.clock, fx: t.ui.fx.log.slice(-3).map(e => e.kind),
                    sfx: t.sfxLog.slice(-5).map(e => e.n), fxbar: document.getElementById('fxbar').children.length };
                }""")
                after = self.ev(page, snap_js)
                changed = before != after
                tries = 0
                while not changed and tries < 5:
                    page.evaluate("() => { const G = window.__tt.S.G; G.fx.swirl = 0; window.__tt.hooks.applyAttack(9, '테스터', false); }")
                    page.wait_for_timeout(40)
                    after = self.ev(page, snap_js)
                    changed = before != after
                    tries += 1
                same_ms = rows_sig(before) == rows_sig(after)
                nonempty = sum(1 for r in before.split("|") if any(not c.startswith("0:") for c in r.split(",")))
                nonempty2 = sum(1 for r in after.split("|") if any(not c.startswith("0:") for c in r.split(",")))
                self.check("B6) 회오리 — 비어있지 않은 줄만 안에서 무작위로 섞임(블록·아이템 다중집합 보존, 실제 순서 변화)",
                           same_ms and nonempty == 4 and nonempty2 == 4 and changed and f0["swirl"] > 0
                           and "boardHit" in f0["fx"] and "swirl" in f0["sfx"] and f0["fxbar"] >= 1,
                           "same=%s changed=%s tries=%d swirl=%s" % (same_ms, changed, tries, f0["swirl"]))

                # B7) 먹물 · 반전 · 가속 · 감속
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 14; y < 19; y++) for (let x = 0; x < 10; x++) G.board[y][x] = ((x + y) % 5) + 1;
                }""")
                page.evaluate("() => { window.__tt.hooks.applyAttack(4, '테스터', false); }")
                page.wait_for_timeout(620)
                self.shot(page, "s11_ink_fog.png")
                g0 = self.ev(page, "() => { const S = window.__tt.S, G = S.G, t = window.__tt; return { fog: G.fx.fog > G.clock, sfx: t.sfxLog.slice(-4).map(e => e.n), fx: t.ui.fx.log.slice(-2).map(e => e.kind) }; }")
                self.check("B7a) 먹물 — 얼룩·방울로 번지는 가림(fog) + ink 사운드",
                           g0["fog"] and "ink" in g0["sfx"] and "boardHit" in g0["fx"], g0)
                page.evaluate("() => { window.__tt.hooks.applyAttack(3, '테스터', false); window.__tt.hooks.applyAttack(2, '테스터', false); }")
                page.wait_for_timeout(160)
                self.shot(page, "s12_rev_fast.png")
                g1 = self.ev(page, "() => { const S = window.__tt.S, G = S.G, t = window.__tt; return { rev: G.fx.rev > G.clock, fast: G.fx.fast > G.clock, sfx: t.sfxLog.slice(-6).map(e => e.n) }; }")
                self.check("B7b) 반전(보라 점선·화살표·rev) · 가속(주황 스피드라인·fast) 고유 연출·사운드",
                           g1["rev"] and g1["fast"] and "rev" in g1["sfx"] and "fast" in g1["sfx"], g1)
                page.evaluate("() => { const S = window.__tt.S; S.G.inv = [8]; S.armed = -1; }")
                page.click("#slot0")
                page.wait_for_timeout(150)
                self.shot(page, "s13_slow.png")
                g2 = self.ev(page, "() => { const S = window.__tt.S, G = S.G, t = window.__tt; return { slow: G.fx.slow > G.clock, inv: G.inv.length, sfx: t.sfxLog.slice(-4).map(e => e.n), fx: t.ui.fx.log.slice(-2).map(e => e.kind) }; }")
                self.check("B7c) 감속 — 청록 물결·물방울·slow 사운드", g2["slow"] and g2["inv"] == 0 and "slow" in g2["sfx"] and "cast" in g2["fx"], g2)

                lay = self.ev(page, """() => ({
                  sh: document.documentElement.scrollHeight, ih: window.innerHeight,
                  appSh: document.getElementById('app').scrollHeight, appCh: document.getElementById('app').clientHeight,
                  pe: getComputedStyle(document.getElementById('fxcv')).pointerEvents,
                  z: getComputedStyle(document.getElementById('fxcv')).zIndex,
                })""")
                self.check("B8) 이펙트 중에도 모바일 뷰포트 스크롤 0 · #fxcv pointer-events:none",
                           lay["sh"] <= lay["ih"] and lay["appSh"] <= lay["appCh"] + 1 and lay["pe"] == "none", lay)

                # ===== B9) 시한폭탄(13) — 내 보드 블록 칸 삽입 =====
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 16; y <= 19; y++) for (let x = 0; x < 10; x++) G.board[y][x] = (x === 0 && y >= 18) ? 0 : ((x + y) % 6) + 1;
                  for (let y = 14; y <= 15; y++) for (let x = 0; x < 5; x++) G.board[y][x] = 2;
                  G.inv = [];
                  window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0;
                  window.__tt.hooks.applyAttack(13, '테스터', false);
                }""")
                page.wait_for_timeout(90)
                self.shot(page, "s14_timebomb_planted.png")
                tb = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  const cells = []; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (G.tbs[y][x]) cells.push({ x, y, onBlock: G.board[y][x] !== 0, block: G.board[y][x], left: G.tbs[y][x] - G.clock });
                  return { cells, fx: t.ui.fx.log.slice(-6).map(e => e.kind), sfx: t.sfxLog.slice(-8).map(e => e.n),
                    toast: document.getElementById('toast').textContent, fxbar: document.getElementById('fxbar').children.length };
                }""")
                self.check("B9a) 시한폭탄 피격 — 지우기 쉬운 줄(빈 칸 1개)의 블록 칸에 삽입·10초 카운트다운·착탄/심기 연출·fxbar",
                           len(tb["cells"]) == 1 and tb["cells"][0]["onBlock"] and tb["cells"][0]["y"] in (18, 19) and tb["cells"][0]["x"] != 0
                           and 9300 < tb["cells"][0]["left"] <= 10000 and "boardHit" in tb["fx"] and "tbPlant" in tb["fx"]
                           and "hit" in tb["sfx"] and "tbplant" in tb["sfx"] and "시한폭탄" in tb["toast"] and tb["fxbar"] >= 1, tb)

                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G; for (let x = 1; x < 10; x++) G.board[19][x] = 3; G.inv = [];
                  window.__tt.hooks.applyAttack(13, '테스터', true); }""")
                page.wait_for_timeout(60)
                tbb = self.ev(page, """() => { const G = window.__tt.S.G; const c = [];
                  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (G.tbs[y][x]) c.push({ x, y, left: G.tbs[y][x] - G.clock });
                  return { c, toast: document.getElementById('toast').textContent }; }""")
                self.check("B9b) 시한폭탄 콤보(boost) — 카운트다운 7초",
                           len(tbb["c"]) == 1 and 6300 < tbb["c"][0]["left"] <= 7000 and "콤보" in tbb["toast"], tbb)

                page.evaluate(RESET)
                page.evaluate("() => { const G = window.__tt.S.G; G.inv = []; window.__tt.hooks.applyAttack(13, '테스터', false); }")
                page.wait_for_timeout(60)
                tbe = self.ev(page, """() => { const G = window.__tt.S.G;
                  let g8 = 0, bomb = null, total = 0;
                  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) { if (G.board[y][x]) total++; if (G.tbs[y][x]) bomb = { x, y }; }
                  for (let x = 0; x < 10; x++) if (G.board[19][x] === 8) g8++;
                  return { g8, bomb, total, row19: G.board[19].join('') }; }""")
                self.check("B9c) 빈 보드 피격 — 바닥 줄에 회색 블록(8) 1칸을 놓고 그 칸에 시한폭탄 삽입",
                           tbe["g8"] == 1 and tbe["total"] == 1 and tbe["bomb"] is not None and tbe["bomb"]["y"] == 19
                           and tbe["row19"][tbe["bomb"]["x"]] == "8", tbe)

                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G; for (let x = 1; x < 10; x++) G.board[19][x] = 3; G.inv = [];
                  G.fx.shield = true; window.__tt.hooks.applyAttack(13, '테스터', false); }""")
                page.wait_for_timeout(60)
                tbsh = self.ev(page, """() => { const S = window.__tt.S, G = S.G;
                  let n = 0; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (G.tbs[y][x]) n++;
                  return { n, shield: G.fx.shield, toast: document.getElementById('toast').textContent }; }""")
                self.check("B9d) 방패(7) — 시한폭탄 공격을 막아 삽입되지 않음",
                           tbsh["n"] == 0 and not tbsh["shield"] and "방패로 막았어요" in tbsh["toast"], tbsh)

                # ===== B10) 시한폭탄 카운트다운 숫자 표시 · 줄 삭제로 해체 =====
                page.evaluate(RESET)
                page.evaluate("""() => { window.__tbSample = () => { const S = window.__tt.S, G = S.G; const cv = document.getElementById('cv');
                  let bx = -1, by = -1; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (G.tbs[y][x]) { bx = x; by = y; }
                  if (bx < 0) return { bx, by, white: 0, lit: 0, warm: 0, mean: 0, n: 0, secs: 0 };
                  const s = S.cell, d = cv.width / (10 * s), w = Math.max(1, Math.round(s * d));
                  const img = cv.getContext('2d').getImageData(Math.round(bx * s * d), Math.round(by * s * d), w, w).data;
                  let white = 0, lit = 0, warm = 0, sum = 0; const n = img.length / 4;
                  const c0 = w / 2, r2 = (w * 0.3) * (w * 0.3);
                  for (let py = 0; py < w; py++) for (let px = 0; px < w; px++) {
                    const i = (py * w + px) * 4; const r = img[i], g = img[i + 1], b = img[i + 2];
                    const avg = (r + g + b) / 3; sum += r + g + b;
                    if (r > 225 && g > 225 && b > 225) white++;
                    if (r > 140 && r - b > 30 && r - g > 10) warm++;
                    const dx = px + 0.5 - c0, dy = py + 0.5 - c0;
                    if (dx * dx + dy * dy <= r2 && avg > 140) lit++;           // 어두운 원판 위 숫자(白/노랑)
                  }
                  return { bx, by, white, lit, warm, mean: sum / (n * 3), n, secs: Math.ceil((G.tbs[by][bx] - G.clock) / 1000) };
                }; }""")
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 18; y <= 19; y++) for (let x = 2; x < 10; x++) G.board[y][x] = ((x + y) % 6) + 1;
                  G.cur = { t: 1, it: 0, ci: 0, rot: 0, x: 0, y: 0, bomb: 0 };
                  G.acc = 0; G.lockT = 0; G.inv = [];
                  window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0;
                  window.__tt.hooks.applyAttack(13, '테스터', false);
                }""")
                page.wait_for_timeout(130)
                sm1 = self.ev(page, "() => window.__tbSample()")
                self.shot(page, "s15_timebomb_countdown.png")
                pulse = self.ev(page, """async () => { const seq = []; for (let i = 0; i < 12; i++) { await new Promise(r => setTimeout(r, 55)); const s = window.__tbSample(); seq.push(Math.round(s.mean * 100) / 100); } return seq; }""")
                self.check("B10a) 시한폭탄 칸 — 붉은 맥동 테두리와 흰 남은 초 숫자가 보드 캔버스에 실제로 그려지고 시간에 따라 맥동",
                           8 <= sm1["secs"] <= 10 and sm1["white"] >= 12 and sm1["lit"] >= 12 and sm1["warm"] >= 8
                           and (max(pulse) - min(pulse)) > 0.25, {"s1": sm1, "pulseRange": round(max(pulse) - min(pulse), 3)})
                hot = self.ev(page, """async () => { const G = window.__tt.S.G;
                  let bx = -1, by = -1; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (G.tbs[y][x]) { bx = x; by = y; }
                  G.tbs[by][bx] = G.clock + 2600;
                  const seq = []; for (let i = 0; i < 16; i++) { await new Promise(r => setTimeout(r, 45)); seq.push(window.__tbSample().lit); }
                  return { seq, secs: Math.ceil((G.tbs[by][bx] - G.clock) / 1000) }; }""")
                self.check("B10b) 3초 이하 — 남은 초 숫자가 빠르게 점멸(켜짐·꺼짐 반복)",
                           hot["secs"] <= 3 and max(hot["seq"]) >= 8 and min(hot["seq"]) <= 2, hot)
                lines0 = self.ev(page, "() => window.__tt.S.G.lines")
                page.evaluate("() => { window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0; document.activeElement && document.activeElement.blur && document.activeElement.blur(); }")
                page.keyboard.press("Space")
                page.wait_for_timeout(170)
                self.shot(page, "s16_timebomb_defused.png")
                df = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  let n = 0; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (G.tbs[y][x]) n++;
                  return { lines: G.lines, bombs: n, inv: G.inv.slice(), fx: t.ui.fx.log.slice(-8).map(e => e.kind), sfx: t.sfxLog.slice(-10).map(e => e.n),
                    toast: document.getElementById('toast').textContent }; }""")
                self.check("B10c) 줄 삭제로 해체 — 폭탄이 있던 두 줄을 지우면 시한폭탄 해체(폭발 없음·아이템 획득 아님)",
                           df["lines"] == lines0 + 2 and df["bombs"] == 0 and 13 not in df["inv"] and "tbDefuse" in df["fx"]
                           and "tbdefuse" in df["sfx"] and "시한폭탄 해체" in df["toast"] and "tbBoom" not in df["fx"], df)

                # ===== B11) 미해체 시 시간 만료 → 정확히 2줄 상승 =====
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 16; y <= 19; y++) for (let x = 3; x < 10; x++) G.board[y][x] = ((x + y) % 6) + 1;
                  G.cur = { t: 2, it: 0, ci: 0, rot: 0, x: 4, y: -2, bomb: 0 };
                  G.acc = 0; G.lockT = 0; G.inv = []; G.tbBoom = null;
                  window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0;
                  window.__tt.hooks.applyAttack(13, '테스터', false);
                }""")
                page.wait_for_timeout(60)
                b11a = self.ev(page, """() => { const G = window.__tt.S.G;
                  let bx = -1, by = -1, row8 = 0, total8 = 0, top = 20;
                  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) { if (G.tbs[y][x]) { bx = x; by = y; } if (G.board[y][x] === 8) total8++; if (G.board[y][x] && y < top) top = y; }
                  for (let y = 0; y < 20; y++) if (G.board[y].some(v => v === 8)) row8++;
                  // 빠른 검증을 위해 남은 시간만 0.7초로 당긴다(기본 10초는 B9a 에서 확인)
                  G.tbs[by][bx] = G.clock + 700;
                  return { bx, by, row8, total8, top, over: G.over }; }""")
                got_boom = self.wait_js(page, "() => !!window.__tt.S.G.tbBoom", 3.0)
                b11b = self.ev(page, """() => { const S = window.__tt.S, G = S.G, t = window.__tt;
                  let row8 = 0, total8 = 0, top = 20, bombs = 0;
                  for (let y = 0; y < 20; y++) { if (G.board[y].some(v => v === 8)) row8++; for (let x = 0; x < 10; x++) { if (G.board[y][x] === 8) total8++; if (G.board[y][x] && y < top) top = y; if (G.tbs[y][x]) bombs++; } }
                  return { row8, total8, top, bombs, over: G.over, boom: G.tbBoom, fx: t.ui.fx.log.slice(-8).map(e => e.kind), sfx: t.sfxLog.slice(-10).map(e => e.n),
                    toast: document.getElementById('toast').textContent, anims: document.querySelector('.well').getAnimations().length }; }""")
                self.shot(page, "s17_timebomb_boom.png")
                self.check("B11) 시간 만료 폭발 — 방해 줄 정확히 2줄(구멍 1칸×2줄 = 회색 18칸) 상승, 기존 블록은 2칸 위로, 폭발 연출·흔들림",
                           got_boom and b11a["row8"] == 0 and b11a["total8"] == 0 and b11b["row8"] == 2 and b11b["total8"] == 18
                           and b11b["top"] == b11a["top"] - 2 and b11b["bombs"] == 0 and not b11b["over"]
                           and "tbBoom" in b11b["fx"] and "tbbomb" in b11b["sfx"] and "시한폭탄 폭발" in b11b["toast"],
                           {"before": b11a, "after": b11b})

                # ===== C. AI 봇 아이템전 =====
                self.to_menu(page)
                page.click("#btnBot")
                page.wait_for_selector("#pBot:not([hidden])", timeout=4000)
                page.click("#mpBotMode button[data-mode='item']")
                page.click("#mpBotDiff button[data-v='normal']")
                page.click("#btnBotStart")
                page.wait_for_function("() => window.__tt.S.state === 'play'", timeout=12000)
                page.wait_for_timeout(700)
                c0 = self.ev(page, "() => ({ rail: document.querySelectorAll('#rail .rival').length, botMode: window.__tt.S.bot && window.__tt.S.bot.mode })")
                self.check("C0) AI 봇 아이템전 시작 — 상대 카드(.rival) 표시", c0["rail"] == 1 and c0["botMode"] == "item", c0)

                # C1) 단일 공격(회오리) → 빔 발사 → 봇 카드 착탄
                page.evaluate("""() => { const S = window.__tt.S, B = S.bot;
                  for (let y = 17; y < 19; y++) for (let x = 0; x < 10; x++) B.board[y][x] = (x % 2 ? 0 : 3);
                  for (let x = 0; x < 10; x++) B.board[19][x] = (x < 5 ? 2 : 0);
                  B.swirlUntil = 0;
                  S.G.inv = [9]; S.armed = -1;
                  window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0;
                }""")
                botsnap = "() => window.__tt.S.bot.board.map(r => r.join(',')).join('|')"
                bb = self.ev(page, botsnap)
                page.click("#slot0")
                page.wait_for_timeout(60)
                self.shot(page, "s20_beam.png")
                page.wait_for_timeout(300)
                self.shot(page, "s21_card_hit.png")
                h1 = self.ev(page, """() => { const S = window.__tt.S, B = S.bot, t = window.__tt;
                  const box = document.querySelector('#rail .rival');
                  return { fx: t.ui.fx.log.map(e => e.kind), sfx: t.sfxLog.map(e => e.n),
                    hitLog: t.ui.fx.log.filter(e => e.kind === 'cardHit').length,
                    swirl: B.swirlUntil > B.clock, anims: box ? box.getAnimations().length : -1,
                    inv: S.G.inv.length };
                }""")
                ba = self.ev(page, botsnap)
                bchanged = bb != ba
                bsame = [sorted(r.split(",")) for r in bb.split("|")] == [sorted(r.split(",")) for r in ba.split("|")]
                self.check("C1) 공격 아이템 발사 — 슬롯→봇 카드로 빔이 날아가 착탄(fire→cardHit), 카드 흔들림·플래시·hit/beam 사운드",
                           "fire" in h1["fx"] and h1["hitLog"] >= 1 and "beam" in h1["sfx"] and "hit" in h1["sfx"] and h1["swirl"]
                           and h1["inv"] == 0, h1)
                self.check("C1b) 회오리 피격(봇) — 봇 보드 줄 안에서 섞임(다중집합 보존)", bsame and bchanged, "same=%s changed=%s" % (bsame, bchanged))

                # C2) 한방(공격 5개) → 다중 빔·콤보 부스트
                page.evaluate("() => { const S = window.__tt.S; S.G.inv = [1, 2, 3, 9, 10]; S.armed = -1; S.G.itLog.length = 0; window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0; }")
                bp0 = self.ev(page, "() => window.__tt.S.bot.pend || 0")
                page.click("#btnAll")
                page.wait_for_timeout(240)
                self.shot(page, "s22_fireall.png")
                bp1 = self.ev(page, "() => window.__tt.S.bot.pend || 0")
                page.wait_for_timeout(700)
                h2 = self.ev(page, """() => { const S = window.__tt.S, B = S.bot, t = window.__tt;
                  return { inv: S.G.inv.length, log: S.G.itLog.length, boost: S.G.itLog.every(e => e.x === 1),
                    hitLog: t.ui.fx.log.filter(e => e.kind === 'cardHit').length,
                    fast: B.fastUntil > B.clock, swirl: B.swirlUntil > B.clock, lockRot: B.lockRotUntil > B.clock };
                }""")
                self.check("C2) 한방(공격 5개) — 슬롯 비움·itLog 5건 콤보(x=1)·다중 빔 착탄·봇에게 가속/회오리/회전잠금/쓰레기 전달",
                           bp1 == min(14, bp0 + 5) and h2["inv"] == 0 and h2["log"] == 5 and h2["boost"] and h2["hitLog"] >= 5
                           and h2["fast"] and h2["swirl"] and h2["lockRot"], {"bp": [bp0, bp1], **h2})

                # C3) 봇이 자가 아이템 11(일자러시)·12(폭탄블록) 사용
                page.evaluate("() => { const B = window.__tt.S.bot; B.inv = [11]; B.itemT = -1; }")
                ok11 = self.wait_js(page, "() => { const B = window.__tt.S.bot; return B.inv.length === 0 && B.queue.length >= 3 && B.queue.slice(0, 3).every(e => e && e.t === 0); }", 2.0)
                q11 = self.ev(page, "() => { const B = window.__tt.S.bot; return { inv: B.inv.length, q: B.queue.slice(0, 3).map(e => e.t), rush: B.rushUntil > B.clock }; }")
                self.check("C3) 봇 일자러시(11) — 다음 블록 3개를 I 블록으로 교체", ok11 and q11["q"] == [0, 0, 0] and q11["inv"] == 0, q11)
                page.evaluate("() => { const B = window.__tt.S.bot; B.inv = [12]; B.itemT = -1; B.lastBoom = null; }")
                ok12a = self.wait_js(page, "() => { const B = window.__tt.S.bot; return B.inv.length === 0 && ((B.cur && B.cur.bomb === 1) || !!B.lastBoom); }", 2.0)
                ok12b = self.wait_js(page, "() => !!window.__tt.S.bot.lastBoom", 6.0)
                c3 = self.ev(page, "() => { const B = window.__tt.S.bot; return { lastBoom: B.lastBoom, bomb: !!(B.cur && B.cur.bomb) }; }")
                self.check("C3b) 봇 폭탄블록(12) — 블록에 폭탄 부여 후 착지 시 3×3 폭발·보너스",
                           ok12a and ok12b and c3["lastBoom"] and c3["lastBoom"]["bonus"] > 0 and c3["lastBoom"]["removed"] >= 0,
                           "%s bomb=%s" % (c3["lastBoom"], c3["bomb"]))
                self.shot(page, "s23_bot_bomb.png")

                # C4) 봇이 나를 공격: 9(회오리) → 내 보드 섞임 + swirl, 10(회전잠금) → lockRot
                page.evaluate(RESET)
                page.evaluate("""() => { const G = window.__tt.S.G;
                  for (let y = 15; y < 19; y++) for (let x = 0; x < 10; x++) G.board[y][x] = (x < 6) ? ((x * 3 + y) % 6) + 1 : 0;
                  G.board[18][9] = 5;
                  window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0;
                }""")
                mb = self.ev(page, "() => window.__tt.S.G.board.map(r => r.join(',')).join('|')")
                page.evaluate("() => { const B = window.__tt.S.bot; B.inv = [9, 9, 9]; B.itemT = -1; }")
                ok9 = self.wait_js(page, "() => window.__tt.ui.fx.log.some(e => e.kind === 'boardHit' && e.id === 9)", 2.5)
                f9 = self.ev(page, "() => { const S = window.__tt.S, G = S.G, t = window.__tt; return { swirl: G.fx.swirl > G.clock, sfx: t.sfxLog.slice(-8).map(e => e.n), hits: t.ui.fx.log.filter(e => e.kind === 'boardHit' && e.id === 9).length }; }")
                page.wait_for_timeout(90)
                self.shot(page, "s24_bot_swirl.png")
                ma = self.ev(page, "() => window.__tt.S.G.board.map(r => r.join(',')).join('|')")
                msame = rows_sig(mb) == rows_sig(ma)
                self.check("C4) 봇의 회오리(9) 공격 — 내 보드 줄 섞임·swirl 연출·swirl/hit 사운드",
                           ok9 and f9["swirl"] and f9["sfx"].count("swirl") >= 1 and "hit" in f9["sfx"] and msame and mb != ma, f9)
                page.evaluate("() => { const B = window.__tt.S.bot; B.inv = [10, 10, 10]; B.itemT = -1; window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0; }")
                ok10 = self.wait_js(page, "() => window.__tt.S.G.fx.lockRot > window.__tt.S.G.clock", 2.5)
                f10 = self.ev(page, "() => { const S = window.__tt.S, G = S.G, t = window.__tt; return { left: G.fx.lockRot - G.clock, sfx: t.sfxLog.slice(-8).map(e => e.n), hits: t.ui.fx.log.filter(e => e.kind === 'boardHit' && e.id === 10).length }; }")
                page.wait_for_timeout(1250)
                self.shot(page, "s25_bot_lockrot.png")
                self.check("C5) 봇의 회전잠금(10) 공격 — 내 회전잠금(콤보 9초)·잠금 배지·lockrot 사운드",
                           ok10 and f10["left"] > 6000 and f10["hits"] >= 1 and "lockrot" in f10["sfx"], f10)

                # C6) 시한폭탄(13) 발사 → 봇 보드 블록 칸 삽입·미니보드 'm' 점멸
                page.evaluate(RESET)
                page.evaluate("""() => { const S = window.__tt.S, B = S.bot;
                  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) { B.board[y][x] = 0; B.items[y][x] = 0; B.tbs[y][x] = 0; }
                  for (let y = 16; y <= 17; y++) for (let x = 0; x < 5; x++) B.board[y][x] = 2;
                  for (let y = 18; y <= 19; y++) for (let x = 1; x < 10; x++) B.board[y][x] = ((x + y) % 6) + 1;
                  B.cur = null; B.spawnWait = 99999; B.inv = []; B.itemT = 99999;
                  B.lastTbPlant = null; B.lastTbBoom = null; B.lastTbDefuse = null;
                  S.G.inv = [13]; S.armed = -1; S.G.itLog.length = 0;
                  window.__tt.ui.fx.clear(); window.__tt.sfxLog.length = 0;
                }""")
                page.click("#slot0")
                page.wait_for_timeout(80)
                self.shot(page, "s26_timebomb_beam.png")
                page.wait_for_timeout(360)
                c6 = self.ev(page, """() => { const S = window.__tt.S, B = S.bot, t = window.__tt;
                  let n = 0, cell = null; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (B.tbs[y][x]) { n++; cell = { x, y, onBlock: B.board[y][x] !== 0, left: B.tbs[y][x] - B.clock }; }
                  const o = S.others.find(x => x.peer === 'bot');
                  return { n, cell, ms: o && o.b ? (o.b.match(/m/g) || []).length : -1, inv: S.G.inv.length,
                    fx: t.ui.fx.log.map(e => e.kind), sfx: t.sfxLog.map(e => e.n), toast: document.getElementById('toast').textContent }; }""")
                self.check("C6) 내 시한폭탄(13) 발사 — 슬롯→봇 카드 빔·착탄, 봇 보드 블록 칸에 삽입(10초)·미니보드 'm' 점멸 표시",
                           c6["n"] == 1 and c6["cell"] and c6["cell"]["onBlock"] and c6["cell"]["y"] in (18, 19)
                           and 9300 < c6["cell"]["left"] <= 10000 and c6["ms"] >= 1 and c6["inv"] == 0
                           and "fire" in c6["fx"] and "cardHit" in c6["fx"] and "tbplant" in c6["sfx"] and "시한폭탄" in c6["toast"], c6)
                self.shot(page, "s27_timebomb_rail.png")

                # C7) 봇 시한폭탄 시간 만료 → 봇 보드에 정확히 2줄 상승
                c7a = self.ev(page, """() => { const B = window.__tt.S.bot;
                  let row8 = 0, total8 = 0, top = 20, bx = -1, by = -1;
                  for (let y = 0; y < 20; y++) { if (B.board[y].some(v => v === 8)) row8++; for (let x = 0; x < 10; x++) { if (B.board[y][x] === 8) total8++; if (B.board[y][x] && y < top) top = y; if (B.tbs[y][x]) { bx = x; by = y; } } }
                  if (bx >= 0) B.tbs[by][bx] = B.clock + 600;
                  window.__tt.sfxLog.length = 0; window.__tt.ui.fx.clear();
                  return { row8, total8, top, bx, by, over: !B.alive }; }""")
                got_bot_boom = self.wait_js(page, "() => !!window.__tt.S.bot.lastTbBoom", 3.0)
                c7b = self.ev(page, """() => { const S = window.__tt.S, B = S.bot, t = window.__tt;
                  let row8 = 0, total8 = 0, top = 20, bombs = 0;
                  for (let y = 0; y < 20; y++) { if (B.board[y].some(v => v === 8)) row8++; for (let x = 0; x < 10; x++) { if (B.board[y][x] === 8) total8++; if (B.board[y][x] && y < top) top = y; if (B.tbs[y][x]) bombs++; } }
                  const fxo = document.querySelector('#rail .rival .fxo');
                  return { row8, total8, top, bombs, alive: B.alive, lastTbBoom: B.lastTbBoom, sfx: t.sfxLog.slice(-10).map(e => e.n),
                    fxo: fxo ? fxo.textContent : '', state: S.state }; }""")
                self.shot(page, "s28_bot_tb_boom.png")
                self.check("C7) 봇 시한폭탄 폭발 — 봇 보드에 방해 줄 정확히 2줄(회색 18칸)·기존 블록 2칸 위로·봇 카드 '폭발' 표지",
                           got_bot_boom and c7a["bx"] >= 0 and c7a["row8"] == 0 and c7b["row8"] == 2 and c7b["total8"] == 18
                           and c7b["top"] == c7a["top"] - 2 and c7b["bombs"] == 0 and c7b["alive"] and "tbbomb" in c7b["sfx"]
                           and "폭발" in c7b["fxo"], {"before": c7a, "after": c7b})

                # C8) 봇 줄 삭제 해체 — 봇이 폭탄 줄을 지우면 해체(폭발 없음)
                page.evaluate("""() => { const B = window.__tt.S.bot;
                  for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) { B.board[y][x] = 0; B.items[y][x] = 0; B.tbs[y][x] = 0; }
                  for (let y = 18; y <= 19; y++) for (let x = 2; x < 10; x++) B.board[y][x] = ((x + y) % 6) + 1;
                  B.tbs[19][9] = B.clock + 9999;
                  B.lastTbDefuse = null; B.lastTbBoom = null; B.inv = []; B.itemT = 99999;
                  B.cur = { t: 1, it: 0, ci: 0, rot: 0, x: 0, y: 18, landing: 18 }; B.lockT = 0; B.stepAcc = 0;
                  window.__tt.sfxLog.length = 0;
                }""")
                got_bot_defuse = self.wait_js(page, "() => !!window.__tt.S.bot.lastTbDefuse", 2.5)
                c8 = self.ev(page, """() => { const S = window.__tt.S, B = S.bot, t = window.__tt;
                  let bombs = 0; for (let y = 0; y < 20; y++) for (let x = 0; x < 10; x++) if (B.tbs[y][x]) bombs++;
                  const fxo = document.querySelector('#rail .rival .fxo');
                  return { bombs, defuse: B.lastTbDefuse, boom: B.lastTbBoom, lines: B.lines, alive: B.alive,
                    sfx: t.sfxLog.slice(-10).map(e => e.n), fxo: fxo ? fxo.textContent : '' }; }""")
                self.check("C8) 봇 줄 삭제 해체 — 봇이 폭탄 줄을 지워 시한폭탄 해체(폭탄 0·폭발 없음·tbdefuse 사운드)",
                           got_bot_defuse and c8["bombs"] == 0 and c8["defuse"] is not None and c8["boom"] is None
                           and "tbdefuse" in c8["sfx"] and "해체" in c8["fxo"], c8)

                # ===== D. 최종 레이아웃 =====
                lay2 = self.ev(page, """() => ({
                  sh: document.documentElement.scrollHeight, ih: window.innerHeight,
                  appSh: document.getElementById('app').scrollHeight, appCh: document.getElementById('app').clientHeight,
                  pe: getComputedStyle(document.getElementById('fxcv')).pointerEvents,
                })""")
                self.check("D1) 모든 이펙트 후에도 모바일 뷰포트 한 화면(스크롤 0)·오버레이 통과 클릭", lay2["sh"] <= lay2["ih"] and lay2["appSh"] <= lay2["appCh"] + 1 and lay2["pe"] == "none", lay2)
                ctx.close()

                # 랭킹 오염 확인(라이브만): GET /api/leaderboard 에 테스트 기록이 없는지
                if self.live:
                    try:
                        with urllib.request.urlopen(self.base + "/api/leaderboard?uid=" + UID_IT, timeout=15) as r:
                            lbj = json.loads(r.read().decode())
                        clean = not (lbj.get("me", {}).get("solo") or lbj.get("me", {}).get("multi"))
                        self.check("D2) 라이브 랭킹에 테스트 기록 없음", clean, "solo=%d multi=%d" % (len(lbj.get("solo") or []), len(lbj.get("multi") or [])))
                    except Exception as e:
                        self.check("D2) 라이브 랭킹 조회", False, str(e))
            finally:
                browser.close()

        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== 아이템/이펙트 E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"] + ((" — " + r["detail"]) if r["detail"] else ""))
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        if errs:
            print("\n콘솔 오류:")
            for name, typ, txt in errs[:20]:
                print("  ", name, typ, txt[:240])
        out = os.path.join(self.shots, "e2e_items_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) and not errs else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "docs", "e2e_items_local"))
    ap.add_argument("--live", action="store_true")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live).run())
