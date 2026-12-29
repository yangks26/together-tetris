// 같이 테트리스 — 발사·착탄·보드 충격 이펙트 오버레이 (포인터 이벤트 없음 · 레이아웃 높이에 영향 없음)
// 모든 순간 연출은 뷰포트 고정 캔버스(#fxcv, position:fixed; pointer-events:none) 위에 그리고,
// 보드/상대 카드 흔들림은 transform 애니메이션(WAAPI)으로만 처리해 리플로우를 만들지 않는다.
import { COLS, ROWS, ITEMS } from '../config.js';
import { S, el, ui } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';

const C = {
  red: [240, 80, 77], blue: [61, 139, 255], cyan: [76, 201, 240], gold: [255, 200, 87], white: [255, 255, 255],
  orange: [255, 150, 60], yellow: [255, 224, 110], purple: [179, 136, 235], magenta: [200, 120, 255],
  teal: [110, 230, 210], green: [95, 211, 141], ink: [6, 9, 16], gray: [150, 165, 190]
};
const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';
const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '')); if (!m) return C.gold; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rnd = (a, b) => a + Math.random() * (b - a);

let cv = null, ctx = null, vw = 0, vh = 0, dpr = 1;
let parts = [], rings = [], beams = [], bands = [], drawnLast = false;
const MAX_PARTS = 260, MAX_RINGS = 28, MAX_BEAMS = 16, MAX_BANDS = 8;
const log = [];

function rec(kind, d) {
  const e = Object.assign({ kind, t: Math.round(performance.now()) }, d || {});
  log.push(e); if (log.length > 96) log.shift();
}

function resize() {
  if (!cv) return;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  vw = window.innerWidth || document.documentElement.clientWidth || 360;
  vh = window.innerHeight || document.documentElement.clientHeight || 640;
  const w = Math.round(vw * dpr), h = Math.round(vh * dpr);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

export function initFx() {
  if (cv) return;
  try {
    cv = document.createElement('canvas');
    cv.id = 'fxcv'; cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv);
    ctx = cv.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  } catch (e) { cv = null; ctx = null; }
}

// ---------- geometry ----------
function fallbackBoard() { return { left: vw / 2 - 80, top: vh / 2 - 150, width: 160, height: 300, right: vw / 2 + 80, bottom: vh / 2 + 150 }; }
function boardRect() {
  const r = el.cv && el.cv.getBoundingClientRect ? el.cv.getBoundingClientRect() : null;
  return r && r.width > 2 && r.height > 2 ? r : fallbackBoard();
}
function boardGeo() {
  const r = boardRect();
  return { r, x: r.left, y: r.top, cw: r.width / COLS, ch: r.height / ROWS, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
}
function slotEl(i) { return (el.slots && i !== undefined && i !== null && el.slots[i]) || null; }
function rivalBox(peer) { try { return (ui.rivalEl && ui.rivalEl(peer)) || null; } catch (e) { return null; } }
function centerOf(r) { return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

// ---------- primitives ----------
function addParts(arr) {
  for (const p of arr) parts.push(p);
  if (parts.length > MAX_PARTS) parts.splice(0, parts.length - MAX_PARTS);
}
function addRing(x, y, vr, life, c, lw) {
  rings.push({ x, y, r: 2, vr, life, max: life, c, lw: lw || 3 });
  if (rings.length > MAX_RINGS) rings.shift();
}
function addBand(x, y, w, h, dur, c) {
  bands.push({ x, y, w, h, t: 0, dur, c });
  if (bands.length > MAX_BANDS) bands.shift();
}
function sparks(x, y, n, c, spd, size, opts) {
  opts = opts || {};
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = opts.angle !== undefined ? opts.angle + rnd(-(opts.spread || Math.PI), (opts.spread || Math.PI)) : rnd(0, Math.PI * 2);
    const v = rnd(spd * 0.35, spd);
    out.push({
      x: x + rnd(-2, 2), y: y + rnd(-2, 2), vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: rnd(0.28, opts.life || 0.6), max: opts.life || 0.6, size: size * rnd(0.6, 1.3), c,
      kind: opts.kind || 'spark', g: opts.g === undefined ? 380 : opts.g, drag: opts.drag === undefined ? 1.6 : opts.drag
    });
  }
  return out;
}
function shards(x, y, n, c, spd, size) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = rnd(0, Math.PI * 2), v = rnd(spd * 0.3, spd);
    out.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - spd * 0.25, life: rnd(0.35, 0.7), max: 0.7, size: size * rnd(0.6, 1.2), c, kind: 'shard', rot: rnd(0, 6.28), vr: rnd(-9, 9), g: 620, drag: 1.1 });
  }
  return out;
}

function anim(elc, kf, dur, opt) {
  if (!elc) return;
  try { if (elc.animate) { elc.animate(kf, Object.assign({ duration: dur, easing: 'ease-out' }, opt || {})); return; } } catch (e) {}
  try {
    elc.classList.remove('fx-shake'); void elc.offsetWidth; elc.classList.add('fx-shake');
    clearTimeout(elc.__fxT); elc.__fxT = setTimeout(() => elc.classList.remove('fx-shake'), dur);
  } catch (e) {}
}
const SHAKE_SM = [{ transform: 'translate(0,0)' }, { transform: 'translate(-4px,3px) rotate(-.4deg)' }, { transform: 'translate(4px,-2px) rotate(.4deg)' }, { transform: 'translate(-2px,1px)' }, { transform: 'translate(0,0)' }];
const SHAKE_LG = [{ transform: 'translate(0,0)' }, { transform: 'translate(-8px,5px) rotate(-1deg)' }, { transform: 'translate(7px,-5px) rotate(1deg)' }, { transform: 'translate(-5px,3px) rotate(-.5deg)' }, { transform: 'translate(3px,-2px)' }, { transform: 'translate(0,0)' }];
function shakeStage(power) {
  const p = power || 1;
  anim(el.well, p >= 1.4 ? SHAKE_LG : SHAKE_SM, p >= 1.4 ? 440 : 320);
  return p;
}
function shakeRival(box, power) {
  if (!box) return;
  anim(box, (power || 1) >= 1.4 ? SHAKE_LG : SHAKE_SM, 360);
}
function pulseSlot(i, c) {
  const b = slotEl(i); if (!b) return;
  try {
    if (b.animate) b.animate([
      { transform: 'scale(1)', boxShadow: '0 0 0 0 ' + rgba(c || C.gold, 0.9) },
      { transform: 'scale(1.12)', boxShadow: '0 0 16px 5px ' + rgba(c || C.gold, 0.8) },
      { transform: 'scale(1)', boxShadow: '0 0 0 0 ' + rgba(c || C.gold, 0) }
    ], { duration: 300, easing: 'ease-out' });
  } catch (e) {}
}

// ---------- 공개 이펙트 ----------
function fire(slotIdx, peer, id, boost, delay, onHit) {
  initFx();
  if (!ctx) return false;
  resize();
  const sb = slotEl(slotIdx);
  const sr = sb ? sb.getBoundingClientRect() : null;
  const from = sr && sr.width > 2 ? centerOf(sr) : null;
  const g = boardGeo();
  const p0 = from || { x: g.cx, y: g.y + g.ch * 4 };
  const box = rivalBox(peer);
  const tr = box ? (box.querySelector('canvas') || box).getBoundingClientRect() : null;
  const p1 = tr && tr.width > 2 ? centerOf(tr) : { x: g.cx, y: Math.max(24, g.y - 26) };
  const dist = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  const dur = Math.max(130, Math.min(300, dist * 0.5));
  const ic = ITEMS[id] ? hexRgb(ITEMS[id].color) : C.gold;
  const col = boost ? C.gold : ic;
  if (beams.length >= MAX_BEAMS) beams.shift();
  beams.push({ x0: p0.x, y0: p0.y, x1: p1.x, y1: p1.y, t: -(delay || 0), dur, c: col, w: boost ? 6 : 4.5, boost: !!boost, onHit, hitDone: false, peer, id, box });
  sfx('beam'); pulseSlot(slotIdx, col);
  rec('fire', { id, peer, boost: !!boost });
  return true;
}

function fireHit(b) {
  const box = b.box && b.box.isConnected ? b.box : rivalBox(b.peer);
  shakeRival(box, b.boost ? 1.5 : 1);
  if (box) {
    try { box.animate([{ filter: 'brightness(2.6) saturate(1.6) drop-shadow(0 0 10px ' + rgba(b.c, 0.9) + ')' }, { filter: 'brightness(1)' }], { duration: 420, easing: 'ease-out' }); } catch (e) {}
  }
  addRing(b.x1, b.y1, 420, 0.42, b.c, b.boost ? 4 : 3);
  addRing(b.x1, b.y1, 240, 0.34, C.white, 2);
  addParts(sparks(b.x1, b.y1, b.boost ? 26 : 16, b.c, 460, 3.2, { life: 0.5 }));
  addParts(sparks(b.x1, b.y1, 6, C.white, 300, 2.4, { life: 0.32 }));
  sfx('hit'); buzz(b.boost ? 40 : 18);
  rec('cardHit', { id: b.id, peer: b.peer, boost: b.boost });
}

// 내 보드가 공격 아이템에 맞았을 때: 흔들림 + 아이템별 전용 연출·사운드
function boardHit(id, boost) {
  initFx();
  if (!ctx) return;
  resize();
  const g = boardGeo();
  shakeStage(boost ? 1.5 : 1.05);
  rec('boardHit', { id, boost: !!boost });
  const c = ITEMS[id] ? hexRgb(ITEMS[id].color) : C.red;
  if (id === 1) {                     // 쓰레기: 아래쪽 먼지·파편
    addParts(shards(g.cx, g.y + g.r.height * 0.86, 14, C.gray, 340, Math.max(4, g.cw * 0.5)));
    addRing(g.cx, g.y + g.r.height * 0.92, 300, 0.36, C.red, 3);
  } else if (id === 2) {              // 가속: 주황 스피드라인
    sfx('fast');
    const arr = [];
    for (let i = 0; i < 18; i++) arr.push({ x: g.x + rnd(g.cw, g.r.width - g.cw), y: g.y + rnd(0, g.r.height * 0.7), vx: 0, vy: rnd(500, 950), life: rnd(0.25, 0.5), max: 0.5, size: rnd(2, 4), c: i % 2 ? C.orange : C.yellow, kind: 'streak', g: 0, drag: 0 });
    addParts(arr);
    addRing(g.cx, g.cy, 520, 0.45, C.orange, 3);
  } else if (id === 3) {              // 반전: 보라/마젠타 파동
    sfx('rev');
    addRing(g.cx, g.cy, 520, 0.5, C.magenta, 4);
    addRing(g.cx, g.cy, 360, 0.42, C.purple, 3);
    addParts(sparks(g.cx, g.cy, 18, C.magenta, 380, 3, { life: 0.5 }));
  } else if (id === 4) {              // 먹물: 검은 방울이 튀어 번짐
    sfx('ink');
    for (let i = 0; i < 12; i++) {
      addParts([{ x: g.x + rnd(0, g.r.width), y: g.y + rnd(g.r.height * 0.35, g.r.height * 0.95), vx: rnd(-30, 30), vy: rnd(40, 140), life: rnd(0.35, 0.6), max: 0.6, size: rnd(6, 20), c: C.ink, kind: 'blot', g: 120, drag: 2 }]);
    }
    addRing(g.cx, g.y + g.r.height * 0.55, 380, 0.4, C.purple, 3);
  } else if (id === 5) {              // 나쁜블록: 보라 조각
    sfx('bad');
    addParts(shards(g.cx, g.cy, 16, C.purple, 400, Math.max(4, g.cw * 0.55)));
    addRing(g.cx, g.cy, 380, 0.4, C.purple, 3);
  } else if (id === 9) {              // 회오리: 소용돌이 파편 + 회전 링
    sfx('swirl');
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, 6.28), r = rnd(0.2, 1) * g.r.width * 0.5;
      addParts([{ x: g.cx + Math.cos(a) * r, y: g.cy + Math.sin(a) * r * 1.5, vx: -Math.sin(a) * 380, vy: Math.cos(a) * 380, life: rnd(0.4, 0.7), max: 0.7, size: rnd(2, 4), c: i % 2 ? C.cyan : C.white, kind: 'spark', g: 0, drag: 0.4 }]);
    }
    addRing(g.cx, g.cy, 480, 0.55, C.cyan, 4);
    addRing(g.cx, g.cy, 300, 0.45, C.white, 2);
  } else if (id === 10) {             // 회전잠금: 붉은 금속 파동
    sfx('lockrot');
    addRing(g.cx, g.y + g.ch * 3.2, 420, 0.45, C.red, 4);
    addParts(sparks(g.cx, g.y + g.ch * 3.2, 16, C.red, 340, 3, { life: 0.45 }));
  } else if (id === 13) {             // 시한폭탄: 보드 위에 붉은 불씨가 튀며 심긴다
    sfx('tbplant');
    addRing(g.cx, g.cy, 460, 0.45, c, 4);
    addRing(g.cx, g.cy, 300, 0.36, C.orange, 3);
    addParts(sparks(g.cx, g.cy, 20, c, 400, 3.2, { life: 0.55 }));
    addParts(sparks(g.cx, g.cy, 10, C.orange, 300, 2.6, { life: 0.45 }));
  }
}

// ---------- 시한폭탄(13) 전용 이펙트 ----------
function tbCell(x, y) {
  const g = boardGeo();
  return { g, X: g.x + (x + 0.5) * g.cw, Y: g.y + (y + 0.5) * g.ch, cell: Math.max(g.cw, g.ch) };
}
function tbPlant(x, y) {             // 블록 칸에 시한폭탄이 박히는 순간: 붉은 링 + 불꽃 스파크
  initFx(); if (!ctx) return; resize();
  const { X, Y, cell } = tbCell(x, y);
  addRing(X, Y, cell * 9, 0.4, C.red, 3.5);
  addRing(X, Y, cell * 5, 0.32, C.orange, 2.5);
  addParts(sparks(X, Y, 16, C.orange, cell * 8, 2.8, { life: 0.45 }));
  addParts(sparks(X, Y, 8, C.red, cell * 6, 2.4, { life: 0.4 }));
  rec('tbPlant', { x, y });
}
function tbDefuse(x, y) {            // 해체: 청록 빛이 번지며 불씨가 사그라든다
  initFx(); if (!ctx) return; resize();
  const { X, Y, cell } = tbCell(x, y);
  addRing(X, Y, cell * 8, 0.4, C.teal, 3);
  addRing(X, Y, cell * 5, 0.32, C.white, 2);
  parts.push({ x: X, y: Y, vx: 0, vy: 0, life: 0.26, max: 0.26, size: cell * 1.2, c: C.teal, kind: 'flash', g: 0, drag: 0 });
  addParts(sparks(X, Y, 16, C.teal, cell * 6, 2.6, { life: 0.5, g: -60 }));
  rec('tbDefuse', { x, y });
}
function tbBoom(x, y) {              // 폭발: 붉은 충격파 + 불꽃·파편 + 화면 흔들림
  initFx(); if (!ctx) return; resize();
  const { g, X, Y, cell } = tbCell(x, y);
  addRing(X, Y, cell * 22, 0.55, C.red, 6);
  addRing(X, Y, cell * 14, 0.45, C.orange, 4);
  addRing(X, Y, cell * 8, 0.36, C.yellow, 3);
  parts.push({ x: X, y: Y, vx: 0, vy: 0, life: 0.2, max: 0.2, size: cell * 2.8, c: C.orange, kind: 'flash', g: 0, drag: 0 });
  addParts(sparks(X, Y, 46, C.red, cell * 16, 3.4, { life: 0.65, g: 320 }));
  addParts(sparks(X, Y, 24, C.orange, cell * 11, 3, { life: 0.55, g: 420 }));
  addParts(shards(X, Y, 14, C.gray, cell * 10, Math.max(4, g.cw * 0.42)));
  try { el.well && el.well.animate([{ filter: 'brightness(2.2)' }, { filter: 'brightness(1)' }], { duration: 340, easing: 'ease-out' }); } catch (e) {}
  shakeStage(1.8);
  rec('tbBoom', { x, y });
}

function lockDenied() {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  rec('lockDenied');
  addRing(g.cx, g.y + g.ch * 3.2, 300, 0.28, C.red, 3);
  anim(el.well, [{ transform: 'translate(0,0)' }, { transform: 'translate(-3px,0)' }, { transform: 'translate(3px,0)' }, { transform: 'translate(0,0)' }], 180);
}

function sweep() {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  const y = g.r.top + g.r.height - 2 * g.ch;
  addBand(g.r.left, y, g.r.width, 2 * g.ch, 460, C.white);
  addBand(g.r.left, y, g.r.width, 2 * g.ch, 360, C.cyan);
  addRing(g.cx, y + g.ch, 520, 0.42, C.white, 3);
  addParts(sparks(g.cx, y + g.ch, 22, C.white, 420, 3, { life: 0.5, g: 300 }));
  addParts(shards(g.cx, y + g.ch, 10, C.cyan, 360, Math.max(4, g.cw * 0.45)));
  sfx('sweep');
  rec('sweep');
}

function shieldOn() {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  addRing(g.cx, g.cy, 560, 0.55, C.blue, 4);
  addRing(g.cx, g.cy, 380, 0.45, C.cyan, 3);
  addParts(sparks(g.cx, g.cy, 20, C.blue, 380, 3, { life: 0.55 }));
  sfx('shield', { on: true });
  rec('shieldOn');
}

function shieldBlock() {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  addRing(g.cx, g.cy, 700, 0.55, C.blue, 5);
  addRing(g.cx, g.cy, 460, 0.45, C.cyan, 3);
  addRing(g.cx, g.cy, 280, 0.35, C.white, 2);
  addParts(sparks(g.cx, g.cy, 28, C.blue, 520, 3.4, { life: 0.55 }));
  addParts(sparks(g.cx, g.cy, 10, C.white, 360, 2.4, { life: 0.4 }));
  try { el.well && el.well.animate([{ filter: 'brightness(1.9) drop-shadow(0 0 10px rgba(61,139,255,.9))' }, { filter: 'brightness(1)' }], { duration: 460, easing: 'ease-out' }); } catch (e) {}
  rec('shieldBlock');
}

function garbageLanded(k) {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  shakeStage(1);
  addParts(sparks(g.cx, g.y + g.r.height - g.ch, 16, C.gray, 340, Math.max(3, g.cw * 0.35), { life: 0.45, angle: -Math.PI / 2, spread: 1.1 }));
  addParts(shards(g.cx, g.y + g.r.height * 0.9, 8, C.gray, 300, Math.max(4, g.cw * 0.4)));
  addRing(g.cx, g.y + g.r.height - g.ch, 320, 0.32, C.red, 3);
  rec('garbageLanded', { k });
}

function boom(cx, cy, removed) {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  const X = g.x + (cx + 0.5) * g.cw, Y = g.y + (cy + 0.5) * g.ch;
  const cell = Math.max(g.cw, g.ch);
  addRing(X, Y, cell * 20, 0.5, C.gold, 5);
  addRing(X, Y, cell * 13, 0.42, C.white, 3);
  addRing(X, Y, cell * 8, 0.34, C.orange, 4);
  parts.push({ x: X, y: Y, vx: 0, vy: 0, life: 0.18, max: 0.18, size: cell * 2.4, c: C.yellow, kind: 'flash', g: 0, drag: 0 });
  addParts(sparks(X, Y, 44, C.gold, cell * 15, 3.4, { life: 0.65, g: 320 }));
  addParts(sparks(X, Y, 22, C.orange, cell * 10, 3, { life: 0.55, g: 420 }));
  addParts(shards(X, Y, 12, C.gray, cell * 10, cell * 0.42));
  try { el.well && el.well.animate([{ filter: 'brightness(2.1)' }, { filter: 'brightness(1)' }], { duration: 320, easing: 'ease-out' }); } catch (e) {}
  shakeStage(1.7);
  rec('boom', { cx, cy, removed: removed || 0 });
}

function rush() {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  const arr = [];
  for (let i = 0; i < 14; i++) {
    const x = g.x + g.cw * (0.5 + Math.floor(rnd(0, COLS)));
    arr.push({ x, y: g.y + rnd(g.r.height * 0.2, g.r.height), vx: 0, vy: rnd(-880, -480), life: rnd(0.35, 0.62), max: 0.62, size: rnd(3, 7), c: i % 3 ? C.cyan : C.white, kind: 'streak', g: 0, drag: 0.2 });
  }
  addParts(arr);
  addRing(g.cx, g.cy, 620, 0.5, C.cyan, 4);
  addRing(g.cx, g.cy, 380, 0.4, C.white, 2);
  try {
    for (const c of [el.cvNext, el.cv]) if (c && c.animate) c.animate([{ filter: 'brightness(1.9) drop-shadow(0 0 8px rgba(76,201,240,.95))' }, { filter: 'brightness(1)' }], { duration: 520, easing: 'ease-out' });
  } catch (e) {}
  sfx('rush');
  rec('rush');
}

function fuse() {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  addParts(sparks(g.cx, g.cy, 14, C.orange, 300, 3, { life: 0.45 }));
  addRing(g.cx, g.cy, 380, 0.36, C.orange, 3);
  try { if (el.cv && el.cv.animate) el.cv.animate([{ filter: 'brightness(1.5)' }, { filter: 'brightness(1)' }], { duration: 260 }); } catch (e) {}
  sfx('fuse');
  rec('fuse');
}

function cast(id) {
  initFx(); if (!ctx) return; resize();
  const g = boardGeo();
  if (id === 8) {
    sfx('slow');
    addRing(g.cx, g.cy, 420, 0.5, C.teal, 3);
    addParts(sparks(g.cx, g.cy, 14, C.teal, 200, 3, { life: 0.6, g: -40 }));
  }
  rec('cast', { id });
}

// ---------- 프레임 루프 ----------
export function fxTick(dt) {
  if (!cv || !ctx) return;
  if (cv.width !== Math.round(vw * dpr) || cv.height !== Math.round(vh * dpr)) resize();
  const dms = Math.max(0, Math.min(60, dt || 16));
  const ds = dms / 1000;
  const active = beams.length || rings.length || parts.length || bands.length || drawnLast;
  if (!active) return;
  ctx.clearRect(0, 0, vw, vh);
  drawnLast = false;

  // 1) 빔 (발사 → 착탄)
  for (const b of beams) {
    if (b.t < 0) { b.t += dms; continue; }
    b.t += dms;
    const p = Math.min(1, b.t / b.dur);
    const e = 1 - (1 - p) * (1 - p);
    const hx = b.x0 + (b.x1 - b.x0) * e, hy = b.y0 + (b.y1 - b.y0) * e;
    const te = Math.max(0, e - 0.38);
    const tx = b.x0 + (b.x1 - b.x0) * te, ty = b.y0 + (b.y1 - b.y0) * te;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(b.c, 0.25); ctx.lineWidth = b.w * 2.8;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    const grd = ctx.createLinearGradient(tx, ty, hx, hy);
    grd.addColorStop(0, rgba(b.c, 0)); grd.addColorStop(1, rgba(b.c, 0.98));
    ctx.strokeStyle = grd; ctx.lineWidth = b.w;
    ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
    ctx.fillStyle = rgba(b.c, 0.85); ctx.beginPath(); ctx.arc(hx, hy, b.w * 1.7, 0, 6.283); ctx.fill();
    ctx.fillStyle = rgba(C.white, 0.98); ctx.beginPath(); ctx.arc(hx, hy, b.w * 0.85, 0, 6.283); ctx.fill();
    ctx.restore();
    if (Math.random() < 0.7) parts.push({ x: hx + rnd(-3, 3), y: hy + rnd(-3, 3), vx: rnd(-60, 60), vy: rnd(-60, 60), life: 0.2, max: 0.2, size: 2.2, c: b.c, kind: 'dot', g: 0, drag: 3 });
    if (p >= 1) {
      if (!b.hitDone) { b.hitDone = true; fireHit(b); if (b.onHit) { try { b.onHit(); } catch (e) {} } }
      b.dead = true;
    }
  }
  beams = beams.filter((b) => !b.dead);

  // 2) 충격파 링
  for (const r of rings) {
    r.life -= ds; if (r.life <= 0) continue;
    const k = 1 - r.life / r.max;
    r.r += r.vr * ds * (1 - k * 0.55);
    ctx.save();
    ctx.strokeStyle = rgba(r.c, Math.max(0, r.life / r.max) * 0.9);
    ctx.lineWidth = r.lw * (1 - k * 0.6);
    ctx.beginPath(); ctx.arc(r.x, r.y, Math.max(1, r.r), 0, 6.283); ctx.stroke();
    ctx.restore();
  }
  rings = rings.filter((r) => r.life > 0);

  // 3) 흰 스윕 밴드 (청소)
  for (const b of bands) {
    b.t += dms; if (b.t >= b.dur) continue;
    const p = b.t / b.dur;
    const a = (1 - p) * 0.85;
    const grd = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
    grd.addColorStop(0, rgba(b.c, 0)); grd.addColorStop(0.45, rgba(b.c, a)); grd.addColorStop(1, rgba(b.c, 0));
    ctx.fillStyle = grd; ctx.fillRect(b.x, b.y, b.w, b.h);
    const lx = b.x + b.w * p;
    ctx.fillStyle = rgba(C.white, a);
    ctx.fillRect(lx - 10, b.y, 20, b.h);
  }
  bands = bands.filter((b) => b.t < b.dur);

  // 4) 파티클
  for (const p of parts) {
    p.life -= ds; if (p.life <= 0) continue;
    if (p.drag) { const d = Math.max(0, 1 - p.drag * ds); p.vx *= d; p.vy *= d; }
    if (p.g) p.vy += p.g * ds;
    p.x += p.vx * ds; p.y += p.vy * ds;
    if (p.vr) p.rot += p.vr * ds;
    const a = Math.max(0, Math.min(1, p.life / p.max));
    ctx.save();
    if (p.kind === 'spark' || p.kind === 'streak') {
      const len = p.kind === 'streak' ? Math.max(p.size * 3, Math.hypot(p.vx, p.vy) * 0.035) : Math.max(2, Math.hypot(p.vx, p.vy) * 0.035);
      const ux = p.vx || 0, uy = p.vy || 1, m = Math.hypot(ux, uy) || 1;
      ctx.strokeStyle = rgba(p.c, a); ctx.lineWidth = p.size; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - ux / m * len, p.y - uy / m * len); ctx.stroke();
    } else if (p.kind === 'shard') {
      ctx.translate(p.x, p.y); ctx.rotate(p.rot || 0);
      ctx.fillStyle = rgba(p.c, a); ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
    } else if (p.kind === 'blot') {
      ctx.fillStyle = rgba(p.c, a * 0.9);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.7 + (1 - a) * 0.6), 0, 6.283); ctx.fill();
    } else if (p.kind === 'flash') {
      const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * (1.2 - a * 0.4));
      grd.addColorStop(0, rgba(C.white, a)); grd.addColorStop(0.45, rgba(p.c, a * 0.85)); grd.addColorStop(1, rgba(p.c, 0));
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.2 - a * 0.4), 0, 6.283); ctx.fill();
    } else {
      ctx.fillStyle = rgba(p.c, a);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  if (parts.length > MAX_PARTS) parts.splice(0, parts.length - MAX_PARTS);
  parts = parts.filter((p) => p.life > 0);

  drawnLast = !!(beams.length || rings.length || parts.length || bands.length);
  if (!drawnLast) ctx.clearRect(0, 0, vw, vh);
}

// 테스트/디버그용 조회
export function fxState() { return { parts: parts.length, rings: rings.length, beams: beams.length, bands: bands.length, log: log.slice(-24) }; }
export function fxClear() { parts = []; rings = []; beams = []; bands = []; log.length = 0; if (ctx) ctx.clearRect(0, 0, vw, vh); drawnLast = false; }

ui.fx = {
  fire, boardHit, lockDenied, sweep, shieldOn, shieldBlock, garbageLanded, boom, rush, fuse, cast, tbPlant, tbDefuse, tbBoom,
  shakeStage, log, state: fxState, clear: fxClear
};
