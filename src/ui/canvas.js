// 같이 테트리스 — 캔버스 그리기: 보드 · 홀드/다음 · 아이콘 · HUD
import { COLS, ROWS, setCols, COLORS, WELL, GRID, dpr, SHAPES, ITEMS, PS, mulberry32 } from '../config.js';
import { S, el, ui } from '../state.js';
import { collide, cellsOf, fxOn } from '../game/board.js';

export function fit(canvas, w, h) {
  if (canvas._w !== w || canvas._h !== h || canvas._d !== dpr) {
    canvas._w = w; canvas._h = h; canvas._d = dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  return c;
}
export function paintCell(c, px, py, s, v) {
  c.fillStyle = COLORS[v];
  c.fillRect(px + 1, py + 1, s - 2, s - 2);
  const e = Math.max(2, s * 0.14);
  c.fillStyle = 'rgba(255,255,255,.28)';
  c.fillRect(px + 1, py + 1, s - 2, e);
  c.fillStyle = 'rgba(0,0,0,.22)';
  c.fillRect(px + 1, py + s - 1 - e, s - 2, e);
}

// pictures instead of words: +3 rows, bolt, mirrored arrows, ink drop, S-block, sparkle, shield, hourglass, whirl, lock, I-rush, bomb
export function drawIcon(c, id, cx, cy, r) {
  c.save();
  c.translate(cx, cy);
  c.lineCap = 'round'; c.lineJoin = 'round'; c.fillStyle = '#ffffff'; c.strokeStyle = '#ffffff';
  if (id === 1) {
    c.font = '800 ' + (r * 1.15).toFixed(1) + 'px "DM Mono", "Jua", sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('+3', 0, r * 0.06);
    c.restore(); return;
  }
  c.scale(r, r); c.lineWidth = 0.2;
  c.beginPath();
  if (id === 2) {
    c.moveTo(0.28, -0.85); c.lineTo(-0.42, 0.1); c.lineTo(-0.04, 0.1); c.lineTo(-0.28, 0.85); c.lineTo(0.44, -0.12); c.lineTo(0.05, -0.12); c.closePath(); c.fill();
  } else if (id === 3) {
    c.moveTo(-0.7, -0.3); c.lineTo(0.7, -0.3); c.moveTo(0.4, -0.58); c.lineTo(0.7, -0.3); c.lineTo(0.4, -0.02);
    c.moveTo(0.7, 0.3); c.lineTo(-0.7, 0.3); c.moveTo(-0.4, 0.02); c.lineTo(-0.7, 0.3); c.lineTo(-0.4, 0.58); c.stroke();
  } else if (id === 4) {
    c.moveTo(0, -0.88); c.quadraticCurveTo(0.52, -0.25, 0.52, 0.22); c.arc(0, 0.22, 0.52, 0, Math.PI);
    c.quadraticCurveTo(-0.52, -0.25, 0, -0.88); c.fill();
  } else if (id === 5) {
    [[1, 0], [2, 0], [0, 1], [1, 1]].forEach(([x, y]) => c.rect(-0.72 + x * 0.48, -0.48 + y * 0.48, 0.43, 0.43));
    c.fill();
  } else if (id === 6) {
    c.moveTo(0, -0.9); c.quadraticCurveTo(0.08, -0.08, 0.9, 0); c.quadraticCurveTo(0.08, 0.08, 0, 0.9);
    c.quadraticCurveTo(-0.08, 0.08, -0.9, 0); c.quadraticCurveTo(-0.08, -0.08, 0, -0.9); c.fill();
  } else if (id === 7) {
    c.moveTo(0, -0.88); c.lineTo(0.7, -0.58); c.quadraticCurveTo(0.7, 0.48, 0, 0.9); c.quadraticCurveTo(-0.7, 0.48, -0.7, -0.58); c.closePath(); c.fill();
    c.beginPath(); c.strokeStyle = ITEMS[7].color; c.lineWidth = 0.2;
    c.moveTo(-0.28, 0.0); c.lineTo(-0.05, 0.26); c.lineTo(0.3, -0.2); c.stroke();
  } else if (id === 8) {
    c.moveTo(-0.5, -0.8); c.lineTo(0.5, -0.8); c.lineTo(0, 0); c.closePath();
    c.moveTo(-0.5, 0.8); c.lineTo(0.5, 0.8); c.lineTo(0, 0); c.closePath(); c.fill();
  } else if (id === 9) {
    // 회오리: 소용돌이 나선
    c.lineWidth = 0.22;
    c.beginPath();
    for (let i = 0; i <= 44; i++) {
      const t = i / 44, a = t * Math.PI * 4.4, rad = 0.08 + t * 0.82;
      const px = Math.cos(a) * rad * 0.78, py = Math.sin(a) * rad * 0.92;
      if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.stroke();
    // 나선 끝 화살촉
    c.beginPath(); c.moveTo(0.82, 0.12); c.lineTo(0.52, 0.34); c.lineTo(0.6, -0.06); c.closePath(); c.fill();
  } else if (id === 10) {
    // 회전잠금: 회전 화살표(위 호) + 자물쇠
    c.lineWidth = 0.2;
    c.beginPath(); c.arc(0, 0.06, 0.82, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
    c.beginPath(); c.moveTo(0.5, -0.62); c.lineTo(0.86, -0.42); c.lineTo(0.46, -0.24); c.closePath(); c.fill();
    c.beginPath(); c.rect(-0.36, 0.02, 0.72, 0.56); c.fill();
    c.beginPath(); c.arc(0, 0.04, 0.24, Math.PI, Math.PI * 2); c.lineWidth = 0.17; c.stroke();
    c.fillStyle = ITEMS[10].color; c.beginPath(); c.arc(0, 0.3, 0.09, 0, Math.PI * 2); c.fill();
  } else if (id === 11) {
    // 일자러시: 가로 일자(I) 블록 4칸 + 스피드라인
    for (let i = 0; i < 4; i++) c.rect(-0.84 + i * 0.43, -0.2, 0.36, 0.36);
    c.fill();
    c.lineWidth = 0.14;
    c.beginPath();
    c.moveTo(-0.86, 0.4); c.lineTo(-0.06, 0.4); c.moveTo(0.14, 0.4); c.lineTo(0.86, 0.4);
    c.moveTo(-0.5, 0.62); c.lineTo(0.34, 0.62); c.moveTo(-0.86, -0.46); c.lineTo(-0.32, -0.46);
    c.stroke();
  } else if (id === 12) {
    // 폭탄블록: 둥근 폭탄 + 심지 + 불꽃
    c.beginPath(); c.arc(-0.08, 0.2, 0.54, 0, Math.PI * 2); c.fill();
    c.save(); c.translate(0.26, -0.28); c.rotate(0.7); c.fillRect(-0.13, -0.2, 0.26, 0.34); c.restore();
    c.beginPath(); c.moveTo(0.34, -0.4); c.quadraticCurveTo(0.58, -0.62, 0.72, -0.42); c.lineWidth = 0.16; c.stroke();
    c.beginPath(); c.moveTo(0.76, -0.7); c.lineTo(0.9, -0.44); c.lineTo(0.76, -0.24); c.lineTo(0.62, -0.44); c.closePath(); c.fill();
    c.fillStyle = ITEMS[12].color; c.beginPath(); c.arc(-0.26, 0.02, 0.1, 0, Math.PI * 2); c.fill();
  } else if (id === 13) {
    // 시한폭탄: 빨간 테두리의 시계 판 + 바늘 + 위쪽 심지·불꽃
    const red = ITEMS[13].color;
    c.beginPath(); c.arc(-0.06, 0.18, 0.58, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(-0.06, 0.18, 0.58, 0, Math.PI * 2); c.lineWidth = 0.17; c.strokeStyle = red; c.stroke();
    c.lineWidth = 0.16; c.strokeStyle = red;
    c.beginPath(); c.moveTo(-0.06, 0.18); c.lineTo(-0.06, -0.14); c.moveTo(-0.06, 0.18); c.lineTo(0.2, 0.3); c.stroke();
    c.fillStyle = red; c.beginPath(); c.arc(-0.06, 0.18, 0.1, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath(); c.moveTo(0.3, -0.36); c.quadraticCurveTo(0.54, -0.62, 0.72, -0.44); c.lineWidth = 0.16; c.stroke();
    c.beginPath(); c.moveTo(0.78, -0.74); c.lineTo(0.92, -0.46); c.lineTo(0.78, -0.26); c.lineTo(0.62, -0.46); c.closePath(); c.fill();
  }
  c.restore();
}
ui.drawIcon = drawIcon;
export function drawBadge(c, cx, cy, r, id, ring) {
  c.fillStyle = 'rgba(10,16,28,.88)'; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
  c.lineWidth = ring; c.strokeStyle = ITEMS[id].color; c.stroke();
  drawIcon(c, id, cx, cy, r * 0.68);
}
export function paintItem(c, px, py, s, id) { drawBadge(c, px + s / 2, py + s / 2, s * 0.46, id, Math.max(1.5, s * 0.09)); }
export function iconEl(id, size) {
  const cv = document.createElement('canvas'), d = Math.min(3, window.devicePixelRatio || 1);
  cv.width = cv.height = Math.round(size * d); cv.style.width = cv.style.height = size + 'px'; cv.className = 'ico';
  const c = cv.getContext('2d');
  if (c) { c.scale(d, d); const ring = Math.max(1.6, size * 0.07); drawBadge(c, size / 2, size / 2, size / 2 - ring / 2 - 0.5, id, ring); }
  return cv;
}

// ---------- layout: one-screen auto-fit ----------
// 폰 세로 화면에서는 상단 바 + 상대 레일 + 보드 + 아이템 트레이 + 하단 조작키가 한 화면 안에 모두 들어오도록
// 남는 세로 공간에 맞춰 패드 크기(--ps)·간격·사이드바·레일을 단계적으로 줄이고 보드 칸(S.cell)을 정한다.
const MIN_CELL = 6;
const COMFORT_CELL = 20;                           // 이만큼 큰 보드(200×400)가 이미 나오면 더 줄이지 않는다(태블릿 등)
const PAD_FIT_STEPS = [0.94, 0.88, 0.82, 0.78];   // 사용자가 고른 패드 크기(PS[size])에 곱하는 자동 축소 배율

function setPs(v) { document.documentElement.style.setProperty('--ps', String(Math.round(v * 1000) / 1000)); }
// 뷰포트 높이 추적: 100dvh 위에 visualViewport.height 를 --vh 로 덮어써 주소창이 열리고 닫힐 때도 즉시 맞춘다
function syncVh() {
  const vv = window.visualViewport;
  const h = (vv && vv.height) || window.innerHeight || 0;
  if (h > 0) document.documentElement.style.setProperty('--vh', (Math.floor(h * 100) / 100) + 'px');
}
function setRailCompact(on) {
  on = !!on;
  if (!!S.railCompact === on) return;
  S.railCompact = on;
  if (ui.renderRail) ui.renderRail();
}
// 흐름(flex/grid)에 실제로 자리를 차지하는 #app 자식인지 (fixed 인 .updbar 같은 건 제외)
function takesSpace(node) {
  if (!node || node.hidden) return false;
  const cs = getComputedStyle(node);
  return cs.display !== 'none' && cs.position !== 'fixed' && cs.position !== 'absolute';
}
// #app 안에서 stage 를 뺀 나머지(상단 바·레일·트레이·pbar·패드)가 차지하는 높이와, 사이드바가 필요한 높이
function measureApp(app) {
  const gap = parseFloat(getComputedStyle(app).rowGap) || 0;
  let other = 0, n = 0;
  for (const c of app.children) {
    if (c === el.stage || !takesSpace(c)) continue;
    other += c.getBoundingClientRect().height;
    n++;
  }
  other += gap * n;                            // stage 와 각 보이는 형제 사이의 gap
  const stageAvail = app.getBoundingClientRect().height - other;
  let sideH = 0;
  for (const s of el.stage.children) {
    if (s.classList && s.classList.contains('side') && takesSpace(s)) sideH = Math.max(sideH, s.getBoundingClientRect().height);
  }
  return { stageAvail, sideH };
}
// 실제 DOM 이 화면 밖이나 다른 줄로 넘치지 않는지 마지막으로 확인한다(스크롤 0 · 조작키 잘림 없음 · 사이드바가 stage 안)
function domFits(app) {
  const ar = app.getBoundingClientRect();
  if (document.documentElement.scrollHeight > window.innerHeight + 0.5) return false;
  if (document.documentElement.scrollWidth > window.innerWidth + 0.5) return false;
  if (app.scrollHeight > app.clientHeight + 1) return false;
  const sr = el.stage.getBoundingClientRect();
  if (el.cv.getBoundingClientRect().bottom > sr.bottom + 0.5) return false;
  for (const s of el.stage.children) {
    if (s.classList && s.classList.contains('side') && takesSpace(s) && s.getBoundingClientRect().bottom > sr.bottom + 0.5) return false;
  }
  if (el.pad && el.pad.offsetHeight > 0) {
    if (el.pad.getBoundingClientRect().bottom > ar.bottom + 0.5) return false;
    for (const b of el.pad.querySelectorAll('.pbtn')) {
      if (!takesSpace(b)) continue;
      const r = b.getBoundingClientRect();
      if (r.bottom > window.innerHeight + 0.5 || r.right > window.innerWidth + 0.5 || r.x < -0.5) return false;
    }
  }
  for (const id of ['tray', 'pbar', 'rail']) {
    const n = document.getElementById(id);
    if (n && takesSpace(n) && n.getBoundingClientRect().bottom > ar.bottom + 1) return false;
  }
  return true;
}
export const HOLD_CV = 46;                       // 보관 칸 캔버스 한 변(사이드 칼럼 54px 안에 맞춤)
function applyCell() {
  S.ctx = fit(el.cv, COLS * S.cell, ROWS * S.cell);
  el.garbFill.parentElement.style.height = (ROWS * S.cell + 2) + 'px';
  fit(el.cvHold, HOLD_CV, HOLD_CV);
  fit(el.cvNext, 52, 3 * 46);
  S.prevDirty = true;
}
// 사이드 칼럼(보관·다음)·간격을 뺀 보드 가용 폭(px) — 실제 DOM 치수를 재서 계산한다
function boardAvailW(sw) {
  const sideEl = el.stage.querySelector('.side');
  const sideW = sideEl ? sideEl.getBoundingClientRect().width : 54;
  const cs = getComputedStyle(el.stage);
  const colGap = parseFloat(cs.columnGap) || parseFloat(cs.gap) || 6;
  const padL = parseFloat(cs.paddingLeft) || 0, padR = parseFloat(cs.paddingRight) || 0;
  return sw - padL - padR - 2 * sideW - 2 * colGap - 10;   // 10 = 쓰레기 게이지 6 + well gap 4
}

export function layout() {
  syncVh();
  const root = document.documentElement;
  const app = document.getElementById('app');
  const base = (PS && PS[S.cfg.size]) || 1;
  const sw = el.stage.clientWidth, sh = el.stage.clientHeight;
  if (!sw || !sh) { if (app) { app.classList.remove('tight'); app.style.setProperty('--stageTop', '0px'); } setPs(base); return; }          // 로비/대기방 전체 화면이 덮고 있을 때

  // PC(넓은 화면)와 가로로 눕힌 폰은 그리드 레이아웃이라 지금처럼 stage 상자 기준으로만 정한다
  if (ui.isWide() || ui.isShort()) {
    if (app) { app.classList.remove('tight'); app.style.setProperty('--stageTop', '0px'); }
    setRailCompact(false);
    setPs(base);
    const availW = boardAvailW(sw);
    S.cell = Math.max(10, Math.floor(Math.min(availW / COLS, sh / ROWS)));
    applyCell();
    return;
  }

  // 폰 세로: 전체 세로 수지를 단계적으로 맞춘다(가장 큰 보드를 유지하면서 아무것도 넘치지 않는 선까지)
  if (app) app.style.setProperty('--stageTop', '0px');
  const cellW = Math.max(MIN_CELL, Math.floor(boardAvailW(sw) / COLS));
  const minFit = PAD_FIT_STEPS[PAD_FIT_STEPS.length - 1];
  if (app) app.classList.remove('tight');
  setRailCompact(false);
  let fitK = 1;
  setPs(base * fitK);
  let m = measureApp(app);
  const cellOf = (avail) => Math.max(MIN_CELL, Math.min(cellW, Math.floor((avail - 2) / ROWS)));
  const fitsFull = () => m.sideH <= m.stageAvail + 0.5 && (m.stageAvail >= ROWS * cellW + 2 || cellOf(m.stageAvail) >= COMFORT_CELL);
  const steps = [
    () => { if (app) app.classList.add('tight'); },      // 사이드바·간격·트레이 압축
    ...PAD_FIT_STEPS.map((k) => () => { fitK = k; setPs(base * fitK); }),
    () => { setRailCompact(true); }                      // 상대 미니보드 칸을 줄여 세로를 아낀다
  ];
  // 상대 미니보드를 '크게'로 키워 둔 상태(railBig)면 패드·레일을 줄여 보드를 더 키우려 하지 않고 현재 가용 높이만큼만 쓴다
  // (공간이 이미 부족한 작은 화면에서는 기존처럼 단계적 축소로 한 화면에 맞춘다)
  const keepBigRail = !!(S.railBig && !S.railCompact && S.others.length > 0 && el.rail && !el.rail.hidden);
  const tryNoShrink = keepBigRail && m.sideH <= m.stageAvail + 0.5 && cellOf(m.stageAvail) >= 14;
  if (!tryNoShrink) {
    for (const step of steps) {
      if (fitsFull()) break;
      step();
      m = measureApp(app);
    }
  }
  S.padFit = fitK;
  S.cell = cellOf(m.stageAvail);
  applyCell();

  // 실측 안전장치: 그래도 넘치면 패드를 조금 더 줄이고, 그래도 안 되면 보드를 한 칸씩 줄여 스크롤 0 을 보장
  let guard = 0;
  while (!domFits(app) && guard++ < 16) {
    if (fitK > minFit + 0.001) fitK = Math.max(minFit, fitK - 0.04);
    else if (S.cell > MIN_CELL) { S.cell -= 1; applyCell(); }
    else break;
    setPs(base * fitK);
    m = measureApp(app);
    const c2 = cellOf(m.stageAvail);
    if (c2 < S.cell) { S.cell = c2; applyCell(); }
  }
  S.padFit = fitK;

  // 남는 세로 여유는 위·아래로 반씩 나눠 보드와 사이드바를 판 세로 가운데에 둔다 — 게임판만 위로 붕 뜨고 조작 패드 위가 텅 비는 모양을 막는다.
  m = measureApp(app);
  const boardH = ROWS * S.cell;
  const slack = m.stageAvail - Math.max(boardH, m.sideH);
  if (app && slack > 6) {
    app.style.setProperty('--stageTop', Math.floor(slack * 0.5) + 'px');
    if (!domFits(app)) app.style.setProperty('--stageTop', '0px');
  }
}
let layoutQueued = false;
export function layoutSoon() { if (layoutQueued) return; layoutQueued = true; requestAnimationFrame(() => { layoutQueued = false; layout(); }); }
ui.layout = layout; ui.layoutSoon = layoutSoon;
export function initCanvas() {
  new ResizeObserver(layoutSoon).observe(el.stage);
  let railQueued = false;
  new ResizeObserver(() => { if (railQueued || !ui.isWide()) return; railQueued = true; requestAnimationFrame(() => { railQueued = false; ui.renderRail(); }); }).observe(el.rail);
  if (ui.wideMQ && ui.wideMQ.addEventListener) ui.wideMQ.addEventListener('change', () => { layoutSoon(); ui.renderRail(); });
  if (ui.shortMQ && ui.shortMQ.addEventListener) ui.shortMQ.addEventListener('change', () => { layoutSoon(); ui.renderRail(); });
  window.addEventListener('resize', layoutSoon);
  window.addEventListener('orientationchange', layoutSoon);
  // 주소창이 열리고 닫힐 때(visualViewport 크기 변화)도 즉시 다시 맞춘다
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', layoutSoon);
  }
  syncVh();
  layout();
}

// ---------- map themes: 보드 캔버스 배경 아트워크 (0-GC: 입자·곡선 좌표는 한 번만 만들어 재사용하고, 그라디언트·달 그림은 크기·맵이 바뀔 때만 캐시) ----------
const GRID_MAP = ['', 'rgba(120,150,255,.10)', 'rgba(255,190,150,.10)', 'rgba(130,230,170,.09)', 'rgba(120,210,255,.10)'];
const WAVE_FILL = ['rgba(16,92,132,.40)', 'rgba(10,64,98,.56)', 'rgba(6,42,70,.76)'];
const METEOR_LANES = [
  { x: 0.06, y: 0.05, dx: 0.58, dy: 0.26 },
  { x: 0.34, y: 0.02, dx: 0.50, dy: 0.30 },
  { x: 0.12, y: 0.16, dx: 0.62, dy: 0.22 },
  { x: 0.50, y: 0.06, dx: 0.44, dy: 0.28 }
];
const AURORA_COL = ['96,235,190', '156,132,255', '92,200,255'];
const LEAF_COL = ['rgba(150,220,120,.44)', 'rgba(230,190,90,.40)', 'rgba(110,200,110,.38)'];
let _mp = null;
function mapParts() {
  if (_mp) return _mp;
  const r = mulberry32(0x5eed2125);
  const stars = [], flies = [], bubbles = [], clouds = [], clouds2 = [], trees = [], coral = [], leaves = [], glints = [], auras = [], fish = [], rays = [], weeds = [], sparks = [], bursts = [];
  const fxr = [];
  for (let i = 0; i < 96; i++) fxr.push({ a: r(), b: r(), c: r(), d: r() });
  for (let i = 0; i < 58; i++) stars.push({ x: r(), y: 0.02 + r() * 0.92, d: 0.7 + r() * 1.2, ph: r() * 6.283, sp: 0.5 + r() * 1.9 });
  for (let i = 0; i < 22; i++) flies.push({ x: 0.04 + r() * 0.92, y: 0.36 + r() * 0.56, ax: 0.02 + r() * 0.04, ay: 0.014 + r() * 0.03, ph: r() * 6.283, sp: 0.4 + r() * 0.9, r: 0.09 + r() * 0.07 });
  for (let i = 0; i < 16; i++) bubbles.push({ x: 0.05 + r() * 0.9, off: r(), sp: 0.07 + r() * 0.11, r: 0.07 + r() * 0.12, ph: r() * 6.283, wob: 0.008 + r() * 0.02 });
  for (let i = 0; i < 5; i++) clouds.push({ x: r(), y: 0.10 + r() * 0.36, w: 0.24 + r() * 0.2, h: 0.06 + r() * 0.04, sp: 0.5 + r() * 0.8 });
  for (let i = 0; i < 4; i++) clouds2.push({ x: r(), y: 0.06 + r() * 0.30, w: 0.16 + r() * 0.14, h: 0.022 + r() * 0.022, sp: 0.4 + r() * 0.7 });
  for (let i = 0; i < 16; i++) trees.push({ layer: 0, x: (i + 0.15 + r() * 0.7) / 16, h: 0.11 + r() * 0.1, w: 0.085 + r() * 0.05, ph: r() * 6.283 });
  for (let i = 0; i < 9; i++) trees.push({ layer: 1, x: (i + 0.2 + r() * 0.6) / 9, h: 0.07 + r() * 0.075, w: 0.11 + r() * 0.06, ph: r() * 6.283 });
  const cs = [[0.07, 0.27, 0.1], [0.2, 0.18, 0.07], [0.94, 0.29, 0.11], [0.82, 0.17, 0.07]];
  for (let i = 0; i < cs.length; i++) coral.push({ x: cs[i][0], h: cs[i][1], w: cs[i][2], ph: r() * 6.283 });
  for (let i = 0; i < 9; i++) leaves.push({ x: r(), y: 0.14 + r() * 0.68, sp: 0.00002 + r() * 0.000026, ph: r() * 6.283, s: 0.24 + r() * 0.26, fl: 0.0009 + r() * 0.0009, c: i % 3, dip: 0.01 + r() * 0.02 });
  for (let i = 0; i < 30; i++) glints.push({ u: (r() + r() + r() - 1.5), y: 0.015 + r() * 0.06 + r() * 0.30, w: 0.025 + r() * 0.085, sp: 0.7 + r() * 1.8, ph: r() * 6.283 });
  for (let i = 0; i < 3; i++) auras.push({ base: 0.09 + i * 0.13, amp: 0.026 + r() * 0.03, k: 1.5 + r() * 1.4, th: 0.055 + r() * 0.05, sp: 0.00016 + r() * 0.00012, ph: r() * 6.283, c: i });
  // 기본맵의 흐르던 네온 패킷은 제거 — 다만 뒤 테마(물고기·빛줄기 등)의 난수 시퀀스는 그대로 유지한다
  for (let i = 0; i < 7; i++) { r(); r(); r(); }
  for (let i = 0; i < 11; i++) fish.push({ dx: (r() - 0.5) * 1.5, dy: (r() - 0.5) * 1.1, ph: r() * 6.283, s: 0.7 + r() * 0.6, sp: 0.7 + r() * 0.7 });
  for (let i = 0; i < 5; i++) rays.push({ x: 0.06 + r() * 0.82, w: 0.05 + r() * 0.07, lean: -0.18 + r() * 0.36, ph: r() * 6.283, len: 0.55 + r() * 0.3 });
  for (let i = 0; i < 7; i++) weeds.push({ x: 0.05 + r() * 0.9, h: 0.13 + r() * 0.15, ph: r() * 6.283, sp: 0.0007 + r() * 0.0005, seg: 4 });
  for (let i = 0; i < 36; i++) sparks.push({ a: (i + r() * 0.7) / 36 * 6.283, d: 0.35 + r() * 0.65, sz: 0.5 + r() * 1.1, ph: r() * 6.283, tw: 0.8 + r() * 1.6 });
  for (let i = 0; i < 24; i++) bursts.push({ a: r() * 6.283, d: 0.3 + r() * 0.7, sz: 0.6 + r() * 0.9, ph: r() * 6.283 });
  _mp = { stars, flies, bubbles, clouds, clouds2, trees, coral, leaves, glints, auras, fish, rays, weeds, sparks, bursts, fx: fxr };
  return _mp;
}
// 밤하늘 초승달 — 크기·맵이 바뀔 때 한 번만 오프스크린 캔버스에 그린다: 달무리 + 은은한 크레이터 + destination-out 크레센트
function moonCanvas(R) {
  const box = R * 4.8;
  const px = Math.max(24, Math.ceil(box * 2.5));
  const cv = document.createElement('canvas');
  cv.width = cv.height = px;
  const c = cv.getContext('2d');
  if (!c) return null;
  c.scale(px / box, px / box);
  c.translate(box / 2, box / 2);
  const halo = c.createRadialGradient(0, 0, R * 0.5, 0, 0, R * 2.3);
  halo.addColorStop(0, 'rgba(196,214,255,.32)'); halo.addColorStop(0.4, 'rgba(150,180,255,.12)'); halo.addColorStop(1, 'rgba(140,170,255,0)');
  c.fillStyle = halo; c.beginPath(); c.arc(0, 0, R * 2.3, 0, 6.283); c.fill();
  const disc = c.createRadialGradient(-R * 0.38, -R * 0.30, R * 0.08, 0, 0, R * 1.06);
  disc.addColorStop(0, '#fffdf1'); disc.addColorStop(0.5, '#f1f5ff'); disc.addColorStop(1, '#c2d0ee');
  c.fillStyle = disc; c.beginPath(); c.arc(0, 0, R, 0, 6.283); c.fill();
  c.save(); c.beginPath(); c.arc(0, 0, R, 0, 6.283); c.clip();
  c.fillStyle = 'rgba(146,166,212,.17)';
  const cr = [[-0.56, -0.26, 0.15], [-0.64, 0.20, 0.11], [-0.40, 0.50, 0.09], [-0.42, -0.56, 0.075], [-0.72, -0.02, 0.07]];
  for (let i = 0; i < cr.length; i++) { c.beginPath(); c.arc(cr[i][0] * R, cr[i][1] * R, cr[i][2] * R, 0, 6.283); c.fill(); }
  c.restore();
  c.globalCompositeOperation = 'destination-out';
  const bx = R * 0.46, by = -R * 0.10, br = R * 0.92;
  const cut = c.createRadialGradient(bx, by, br * 0.9, bx, by, br);
  cut.addColorStop(0, 'rgba(0,0,0,1)'); cut.addColorStop(0.95, 'rgba(0,0,0,1)'); cut.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = cut; c.beginPath(); c.arc(bx, by, br, 0, 6.283); c.fill();
  c.globalCompositeOperation = 'source-over';
  return { cv, box };
}
let _mg = null;
function mapGrad(ctx, W, H, map) {
  if (_mg && _mg.map === map && _mg.W === W && _mg.H === H) return _mg;
  const o = { map, W, H };
  if (map === 0) {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#070c17'); sky.addColorStop(0.55, '#0a1222'); sky.addColorStop(1, '#0c1629'); o.sky = sky;
    const R = Math.max(W, H) * 0.78;
    const corner = (x, y, rgb) => { const g = ctx.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, rgb); g.addColorStop(1, 'rgba(0,0,0,0)'); return g; };
    o.gTL = corner(0, 0, 'rgba(34,211,238,.24)');
    o.gTR = corner(W, 0, 'rgba(167,139,250,.22)');
    o.gBL = corner(0, H, 'rgba(59,130,246,.22)');
    o.gBR = corner(W, H, 'rgba(236,72,153,.20)');
  } else if (map === 1) {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#02040f'); sky.addColorStop(0.55, '#071233'); sky.addColorStop(1, '#12245a'); o.sky = sky;
    const band = ctx.createLinearGradient(0, 0, W, H); band.addColorStop(0, 'rgba(140,165,255,0)'); band.addColorStop(0.42, 'rgba(150,175,255,.11)'); band.addColorStop(0.62, 'rgba(150,175,255,.04)'); band.addColorStop(1, 'rgba(140,165,255,0)'); o.band = band;
    o.mx = W * 0.80; o.my = H * 0.115; o.mr = Math.max(8, W * 0.095);
    o.moon = moonCanvas(o.mr);
    const meteor = ctx.createLinearGradient(-1, 0, 0, 0);
    meteor.addColorStop(0, 'rgba(210,228,255,0)'); meteor.addColorStop(0.65, 'rgba(210,228,255,.45)'); meteor.addColorStop(1, 'rgba(255,255,255,.95)');
    o.meteor = meteor;
    const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    sg.addColorStop(0, 'rgba(238,245,255,.9)'); sg.addColorStop(0.35, 'rgba(190,215,255,.36)'); sg.addColorStop(1, 'rgba(170,200,255,0)');
    o.sparkG = sg;
  } else if (map === 2) {
    o.hz = Math.round(H * 0.63);
    const sky = ctx.createLinearGradient(0, 0, 0, o.hz); sky.addColorStop(0, '#190d31'); sky.addColorStop(0.42, '#3c1a49'); sky.addColorStop(0.74, '#77303f'); sky.addColorStop(1, '#a04a30'); o.sky = sky;
    const sea = ctx.createLinearGradient(0, o.hz, 0, H); sea.addColorStop(0, '#2b1529'); sea.addColorStop(1, '#110a17'); o.sea = sea;
    o.sx = W * 0.5; o.sy = o.hz - W * 0.03; o.sr = W * 0.25;
    const sun = ctx.createRadialGradient(o.sx, o.sy, 0, o.sx, o.sy, o.sr); sun.addColorStop(0, 'rgba(255,222,160,.95)'); sun.addColorStop(0.62, 'rgba(255,160,95,.72)'); sun.addColorStop(1, 'rgba(255,130,80,.15)'); o.sun = sun;
    const sg = ctx.createRadialGradient(o.sx, o.sy, o.sr * 0.4, o.sx, o.sy, o.sr * 2.4); sg.addColorStop(0, 'rgba(255,160,100,.28)'); sg.addColorStop(1, 'rgba(255,140,90,0)'); o.sunGlow = sg;
    const ring = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    ring.addColorStop(0, 'rgba(255,170,110,0)'); ring.addColorStop(0.66, 'rgba(255,170,110,0)'); ring.addColorStop(0.85, 'rgba(255,208,156,.85)'); ring.addColorStop(1, 'rgba(255,150,90,0)');
    o.ring = ring;
    const soft = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    soft.addColorStop(0, 'rgba(255,198,142,.55)'); soft.addColorStop(0.55, 'rgba(255,170,110,.20)'); soft.addColorStop(1, 'rgba(255,150,90,0)');
    o.soft = soft;
    o.veil = 'rgba(8,5,14,.16)';
  } else if (map === 3) {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#061a10'); sky.addColorStop(0.5, '#0a2a1c'); sky.addColorStop(1, '#0e3a26'); o.sky = sky;
    const light = ctx.createRadialGradient(W * 0.5, 0, 0, W * 0.5, 0, H * 0.85); light.addColorStop(0, 'rgba(120,230,150,.14)'); light.addColorStop(1, 'rgba(120,230,150,0)'); o.light = light;
    o.veil = 'rgba(4,10,8,.10)';
  } else {
    const sky = ctx.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, '#041626'); sky.addColorStop(0.5, '#062a44'); sky.addColorStop(1, '#0b4166'); o.sky = sky;
    const light = ctx.createRadialGradient(W * 0.5, 0, 0, W * 0.5, 0, H * 0.85); light.addColorStop(0, 'rgba(90,200,255,.15)'); light.addColorStop(1, 'rgba(90,200,255,0)'); o.light = light;
    o.veil = 'rgba(3,10,18,.12)';
  }
  _mg = o;
  return o;
}
function pinePath(ctx, cx, baseY, h, w, skew) {
  const k = skew || 0;
  ctx.moveTo(cx + k, baseY - h);
  ctx.lineTo(cx - w * 0.34 + k * 0.55, baseY - h * 0.52);
  ctx.lineTo(cx - w * 0.16 + k * 0.55, baseY - h * 0.52);
  ctx.lineTo(cx - w * 0.5, baseY);
  ctx.lineTo(cx + w * 0.5, baseY);
  ctx.lineTo(cx + w * 0.16 + k * 0.55, baseY - h * 0.52);
  ctx.lineTo(cx + w * 0.34 + k * 0.55, baseY - h * 0.52);
  ctx.closePath();
}
// 줄 삭제 이벤트 → 테마별 반응(별빛 반짝임 · 노을빛 파동 · 반딧불이 확산 · 수면 파문 · 네온 파동)
let _clear = { t: -1e9, n: 0, rows: [] };
export function themeClear(n, rows) {
  _clear.t = performance.now();
  _clear.n = n | 0;
  _clear.rows = rows ? rows.slice() : [];
}
ui.themeClear = themeClear;
// 별빛 십자(4갈래 + 대각 짧은 광선) — 줄 삭제 임팩트용(그라디언트 생성 없이 arcs/fillRect 만 사용)
function starCross(c, x, y, r, a, core, glow) {
  if (a <= 0.02 || r <= 0.5) return;
  c.globalAlpha = Math.min(1, a * 0.16); c.fillStyle = glow;
  c.beginPath(); c.arc(x, y, r * 0.62, 0, 6.283); c.fill();
  c.globalAlpha = Math.min(1, a * 0.95); c.fillStyle = core;
  const tw = Math.max(1.6, r * 0.16);
  c.fillRect(x - r, y - tw * 0.5, r * 2, tw);
  c.fillRect(x - tw * 0.5, y - r, tw, r * 2);
  c.beginPath(); c.arc(x, y, Math.max(1.4, r * 0.17), 0, 6.283); c.fill();
  c.save(); c.translate(x, y); c.rotate(0.7854);
  c.globalAlpha = Math.min(1, a * 0.55);
  const sw = Math.max(1, r * 0.10), sr = r * 0.46;
  c.fillRect(-sr, -sw * 0.5, sr * 2, sw);
  c.fillRect(-sw * 0.5, -sr, sw, sr * 2);
  c.restore();
}
function drawMapBg(ctx, W, H, s, T, map) {
  if (map < 0 || map > 4) map = 0;
  const g = mapGrad(ctx, W, H, map);
  const P = mapParts();
  const age = T - _clear.t;
  const on = age >= 0 && age < 950;
  const pq = on ? age / 950 : 1, pe = 1 - pq;
  const linesN = on ? Math.max(1, Math.min(4, _clear.n || _clear.rows.length || 1)) : 0;   // 1~4줄: 많이 지울수록 임팩트가 커진다
  const front = on ? Math.max(0, 1 - age / 130) : 0;                                    // 첫 0.17초 백열 플래시
  const ROWSX = _clear.rows;
  const kA = on ? 1 / (1 + (linesN - 1) * 0.28) : 1;                                     // 여러 줄이 겹칠 때 입자 알파 포화 방지
  let cy = H * 0.5;
  if (on && _clear.rows.length) { let sum = 0; for (let i = 0; i < _clear.rows.length; i++) sum += _clear.rows[i]; cy = (sum / _clear.rows.length + 0.5) * s; }
  ctx.save();
  if (map === 0) {
    // 기본맵 — 차분한 다크 네온: 정적인 앰비언트 그라데이션(코너 글로우) + 은은한 격자·테두리 + 줄을 지웠을 때만 잠깐 번지는 파동
    // (움직이는 스캔 웨이브·네온 에너지 패킷 없음 — 눈이 편하고 블록이 잘 보이도록 배경은 정적으로 둔다)
    ctx.fillStyle = g.sky; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = g.gTL; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g.gTR; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g.gBL; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g.gBR; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(76,201,240,.30)'; ctx.lineWidth = 1.5;
    ctx.shadowColor = '#38bdf8'; ctx.shadowBlur = 7;
    ctx.strokeRect(2, 2, W - 4, H - 4);
    ctx.shadowBlur = 0;
    const b = Math.max(8, s * 0.9);
    ctx.strokeStyle = 'rgba(255,200,87,.55)'; ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(2, 2 + b); ctx.lineTo(2, 2); ctx.lineTo(2 + b, 2);
    ctx.moveTo(W - 2 - b, 2); ctx.lineTo(W - 2, 2); ctx.lineTo(W - 2, 2 + b);
    ctx.moveTo(W - 2, H - 2 - b); ctx.lineTo(W - 2, H - 2); ctx.lineTo(W - 2 - b, H - 2);
    ctx.moveTo(2 + b, H - 2); ctx.lineTo(2, H - 2); ctx.lineTo(2, H - 2 - b);
    ctx.stroke();
    if (on) {
      // 기본맵(0): 지운 줄을 가로지르는 밝은 네온 레이저 플래시 + 사이버 사각 스파크 파편 확산 (줄 수에 비례해 더 세게)
      ctx.save();
      const rows = ROWSX, fxr = P.fx;
      for (let ri = 0; ri < rows.length; ri++) {
        const yy = rows[ri] * s + s * 0.5;
        // 1) 시안 글로우 밴드 — 줄이 여러 개면 겹쳐서 하얗게 타지 않도록 normal 합성으로 깐다
        ctx.globalCompositeOperation = 'source-over';
        const bandH = s * (0.9 + pq * 2.6) * (0.85 + linesN * 0.14);
        ctx.globalAlpha = pe * pe * 0.24 * (1 - (linesN - 1) * 0.08); ctx.fillStyle = '#4cc9f0';
        ctx.fillRect(0, yy - bandH, W, bandH * 2);
        // 2) 하얀 레이저 코어 — 첫 순간 가장 밝고 가늘게 마른다
        ctx.globalAlpha = Math.min(1, (pe * 0.85 + front * 0.45) * kA); ctx.fillStyle = '#ffffff';
        const coreH = Math.max(1.4, s * 0.13 * (pe + front * 0.7));
        ctx.fillRect(0, yy - coreH, W, coreH * 2);
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = pe * 0.36 * kA; ctx.fillStyle = 'rgba(150,235,255,.85)';
        const halo = Math.max(1.2, s * 0.12 * pe);
        ctx.fillRect(0, yy - halo, W, halo * 2);
        // 3) 위아래로 빠르게 벌어지는 얇은 노랑·시안 보조 레이저
        const off = s * (0.35 + pq * 3.4) * (0.8 + linesN * 0.2);
        ctx.globalAlpha = pe * 0.80 * kA; ctx.fillStyle = '#ffc857';
        ctx.fillRect(0, yy - off - 1, W, Math.max(1.4, s * 0.09));
        ctx.fillRect(0, yy + off, W, Math.max(1.4, s * 0.09));
        ctx.globalAlpha = pe * 0.62 * kA; ctx.fillStyle = '#7de6ff';
        ctx.fillRect(0, yy - off * 0.55 - 1, W, Math.max(1, s * 0.07));
        ctx.fillRect(0, yy + off * 0.55, W, Math.max(1, s * 0.07));
        // 4) 사이버 사각 스파크 파편 — 좌우로 흩어지며 꼬리를 남기는 네온 사각형
        const spN = 20 + linesN * 10;
        for (let i = 0; i < spN; i++) {
          const f = fxr[(i + ri * 29) % fxr.length];
          const dir = f.a < 0.5 ? -1 : 1;
          const x0 = f.c * W;
          const x1 = x0 + dir * (0.05 + f.d * 0.34) * W * (0.45 + pq * (0.75 + linesN * 0.14));
          const vy = (f.b - 0.5) * (0.5 + linesN * 0.22);
          const y1 = yy + vy * pq * s * (1.5 + linesN * 0.3) + (f.b - 0.5) * pq * pq * s * 2.2;
          if (x1 < -10 || x1 > W + 10 || y1 < -10 || y1 > H + 10) continue;
          const size = Math.max(1.6, s * (0.16 + f.d * 0.30) * (1 - pq * 0.55));
          ctx.globalAlpha = pe * (0.5 + 0.5 * (1 - f.a)) * kA;
          ctx.fillStyle = f.a < 0.40 ? '#7de6ff' : f.a < 0.66 ? '#ffffff' : f.a < 0.86 ? '#ffc857' : '#c9a8ff';
          ctx.fillRect(x1 - size * 0.5, y1 - size * 0.5, size, size * (0.7 + f.c * 0.6));
          if (f.d > 0.42) {
            ctx.globalAlpha = pe * 0.42;
            ctx.fillRect(x1 - dir * size * 2.8, y1 - Math.max(1, size * 0.16), size * 2.8, Math.max(1, size * 0.32));
          }
        }
      }
      // 5) 보드 테두리 네온 펄스 — 2줄 이상이면 더 굵고 밝다
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = pe * pe * (0.26 + linesN * 0.05);
      ctx.strokeStyle = '#7de6ff'; ctx.lineWidth = Math.max(2, s * (0.10 + linesN * 0.04));
      ctx.strokeRect(3, 3, W - 6, H - 6);
      ctx.restore(); ctx.globalAlpha = 1;
    }
  } else if (map === 1) {
    // 밤하늘 — 깊은 밤하늘 + 은하수 띠 + 흐르는 오로라 + 반짝이는 별 + 깔끔한 초승달 + 주기적인 별똥별
    ctx.fillStyle = g.sky; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 0.72 + 0.28 * Math.sin(T * 0.00062);
    ctx.fillStyle = g.band; ctx.fillRect(0, 0, W, H);
    ctx.globalAlpha = 1;
    const au = P.auras;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < au.length; i++) {
      const ob = au[i], steps = 12;
      ctx.beginPath();
      for (let k = 0; k <= steps; k++) {
        const f = k / steps, x = f * W;
        const y = (ob.base + Math.sin(f * ob.k * 3.1416 + T * ob.sp + ob.ph) * ob.amp + Math.sin(f * ob.k * 6.3 - T * ob.sp * 0.7 + ob.ph * 1.9) * ob.amp * 0.35) * H;
        if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let k = steps; k >= 0; k--) {
        const f = k / steps, x = f * W;
        const y = (ob.base + ob.th * (0.5 + 0.5 * Math.sin(f * 3.4 + T * ob.sp * 1.6 + ob.ph)) + Math.sin(f * ob.k * 3.1416 + T * ob.sp + ob.ph) * ob.amp) * H;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.globalAlpha = 0.085 + 0.03 * Math.sin(T * 0.0005 + i * 2.1);
      ctx.fillStyle = 'rgb(' + AURORA_COL[ob.c] + ')';
      ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;
    if (g.moon) ctx.drawImage(g.moon.cv, g.mx - g.moon.box * 0.5, g.my - g.moon.box * 0.5, g.moon.box, g.moon.box);
    const st = P.stars, unit = Math.max(1, s * 0.085);
    ctx.fillStyle = '#e8f0ff';
    for (let i = 0; i < st.length; i++) {
      const o = st[i];
      const tw = 0.5 + 0.5 * Math.sin(T * 0.0012 * o.sp + o.ph);
      ctx.globalAlpha = 0.28 + 0.72 * tw;
      const d = o.d * unit;
      const sx = o.x * W, sy = o.y * H;
      ctx.fillRect(sx - d * 0.5, sy - d * 0.5, d, d);
      if (o.d > 1.55 && tw > 0.55) {
        const L = d * 2.4;
        ctx.globalAlpha = 0.55 * (tw - 0.55) / 0.45;
        ctx.fillRect(sx - L, sy - 0.5, L * 2, 1);
        ctx.fillRect(sx - 0.5, sy - L, 1, L * 2);
      }
    }
    ctx.globalAlpha = 1;
    const cyc = T / 4200, mk = Math.floor(cyc), mq = cyc - mk;
    if (mq < 0.2) {
      const q = mq / 0.2, lane = METEOR_LANES[mk & 3];
      const hx = W * (lane.x + lane.dx * q), hy = H * (lane.y + lane.dy * q);
      const ang = Math.atan2(lane.dy * H, lane.dx * W);
      const tail = Math.max(22, W * 0.17);
      const a = Math.min(1, q * 9) * Math.min(1, (1 - q) * 2.4);
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.translate(hx, hy); ctx.rotate(ang); ctx.scale(tail, 1);
      ctx.fillStyle = g.meteor; ctx.fillRect(-1, -1.1, 1, 2.2);
      ctx.restore();
      ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a;
      ctx.fillStyle = g.sparkG; ctx.beginPath(); ctx.arc(hx, hy, Math.max(4.5, s * 0.45), 0, 6.283); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(hx, hy, Math.max(1.2, s * 0.1), 0, 6.283); ctx.fill();
      ctx.restore(); ctx.globalAlpha = 1;
    }
    if (on) {
      // 밤하늘(1): 지운 줄에서 황금·은백색 별빛 십자와 별가루(유성 파편)가 사방으로 화악 흩어진다
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rows = ROWSX, fxr = P.fx;
      for (let ri = 0; ri < rows.length; ri++) {
        const yy = rows[ri] * s + s * 0.5;
        // 1) 은백색 플래시 밴드 — normal 합성으로 깔아 겹쳐도 하얗게 타지 않게
        ctx.globalCompositeOperation = 'source-over';
        const bandH = s * (0.85 + pq * 2.5) * (0.85 + linesN * 0.12);
        ctx.globalAlpha = pe * pe * 0.16 * (1 - (linesN - 1) * 0.08); ctx.fillStyle = '#bcd4ff';
        ctx.fillRect(0, yy - bandH, W, bandH * 2);
        ctx.globalAlpha = Math.min(1, (pe * 0.62 + front * 0.35) * kA); ctx.fillStyle = '#fff6da';
        const bh = Math.max(1.2, s * 0.11 * (pe + front * 0.6));
        ctx.fillRect(0, yy - bh, W, bh * 2);
        ctx.globalCompositeOperation = 'lighter';
        // 2) 큰 별빛 십자 — 지운 줄마다 한 개씩, 줄 수에 비례해 더 크게 터진다
        const cxRow = W * (0.30 + 0.40 * ((ri * 0.37 + 0.18) % 1));
        const bigR = Math.max(5, s * (1.05 + pq * 2.4) * (0.85 + linesN * 0.06));
        starCross(ctx, cxRow, yy, bigR * (0.55 + front * 0.80), pe, '#fff8de', '#ffd76a');
        // 3) 작은 별빛 십자들 — 사방으로 퍼지며 반짝인다
        const crossN = 10 + linesN * 5;
        for (let i = 0; i < crossN; i++) {
          const f = fxr[(i * 3 + ri * 41) % fxr.length];
          const ang = (f.a + i / crossN + ri * 0.13) * 6.283;
          const rad = (0.10 + f.b * 0.58) * W * (0.35 + pq * (0.95 + linesN * 0.08));
          const x = cxRow + Math.cos(ang) * rad * 1.15;
          const y = yy + Math.sin(ang) * rad * 0.55 * (0.8 + linesN * 0.10) + (f.c - 0.5) * pq * s * 1.6;
          if (x < -12 || x > W + 12 || y < -12 || y > H + 12) continue;
          const sz = Math.max(2.0, s * (0.40 + f.d * 0.55) * (1.12 - pq * 0.45)) * (0.85 + linesN * 0.05);
          const tw = 0.5 + 0.5 * Math.sin(age * 0.02 + i * 1.9);
          ctx.globalAlpha = Math.min(1, pe * (0.45 + 0.40 * tw) * kA);
          ctx.fillStyle = i % 3 === 0 ? '#ffe789' : i % 3 === 1 ? '#eef4ff' : '#fff1b8';
          ctx.fillRect(x - sz, y - Math.max(0.8, sz * 0.12), sz * 2, Math.max(1.6, sz * 0.24));
          ctx.fillRect(x - Math.max(0.8, sz * 0.12), y - sz, Math.max(1.6, sz * 0.24), sz * 2);
          ctx.fillRect(x - sz * 0.3, y - sz * 0.3, sz * 0.6, sz * 0.6);
        }
        // 4) 별가루 + 유성 파편(꼬리 달린 선)
        const dustN = 26 + linesN * 8;
        for (let i = 0; i < dustN; i++) {
          const f = fxr[(i * 5 + ri * 23 + 7) % fxr.length];
          const ang = (f.a + (i % 7) * 0.09) * 6.283;
          const rad = (0.08 + f.b * 0.60) * W * (0.22 + pq * (1.0 + linesN * 0.24));
          const x = cxRow + Math.cos(ang) * rad;
          const y = yy + Math.sin(ang) * rad * 0.62 + pq * pq * s * (0.4 + f.c * 1.8) * (0.5 + linesN * 0.2);
          if (x < -6 || x > W + 6 || y < -6 || y > H + 6) continue;
          const tw = 0.45 + 0.55 * Math.sin(age * 0.03 + i * 2.3 + f.d * 6);
          const sz = Math.max(1.2, s * (0.09 + f.d * 0.11));
          ctx.globalAlpha = pe * (0.30 + 0.55 * tw) * kA;
          ctx.fillStyle = f.c > 0.5 ? '#ffd76a' : '#e6efff';
          ctx.fillRect(x - sz * 0.5, y - sz * 0.5, sz, sz);
          if (i % 5 === 0 && pq > 0.04) {
            const tx = x - Math.cos(ang) * sz * 8 * (1 + pq * 2), ty = y - Math.sin(ang) * sz * 8 * 0.62 * (1 + pq * 2);
            ctx.globalAlpha = pe * 0.6 * tw;
            ctx.strokeStyle = '#ffe9a8'; ctx.lineWidth = Math.max(1, sz * 0.55); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
          }
        }
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
  } else if (map === 2) {
    // 노을 — 보라~주황 석양 + 지는 해 + 흐르는 구름 띠 + 철새 떼 + 수면 윤슬 + 줄 삭제 노을빛 파동
    ctx.fillStyle = g.sky; ctx.fillRect(0, 0, W, g.hz);
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, g.hz); ctx.clip();
    ctx.globalAlpha = 0.85 + 0.15 * Math.sin(T * 0.0011) + pe * 0.4;
    ctx.fillStyle = g.sunGlow; ctx.beginPath(); ctx.arc(g.sx, g.sy, g.sr * 2.4, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = g.sun; ctx.beginPath(); ctx.arc(g.sx, g.sy, g.sr, 0, 6.283); ctx.fill();
    const wisp = P.clouds2;
    for (let i = 0; i < wisp.length; i++) {
      const c = wisp[i];
      let fx = c.x - T * 0.000012 * c.sp; fx -= Math.floor(fx);
      const wx = (fx * 1.3 - 0.15) * W, wy = c.y * g.hz;
      ctx.globalAlpha = 0.25 + 0.55 * Math.max(0, Math.sin(T * 0.0006 + i * 1.7));
      ctx.save(); ctx.translate(wx, wy); ctx.scale(c.w * W * 0.62, c.h * H * 0.95);
      ctx.fillStyle = g.soft; ctx.beginPath(); ctx.arc(0, 0, 1, 0, 6.283); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(32,15,44,.72)';
    const cl = P.clouds;
    for (let i = 0; i < cl.length; i++) {
      const c = cl[i];
      let fx = c.x + T * 0.000016 * c.sp; fx -= Math.floor(fx);
      const cx = (fx * 1.3 - 0.15) * W, cyy = c.y * g.hz;
      ctx.beginPath(); ctx.ellipse(cx, cyy, c.w * W * 0.5, c.h * H * 0.5, 0, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + c.w * W * 0.26, cyy + c.h * H * 0.12, c.w * W * 0.34, c.h * H * 0.4, 0, 0, 6.283); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx - c.w * W * 0.3, cyy + c.h * H * 0.14, c.w * W * 0.3, c.h * H * 0.36, 0, 0, 6.283); ctx.fill();
    }
    const bcy = T / 16000, bk = Math.floor(bcy), bq = bcy - bk;
    if (bq < 0.62) {
      const p = bq / 0.62, dir = (bk & 1) ? -1 : 1;
      const bx0 = dir > 0 ? -0.14 * W + p * 1.28 * W : 1.14 * W - p * 1.28 * W;
      const by0 = H * (0.16 + 0.04 * (bk % 3) + 0.03 * Math.sin(p * 3.3 + bk));
      const bs = Math.max(3.6, s * 0.31);
      ctx.strokeStyle = 'rgba(22,9,30,.88)'; ctx.lineWidth = Math.max(1, s * 0.07); ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < 9; i++) {
        const row = Math.ceil(i / 2), side = i === 0 ? 0 : (i & 1 ? -1 : 1);
        const x = bx0 - dir * row * bs * 1.55 + (i % 3 - 1) * bs * 0.18;
        const y = by0 + side * row * bs * 0.8 + Math.sin(T * 0.001 + i * 1.7) * bs * 0.22;
        const fl = Math.sin(T * 0.011 + i * 1.3);
        ctx.moveTo(x - bs, y);
        ctx.quadraticCurveTo(x - bs * 0.5, y - bs * (0.42 + 0.4 * fl), x, y);
        ctx.quadraticCurveTo(x + bs * 0.5, y - bs * (0.42 + 0.4 * fl), x + bs, y);
      }
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = g.sea; ctx.fillRect(0, g.hz, W, H - g.hz);
    ctx.fillStyle = 'rgba(255,190,130,.16)';
    for (let i = 0; i < 3; i++) {
      const ww = g.sr * (1.3 - i * 0.32) * (0.85 + 0.15 * Math.sin(T * 0.002 + i * 1.3));
      ctx.fillRect(g.sx - ww / 2, g.hz + (i + 0.7) * s * 1.9, ww, Math.max(1.5, s * 0.22));
    }
    const gl = P.glints;
    ctx.fillStyle = '#ffd6a4';
    for (let i = 0; i < gl.length; i++) {
      const o = gl[i];
      const tw = Math.sin(T * 0.0017 * o.sp + o.ph);
      if (tw <= 0.08) continue;
      const a = tw * tw;
      const x = g.sx + o.u * (0.10 + o.y * 0.55) * W;
      const yy = g.hz + o.y * (H - g.hz);
      const ww = Math.max(2, o.w * W * (0.7 + 0.5 * a));
      ctx.globalAlpha = 0.6 * a;
      ctx.fillRect(x - ww * 0.5, yy, ww, Math.max(1, s * 0.075));
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(255,180,120,.35)'; ctx.fillRect(0, g.hz - 1, W, 1.5);
    if (on) {
      // 노을(2): 지운 줄에서 따뜻한 금빛·주홍빛 노을 충격파 링 + 반짝이는 노을 윤슬 입자가 확산된다
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rows = ROWSX, fxr = P.fx;
      for (let ri = 0; ri < rows.length; ri++) {
        const yy = rows[ri] * s + s * 0.5;
        const cxRow = W * (0.32 + 0.36 * ((ri * 0.41 + 0.2) % 1));
        // 1) 주홍빛 플래시 밴드 + 금빛 코어 (normal 합성으로 겹침 발광 억제)
        ctx.globalCompositeOperation = 'source-over';
        const bandH = s * (0.9 + pq * 2.6) * (0.85 + linesN * 0.12);
        ctx.globalAlpha = pe * pe * 0.22 * (1 - (linesN - 1) * 0.08); ctx.fillStyle = '#ff8a4a';
        ctx.fillRect(0, yy - bandH, W, bandH * 2);
        ctx.globalAlpha = Math.min(1, pe * 0.8 + front * 0.4); ctx.fillStyle = '#ffe2b0';
        const bh = Math.max(1.2, s * 0.15 * (pe + front * 0.6));
        ctx.fillRect(0, yy - bh, W, bh * 2);
        ctx.globalCompositeOperation = 'lighter';
        // 2) 노을 충격파 링 — 가로로 넓게 퍼지는 타원 링 여러 겹(1줄 3겹 → 4줄 6겹)
        const rings = 2 + linesN;
        for (let k = 0; k < rings; k++) {
          const qq = pq * 1.18 + k * 0.16; if (qq >= 1) continue;
          const rad = (0.08 + qq * 0.60) * W * (1.05 + linesN * 0.10);
          const aq = (1 - qq) * (1 - qq);
          ctx.save(); ctx.translate(cxRow, yy); ctx.scale(1, 0.30 + 0.05 * linesN);
          ctx.globalAlpha = aq * (0.85 - linesN * 0.07);
          ctx.strokeStyle = k % 2 ? '#ff7a45' : '#ffd38a';
          ctx.lineWidth = Math.max(1.6, s * (0.36 - qq * 0.22) * (0.9 + linesN * 0.14));
          ctx.beginPath(); ctx.arc(0, 0, rad, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = aq * 0.28;
          ctx.lineWidth = Math.max(3, s * (0.70 - qq * 0.42) * (0.9 + linesN * 0.10));
          ctx.strokeStyle = '#ff9a52';
          ctx.beginPath(); ctx.arc(0, 0, rad * 1.02, 0, 6.283); ctx.stroke();
          ctx.restore();
        }
        // 3) 중앙 석양 플레어 — 지운 줄마다 큰 금빛 광구가 번쩍
        const flare = Math.max(0, 1 - age / 460) * pe;
        if (flare > 0.01) {
          ctx.save(); ctx.translate(cxRow, yy); ctx.scale(1, 0.55);
          ctx.globalAlpha = flare * 0.55 * kA;
          ctx.fillStyle = g.soft || '#ffb070';
          ctx.beginPath(); ctx.arc(0, 0, s * (0.8 + pq * 2.0) * (0.85 + linesN * 0.12), 0, 6.283); ctx.fill();
          ctx.restore();
        }
        // 4) 노을 윤슬 입자 — 가로로 길쭉한 금빛·주홍빛 반짝이
        const glN = 24 + linesN * 10;
        for (let i = 0; i < glN; i++) {
          const f = fxr[(i * 7 + ri * 19 + 3) % fxr.length];
          const ang = (f.a + i * 0.137) * 6.283;
          const rad = (0.06 + f.b * 0.58) * W * (0.28 + pq * (1.0 + linesN * 0.20));
          const x = cxRow + Math.cos(ang) * rad;
          const y = yy + Math.sin(ang) * rad * 0.42 + (f.c - 0.5) * pq * s * 1.4;
          if (x < -14 || x > W + 14 || y < -10 || y > H + 10) continue;
          const tw = Math.sin(age * 0.024 + i * 1.7 + f.d * 5);
          if (tw <= 0.05) continue;
          const ww = Math.max(3, s * (0.35 + f.d * 0.65) * (0.8 + tw * 0.7));
          const hh = Math.max(1.3, s * (0.09 + f.d * 0.10));
          ctx.globalAlpha = pe * tw * 0.85 * kA;
          ctx.fillStyle = i % 3 === 0 ? '#ffd89a' : i % 3 === 1 ? '#ff9d5c' : '#fff0c4';
          ctx.fillRect(x - ww * 0.5, y - hh * 0.5, ww, hh);
        }
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
  } else if (map === 3) {
    // 숲속 — 깊은 에메랄드 숲 + 살랑이는 소나무 실루엣 + 반딧불이 + 바람에 흩날리는 나뭇잎 + 줄 삭제 반딧불이 확산
    ctx.fillStyle = g.sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g.light; ctx.fillRect(0, 0, W, H);
    const tr = P.trees;
    ctx.fillStyle = 'rgba(11,44,31,.82)';
    ctx.beginPath();
    for (let i = 0; i < tr.length; i++) {
      const t = tr[i]; if (t.layer !== 0) continue;
      pinePath(ctx, t.x * W, H * 0.95, t.h * H, t.w * W, Math.sin(T * 0.00085 + t.ph + t.x * 5) * t.h * H * 0.055);
    }
    ctx.fill();
    ctx.fillStyle = 'rgba(4,22,14,.96)';
    ctx.beginPath();
    for (let i = 0; i < tr.length; i++) {
      const t = tr[i]; if (t.layer !== 1) continue;
      pinePath(ctx, t.x * W, H * 1.02, t.h * H, t.w * W, Math.sin(T * 0.00105 + t.ph + t.x * 7) * t.h * H * 0.06);
    }
    ctx.fill();
    const lv = P.leaves;
    for (let i = 0; i < lv.length; i++) {
      const l = lv[i];
      let fx = l.x + T * l.sp; fx -= Math.floor(fx);
      const x = (fx * 1.12 - 0.06) * W;
      const y = (l.y + Math.sin(T * l.fl + l.ph) * l.dip) * H;
      const len = Math.max(2.2, l.s * s * 0.52);
      ctx.save(); ctx.translate(x, y); ctx.rotate(Math.sin(T * l.fl * 0.8 + l.ph) * 1.15 + 0.5);
      ctx.fillStyle = LEAF_COL[l.c];
      ctx.beginPath(); ctx.ellipse(0, 0, len, len * 0.42, 0, 0, 6.283); ctx.fill();
      ctx.restore();
    }
    const fl = P.flies;
    const fboost = on ? pe * 0.8 : 0;
    ctx.fillStyle = '#e4ff8f';
    for (let i = 0; i < fl.length; i++) {
      const f = fl[i];
      let fx = (f.x + Math.sin(T * 0.00055 * f.sp + f.ph) * f.ax) * W;
      let fy = (f.y + Math.cos(T * 0.00047 * f.sp + f.ph * 1.3) * f.ay) * H;
      if (on) { fx += Math.cos(f.ph + i) * pq * W * 0.09; fy += Math.sin(f.ph + i) * pq * H * 0.05; }
      const tw = 0.5 + 0.5 * Math.sin(T * 0.0026 * f.sp + f.ph);
      const rr = Math.max(1.1, f.r * s);
      ctx.globalAlpha = 0.12 + 0.22 * tw + fboost * 0.3;
      ctx.beginPath(); ctx.arc(fx, fy, rr * 2.6, 0, 6.283); ctx.fill();
      ctx.globalAlpha = Math.min(1, 0.35 + 0.65 * tw + fboost);
      ctx.beginPath(); ctx.arc(fx, fy, rr, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (on) {
      // 숲속(3): 지운 줄에서 반딧불이 무리와 나뭇잎 입자가 밝게 피어오르며 흩날린다
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rows = ROWSX, fxr = P.fx;
      for (let ri = 0; ri < rows.length; ri++) {
        const yy = rows[ri] * s + s * 0.5;
        // 1) 초록빛 숨결 밴드 + 백열 플래시 (normal 합성으로 겹침 발광 억제)
        ctx.globalCompositeOperation = 'source-over';
        const bandH = s * (0.85 + pq * 2.3) * (0.85 + linesN * 0.12);
        ctx.globalAlpha = pe * pe * 0.16 * (1 - (linesN - 1) * 0.08); ctx.fillStyle = '#7dff9e';
        ctx.fillRect(0, yy - bandH, W, bandH * 2);
        ctx.globalAlpha = Math.min(1, (pe * 0.62 + front * 0.34) * kA); ctx.fillStyle = '#f2ffd0';
        const bh = Math.max(1.2, s * 0.10 * (pe + front * 0.6));
        ctx.fillRect(0, yy - bh, W, bh * 2);
        ctx.globalCompositeOperation = 'lighter';
        // 2) 반딧불이 무리 — 줄 위치에서 밝게 피어올라 흩날린다
        const flyN = 16 + linesN * 4;
        for (let i = 0; i < flyN; i++) {
          const f = fxr[(i * 3 + ri * 31) % fxr.length];
          const ang = (f.a + i * 0.11) * 6.283;
          const rise = Math.max(0, 1 - pq * 0.72);
          const rad = (0.05 + f.b * 0.42) * W * (0.25 + pq * (0.75 + linesN * 0.16));
          const floatY = -pq * s * (1.2 + f.c * 3.4) * (0.7 + linesN * 0.16) + Math.sin(age * 0.012 + i * 1.3) * s * 0.5;
          const x = (0.08 + f.d * 0.84) * W + Math.cos(ang) * rad * 0.7;
          const y = yy + Math.sin(ang) * rad * 0.35 + floatY;
          if (x < -8 || x > W + 8 || y < -8 || y > H + 8) continue;
          const tw = 0.55 + 0.45 * Math.sin(age * 0.022 + i * 2.1 + f.a * 4);
          const r = Math.max(1.2, s * (0.10 + f.c * 0.10)) * (0.6 + rise * 0.7);
          ctx.globalAlpha = pe * tw * 0.15 * kA; ctx.fillStyle = '#b6ff7a';
          ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 6.283); ctx.fill();
          ctx.globalAlpha = Math.min(1, pe * (0.45 + 0.40 * tw) * kA); ctx.fillStyle = i % 4 === 0 ? '#f6ffb4' : '#d6ff86';
          ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
        }
      }
      // 3) 나뭇잎 입자 — 위로 흩날며 회전하는 잎사귀
      ctx.globalCompositeOperation = 'source-over';
      const leafN = 7 + linesN * 2;
      for (let ri = 0; ri < rows.length; ri++) {
        const yy = rows[ri] * s + s * 0.5;
        for (let i = 0; i < leafN; i++) {
          const f = fxr[(i * 9 + ri * 17 + 5) % fxr.length];
          const ang = -0.35 - f.a * 2.5 + (i % 2 ? 1 : -1) * pq * 1.1;
          const speed = (0.5 + f.b * 0.9) * (0.8 + linesN * 0.14);
          const x = f.c * W + Math.cos(ang) * pq * W * 0.16 * speed;
          const y = yy + Math.sin(ang) * pq * H * (0.10 + linesN * 0.016) * speed + pq * pq * s * 1.2;
          if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
          const len = Math.max(2.2, s * (0.36 + f.d * 0.40) * (1 - (linesN - 1) * 0.05)) * (1 - pq * 0.3);
          ctx.save(); ctx.translate(x, y); ctx.rotate(ang * 1.4 + age * 0.004);
          ctx.globalAlpha = pe * (0.62 + 0.20 * kA);
          ctx.fillStyle = i % 3 === 0 ? 'rgba(165,235,112,.85)' : i % 3 === 1 ? 'rgba(240,196,82,.82)' : 'rgba(120,215,118,.80)';
          ctx.beginPath();
          ctx.moveTo(-len, 0); ctx.quadraticCurveTo(0, -len * 0.56, len, 0); ctx.quadraticCurveTo(0, len * 0.56, -len, 0);
          ctx.fill();
          ctx.restore();
        }
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
  } else {
    // 바다 — 딥 블루 + 일렁이는 물빛 줄기 + 물고기 떼 + 가끔 가오리/고래 + 해초·산호·물결·기포 + 줄 삭제 파문
    ctx.fillStyle = g.sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = g.light; ctx.fillRect(0, 0, W, H);
    const rays = P.rays;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const sw = Math.sin(T * 0.00032 + r.ph) * 0.05;
      const tx = (r.x + sw * 0.5) * W, tw = r.w * W;
      const bo = (r.lean + sw) * H * 0.34, len = r.len * H;
      const bsp = tw * (1.4 + 0.3 * Math.sin(T * 0.0005 + r.ph));
      ctx.fillStyle = 'rgb(110,205,255)'; ctx.globalAlpha = 0.038 + 0.014 * Math.sin(T * 0.0006 + i);
      ctx.beginPath(); ctx.moveTo(tx, 0); ctx.lineTo(tx + tw, 0); ctx.lineTo(tx + tw + bo + bsp, len); ctx.lineTo(tx + bo, len); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgb(190,240,255)'; ctx.globalAlpha = 0.032;
      ctx.beginPath(); ctx.moveTo(tx + tw * 0.3, 0); ctx.lineTo(tx + tw * 0.7, 0); ctx.lineTo(tx + tw * 0.7 + bo + bsp * 0.45, len * 0.9); ctx.lineTo(tx + tw * 0.3 + bo + bsp * 0.45, len * 0.9); ctx.closePath(); ctx.fill();
    }
    ctx.restore(); ctx.globalAlpha = 1;
    const wcy = T / 34000, wk = Math.floor(wcy), wq = wcy - wk;
    if (wq < 0.5) {
      const p = wq / 0.5, dir = (wk & 1) ? -1 : 1;
      const wx = dir > 0 ? -0.16 * W + p * 1.32 * W : 1.16 * W - p * 1.32 * W;
      const wy = H * (0.42 + 0.07 * Math.sin(p * 3.1416));
      ctx.save(); ctx.translate(wx, wy); ctx.scale(dir, 1);
      ctx.fillStyle = 'rgba(3,22,38,.52)'; ctx.strokeStyle = 'rgba(3,22,38,.52)';
      if (((wk >> 1) & 1) === 0) {
        const span = W * 0.17, flw = 0.5 + 0.5 * Math.sin(T * 0.0021);
        ctx.beginPath();
        ctx.moveTo(0, -span * 0.28);
        ctx.quadraticCurveTo(-span * 0.42, -span * 0.34, -span, -span * 0.34 * flw);
        ctx.quadraticCurveTo(-span * 0.40, span * 0.10, 0, span * 0.14);
        ctx.quadraticCurveTo(span * 0.40, span * 0.10, span, -span * 0.34 * flw);
        ctx.quadraticCurveTo(span * 0.42, -span * 0.34, 0, -span * 0.28);
        ctx.closePath(); ctx.fill();
        ctx.lineWidth = Math.max(1, span * 0.045); ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(0, span * 0.1); ctx.quadraticCurveTo(span * 0.07, span * 0.36, span * 0.02, span * 0.62); ctx.stroke();
      } else {
        const L = W * 0.30, Hh = L * 0.25, flw = Math.sin(T * 0.0013) * 0.3;
        ctx.beginPath();
        ctx.moveTo(L, 0);
        ctx.quadraticCurveTo(L * 0.45, -Hh, -L * 0.5, -Hh * 0.55);
        ctx.quadraticCurveTo(-L * 0.78, -Hh * 0.4, -L * 0.88, -Hh * (0.9 + flw));
        ctx.quadraticCurveTo(-L * 0.74, 0, -L * 0.88, Hh * (0.9 - flw));
        ctx.quadraticCurveTo(-L * 0.78, Hh * 0.4, -L * 0.5, Hh * 0.55);
        ctx.quadraticCurveTo(L * 0.45, Hh, L, 0);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    const fcy = T / 24000, fk = Math.floor(fcy), fq = fcy - fk;
    if (fq < 0.78) {
      const p = fq / 0.78, dir = (fk & 1) ? -1 : 1;
      const sx0 = dir > 0 ? -0.15 * W + p * 1.3 * W : 1.15 * W - p * 1.3 * W;
      const by0 = H * (0.22 + 0.10 * ((fk >> 1) % 3));
      ctx.fillStyle = 'rgba(4,26,44,.62)';
      const fs = P.fish;
      for (let i = 0; i < fs.length; i++) {
        const f = fs[i];
        const x = sx0 + f.dx * s * 3.2 * dir + Math.sin(T * 0.0012 * f.sp + f.ph) * s * 0.35;
        const y = by0 + f.dy * s * 2.4 + Math.cos(T * 0.0016 * f.sp + f.ph) * s * 0.3;
        const fl2 = Math.max(2, s * 0.14 * f.s), fh = fl2 * 0.42;
        const wag = Math.sin(T * 0.009 * f.sp + f.ph) * 0.55;
        ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
        ctx.beginPath(); ctx.ellipse(0, 0, fl2, fh, 0, 0, 6.283); ctx.fill();
        ctx.beginPath(); ctx.moveTo(-fl2 * 0.75, 0); ctx.lineTo(-fl2 * 1.6, -fh * (0.6 + wag)); ctx.lineTo(-fl2 * 1.6, fh * (0.6 - wag)); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    ctx.strokeStyle = 'rgba(12,76,96,.92)'; ctx.lineCap = 'round';
    const co = P.coral;
    for (let i = 0; i < co.length; i++) {
      const c = co[i], bx = c.x * W, ch = c.h * H, cw = c.w * W;
      const sw = Math.sin(T * 0.0008 + c.ph) * cw * 0.07;
      ctx.lineWidth = Math.max(2, s * 0.2);
      ctx.beginPath();
      ctx.moveTo(bx, H); ctx.quadraticCurveTo(bx - cw * 0.35 + sw, H - ch * 0.5, bx - cw * 0.55 + sw * 1.4, H - ch);
      ctx.moveTo(bx, H); ctx.quadraticCurveTo(bx + cw * 0.1 + sw, H - ch * 0.45, bx + sw * 1.3, H - ch * 1.08);
      ctx.moveTo(bx, H); ctx.quadraticCurveTo(bx + cw * 0.4 + sw, H - ch * 0.45, bx + cw * 0.62 + sw * 1.4, H - ch * 0.86);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.2, s * 0.11);
      ctx.beginPath();
      ctx.moveTo(bx - cw * 0.12 + sw * 0.5, H - ch * 0.42); ctx.quadraticCurveTo(bx - cw * 0.5 + sw, H - ch * 0.62, bx - cw * 0.7 + sw * 1.2, H - ch * 0.55);
      ctx.moveTo(bx + cw * 0.2 + sw * 0.5, H - ch * 0.38); ctx.quadraticCurveTo(bx + cw * 0.55 + sw, H - ch * 0.5, bx + cw * 0.82 + sw * 1.2, H - ch * 0.44);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(18,110,86,.84)';
    const wd = P.weeds;
    for (let i = 0; i < wd.length; i++) {
      const w = wd[i], bx = w.x * W, Hh = w.h * H;
      ctx.lineWidth = Math.max(1.6, s * 0.12);
      ctx.beginPath(); ctx.moveTo(bx, H);
      let px = bx, py = H;
      for (let k = 1; k <= w.seg; k++) {
        const f = k / w.seg;
        const sw = Math.sin(T * w.sp + w.ph + f * 2.6) * W * 0.05 * f + Math.sin(T * w.sp * 0.6 + w.ph * 2 + f * 1.2) * W * 0.02 * f;
        const nx = bx + sw, ny = H - Hh * f;
        ctx.quadraticCurveTo((px + nx) * 0.5 + Math.sin(T * w.sp + w.ph + f * 2.6) * W * 0.012, (py + ny) * 0.5, nx, ny);
        px = nx; py = ny;
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
    const step = Math.max(4, W / 28);
    for (let k = 0; k < 3; k++) {
      const baseY = H * (0.80 + k * 0.055), amp = Math.max(1.5, s * (0.42 + k * 0.14));
      const wl = W / (2.6 - k * 0.5), sp = T * (0.0009 - k * 0.00022);
      ctx.beginPath(); ctx.moveTo(0, H);
      for (let x = 0; x <= W + step; x += step) ctx.lineTo(x, baseY + Math.sin(x / wl + k * 1.7 + sp) * amp);
      ctx.lineTo(W, H); ctx.closePath();
      ctx.fillStyle = WAVE_FILL[k]; ctx.fill();
    }
    const bb = P.bubbles;
    ctx.strokeStyle = '#cfeeff'; ctx.fillStyle = '#eaf9ff'; ctx.lineWidth = 1;
    for (let i = 0; i < bb.length; i++) {
      const b = bb[i];
      const f = (b.off + (T / 1000) * b.sp) % 1;
      const y = H * (1.02 - f * 1.06), x = (b.x + Math.sin(T * 0.0011 + b.ph) * b.wob) * W;
      const r = Math.max(1.2, b.r * s);
      const fade = Math.min(1, f * 5) * (1 - Math.max(0, (f - 0.82) / 0.18));
      ctx.globalAlpha = fade * (0.34 + 0.18 * Math.sin(T * 0.003 + b.ph));
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke();
      ctx.globalAlpha *= 0.8;
      ctx.beginPath(); ctx.arc(x - r * 0.32, y - r * 0.34, r * 0.24, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (on) {
      // 바다(4): 지운 줄에서 청백색 물보라·공기 기포 뭉치가 솟구치며 수면 파동이 확산된다
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const rows = ROWSX, fxr = P.fx;
      for (let ri = 0; ri < rows.length; ri++) {
        const yy = rows[ri] * s + s * 0.5;
        // 1) 청백색 물보라 밴드 + 백열 코어 (normal 합성으로 겹침 발광 억제)
        ctx.globalCompositeOperation = 'source-over';
        const bandH = s * (0.9 + pq * 2.6) * (0.85 + linesN * 0.12);
        ctx.globalAlpha = pe * pe * 0.26 * (1 - (linesN - 1) * 0.08); ctx.fillStyle = '#5fd3ff';
        ctx.fillRect(0, yy - bandH, W, bandH * 2);
        ctx.globalAlpha = Math.min(1, pe * 0.8 + front * 0.4); ctx.fillStyle = '#e8fbff';
        const bh = Math.max(1.2, s * 0.15 * (pe + front * 0.6));
        ctx.fillRect(0, yy - bh, W, bh * 2);
        ctx.globalCompositeOperation = 'lighter';
        // 2) 수면 파동 확산 — 여러 겹의 타원 링(1줄 3겹 → 4줄 6겹)
        const rings = 2 + linesN;
        for (let k = 0; k < rings; k++) {
          const qq = pq * 1.18 + k * 0.15; if (qq >= 1) continue;
          const rx = (0.10 + qq * 0.62) * W * (1.06 + linesN * 0.10), ry = rx * 0.30;
          const aq = (1 - qq) * (1 - qq);
          ctx.globalAlpha = aq * (0.85 - linesN * 0.07); ctx.strokeStyle = k % 2 ? '#bfeaff' : '#7fdcff';
          ctx.lineWidth = Math.max(1.4, s * (0.32 - qq * 0.20) * (0.9 + linesN * 0.14));
          ctx.beginPath(); ctx.ellipse(W * 0.5, yy, rx, ry, 0, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = aq * 0.26; ctx.lineWidth = Math.max(3, s * (0.64 - qq * 0.38) * (0.9 + linesN * 0.10));
          ctx.beginPath(); ctx.ellipse(W * 0.5, yy, rx * 1.03, ry * 0.58, 0, 0, 6.283); ctx.stroke();
        }
        // 3) 솟구치는 공기 기포 뭉치
        const bubN = 14 + linesN * 5;
        for (let i = 0; i < bubN; i++) {
          const f = fxr[(i * 5 + ri * 13 + 1) % fxr.length];
          const riseQ = 1 - (1 - pq) * (1 - pq);
          const x = (0.06 + f.a * 0.88) * W + Math.sin(age * 0.009 + i * 1.7) * s * 0.5;
          const y = yy - riseQ * H * (0.10 + f.b * 0.26) * (0.75 + linesN * 0.14) + Math.cos(age * 0.008 + i) * s * 0.3;
          if (x < -8 || x > W + 8 || y < -8 || y > H + 8) continue;
          const r = Math.max(1.4, s * (0.12 + f.c * 0.24)) * (1 + pq * 0.35);
          ctx.globalAlpha = pe * (0.5 + 0.5 * f.d) * (0.6 + 0.4 * kA);
          ctx.strokeStyle = '#d8f3ff'; ctx.fillStyle = '#f2fcff';
          ctx.lineWidth = Math.max(1, s * 0.07);
          ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = pe * 0.7;
          ctx.beginPath(); ctx.arc(x - r * 0.32, y - r * 0.34, r * 0.26, 0, 6.283); ctx.fill();
        }
        // 4) 청백색 물보라 방울 — 위로 포물선을 그리며 튀는 물방울
        const dropN = 20 + linesN * 8;
        for (let i = 0; i < dropN; i++) {
          const f = fxr[(i * 11 + ri * 23 + 3) % fxr.length];
          const ang = -6.283 * f.a;
          const spd = (0.45 + f.b * 0.75) * (0.85 + linesN * 0.14);
          const vx = Math.cos(ang) * spd * W * 0.22;
          const vy = Math.sin(ang) * spd * H * 0.105;
          const gv = H * 0.085 * pq * pq * (0.8 + linesN * 0.08);
          const x = (0.08 + f.c * 0.84) * W + vx * pq;
          const y = yy + vy * pq + gv;
          if (x < -8 || x > W + 8 || y < -8 || y > H + 8) continue;
          const sz = Math.max(1.4, s * (0.12 + f.d * 0.16)) * (1 - pq * 0.45);
          ctx.globalAlpha = pe * 0.9 * kA;
          ctx.fillStyle = i % 4 === 0 ? '#ffffff' : i % 4 === 1 ? '#c9f1ff' : '#9fe4ff';
          ctx.beginPath(); ctx.arc(x, y, sz, 0, 6.283); ctx.fill();
          if (i % 3 === 0) {
            ctx.globalAlpha = pe * 0.45; ctx.strokeStyle = '#bfeeff'; ctx.lineWidth = Math.max(1, sz * 0.55); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - vx * pq * 0.22, y - vy * pq * 0.26 - gv * 0.2); ctx.stroke();
          }
        }
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
  }
  if (g.veil) { ctx.globalAlpha = 1; ctx.fillStyle = g.veil; ctx.fillRect(0, 0, W, H); }
  ctx.restore();
}

// ---------- drawing ----------
export function draw() {
  const ctx = S.ctx;
  if (!ctx) return;
  const G = S.G;
  const s = S.cell, W = COLS * s, H = ROWS * s;
  const map = Math.max(0, Math.min(4, S.roomMap | 0));
  ctx.clearRect(0, 0, W, H);
  drawMapBg(ctx, W, H, s, performance.now(), map);
  ctx.strokeStyle = map ? GRID_MAP[map] : GRID; ctx.lineWidth = 1; ctx.beginPath();
  for (let x = 1; x < COLS; x++) { ctx.moveTo(x * s + 0.5, 0); ctx.lineTo(x * s + 0.5, H); }
  for (let y = 1; y < ROWS; y++) { ctx.moveTo(0, y * s + 0.5); ctx.lineTo(W, y * s + 0.5); }
  ctx.stroke();
  if (S.state === 'watch') {
    const w = ui.watchTarget();
    if (w && w.b && w.b.length !== COLS * ROWS) {        // 보는 판의 칸 수(10/14)에 맞춘다
      setCols(w.b.length / ROWS);
      try { document.body.dataset.share = COLS === 14 ? '1' : '0'; } catch (e) {}
      ui.layoutSoon(); return;
    }
    if (w && w.b) {
      for (let i = 0; i < w.b.length; i++) {
        const ch = w.b.charCodeAt(i), x = i % COLS, y = Math.floor(i / COLS);
        if (ch === 109) { paintCell(ctx, x * s, y * s, s, 8); paintItem(ctx, x * s, y * s, s, 13); }
        else if (ch >= 97 && ch <= 108) { paintCell(ctx, x * s, y * s, s, 3); paintItem(ctx, x * s, y * s, s, ch - 96); }
        else if (ch > 48 && ch < 57) paintCell(ctx, x * s, y * s, s, ch - 48);
      }
    }
    return;
  }
  if (!G) return;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) { const v = G.board[y][x]; if (v) { paintCell(ctx, x * s, y * s, s, v); if (G.items[y][x]) paintItem(ctx, x * s, y * s, s, G.items[y][x]); } }
  if ((S.state === 'play' || S.state === 'practice') && G.cur && !G.over) {
    let gy = 0; while (!collide(G.cur, 0, gy + 1)) gy++;
    ctx.fillStyle = COLORS[G.cur.t + 1]; ctx.strokeStyle = COLORS[G.cur.t + 1];
    for (const [x, y] of cellsOf(G.cur)) {
      const py = y + gy; if (py < 0) continue;
      ctx.globalAlpha = 0.16; ctx.fillRect(x * s + 1, py * s + 1, s - 2, s - 2);
      ctx.globalAlpha = 0.55; ctx.strokeRect(x * s + 1.5, py * s + 1.5, s - 3, s - 3);
    }
    ctx.globalAlpha = 1;
    cellsOf(G.cur).forEach(([x, y], k) => {
      if (y < 0) return;
      paintCell(ctx, x * s, y * s, s, G.cur.t + 1);
      if (G.cur.it && k === G.cur.ci) paintItem(ctx, x * s, y * s, s, G.cur.it);
    });
  }
  if (S.co && S.state === 'play') drawMate(ctx, G, s);
  if (G.mode === 'item') drawFx(ctx, G, s, W, H);
  // 시한폭탄(13): 심긴 블록 칸 위에 맥동 테두리와 남은 초 숫자(9~1, 3초 이하는 빠르게 점멸)
  if (G.tbs && (S.state === 'play' || S.state === 'practice')) drawTimeBombs(ctx, G, s);
  if (S.paused) { ctx.fillStyle = 'rgba(10,16,28,.72)'; ctx.fillRect(0, 0, W, H); }
}
// 합동보드: 동료의 떨어지는 블록(흰 테두리)과 착지 자리(점선), "여기 내가!" 반짝임
function label(ctx, text, x, y, s, W) {
  ctx.font = '700 ' + Math.max(10, Math.round(s * 0.72)) + 'px "Noto Sans KR", sans-serif';
  const w = ctx.measureText(text).width + 10, h = Math.max(14, s * 0.95);
  const lx = Math.max(1, Math.min(W - w - 1, x - w / 2)), ly = Math.max(1, y - h - 2);
  ctx.fillStyle = 'rgba(10,16,28,.88)'; ctx.fillRect(lx, ly, w, h);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, lx + w / 2, ly + h / 2 + 0.5);
}
function drawMate(ctx, G, s) {
  const co = S.co, p = co.matePiece, W = COLS * s;
  ctx.save();
  if (p) {
    let gy = 0; while (gy < ROWS && !collide(p, 0, gy + 1)) gy++;
    const cells = cellsOf(p);
    ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5;
    for (const [x, y] of cells) if (y + gy >= 0) ctx.strokeRect(x * s + 2.5, (y + gy) * s + 2.5, s - 5, s - 5);
    ctx.setLineDash([]);
    ctx.globalAlpha = 0.78;
    for (const [x, y] of cells) if (y >= 0) paintCell(ctx, x * s, y * s, s, p.t + 1);
    ctx.globalAlpha = 1; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    for (const [x, y] of cells) if (y >= 0) ctx.strokeRect(x * s + 1, y * s + 1, s - 2, s - 2);
    const xs = cells.map((c) => c[0]), ys = cells.map((c) => c[1]);
    const name = ui.mateName ? ui.mateName() : '';
    if (name) label(ctx, name, (Math.min(...xs) + Math.max(...xs) + 1) / 2 * s, Math.max(s, Math.min(...ys) * s), s, W);
  }
  const f = co.flash;
  if (f && performance.now() < f.until && f.cells.length) {
    const a = 0.35 + 0.35 * Math.sin(performance.now() / 90);
    ctx.fillStyle = 'rgba(255,200,87,' + a.toFixed(3) + ')'; ctx.strokeStyle = '#ffc857'; ctx.lineWidth = 2.5;
    for (const [x, y] of f.cells) { ctx.fillRect(x * s + 1, y * s + 1, s - 2, s - 2); ctx.strokeRect(x * s + 1.5, y * s + 1.5, s - 3, s - 3); }
    if (f.name) label(ctx, f.name + ': 여기!', (f.cells[0][0] + 0.5) * s, Math.min(...f.cells.map((c) => c[1])) * s, s, W);
  }
  ctx.restore();
}
function drawTimeBombs(ctx, G, s) {
  const T = G.clock;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const until = G.tbs[y] && G.tbs[y][x];
    if (!until) continue;
    const px = x * s, py = y * s, cx = px + s / 2, cy = py + s / 2;
    const left = Math.max(0, until - T);
    const secs = Math.max(1, Math.min(10, Math.ceil(left / 1000)));
    const hot = secs <= 3;                          // 3초 이하: 빠른 점멸
    const pulse = 0.5 + 0.5 * Math.sin(T / (hot ? 70 : 150));
    ctx.save();
    ctx.lineWidth = Math.max(2, s * (hot ? 0.15 : 0.1));
    ctx.strokeStyle = 'rgba(255,' + Math.round(64 + 70 * pulse) + ',48,' + (0.6 + 0.4 * pulse).toFixed(3) + ')';
    ctx.strokeRect(px + ctx.lineWidth / 2 + 1, py + ctx.lineWidth / 2 + 1, s - ctx.lineWidth - 2, s - ctx.lineWidth - 2);
    if (hot) { ctx.fillStyle = 'rgba(255,59,48,' + (0.14 + 0.24 * pulse).toFixed(3) + ')'; ctx.fillRect(px + 1, py + 1, s - 2, s - 2); }
    const blinkOff = hot && pulse < 0.22;
    const r = Math.max(6, s * 0.42);
    ctx.fillStyle = 'rgba(10,16,28,.84)';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.2832); ctx.fill();
    ctx.lineWidth = Math.max(1.2, s * 0.06);
    ctx.strokeStyle = hot ? 'rgba(255,224,102,' + (0.45 + 0.55 * pulse).toFixed(3) + ')' : 'rgba(255,255,255,.55)';
    ctx.stroke();
    if (!blinkOff) {
      const fs = Math.max(8, Math.round(s * (secs >= 10 ? 0.56 : 0.74)));
      ctx.font = '800 ' + fs + 'px "DM Mono", "Jua", sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = hot ? '#ffe066' : '#ffffff';
      ctx.fillText(String(secs), cx, cy + Math.max(0.5, s * 0.04));
    }
    ctx.restore();
  }
}

// ---------- 아이템 상태·고유 이펙트(보드 캔버스에 상시 표시) ----------
// 먹물 얼룩 배치(한 번만 계산) — 보드 칸 단위 좌표
let _ink = null;
function inkBlobs() {
  if (_ink) return _ink;
  const r = mulberry32(9137), out = [];
  for (let gy = 0; gy < 5; gy++) for (let gx = 0; gx < 6; gx++) {
    out.push({ cx: ((gx + 0.5 + (r() - 0.5) * 0.8) / 6) * COLS, cy: 8 + ((gy + 0.5 + (r() - 0.5) * 0.8) / 5) * (ROWS - 8), rad: 1.55 + r() * 1.35, ph: r() * 6.283, lobe: 5 + Math.floor(r() * 3), sp: 0.7 + r() * 0.6 });
  }
  for (let i = 0; i < 18; i++) out.push({ cx: r() * COLS, cy: 6.6 + r() * (ROWS - 6.6), rad: 0.32 + r() * 0.75, ph: r() * 6.283, lobe: 4, sp: 1.15 });
  _ink = out; return out;
}
function inkBlob(ctx, x, y, rad, lobe, ph, k) {
  ctx.beginPath();
  const n = 20;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = rad * (0.76 + 0.24 * Math.sin(a * lobe + ph)) * k;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}
function drawFx(ctx, G, s, W, H) {
  const T = G.clock;
  // 가속: 주황 스피드라인
  if (fxOn('fast')) {
    ctx.save();
    ctx.strokeStyle = 'rgba(240,80,77,.75)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
    for (let i = 0; i < 8; i++) {
      const x = i % 2 ? W - 3 - (i % 3) * s * 0.45 : 3 + (i % 3) * s * 0.45;
      const y = ((T * 0.2 + i * 71) % (H + 70)) - 35;
      const g = ctx.createLinearGradient(0, y - 30, 0, y + 26);
      g.addColorStop(0, 'rgba(240,130,90,0)'); g.addColorStop(1, 'rgba(255,190,120,.85)');
      ctx.strokeStyle = g; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y - 30); ctx.lineTo(x, y + 26); ctx.stroke();
    }
    ctx.restore();
  }
  // 감속: 청록 물결·물방울
  if (fxOn('slow')) {
    ctx.save();
    const a = 0.28 + 0.16 * Math.sin(T / 260);
    const g = ctx.createLinearGradient(0, H * 0.4, 0, H);
    g.addColorStop(0, 'rgba(90,220,200,0)'); g.addColorStop(1, 'rgba(90,220,200,' + a.toFixed(3) + ')');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(110,230,210,.8)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
    ctx.fillStyle = 'rgba(170,245,232,.5)';
    for (let i = 0; i < 8; i++) {
      const x = (i * 53 + 7) % W, y = H - ((T * 0.022 + i * 61) % (H + 40));
      ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, s * 0.16), 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  // 반전: 보라 점선 테두리 + 좌우 화살표
  if (fxOn('rev')) {
    ctx.save();
    ctx.strokeStyle = 'rgba(200,120,255,.85)'; ctx.lineWidth = 3; ctx.setLineDash([10, 7]); ctx.lineDashOffset = -T / 40; ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
    ctx.setLineDash([]);
    for (const side of [-1, 1]) {
      const cx = W / 2 + side * s * 1.7, cy = s * 1.5;
      ctx.fillStyle = 'rgba(200,120,255,.9)';
      ctx.beginPath(); ctx.moveTo(cx + side * s * 0.85, cy); ctx.lineTo(cx - side * s * 0.5, cy - s * 0.68); ctx.lineTo(cx - side * s * 0.5, cy + s * 0.68); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  // 회오리: 소용돌이 호
  if (G.fx.swirl > T) {
    const left = Math.max(0, Math.min(1, (G.fx.swirl - T) / 900));
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.rotate(T / 260);
    ctx.strokeStyle = 'rgba(140,220,255,' + (0.8 * left).toFixed(3) + ')'; ctx.lineWidth = Math.max(2, s * 0.24);
    for (let a = 0; a < 5; a++) { ctx.beginPath(); ctx.arc(0, 0, (0.22 + a * 0.17) * W, a * 1.2, a * 1.2 + 1.5); ctx.stroke(); }
    ctx.restore();
  }
  // 먹물: 단색 사각형 대신 얼룩·방울이 번지며 가림
  if (fxOn('fog')) {
    const t0 = G.fx.fogT0 || G.fx.fog - 6000;
    const spread = Math.max(0, Math.min(1, (T - t0) / 420));
    ctx.save();
    ctx.fillStyle = 'rgba(6,9,16,.70)'; ctx.fillRect(0, 8 * s, W, H - 8 * s);
    ctx.fillStyle = 'rgba(4,7,14,.97)';
    for (const b of inkBlobs()) {
      const k = Math.min(1, spread * b.sp);
      if (k <= 0.02) continue;
      const wob = 1 + 0.03 * Math.sin(T / 320 + b.ph);
      inkBlob(ctx, b.cx * s, b.cy * s, b.rad * s * wob, b.lobe, b.ph, k);
    }
    ctx.strokeStyle = 'rgba(120,80,180,.28)'; ctx.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {
      const b = inkBlobs()[i * 4];
      ctx.beginPath(); ctx.arc(b.cx * s, b.cy * s, b.rad * s * 0.82, 0, 6.283); ctx.stroke();
    }
    ctx.restore();
  }
  // 회전잠금: 테두리 + 잠금 배지 + 남은 초 (회전 시도 시 붉은 플래시)
  if (G.fx.lockRot > T) {
    ctx.save();
    ctx.strokeStyle = 'rgba(240,80,77,.85)'; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
    const cx = W / 2, cy = s * 3.1, r = Math.max(13, s * 1.9);
    const pul = 0.5 + 0.5 * Math.sin(T / 140);
    ctx.fillStyle = 'rgba(10,16,28,.88)'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(240,80,77,' + (0.6 + 0.4 * pul).toFixed(3) + ')'; ctx.stroke();
    drawIcon(ctx, 10, cx, cy, r * 0.62);
    const secs = Math.ceil((G.fx.lockRot - T) / 1000);
    ctx.font = '700 ' + Math.max(10, Math.round(s * 0.85)) + 'px "DM Mono", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff'; ctx.fillText(String(secs), cx, cy + r + Math.max(8, s * 0.85));
    ctx.restore();
    if (G.clock < (G.fx.lockFlash || 0)) { ctx.fillStyle = 'rgba(240,80,77,.30)'; ctx.fillRect(0, 0, W, H); }
  }
  // 방패: 푸른 에너지 막
  if (G.fx.shield || G.clock < (G.fx.shieldFlash || 0)) {
    const flash = G.clock < (G.fx.shieldFlash || 0);
    const a = flash ? 0.9 : 0.42 + 0.25 * Math.sin(T / 120);
    ctx.save();
    ctx.fillStyle = 'rgba(61,139,255,' + (flash ? 0.16 : 0.06 + 0.04 * Math.sin(T / 90)).toFixed(3) + ')'; ctx.fillRect(0, 0, W, H);
    ctx.lineWidth = Math.max(2.5, s * 0.24); ctx.strokeStyle = 'rgba(61,139,255,' + a.toFixed(3) + ')'; ctx.strokeRect(2, 2, W - 4, H - 4);
    ctx.lineWidth = 1.2; ctx.strokeStyle = 'rgba(190,225,255,' + (a * 0.9).toFixed(3) + ')'; ctx.strokeRect(5.5, 5.5, W - 11, H - 11);
    // 모서리 에너지 점
    for (const [px, py] of [[7, 7], [W - 7, 7], [7, H - 7], [W - 7, H - 7]]) {
      ctx.fillStyle = 'rgba(160,210,255,' + (0.5 + 0.4 * Math.sin(T / 160 + px + py)).toFixed(3) + ')';
      ctx.beginPath(); ctx.arc(px, py, Math.max(2, s * 0.2), 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  // 폭탄블록: 현재 블록 중심에 폭탄 배지
  if (G.cur && G.cur.bomb) {
    const cs = cellsOf(G.cur);
    let sx = 0, sy = 0; cs.forEach(([x, y]) => { sx += x; sy += y; });
    const bx = Math.round(sx / cs.length), by = Math.round(sy / cs.length);
    if (by >= 0) {
      const cx = (bx + 0.5) * s, cy = (by + 0.5) * s;
      const r = s * (0.5 + 0.05 * Math.sin(T / 80));
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.283); ctx.fillStyle = 'rgba(20,12,6,.74)'; ctx.fill();
      ctx.lineWidth = Math.max(1.6, s * 0.11); ctx.strokeStyle = 'rgba(255,160,70,' + (0.68 + 0.32 * Math.sin(T / 80)).toFixed(3) + ')'; ctx.stroke();
      drawIcon(ctx, 12, cx, cy, r * 0.68);
      ctx.restore();
    }
  }
}
export function paintSlot(c, e, x0, y0, w, h, s, alpha) {
  const m = SHAPES[e.t][0], n = m.length;
  let minX = n, maxX = -1, minY = n, maxY = -1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const pw = (maxX - minX + 1) * s, ph = (maxY - minY + 1) * s;
  const ox = x0 + (w - pw) / 2, oy = y0 + (h - ph) / 2;
  c.globalAlpha = alpha;
  let k = 0;
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) if (m[y][x]) {
    paintCell(c, ox + (x - minX) * s, oy + (y - minY) * s, s, e.t + 1);
    if (e.it && k === e.ci) paintItem(c, ox + (x - minX) * s, oy + (y - minY) * s, s, e.it);
    k++;
  }
  c.globalAlpha = 1;
}
export function drawPreviews() {
  const G = S.G;
  S.hctx = fit(el.cvHold, HOLD_CV, HOLD_CV); S.nctx = fit(el.cvNext, 52, 3 * 46);
  if (!G) return;
  if (G.hold) paintSlot(S.hctx, G.hold, 0, 0, HOLD_CV, HOLD_CV, 11, G.canHold ? 1 : 0.35);
  S.hctx2 = fit(el.cvHold2, 34, 26);
  if (G.hold) paintSlot(S.hctx2, G.hold, 0, 0, 34, 26, 7, 1);
  el.bHold.classList.toggle('used', !G.canHold);
  if (el.holdBox) el.holdBox.classList.toggle('used', !G.canHold);
  for (let i = 0; i < 3; i++) paintSlot(S.nctx, G.queue[i], 0, i * 46, 52, 46, 12, 1);
}
export function syncHud() {
  const G = S.G;
  const wt = S.state === 'watch' ? ui.watchTarget() : null;
  const s = G ? G.score : (wt ? wt.s : 0), l = G ? G.lines : (wt ? wt.l : 0), v = G ? G.level : 1, p = G ? G.pend : 0;
  const hud = S.hud;
  if (s !== hud.s) { hud.s = s; el.stScore.textContent = s.toLocaleString('ko-KR'); }
  if (l !== hud.l) { hud.l = l; el.stLines.textContent = l; }
  if (v !== hud.v) { hud.v = v; el.stLevel.textContent = v; }
  if (p !== hud.p) { hud.p = p; el.garbFill.style.height = Math.min(1, p / ROWS) * 100 + '%'; }
}
