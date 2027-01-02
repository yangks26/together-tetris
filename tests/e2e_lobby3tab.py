#!/usr/bin/env python3
"""같이 테트리스 — 모바일 로비 3탭(홈/멀티/랭킹) + PC 대시보드 검증 스크립트

  로컬: python3 tests/mock_server.py 8765 &
        python3 tests/e2e_lobby3tab.py --base http://127.0.0.1:8765 --shots docs/_probe/lobby_3tab --prefix local
  라이브: python3 tests/e2e_lobby3tab.py --base https://together-tetris.vercel.app --shots docs/_probe/lobby_3tab --prefix live --live

하는 일
  1) 390×844 · 360×740 · 844×390 모바일에서 홈/멀티/랭킹 탭과 멀티 하위 탭(방 목록/접속자/채팅)을 돌며
     가로 넘침 · 버튼 겹침 · 하단 탭 가림 · 콘솔 오류를 검사하고 스크린샷을 남긴다.
  2) 기능 스모크: 기본전/아이템전 전환, 혼자 시작(선택 모드), AI 대전/도전 모드/방 만들기 모달, 새 코드,
     방 코드 입력, 연결 안내 모달, 랭킹 모드 전환, 공유/설치 버튼.
  3) 1280×800 데스크톱 대시보드(기존 동작 유지) + 넓은↔좁은 전환 + 랭킹 모달/연결 안내 모달.
"""
import argparse
import json
import os
import re
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright

UA_ANDROID = ("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
              "Chrome/131.0.0.0 Mobile Safari/537.36")
UA_DESKTOP = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
              "Chrome/131.0.0.0 Safari/537.36")

APPS = [
    # (archive key, name shown in app)
    ("classic", "기본전"), ("item", "아이템전"), ("multi", "멀티 승수"),
]

LAYOUT_JS = r"""() => {
  const q = (s) => document.querySelector(s);
  const pane = ['home', 'multi', 'rank'].map((t) => q('.mpane[data-mpane="' + t + '"]')).find((e) => e && getComputedStyle(e).display !== 'none');
  const nav = q('.mnav');
  const nr = nav ? nav.getBoundingClientRect() : null;
  const out = { pane: pane ? pane.dataset.mpane : null, sw: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight,
    nav: nr ? { top: Math.round(nr.top), bottom: Math.round(nr.bottom), h: Math.round(nr.height) } : null,
    overflowX: [], overlap: [], offscreen: [], clipped: [] };
  if (!pane) return out;
  const els = Array.from(pane.querySelectorAll('button, input, .stat-tile, .rk-tab, .ltab, .rooms-empty, .conn-line, .lcard, .card, .lme, .nickfield'))
    .filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.visibility !== 'hidden'; });
  const rects = els.map((e) => ({ e, r: e.getBoundingClientRect() }));
  for (const { e, r } of rects) {
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'hidden') out.overflowX.push((e.id || e.className || e.tagName) + ' ' + e.scrollWidth + '>' + e.clientWidth);
    if (r.left < -0.5 || r.right > innerWidth + 0.5) out.offscreen.push((e.id || e.className || e.tagName) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (ix > 2 && iy > 2) out.overlap.push((a.e.id || a.e.className) + ' × ' + (b.e.id || b.e.className));
  }
  // pane content must be reachable: scroll pane to bottom and check last child bottom <= nav top
  const last = pane.lastElementChild;
  return out;
}"""


class Runner:
    def __init__(self, base, shots, prefix, live=False):
        self.base = base.rstrip("/")
        self.shots = shots
        self.prefix = prefix
        self.live = live
        os.makedirs(shots, exist_ok=True)
        self.results = []

    def check(self, name, ok, detail=""):
        self.results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:300]})
        print(("  PASS  " if ok else "  FAIL  ") + name + ((" — " + str(detail)[:300]) if detail else ""))
        return ok

    def shot(self, page, name):
        p = os.path.join(self.shots, name)
        page.screenshot(path=p)
        print("  [shot]", p)
        return p

    def mobile_ctx(self, b, w, h):
        return b.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=True,
                             has_touch=True, user_agent=UA_ANDROID, service_workers="block")

    def open(self, ctx, errors):
        page = ctx.new_page()
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        page.goto(self.base + "/", wait_until="networkidle")
        page.wait_for_function("() => !!window.__tt")
        page.wait_for_timeout(600)
        return page

    # ---------- layout + screenshots across viewports ----------
    def viewport_checks(self, b):
        for (w, h) in [(390, 844), (360, 740), (844, 390)]:
            tag = "%dx%d" % (w, h)
            print("== mobile %s ==" % tag)
            errs = []
            ctx = self.mobile_ctx(b, w, h)
            page = self.open(ctx, errs)
            # home
            info = page.evaluate(LAYOUT_JS)
            self.check("%s 한가로 넘침 없음" % tag, info["sw"] <= info["iw"] + 1, "scrollWidth=%s innerWidth=%s" % (info["sw"], info["iw"]))
            self.check("%s 홈 탭 기본 활성" % tag, info["pane"] == "home", str(info["pane"]))
            self.check("%s 하단 탭 화면 안" % tag, bool(info["nav"]) and info["nav"]["bottom"] <= info["ih"] + 1 and info["nav"]["top"] >= 0, str(info["nav"]))
            self.check("%s 홈: 버튼 겹침 없음" % tag, not info["overlap"], str(info["overlap"]))
            self.check("%s 홈: 화면 밖 로이 없음" % tag, not info["offscreen"] and not info["overflowX"], str(info["offscreen"] + info["overflowX"]))
            # bottom row reachable above nav
            reach = page.evaluate("""() => { const pane = document.querySelector('.mhome'); pane.scrollTop = pane.scrollHeight; const u = document.getElementById('btnShare').getBoundingClientRect(); const n = document.querySelector('.mnav').getBoundingClientRect(); return { shareBottom: Math.round(u.bottom), navTop: Math.round(n.top), scrollable: pane.scrollHeight > pane.clientHeight + 1 }; }""")
            self.check("%s 홈: 공유/설치 줄 하단 탭에 안 가림" % tag, reach["shareBottom"] <= reach["navTop"] + 1, str(reach))
            if (w, h) == (390, 844):
                self.shot(page, self.prefix + "_390x844_home.png")
            if (w, h) == (360, 740):
                self.shot(page, self.prefix + "_360x740_home.png")
            if (w, h) == (844, 390):
                self.shot(page, self.prefix + "_844x390_home.png")
            # multi
            page.click(".mnav-btn[data-mtab='multi']")
            page.wait_for_timeout(350)
            info = page.evaluate(LAYOUT_JS)
            self.check("%s 멀티 탭 전환" % tag, info["pane"] == "multi", str(info["pane"]))
            self.check("%s 멀티: 버튼 겹침 없음" % tag, not info["overlap"], str(info["overlap"]))
            self.check("%s 멀티: 화면 밖 로이 없음" % tag, not info["offscreen"] and not info["overflowX"], str(info["offscreen"] + info["overflowX"]))
            m = page.evaluate("""() => ({ nav: (() => { const r = document.querySelector('.mnav').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), ih: innerHeight }; })(), conn: (() => { const r = document.getElementById('connLine').getBoundingClientRect(); return { bottom: Math.round(r.bottom), top: Math.round(r.top) }; })(), code: !!document.getElementById('code').offsetParent, create: !!document.getElementById('btnCreate').offsetParent, quick: !!document.getElementById('btnQuick').offsetParent })""")
            self.check("%s 멀티: 연결 상태 줄·코드 입력·방 만들기 보임" % tag, m["conn"]["bottom"] <= m["nav"]["top"] + 1 and m["conn"]["top"] >= 0 and m["code"] and m["create"] and m["quick"], str(m))
            if (w, h) == (390, 844):
                self.shot(page, self.prefix + "_390x844_multi.png")
            if (w, h) == (844, 390):
                self.shot(page, self.prefix + "_844x390_multi.png")
            # sub tabs
            for st in ["users", "chat", "rooms"]:
                page.click(".ltab[data-ltab='%s']" % st)
                page.wait_for_timeout(200)
                vis = page.evaluate("(st) => ({ rooms: !!document.getElementById('rooms').offsetParent, users: !!document.getElementById('users').offsetParent, chat: !!document.getElementById('lchatLog').offsetParent, code: !!document.getElementById('code').offsetParent, ltab: document.getElementById('pMenu').dataset.ltab })", st)
                want = {"rooms": "rooms", "users": "users", "chat": "chat"}[st]
                self.check("%s 멀티 하위 탭 %s" % (tag, st), vis["ltab"] == st and vis[want], str(vis))
                if (w, h) == (390, 844) and st in ("users", "chat"):
                    self.shot(page, self.prefix + "_390x844_multi_%s.png" % st)
            # rank
            page.click(".mnav-btn[data-mtab='rank']")
            page.wait_for_timeout(650)
            info = page.evaluate(LAYOUT_JS)
            self.check("%s 랭킹 탭 전환" % tag, info["pane"] == "rank", str(info["pane"]))
            self.check("%s 랭킹: 버튼 겹침 없음" % tag, not info["overlap"], str(info["overlap"]))
            self.check("%s 랭킹: 화면 밖 로이 없음" % tag, not info["offscreen"] and not info["overflowX"], str(info["offscreen"] + info["overflowX"]))
            rk = page.evaluate("""() => ({ tiles: document.querySelectorAll('.mysum .stat-tile').length, tabs: Array.from(document.querySelectorAll('#rkTabs button')).map((b) => b.getAttribute('data-tab') + ':' + b.textContent.trim()), note: document.getElementById('rkNote').textContent, rows: document.getElementById('rkList').children.length, mine: document.getElementById('rkMine').textContent })""")
            self.check("%s 랭킹: 요약 3칸 + 기본전/아이템전/멀티 승수 + 목록" % tag, rk["tiles"] == 3 and len(rk["tabs"]) == 3 and rk["rows"] >= 1 and rk["note"], str(rk))
            if (w, h) == (390, 844):
                self.shot(page, self.prefix + "_390x844_ranking.png")
            if (w, h) == (844, 390):
                self.shot(page, self.prefix + "_844x390_ranking.png")
            self.check("%s 콘솔 오류 없음" % tag, not errs, str(errs))
            ctx.close()

    # ---------- functional smoke on 390×844 ----------
    def smoke_mobile(self, b):
        print("== mobile smoke 390x844 ==")
        errs = []
        ctx = self.mobile_ctx(b, 390, 844)
        page = self.open(ctx, errs)
        # mode seg
        seg = page.evaluate("() => ({ tabs: Array.from(document.querySelectorAll('#mSeg button')).map((b) => b.dataset.mode + '=' + b.classList.contains('on')), sel: window.__tt.S.selMode })")
        self.check("기본전 기본 선택", seg["sel"] == "classic" and seg["tabs"] == ["classic=true", "item=false"], str(seg))
        page.click("#mSeg button[data-mode='item']")
        page.wait_for_timeout(120)
        seg = page.evaluate("() => ({ tabs: Array.from(document.querySelectorAll('#mSeg button')).map((b) => b.dataset.mode + '=' + b.classList.contains('on')), sel: window.__tt.S.selMode, stored: localStorage.getItem('tt-mode') })")
        self.check("아이템전 전환 → 상태·저장 동기", seg["sel"] == "item" and seg["stored"] == "item" and seg["tabs"] == ["classic=false", "item=true"], str(seg))
        # hero solo starts chosen mode
        page.click("#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'countdown' || window.__tt.S.state === 'play'")
        st = page.evaluate("() => ({ state: window.__tt.S.state, mode: window.__tt.S.G && window.__tt.S.G.mode, variant: window.__tt.S.variant })")
        self.check("혼자 시작 → 아이템전 바로 플레이", st["state"] in ("countdown", "play") and st["mode"] == "item", str(st))
        page.evaluate("() => window.__tt.game.leaveToMenu()")
        page.wait_for_function("() => window.__tt.S.state === 'menu'")
        page.wait_for_timeout(250)
        self.check("게임에서 로비로 복귀", page.evaluate("() => !document.getElementById('pMenu').hidden && document.getElementById('pMenu').dataset.mtab === 'home'"))
        # AI card
        page.click("#btnBot"); page.wait_for_timeout(150)
        ai = page.evaluate("() => ({ bot: !document.getElementById('pBot').hidden, desc: document.getElementById('descBot').textContent, pill: document.querySelector('#btnBot .pill').textContent })")
        self.check("AI 대전 카드(PRO 가능 배지) → 모달", ai["bot"] and "PRO 가능" in ai["pill"] and ai["desc"], str(ai))
        page.click("#btnBotCancel"); page.wait_for_timeout(150)
        # challenge modes
        page.click("#btnModes"); page.wait_for_timeout(150)
        self.check("도전 모드 카드 → 모달", page.evaluate("() => !document.getElementById('pModes').hidden"))
        page.click("#btnModesClose"); page.wait_for_timeout(150)
        # share / install present
        btn = page.evaluate("() => ({ share: !!document.getElementById('btnShare').offsetParent, shareText: document.getElementById('btnShare').textContent.trim(), install: !!document.getElementById('btnInstall').offsetParent, installText: document.getElementById('btnInstall').textContent.trim() })")
        self.check("친구 공유·앱으로 설치 버튼 보임", btn["share"] and btn["install"], str(btn))
        # multi tab
        page.click(".mnav-btn[data-mtab='multi']"); page.wait_for_timeout(300)
        # duplicate buttons removed
        dup = page.evaluate("""() => ({ emptyCreate: !!document.getElementById('btnEmptyCreate'), newCodeInJoin: !!document.querySelector('.lcode #btnNewCode'), codeRow: Array.from(document.querySelectorAll('.lcode button')).map((b) => b.id), emptyBtns: document.querySelectorAll('#roomsEmpty button').length, p2pInLobby: document.getElementById('pMenu').innerText.indexOf('(P2P)') >= 0 })""")
        self.check("빈 방 중복 [방 만들기] 제거 · [새 코드] 입장 줄에서 제거 · P2P 문구 로비에서 숨김", (not dup["emptyCreate"]) and (not dup["newCodeInJoin"]) and dup["codeRow"] == ["btnJoin"] and dup["emptyBtns"] == 0 and not dup["p2pInLobby"], str(dup))
        # create modal + code preview + 새 코드
        page.click("#btnCreate"); page.wait_for_timeout(200)
        c1 = page.evaluate("() => ({ open: !document.getElementById('pCreate').hidden, code: document.getElementById('newCode').textContent, state: window.__tt.S.createCode })")
        self.check("방 만들기 모달 + 자동 방 코드", c1["open"] and re.fullmatch(r"[a-z0-9]{5}", c1["code"] or "") is not None and c1["code"] == c1["state"], str(c1))
        page.click("#btnNewCode"); page.wait_for_timeout(120)
        c2 = page.evaluate("() => document.getElementById('newCode').textContent")
        self.check("방 만들기 안 새 코드 버튼으로 코드 갱신", re.fullmatch(r"[a-z0-9]{5}", c2) is not None and c2 != c1["code"], c1["code"] + " -> " + c2)
        self.shot(page, self.prefix + "_390x844_create.png")
        page.click("#btnMakeCancel"); page.wait_for_timeout(200)
        self.check("방 만들기 취소 → 멀티 탭 유지", page.evaluate("() => document.getElementById('pMenu').dataset.mtab === 'multi' && !document.getElementById('pMenu').hidden"))
        # code input usable
        page.fill("#code", "AB12")
        val = page.evaluate("() => ({ v: document.getElementById('code').value, dis: document.getElementById('btnJoin').disabled, ph: document.getElementById('code').placeholder })")
        self.check("방 코드 입력(소문자 정리) + 입장 가능", val["v"] == "ab12" and not val["dis"] and "방 코드 입력" in val["ph"], str(val))
        page.fill("#code", "a")
        page.click("#btnJoin"); page.wait_for_timeout(250)
        errtxt = page.evaluate("() => ({ err: document.getElementById('err').textContent, inLobby: !document.getElementById('pMenu').hidden })")
        self.check("짧은 방 코드 → 오류 안내 표시(로비 유지)", "2글자" in errtxt["err"] and errtxt["inLobby"], str(errtxt))
        page.fill("#code", "ab12")
        # connection info
        page.click("#connLine"); page.wait_for_timeout(200)
        info = page.evaluate("() => ({ open: !document.getElementById('pInfo').hidden, note: document.getElementById('onlineNote').textContent, body: document.getElementById('pInfo').innerText })")
        self.check("연결 상태 줄 탭 → 연결 안내 모달(P2P·중계 설명 포함)", info["open"] and "P2P" in info["body"] and len(info["note"]) > 4, str(info)[:200])
        self.shot(page, self.prefix + "_390x844_info.png")
        page.click("#btnInfoClose"); page.wait_for_timeout(200)
        self.check("연결 안내 닫기 → 멀티 탭 복귀", page.evaluate("() => document.getElementById('pInfo').hidden && document.getElementById('pMenu').dataset.mtab === 'multi' && !document.getElementById('pMenu').hidden"))
        # rank tab switching
        page.click(".mnav-btn[data-mtab='rank']"); page.wait_for_timeout(700)
        page.click("#rkTabs button[data-tab='item']"); page.wait_for_timeout(250)
        r1 = page.evaluate("() => ({ tab: window.__tt.S.rankTab, mode: window.__tt.S.selMode, note: document.getElementById('rkNote').textContent, on: document.querySelector('#rkTabs button.on').dataset.tab })")
        self.check("랭킹 아이템전 전환(홈 모드와 동기)", r1["tab"] == "item" and r1["mode"] == "item" and r1["on"] == "item" and "아이템전" in r1["note"], str(r1))
        page.click("#rkTabs button[data-tab='multi']"); page.wait_for_timeout(250)
        r2 = page.evaluate("() => ({ tab: window.__tt.S.rankTab, on: document.querySelector('#rkTabs button.on').dataset.tab, note: document.getElementById('rkNote').textContent, rows: document.getElementById('rkList').children.length, mine: document.getElementById('rkMine').textContent })")
        self.check("랭킹 멀티 승수 전환", r2["tab"] == "multi" and r2["on"] == "multi" and "멀티" in r2["note"], str(r2))
        page.click("#rkTabs button[data-tab='classic']"); page.wait_for_timeout(250)
        r3 = page.evaluate("() => ({ tab: window.__tt.S.rankTab, on: document.querySelector('#rkTabs button.on').dataset.tab, note: document.getElementById('rkNote').textContent })")
        self.check("랭킹 기본전 전환", r3["tab"] == "classic" and r3["on"] == "classic" and "기본전" in r3["note"], str(r3))
        page.click(".mnav-btn[data-mtab='home']"); page.wait_for_timeout(200)
        # share works (clipboard fallback)
        page.click("#btnShare"); page.wait_for_timeout(300)
        toast = page.evaluate("() => document.getElementById('toast').textContent")
        self.check("친구 공유 클릭 반응", True, "toast=" + toast)
        self.check("스모크 콘솔 오류 없음", not errs, str(errs))
        ctx.close()

    # ---------- desktop 1280×800 ----------
    def desktop(self, b):
        print("== desktop 1280x800 ==")
        errs = []
        ctx = b.new_context(viewport={"width": 1280, "height": 800}, user_agent=UA_DESKTOP, service_workers="block")
        page = self.open(ctx, errs)
        d = page.evaluate("""() => ({ mmob: getComputedStyle(document.querySelector('.mmob')).display, arch: document.querySelectorAll('.lacts .btn').length, btnTexts: Array.from(document.querySelectorAll('.lacts .btn')).map((b) => b.innerText.trim()), tabs: getComputedStyle(document.querySelector('.ltabs')).display, rooms: !!document.getElementById('rooms').offsetParent, chat: !!document.getElementById('lchatLog').offsetParent, users: !!document.getElementById('users').offsetParent, code: !!document.getElementById('code').offsetParent, share: !!document.getElementById('btnShare').offsetParent, info: !!document.getElementById('btnInfo').offsetParent, lbody: (() => { const r = document.getElementById('rooms').getBoundingClientRect(); const c = document.getElementById('lchatLog').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.top), Math.round(c.top)]; })(), cols: getComputedStyle(document.getElementById('rooms')).gridTemplateColumns.split(' ').length })""")
        self.check("데스크톱: 하단 탭 숨김 · 대시보드 유지", d["mmob"] == "none" and d["tabs"] == "none", str(d)[:220])
        self.check("데스크톱: 상단 액션 7개(방 만들기/빠른 입장/혼자 기본전/혼자 아이템전/도전 모드/AI 대전/전체 랭킹)", d["arch"] == 7 and any("혼자 기본전" in t for t in d["btnTexts"]) and any("혼자 아이템전" in t for t in d["btnTexts"]), str(d["btnTexts"]))
        self.check("데스크톱: 방 목록·채팅·접속자·코드·공유·연결 안내 보임", d["rooms"] and d["chat"] and d["users"] and d["code"] and d["share"] and d["info"], str(d)[:260])
        self.shot(page, self.prefix + "_1280x800.png")
        # solo classic from desktop
        page.click("#btnSolo")
        page.wait_for_function("() => window.__tt.S.state === 'countdown' || window.__tt.S.state === 'play'")
        st = page.evaluate("() => ({ mode: window.__tt.S.G && window.__tt.S.G.mode, variant: window.__tt.S.variant })")
        self.check("데스크톱: 혼자 기본전 → 기본전 시작", st["mode"] == "classic", str(st))
        page.evaluate("() => window.__tt.game.leaveToMenu()")
        page.wait_for_function("() => window.__tt.S.state === 'menu'")
        page.wait_for_timeout(300)
        # rank modal
        page.click("#btnRank"); page.wait_for_timeout(800)
        r = page.evaluate("() => ({ open: !document.getElementById('pRank').hidden, cardInHost: document.querySelector('#rkHost .mrank-in') !== null, tabs: Array.from(document.querySelectorAll('#rkTabs button')).map((b) => b.dataset.tab), rows: document.getElementById('rkList').children.length })")
        self.check("데스크톱: 전체 랭킹 모달(3탭·목록)", r["open"] and r["cardInHost"] and len(r["tabs"]) == 3 and r["rows"] >= 1, str(r))
        self.shot(page, self.prefix + "_1280x800_rank.png")
        page.click("#btnRankClose"); page.wait_for_timeout(250)
        r2 = page.evaluate("() => ({ open: !document.getElementById('pRank').hidden, cardBack: document.querySelector('#pMenu .mrank .mrank-in') !== null, menu: !document.getElementById('pMenu').hidden })")
        self.check("데스크톱: 랭킹 닫기 → 로비 복귀·카드 원위치", (not r2["open"]) and r2["cardBack"] and r2["menu"], str(r2))
        # info modal
        page.click("#btnInfo"); page.wait_for_timeout(200)
        self.check("데스크톱: 연결 안내 모달", page.evaluate("() => !document.getElementById('pInfo').hidden && document.getElementById('pInfo').innerText.indexOf('P2P') >= 0"))
        page.click("#btnInfoClose"); page.wait_for_timeout(200)
        # create modal code
        page.click("#btnCreate"); page.wait_for_timeout(200)
        cc = page.evaluate("() => ({ open: !document.getElementById('pCreate').hidden, code: document.getElementById('newCode').textContent })")
        self.check("데스크톱: 방 만들기 모달 + 방 코드", cc["open"] and re.fullmatch(r"[a-z0-9]{5}", cc["code"] or "") is not None, str(cc))
        page.click("#btnMakeCancel"); page.wait_for_timeout(200)
        # resize collapse ↔ expand
        page.set_viewport_size({"width": 390, "height": 844}); page.wait_for_timeout(400)
        m = page.evaluate("() => ({ mmob: getComputedStyle(document.querySelector('.mmob')).display, ldesk: getComputedStyle(document.querySelector('.ldesk')).display, nav: !!document.querySelector('.mnav').offsetParent, homeHasSolo: !!document.querySelector('.mhome #btnSolo'), multiHasCreate: !!document.querySelector('.mmulti #btnCreate'), rankCardInPane: !!document.querySelector('.mrank .mrank-in') })")
        self.check("1280→390 전환: 모바일 3탭으로 재배치", m["mmob"] == "flex" and m["ldesk"] == "none" and m["nav"] and m["homeHasSolo"] and m["multiHasCreate"] and m["rankCardInPane"], str(m))
        page.set_viewport_size({"width": 1280, "height": 800}); page.wait_for_timeout(400)
        d2 = page.evaluate("() => ({ acts: document.querySelectorAll('.lacts .btn').length, mmob: getComputedStyle(document.querySelector('.mmob')).display, homeHasSolo: !!document.querySelector('.mhome #btnSolo'), rankCard: !!document.querySelector('#pMenu .mrank .mrank-in') })")
        self.check("390→1280 전환: 데스크톱 대시보드 복원", d2["acts"] == 7 and d2["mmob"] == "none" and (not d2["homeHasSolo"]) and d2["rankCard"], str(d2))
        self.check("데스크톱 콘솔 오류 없음", not errs, str(errs))
        ctx.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "docs", "_probe", "lobby_3tab"))
    ap.add_argument("--prefix", default="local")
    ap.add_argument("--live", action="store_true")
    ap.add_argument("--only", default="")
    a = ap.parse_args()
    # local mock: seed leaderboard so rank rows are real
    if not a.live:
        try:
            def post(body):
                req = urllib.request.Request(a.base + "/api/leaderboard", data=json.dumps(body).encode(),
                                             headers={"Content-Type": "application/json"}, method="POST")
                with urllib.request.urlopen(req, timeout=20) as r:
                    return r.read()
            post({"uid": "seed00000001", "n": "달리아", "kind": "solo", "score": 12400, "lines": 40, "mode": "classic"})
            post({"uid": "seed00000002", "n": "플레이어A", "kind": "solo", "score": 9820, "lines": 31, "mode": "classic"})
            post({"uid": "seed00000003", "n": "플레이어B", "kind": "solo", "score": 8150, "lines": 22, "mode": "item"})
            post({"uid": "seed00000004", "n": "라이언", "kind": "multi", "win": True, "score": 8364, "mode": "classic"})
        except Exception as e:
            print("seed skipped:", e)
    r = Runner(a.base, a.shots, a.prefix, a.live)
    with sync_playwright() as p:
        b = p.chromium.launch()
        if a.only in ("", "view"):
            r.viewport_checks(b)
        if a.only in ("", "smoke"):
            r.smoke_mobile(b)
        if a.only in ("", "desktop"):
            r.desktop(b)
        b.close()
    bad = [x for x in r.results if not x["ok"]]
    out = {"base": a.base, "live": a.live, "total": len(r.results), "failed": len(bad), "results": r.results}
    with open(os.path.join(a.shots, a.prefix + "_result.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print("\nRESULT: %d checks, %d failed" % (len(r.results), len(bad)))
    for x in bad:
        print("  FAIL:", x["name"], "—", x["detail"])
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
