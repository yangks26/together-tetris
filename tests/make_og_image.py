#!/usr/bin/env python3
"""같이 테트리스 — 카톡/메신저 링크 미리보기 이미지(og-image.png, 1200×630) 생성기

  python3 tests/make_og_image.py            # products/together-tetris/og-image.png
  python3 tests/make_og_image.py out.png    # 다른 경로로 저장

같은 화면(HTML/CSS)을 Playwright Chromium 으로 1200×630 캡처한다.
게임과 같은 폰트(Jua·Noto Sans KR·DM Mono)와 색(--bg #0f1624·--accent #ffc857·피스 7색)을 쓴다.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = os.path.abspath(os.path.join(ROOT, "..", ".."))
if os.path.isdir(os.path.join(WS, ".pw", "browsers")):
    os.environ.setdefault("PLAYWRIGHT_BROWSERS_PATH", os.path.join(WS, ".pw", "browsers"))
_sysroot = os.path.join(WS, ".pw", "sysroot", "usr", "lib", "x86_64-linux-gnu")
if os.path.isdir(_sysroot):
    os.environ.setdefault("LD_LIBRARY_PATH", _sysroot)

from playwright.sync_api import sync_playwright  # noqa: E402

W, H = 1200, 630
COLS, ROWS = 10, 14

# 보드(아래 8줄 + 떠 있는 스택) — . 빈칸, i/o/t/s/z/j/l 피스 색
BOARD = [
    "..........",
    "..........",
    "..........",
    "..........",
    "......l...",
    "..j...l.z.",
    "..j.ttlzz.",
    ".sjlllozz.",
    ".sjiooozzs",
    "ssjiooszzi",
    "ssjiooszzi",
    "ssjiooszzi",
    "ssjiooszzi",
    "ssjiooszzi",
]
# 지금 떨어지는 블록(I 가로 4칸) — rows/cols
FALLING = [(3, 3, "i"), (3, 4, "i"), (3, 5, "i"), (3, 6, "i")]
GHOST = [(12, 3, "i"), (12, 4, "i"), (12, 5, "i"), (12, 6, "i")]

COL = {
    "i": ("#4cc9f0", "#a8e8fb", "#1689b3"),
    "o": ("#f6d55c", "#fff0b0", "#b8951f"),
    "t": ("#b388eb", "#e0c8ff", "#6f45b3"),
    "s": ("#5fd38d", "#b5f2cd", "#248f55"),
    "z": ("#ef6f6c", "#ffb9b7", "#a3302d"),
    "j": ("#5b8def", "#b6d0ff", "#234a9e"),
    "l": ("#f4a259", "#ffd3ae", "#a85a1b"),
}


def cell_div(x, y, ch, cls="", size=30):
    c, hi, lo = COL.get(ch, ("#3c4d70", "#6b7da3", "#1d2740"))
    return (
        '<i class="cell %s" style="left:%dpx;top:%dpx;--c:%s;--hi:%s;--lo:%s"></i>'
        % (cls, x * size, y * size, c, hi, lo)
    )


def board_html(size=30):
    out = []
    for y, row in enumerate(BOARD):
        for x, ch in enumerate(row):
            if ch != ".":
                out.append(cell_div(x, y, ch, "", size))
    for x, y, ch in GHOST:
        out.append(cell_div(x, y, ch, "ghost", size))
    for x, y, ch in FALLING:
        out.append(cell_div(x, y, ch, "falling", size))
    return "".join(out)


def tetromino(ch, cells, size=26, cls="float"):
    """작은 장식용 조각 — cells 는 (x,y) 목록"""
    w = (max(c[0] for c in cells) + 1) * size
    h = (max(c[1] for c in cells) + 1) * size
    inner = "".join(cell_div(x, y, ch, "", size) for x, y in cells)
    return '<div class="piece %s" style="width:%dpx;height:%dpx">%s</div>' % (cls, w, h, inner)


HTML = """<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=Jua&family=Noto+Sans+KR:wght@400;500;700;900&display=swap">
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1200px; height: 630px; overflow: hidden; }
body {
  position: relative; background: #0b1220;
  font-family: 'Noto Sans KR', sans-serif; color: #e9eef8;
}
/* 배경: 네이비 그라데이션 + 격자 + 네온 글로우 */
.bg { position: absolute; inset: 0;
  background:
    radial-gradient(620px 420px at 88% 38%, rgba(76,201,240,.20), transparent 68%),
    radial-gradient(520px 380px at 100% 100%, rgba(179,136,235,.22), transparent 70%),
    radial-gradient(560px 340px at 8% 0%, rgba(255,200,87,.13), transparent 72%),
    linear-gradient(155deg, #0c1424 0%, #101b30 48%, #0a1120 100%);
}
.grid { position: absolute; inset: 0; opacity: .55;
  background-image: linear-gradient(rgba(44,59,90,.42) 1px, transparent 1px), linear-gradient(90deg, rgba(44,59,90,.42) 1px, transparent 1px);
  background-size: 36px 36px;
  -webkit-mask-image: radial-gradient(900px 620px at 55% 50%, #000 30%, transparent 100%);
  mask-image: radial-gradient(900px 620px at 55% 50%, #000 30%, transparent 100%);
}
.frame { position: absolute; inset: 18px; border: 1px solid rgba(44,59,90,.9); border-radius: 26px; box-shadow: inset 0 0 90px rgba(0,0,0,.45); }
.frame::before, .frame::after { content: ''; position: absolute; width: 34px; height: 34px; border: 3px solid #ffc857; }
.frame::before { left: -1px; top: -1px; border-right: 0; border-bottom: 0; border-radius: 26px 0 0 0; }
.frame::after { right: -1px; bottom: -1px; border-left: 0; border-top: 0; border-radius: 0 0 26px 0; }

/* ---------- 왼쪽: 타이틀 ---------- */
.left { position: absolute; left: 78px; top: 84px; width: 660px; }
.chips { display: flex; align-items: center; gap: 10px; margin-bottom: 26px; }
.online { font-family: 'DM Mono', monospace; font-size: 17px; letter-spacing: .18em; color: #ffc857; padding: 5px 12px 5px 14px;
  border: 1.5px solid rgba(255,200,87,.55); border-radius: 9px; background: rgba(255,200,87,.08); }
.live { display: inline-flex; align-items: center; gap: 8px; font-size: 18px; font-weight: 700; color: #e9eef8; padding: 6px 14px;
  border: 1px solid #2c3b5a; border-radius: 999px; background: rgba(23,33,54,.8); }
.live i { width: 9px; height: 9px; border-radius: 50%; background: #5fd38d; box-shadow: 0 0 10px #5fd38d; }
h1 { font-family: 'Jua', 'Noto Sans KR', sans-serif; font-weight: 400; font-size: 128px; line-height: .98; letter-spacing: .01em; white-space: nowrap; }
h1 .a { color: #ffffff; text-shadow: 0 4px 0 rgba(0,0,0,.35), 0 0 26px rgba(255,255,255,.18); }
h1 .b { color: #ffc857; text-shadow: 0 4px 0 #7a5a12, 0 0 34px rgba(255,200,87,.5); }
.sub { margin-top: 28px; font-size: 33px; font-weight: 900; letter-spacing: -.01em; color: #ffffff; }
.sub em { font-style: normal; color: #ffc857; }
.sub2 { margin-top: 10px; font-size: 21px; font-weight: 500; color: #93a3c0; letter-spacing: .01em; }
.url { position: absolute; left: 78px; bottom: 74px; display: flex; align-items: center; gap: 12px; }
.play { display: inline-flex; align-items: center; gap: 8px; height: 52px; padding: 0 24px; border-radius: 14px; background: linear-gradient(180deg, #ffd978, #ffb627);
  color: #2b1e00; font-family: 'Jua', sans-serif; font-size: 26px; box-shadow: 0 8px 24px rgba(255,182,39,.35); }
.addr { font-family: 'DM Mono', monospace; font-size: 23px; color: #e9eef8; padding: 0 4px; border-bottom: 2px dashed rgba(255,200,87,.55); }

/* ---------- 오른쪽: 보드 ---------- */
.boardwrap { position: absolute; right: 88px; top: 76px; width: 300px; height: 420px; transform: rotate(4deg); }
.boardglow { position: absolute; inset: -46px; border-radius: 50px;
  background: radial-gradient(closest-side, rgba(76,201,240,.42), rgba(179,136,235,.18) 55%, transparent 100%);
  filter: blur(10px); }
.board { position: absolute; inset: 0; border-radius: 18px; background: #0a101c; border: 3px solid #35507f;
  box-shadow: 0 0 0 1px #0a101c, 0 24px 60px rgba(0,0,0,.6), 0 0 42px rgba(76,201,240,.35), inset 0 0 46px rgba(0,0,0,.7);
  overflow: hidden; }
.board::before { content: ''; position: absolute; inset: 0;
  background-image: linear-gradient(rgba(20,31,53,.95) 1px, transparent 1px), linear-gradient(90deg, rgba(20,31,53,.95) 1px, transparent 1px);
  background-size: 30px 30px; }
.cell { position: absolute; width: 30px; height: 30px; border-radius: 5px;
  background: linear-gradient(180deg, var(--hi) 0%, var(--c) 30%, var(--lo) 100%);
  box-shadow: inset 2px 2px 0 rgba(255,255,255,.35), inset -2px -2px 0 rgba(0,0,0,.28), 0 0 10px color-mix(in srgb, var(--c) 55%, transparent);
  border: 1px solid rgba(10,16,28,.7); }
.cell.ghost { background: transparent; border: 2px dashed rgba(76,201,240,.75); box-shadow: none; }
.cell.falling { z-index: 3; background: linear-gradient(180deg, #ffffff 0%, #b9f0ff 26%, #4cc9f0 60%, #1689b3 100%);
  box-shadow: inset 2px 2px 0 rgba(255,255,255,.6), inset -2px -2px 0 rgba(0,0,0,.25), 0 0 22px rgba(76,201,240,.95), 0 0 46px rgba(76,201,240,.5); }

/* 떠 있는 장식 조각 */
.piece { position: absolute; filter: drop-shadow(0 8px 18px rgba(0,0,0,.5)); }
.piece .cell { position: absolute; }
.p1 { left: 746px; top: 20px; transform: rotate(-14deg) scale(.78); opacity: .92; }
.p2 { left: 1116px; top: 508px; transform: rotate(18deg) scale(.9); opacity: .92; }
.p3 { left: 1004px; top: 16px; transform: rotate(10deg) scale(.72); opacity: .85; }
.p4 { left: 718px; top: 512px; transform: rotate(-8deg) scale(.86); opacity: .9; }

/* PRO 배지 */
.pro { position: absolute; right: 386px; top: 52px; transform: rotate(-8deg); z-index: 5;
  font-family: 'Jua', sans-serif; font-size: 24px; color: #2b1e00; padding: 5px 16px 6px; border-radius: 999px;
  background: linear-gradient(180deg, #ffe9a6, #ffb627); box-shadow: 0 0 0 2px #fff3cc, 0 8px 22px rgba(255,182,39,.5); }
</style></head>
<body>
<div class="bg"></div><div class="grid"></div><div class="frame"></div>
<div class="left">
  <div class="chips"><span class="online">ONLINE</span><span class="live"><i></i>친구와 같이 하는 테트리스</span></div>
  <h1><span class="a">같이</span> <span class="b">테트리스</span></h1>
  <p class="sub"><em>AI PRO 대전</em> · 실시간 멀티 대전</p>
  <p class="sub2">혼자 기본전 · 아이템전 · 방 코드로 친구 초대</p>
</div>
<div class="url"><span class="play">▶ 지금 플레이</span><span class="addr">together-tetris.vercel.app</span></div>
<div class="boardwrap">
  <div class="boardglow"></div>
  <div class="board">%BOARD%</div>
</div>
<div class="pro">AI PRO</div>
%PIECES%
</body></html>
"""


def build_html():
    pieces = "".join([
        tetromino("t", [(0, 0), (1, 0), (2, 0), (1, 1)], 26).replace('class="piece float"', 'class="piece p1"'),
        tetromino("l", [(0, 0), (0, 1), (0, 2), (1, 2)], 26).replace('class="piece float"', 'class="piece p2"'),
        tetromino("s", [(0, 0), (1, 0), (1, 1), (2, 1)], 26).replace('class="piece float"', 'class="piece p3"'),
        tetromino("z", [(1, 0), (2, 0), (0, 1), (1, 1)], 26).replace('class="piece float"', 'class="piece p4"'),
    ])
    return HTML.replace("%BOARD%", board_html(30)).replace("%PIECES%", pieces)


def main():
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, "og-image.png")
    out = os.path.abspath(out)
    html = build_html()
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        pg = b.new_page(viewport={"width": W, "height": H}, device_scale_factor=1)
        pg.set_content(html, wait_until="networkidle")
        pg.evaluate("() => document.fonts.ready")
        pg.wait_for_timeout(300)
        fonts = pg.evaluate("() => ({ jua: document.fonts.check('100px Jua'), noto: document.fonts.check('30px \\'Noto Sans KR\\''), status: document.fonts.status })")
        print("fonts:", fonts)
        pg.screenshot(path=out, clip={"x": 0, "y": 0, "width": W, "height": H})
        b.close()
    print("saved", out, os.path.getsize(out), "bytes")


if __name__ == "__main__":
    main()
