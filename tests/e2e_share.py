#!/usr/bin/env python3
"""같이 테트리스 — 로비 '친구에게 공유하기' 버튼 · 카톡/메신저 링크 미리보기(OG) E2E

  로컬:  python3 tests/mock_server.py 8765 &
         python3 tests/e2e_share.py --base http://127.0.0.1:8765 --shots docs/e2e_share_local
  라이브: python3 tests/e2e_share.py --base https://together-tetris.vercel.app --live --shots docs/e2e_share_live

검증 범위
  A) 링크 미리보기 — index.html <head> 의 OG/Twitter 메타 태그(og:type·title·description·url·image·width 1200·height 630,
     twitter:card summary_large_image), og-image.png 200 OK · 실제 1200×630 PNG · 내용(어두운 배경 + 밝은 네온 픽셀),
     sw.js ASSETS 에 og-image.png 포함 · CACHE_VERSION == version.json v · BUILD == version.json v
  B) 로비 레이아웃 — 390×844 · 360×780 · 320×568(세로) · 844×390(가로) · 1280×800 · 1920×1080(PC):
     #btnShare 표시 · 화면 안 · 글자 잘림 없음 · 다른 로비 버튼과 겹침 0 · 가운데 클릭 가능 · 문서/패널 넘침 0 · 스크린샷
  C) 공유 동작(PC) — navigator.share 미지원 → navigator.clipboard.writeText(URL) 로 복사 + "링크를 복사했어요!" 토스트(실제 클립보드 읽기로 확인)
  D) 클립보드 폴백 — clipboard.writeText 거부 → execCommand('copy') 폴백이 같은 URL 을 복사 + 토스트
                     · execCommand 도 실패 → 안내 토스트(오류 없음)
  E) 시스템 공유 시트(모바일 390×844) — navigator.share 호출 인자 { title:'같이 테트리스', text, url },
     성공 시 클립보드/토스트 없음 · AbortError(취소) 무시 · 다른 오류(NotAllowedError 등)는 링크 복사로 대체
  F) 콘솔 오류 0 · pageerror 0
"""
import argparse
import json
import os
import struct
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

from playwright.sync_api import sync_playwright  # noqa: E402

SHARE_URL = "https://together-tetris.vercel.app"
OG_IMAGE_URL = SHARE_URL + "/og-image.png"
META_REQ = [
    ("property", "og:type", "website"),
    ("property", "og:title", None),
    ("property", "og:description", None),
    ("property", "og:url", SHARE_URL),
    ("property", "og:image", OG_IMAGE_URL),
    ("property", "og:image:width", "1200"),
    ("property", "og:image:height", "630"),
    ("name", "twitter:card", "summary_large_image"),
]

LAYOUT_JS = """() => {
  const sh = document.getElementById('btnShare');
  if (!sh) return { exists: false };
  const r = sh.getBoundingClientRect();
  const cs = getComputedStyle(sh);
  const vw = innerWidth, vh = innerHeight;
  const vis = !!sh.offsetParent && cs.visibility !== 'hidden' && cs.display !== 'none';
  const inView = r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5;
  const clipped = sh.scrollWidth > sh.clientWidth + 1 || sh.scrollHeight > sh.clientHeight + 1;
  const inter = [];
  document.querySelectorAll('#pMenu button, #pMenu input, #pMenu summary').forEach((e) => {
    if (e === sh || !e.offsetParent) return;
    const q = e.getBoundingClientRect();
    if (!(r.right <= q.left + 0.01 || q.right <= r.left + 0.01 || r.bottom <= q.top + 0.01 || q.bottom <= r.top + 0.01)) inter.push(e.id || e.className || e.tagName);
  });
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  const hitOk = !!hit && (hit === sh || sh.contains(hit));
  const pM = document.getElementById('pMenu');
  const parent = sh.parentElement;
  const pr = parent ? parent.getBoundingClientRect() : r;
  const insideParent = r.left >= pr.left - 1 && r.right <= pr.right + 1;
  return { exists: true, vis, text: sh.textContent.trim(), tag: sh.tagName, typ: sh.getAttribute('type'),
    rect: [r.x, r.y, r.width, r.height, r.right, r.bottom].map((v) => Math.round(v * 10) / 10), vw, vh,
    inView, clipped, inter, hitOk, fs: parseFloat(cs.fontSize), docScroll: document.documentElement.scrollHeight <= vh + 1,
    pMenuFit: pM.scrollHeight <= pM.clientHeight + 1 && pM.scrollWidth <= pM.clientWidth + 1, inFoot: !!sh.closest('.lfoot'),
    insideParent, acts: document.querySelectorAll('.lacts .btn').length, parent: parent ? parent.className : null };
}"""

META_JS = """(req) => {
  const out = {};
  for (const [attr, key] of req) {
    const s = attr === 'property' ? `meta[property="${key}"]` : `meta[name="${key}"]`;
    const e = document.querySelector(s);
    out[key] = e ? (e.getAttribute('content') || '') : null;
  }
  out.title = document.title;
  out.lang = document.documentElement.lang;
  return out;
}"""


class Runner:
    def __init__(self, base, shots, live=False):
        self.base = base.rstrip("/")
        self.shots = shots
        os.makedirs(shots, exist_ok=True)
        self.live = live
        self.results = []
        self.console = []

    # ---------- helpers ----------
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

    def wait_until(self, fn, timeout=6.0, interval=0.1):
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

    def open(self, browser, name, vw, vh, touch=False, init=None, perms=None):
        ctx = browser.new_context(viewport={"width": vw, "height": vh}, locale="ko-KR", has_touch=touch, is_mobile=touch, ignore_https_errors=True)
        if init:
            ctx.add_init_script(init)
        if perms:
            try:
                ctx.grant_permissions(perms, origin=self.base)
            except Exception as e:
                print("  ! grant_permissions failed:", e)
        page = ctx.new_page()
        page.on("console", lambda m: self.console.append((name, m.type, m.text)) if m.type == "error" else None)
        page.on("pageerror", lambda e: self.console.append((name, "pageerror", str(e))))
        page.goto(self.base + "/", wait_until="domcontentloaded", timeout=60000)
        page.wait_for_selector("#pMenu:not([hidden])", timeout=15000)
        page.wait_for_function("() => !!window.__tt && window.__tt.S && window.__tt.S.roomResolved", timeout=15000)
        return ctx, page

    def fetch_bytes(self, url):
        req = urllib.request.Request(url, headers={"User-Agent": "together-tetris-e2e/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, dict(r.headers), r.read()

    # ---------- A) 링크 미리보기 ----------
    def og_checks(self, page):
        m = page.evaluate(META_JS, META_REQ)
        missing = [k for _, k, _ in META_REQ if not m.get(k)]
        exact = all(m.get(k) == v for _, k, v in META_REQ if v is not None)
        title_ok = "같이 테트리스" in (m.get("og:title") or "")
        desc_ok = len(m.get("og:description") or "") >= 15
        self.check("A1) <head> OG/Twitter 메타 태그 — og:type·title·description·url·image·width 1200·height 630·twitter:card",
                   not missing and exact and title_ok and desc_ok and m.get("lang") == "ko",
                   {"missing": missing, "exact": exact, "og:title": m.get("og:title"), "og:url": m.get("og:url"),
                    "og:image": m.get("og:image"), "og:image:width": m.get("og:image:width"), "og:image:height": m.get("og:image:height"),
                    "twitter:card": m.get("twitter:card")})

        # og-image.png 실제 파일 (로컬·라이브 모두 HTTP 로 받아 확인)
        url = self.base + "/og-image.png"
        st, hdr, raw = self.fetch_bytes(url)
        ct = ""
        for k, v in hdr.items():
            if k.lower() == "content-type":
                ct = v
                break
        sig_ok = raw[:8] == b"\x89PNG\r\n\x1a\n"
        dims = None
        if sig_ok and len(raw) >= 24:
            w, h = struct.unpack(">II", raw[16:24])
            dims = (w, h)
        stats = {}
        bright_ratio, mean_lum, accent_ratio = 0.0, 0.0, 0.0
        try:
            from PIL import Image
            import io
            im = Image.open(io.BytesIO(raw)).convert("RGB")
            im_small = im.resize((240, 126))
            raw_rgb = im_small.tobytes()
            px = [(raw_rgb[i], raw_rgb[i + 1], raw_rgb[i + 2]) for i in range(0, len(raw_rgb), 3)]
            n = len(px)
            lum = [(0.2126 * r + 0.7152 * g + 0.0722 * b) for r, g, b in px]
            mean_lum = sum(lum) / n
            bright_ratio = sum(1 for v in lum if v > 120) / n
            accent_ratio = sum(1 for r, g, b in px if r > 190 and g > 140 and b < 140) / n  # 금빛(#ffc857) 계열
            stats = {"mean_lum": round(mean_lum, 1), "bright_ratio": round(bright_ratio, 3), "accent_ratio": round(accent_ratio, 3)}
        except Exception as e:
            stats = {"pil_error": str(e)}
        self.check("A2) GET /og-image.png → 200 OK · image/png · 1200×630 PNG · %d KB" % (len(raw) // 1024),
                   st == 200 and sig_ok and dims == (1200, 630) and "image/png" in ct.lower() and len(raw) > 20000,
                   {"status": st, "content_type": ct, "bytes": len(raw), "dims": dims})
        self.check("A3) og-image.png 내용 — 어두운 남색 바탕(평균 밝기<110) + 밝은 네온 픽셀/금빛 타이틀(>2%)",
                   dims == (1200, 630) and 15 <= stats.get("mean_lum", 0) <= 110 and stats.get("bright_ratio", 0) >= 0.02 and stats.get("accent_ratio", 0) >= 0.01,
                   stats)

        # sw.js 프리캐시 + version.json + BUILD 일치
        try:
            sw = self.fetch_bytes(self.base + "/sw.js")[2].decode("utf-8", "replace")
            ver = json.loads(self.fetch_bytes(self.base + "/version.json")[2].decode("utf-8"))
            cfg = self.fetch_bytes(self.base + "/src/config.js")[2].decode("utf-8", "replace")
            import re
            bm = re.search(r"export const BUILD = '([^']+)'", cfg)
            build = bm.group(1) if bm else ""
            cv = re.search(r"const CACHE_VERSION = 'together-tetris-([^']+)'", sw)
            cvv = cv.group(1) if cv else ""
            assets_ok = "'og-image.png'" in sw and "./src/ui/panels.js" in sw and "./api/lobby.js" in sw
            asset_files = re.search(r"const ASSETS = \[(.*?)\];", sw, re.S)
            og_in_assets = bool(asset_files and "'og-image.png'" in asset_files.group(1))
            self.check("A4) sw.js 프리캐시 ASSETS 에 og-image.png 포함 · CACHE_VERSION·BUILD·version.json v 일치 (%s)" % ver.get("v"),
                       assets_ok and og_in_assets and build == ver.get("v") and cvv == ver.get("v") and "og-image.png" in (ver.get("files") or []),
                       {"build": build, "cache": cvv, "version": ver.get("v"), "og_in_assets": og_in_assets})
        except Exception as e:
            self.check("A4) sw.js 프리캐시 ASSETS 에 og-image.png 포함 · CACHE_VERSION·BUILD·version.json v 일치", False, str(e))

    # ---------- B) 로비 레이아웃 ----------
    def layout_case(self, browser, label, vw, vh, touch, shot_name, expect_in_foot=True):
        ctx, page = self.open(browser, label, vw, vh, touch=touch)
        try:
            page.wait_for_timeout(350)
            info = page.evaluate(LAYOUT_JS)
            ok = (info.get("exists") and info["vis"] and "친구에게 공유하기" in info["text"] and info["typ"] == "button"
                  and info["inView"] and not info["clipped"] and not info["inter"] and info["hitOk"] and info["fs"] >= 11
                  and info["rect"][3] >= 30 - 0.5 and info["docScroll"] and info["pMenuFit"] and info["inFoot"] and info["insideParent"])
            self.check("B) %s %dx%d — #btnShare 표시·화면 안·겹침 0·클릭 가능·문서 넘침 0 (%s)" % (label, vw, vh, info.get("text")),
                       ok, {"rect": info.get("rect"), "inView": info.get("inView"), "clipped": info.get("clipped"), "inter": info.get("inter"),
                            "hitOk": info.get("hitOk"), "fs": info.get("fs"), "docScroll": info.get("docScroll"), "pMenuFit": info.get("pMenuFit"),
                            "inFoot": info.get("inFoot"), "acts": info.get("acts")})
            if shot_name:
                self.shot(page, shot_name)
            return info
        finally:
            ctx.close()

    # ---------- C) PC: 클립보드 복사 (실제 클립보드) ----------
    def clipboard_case(self, browser):
        ctx, page = self.open(browser, "PC복사", 1280, 800, touch=False, perms=["clipboard-read", "clipboard-write"],
                              init="() => { try { delete Navigator.prototype.share; } catch (e) {} try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) {} }")
        try:
            has_share = page.evaluate("() => typeof navigator.share === 'function'")
            # 클립보드에 이전 값(있다면) 지우기
            page.evaluate("async () => { try { await navigator.clipboard.writeText(''); } catch (e) {} }")
            page.click("#btnShare")
            toast = None
            res, _ = self.wait_until(lambda: (lambda t: t if (t and "링크를 복사했어요" in t) else None)(page.evaluate("() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; }")), timeout=3.0)
            toast = res
            clip = page.evaluate("async () => { try { return await navigator.clipboard.readText(); } catch (e) { return 'ERR:' + e.name; } }")
            self.shot(page, "share_toast_copy_1280x800.png")
            btn_text = page.evaluate("() => document.getElementById('btnShare').textContent.trim()")
            self.check("C1) PC(navigator.share 없음, share=%s) — 클릭 → 클립보드에 URL 복사 + '링크를 복사했어요!' 토스트" % has_share,
                       has_share is False and clip == SHARE_URL and bool(toast) and "친구에게 공유하기" in btn_text,
                       {"clip": clip, "toast": toast, "btn": btn_text})
            # 토스트 자동 숨김
            time.sleep(2.4)
            hidden = page.evaluate("() => document.getElementById('toast').hidden")
            self.check("C2) 복사 안내 토스트가 잠시 뒤 자동으로 사라짐", hidden is True, {"hidden": hidden})
        finally:
            ctx.close()

    # ---------- D) 클립보드 폴백 ----------
    def fallback_cases(self, browser):
        # D1: clipboard.writeText 거부 → execCommand('copy') 폴백
        init = """
        (() => {
          window.__clipCalls = 0; window.__execCalls = 0; window.__copied = null;
          try {
            Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { return { writeText: () => { window.__clipCalls++; return Promise.reject(new Error('denied')); } }; } });
          } catch (e) {}
          const orig = document.execCommand ? document.execCommand.bind(document) : null;
          document.execCommand = function (cmd) {
            if (cmd === 'copy') {
              window.__execCalls++;
              const ta = document.querySelector('textarea');
              window.__copied = ta ? ta.value : null;
              return true;
            }
            return orig ? orig(cmd) : false;
          };
          try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) {}
        })();
        """
        ctx, page = self.open(browser, "폴백exec", 1280, 800, touch=False, init=init)
        try:
            page.click("#btnShare")
            res, _ = self.wait_until(lambda: page.evaluate("() => { const t = document.getElementById('toast'); return t && !t.hidden && t.textContent; }"), timeout=3.0)
            st = page.evaluate("() => ({ clipCalls: window.__clipCalls, execCalls: window.__execCalls, copied: window.__copied, taLeft: document.querySelectorAll('textarea').length, active: document.activeElement && document.activeElement.id })")
            self.check("D1) clipboard.writeText 거부 → execCommand('copy') 폴백으로 같은 URL 복사 + 토스트 + 임시 textarea 정리",
                       res == "링크를 복사했어요!" and st["clipCalls"] == 1 and st["execCalls"] == 1 and st["copied"] == SHARE_URL and st["taLeft"] == 0,
                       {"toast": res, **st})
        finally:
            ctx.close()

        # D2: clipboard 도 없고 execCommand 도 실패 → 실패 안내 토스트(예외 없이)
        init2 = """
        (() => {
          try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { return undefined; } }); } catch (e) {}
          document.execCommand = function () { return false; };
          try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) {}
        })();
        """
        ctx, page = self.open(browser, "폴백실패", 1280, 800, touch=False, init=init2)
        try:
            page.click("#btnShare")
            res, _ = self.wait_until(lambda: page.evaluate("() => { const t = document.getElementById('toast'); return t && !t.hidden && t.textContent; }"), timeout=3.0)
            ta = page.evaluate("() => document.querySelectorAll('textarea').length")
            self.check("D2) 클립보드 API 없음 + execCommand 실패 → '링크를 복사하지 못했어요' 안내(예외 없음) · 임시 textarea 정리",
                       res == "링크를 복사하지 못했어요" and ta == 0, {"toast": res, "textarea": ta})
        finally:
            ctx.close()

    # ---------- E) 시스템 공유 시트 (모바일) ----------
    def web_share_case(self, browser):
        # E1: navigator.share 성공 → 인자 확인, 클립보드/토스트 없음 (390×844 터치)
        init = """
        (() => {
          window.__shared = null; window.__clipCalls = 0;
          try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { return { writeText: () => { window.__clipCalls++; return Promise.resolve(); } }; } }); } catch (e) {}
          Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: (data) => { window.__shared = data; return Promise.resolve(); } });
        })();
        """
        ctx, page = self.open(browser, "모바일공유", 390, 844, touch=True, init=init)
        try:
            page.tap("#btnShare")
            self.wait_until(lambda: page.evaluate("() => !!window.__shared"), timeout=3.0)
            page.wait_for_timeout(250)
            st = page.evaluate("() => ({ shared: window.__shared, clipCalls: window.__clipCalls, toastHidden: document.getElementById('toast').hidden, shareType: typeof navigator.share })")
            sh = st["shared"] or {}
            self.check("E1) 모바일 390×844 (navigator.share 지원) — 탭 → 시스템 공유 시트 호출 { title:'같이 테트리스', text, url }",
                       st["shareType"] == "function" and sh.get("title") == "같이 테트리스" and sh.get("url") == SHARE_URL
                       and isinstance(sh.get("text"), str) and len(sh.get("text", "")) >= 8,
                       st)
            self.check("E2) 공유 시트가 열렸을 때는 링크 복사/토스트를 하지 않음",
                       st["clipCalls"] == 0 and st["toastHidden"] is True, {"clipCalls": st["clipCalls"], "toastHidden": st["toastHidden"]})
        finally:
            ctx.close()

        # E3: 사용자가 공유 시트를 닫음(AbortError) → 조용히 끝 (토스트/복사/오류 없음)
        init_abort = """
        (() => {
          window.__clipCalls = 0; window.__shareCalls = 0;
          try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { return { writeText: () => { window.__clipCalls++; return Promise.resolve(); } }; } }); } catch (e) {}
          Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: () => { window.__shareCalls++; const e = new Error('cancel'); e.name = 'AbortError'; return Promise.reject(e); } });
        })();
        """
        ctx, page = self.open(browser, "공유취소", 390, 844, touch=True, init=init_abort)
        try:
            page.tap("#btnShare")
            page.wait_for_timeout(450)
            st = page.evaluate("() => ({ shareCalls: window.__shareCalls, clipCalls: window.__clipCalls, toastHidden: document.getElementById('toast').hidden, toast: document.getElementById('toast').textContent })")
            self.check("E3) 공유 시트 취소(AbortError) → 무시하고 조용히 끝(복사·토스트 없음)",
                       st["shareCalls"] == 1 and st["clipCalls"] == 0 and st["toastHidden"] is True, st)
        finally:
            ctx.close()

        # E4: navigator.share 가 다른 오류(NotAllowedError 등)로 거부 → 링크 복사로 대체 + 토스트
        init_fail = """
        (() => {
          window.__clipCalls = 0; window.__copied = null;
          try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { return { writeText: (t) => { window.__clipCalls++; window.__copied = t; return Promise.resolve(); } }; } }); } catch (e) {}
          Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: () => { const e = new Error('blocked'); e.name = 'NotAllowedError'; return Promise.reject(e); } });
        })();
        """
        ctx, page = self.open(browser, "공유실패폴백", 390, 844, touch=True, init=init_fail)
        try:
            page.tap("#btnShare")
            res, _ = self.wait_until(lambda: page.evaluate("() => { const t = document.getElementById('toast'); return t && !t.hidden && t.textContent; }"), timeout=3.0)
            st = page.evaluate("() => ({ clipCalls: window.__clipCalls, copied: window.__copied })")
            self.check("E4) navigator.share 가 NotAllowedError 등으로 실패 → 링크 복사로 대체 + '링크를 복사했어요!' 토스트",
                       res == "링크를 복사했어요!" and st["clipCalls"] == 1 and st["copied"] == SHARE_URL, {"toast": res, **st})
        finally:
            ctx.close()

    # ---------- run ----------
    def run(self):
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--autoplay-policy=no-user-gesture-required"])
            try:
                ctx, page = self.open(browser, "PC메타", 1280, 800, touch=False)
                try:
                    self.og_checks(page)
                finally:
                    ctx.close()
                self.layout_case(browser, "모바일", 390, 844, True, "lobby_mobile_390x844.png")
                self.layout_case(browser, "모바일", 360, 780, True, "lobby_mobile_360x780.png")
                self.layout_case(browser, "작은폰", 320, 568, True, "lobby_mobile_320x568.png")
                self.layout_case(browser, "가로폰", 844, 390, True, "lobby_landscape_844x390.png")
                self.layout_case(browser, "PC", 1280, 800, False, "lobby_pc_1280x800.png")
                self.layout_case(browser, "PC", 1920, 1080, False, "lobby_pc_1920x1080.png")
                self.clipboard_case(browser)
                self.fallback_cases(browser)
                self.web_share_case(browser)
            finally:
                browser.close()
        errs = [c for c in self.console if c[1] in ("error", "pageerror")]
        self.check("F1) 콘솔 오류 0 · pageerror 0", len(errs) == 0, errs[:5])
        passed = sum(1 for r in self.results if r["ok"])
        print("\n==== SHARE E2E 결과: %d/%d 통과 (%s) ====" % (passed, len(self.results), self.base))
        for r in self.results:
            print(("  [PASS] " if r["ok"] else "  [FAIL] ") + r["name"] + ((" — " + r["detail"]) if r["detail"] else ""))
        out = os.path.join(self.shots, "e2e_share_result.json")
        with open(out, "w", encoding="utf-8") as f:
            json.dump({"base": self.base, "passed": passed, "total": len(self.results), "results": self.results, "console_errors": errs[:20]}, f, ensure_ascii=False, indent=1)
        print("결과 저장:", out)
        return 0 if passed == len(self.results) else 1


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--shots", default=os.path.join(ROOT, "shots_share"))
    ap.add_argument("--live", action="store_true")
    a = ap.parse_args()
    sys.exit(Runner(a.base, a.shots, a.live).run())
