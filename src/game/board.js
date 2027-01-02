// 같이 테트리스 — 보드/피스 핵심 메커니즘 (스폰 · 이동 · 회전 · 락 · 줄 클리어 · 낙하)
import { COLS, ROWS, SHAPES, SRS_JLSTZ, SRS_I, COMBO_ATK, pickItem, mulberry32, bombExplode, newTbs, SPRINT_LINES, ULTRA_MS, ITEM_CHANCE, ITEM_GAP } from '../config.js';
import { S, game, ui, hooks, say } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';
import { frozen } from './duel.js';

export function newGame(seed, mode) {
  return {
    mode, variant: 'classic', tetrises: 0, tspins: 0, itemWait: ITEM_GAP,
    board: Array.from({ length: ROWS }, () => new Array(COLS).fill(0)),
    items: Array.from({ length: ROWS }, () => new Array(COLS).fill(0)),
    tbs: newTbs(), tbHit: null,           // tbs[y][x] = 시한폭탄이 터질 절대 시각(ms)
    rng: mulberry32(seed >>> 0), queue: [], hold: null, canHold: true,
    score: 0, lines: 0, level: 1, pend: 0, cur: null,
    acc: 0, lockT: 0, lockResets: 0, over: false, win: false, atkSeq: 0, combo: 0, maxCombo: 0, b2b: false, lastRot: false,
    itSeq: 0, itLog: [], clock: 0, inv: [], fx: { fast: 0, rev: 0, fog: 0, slow: 0, shield: false, lockRot: 0, swirl: 0, lockFlash: 0, fogT0: 0, shieldFlash: 0 }
  };
}
export function fillQueue() {
  const G = S.G;
  while (G.queue.length < 7) {
    const bag = [0, 1, 2, 3, 4, 5, 6];
    for (let i = 6; i > 0; i--) { const j = Math.floor(G.rng() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    for (const t of bag) {
      const e = { t, it: 0, ci: 0 };
      if (G.mode === 'item') {
        if (G.itemWait > 0) G.itemWait--;
        else if (G.rng() < ITEM_CHANCE) { e.it = pickItem(G.rng()); e.ci = Math.floor(G.rng() * 4); G.itemWait = ITEM_GAP; }
      }
      G.queue.push(e);
    }
  }
}
export function makePiece(e) {
  const m = SHAPES[e.t][0], n = m.length;
  let first = 0; while (first < n && !m[first].some(Boolean)) first++;
  // 합동보드: 대표는 왼쪽, 동료는 오른쪽에서 나와 서로 겹치지 않게 시작한다
  const mid = S.co ? (S.co.isCap ? COLS / 4 : COLS * 3 / 4) : COLS / 2;
  return { t: e.t, it: e.it, ci: e.ci, rot: 0, x: Math.floor(mid - n / 2), y: -first, bomb: e.bomb ? 1 : 0 };
}
export function cellsOf(p, rot) {
  const m = SHAPES[p.t][rot === undefined ? p.rot : rot], n = m.length, out = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) out.push([p.x + x, p.y + y]);
  return out;
}
export function collide(p, ox, oy, rot) {
  const G = S.G;
  const m = SHAPES[p.t][rot === undefined ? p.rot : rot], n = m.length;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!m[y][x]) continue;
    const bx = p.x + x + (ox || 0), by = p.y + y + (oy || 0);
    if (bx < 0 || bx >= COLS || by >= ROWS) return true;
    if (by >= 0 && G.board[by][bx]) return true;
  }
  return false;
}
export function spawnNext() {
  const G = S.G;
  const e = G.queue.shift(); fillQueue();
  G.cur = makePiece(e); S.prevDirty = true; G.lastRot = false;
  if (collide(G.cur)) game.die();
}
export const can = () => (S.state === 'play' || S.state === 'practice') && S.G && !S.G.over && !S.paused && !(S.state === 'play' && frozen());   // 기사 대결 중에는 판이 멈춘다
export function bump() {
  const G = S.G;
  if (collide(G.cur, 0, 1) && G.lockResets < 15) { G.lockT = 0; G.lockResets++; }
}
export function tryMove(dx, dy) {
  const G = S.G;
  if (collide(G.cur, dx, dy)) return false;
  G.cur.x += dx; G.cur.y += dy; G.lastRot = false;
  if (dx !== 0) { bump(); sfx('move'); }
  return true;
}
export const fxOn = (k) => !!S.G && S.G.fx[k] > S.G.clock;
export function move(dx) { if (can()) tryMove(fxOn('rev') ? -dx : dx, 0); }
export function softStep() { if (can() && tryMove(0, 1)) { S.G.score++; S.G.acc = 0; } }
export function rotate(dir) {
  if (!can()) return;
  const G = S.G;
  if (fxOn('lockRot')) {                      // 회전잠금(10): 6초 동안 회전 차단 + 잠금 배지·사운드 피드백
    G.fx.lockFlash = G.clock + 260;
    sfx('lockrot'); buzz(24);
    if (ui.fx && ui.fx.lockDenied) ui.fx.lockDenied();
    return;
  }
  const from = G.cur.rot, nr = (from + dir + 4) % 4;
  const list = G.cur.t === 1 ? [[0, 0]] : ((G.cur.t === 0 ? SRS_I : SRS_JLSTZ)[from + '' + nr] || [[0, 0]]);
  for (const k of list) {
    if (!collide(G.cur, k[0], -k[1], nr)) { G.cur.x += k[0]; G.cur.y -= k[1]; G.cur.rot = nr; G.lastRot = true; bump(); sfx('rot'); return; }
  }
}
export function hardDrop() {
  if (!can()) return;
  const G = S.G;
  let n = 0; while (!collide(G.cur, 0, 1)) { G.cur.y++; n++; }
  if (n) G.lastRot = false;
  G.score += 2 * n; lock(true);
}
export function holdPiece() {
  if (!can() || !S.G.canHold) return;
  const G = S.G;
  const cur = { t: G.cur.t, it: G.cur.it, ci: G.cur.ci, bomb: G.cur.bomb || 0 };
  if (!G.hold) { G.hold = cur; spawnNext(); }
  else { const h = G.hold; G.hold = cur; G.cur = makePiece(h); if (collide(G.cur)) { game.die(); return; } }
  G.canHold = false; G.lockT = 0; G.lockResets = 0; G.acc = 0; S.prevDirty = true; G.lastRot = false; sfx('hold');
}
// 판이 바뀌어(방해 줄 상승·회오리) 떨어지던 블록이 겹치면 빈 곳까지 위로 올린다
export function unstick() {
  const G = S.G;
  if (!G || !G.cur) return;
  let guard = ROWS;
  while (collide(G.cur) && guard-- > 0) G.cur.y--;
}
export function addGarbage(k) {
  const G = S.G;
  const hole = Math.floor(Math.random() * COLS);
  for (let i = 0; i < k; i++) {
    if (G.board[0].some((v) => v > 0)) return false;
    G.board.shift(); G.items.shift(); if (G.tbs) G.tbs.shift();
    const row = new Array(COLS).fill(8); row[hole] = 0;
    G.board.push(row); G.items.push(new Array(COLS).fill(0)); if (G.tbs) G.tbs.push(new Array(COLS).fill(0));
    unstick();
  }
  return true;
}
export function isTspin() {
  const G = S.G;
  const c = G.cur;
  if (c.t !== 2 || !G.lastRot) return false;
  let k = 0;
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const x = c.x + 1 + dx, y = c.y + 1 + dy;
    if (x < 0 || x >= COLS || y >= ROWS || (y >= 0 && G.board[y][x])) k++;
  }
  return k >= 3;
}
// ext: 합동보드에서 대표가 동료의 블록을 판에 반영할 때 { owner } — 내 블록 흐름(새 블록·보관)은 건드리지 않는다
export function lock(hard, ext) {
  const G = S.G;
  if (!ext && S.co && !S.co.isCap) {
    hooks.mateLock(hard);
    G.canHold = true; G.lockT = 0; G.lockResets = 0; G.acc = 0; spawnNext(); return;
  }
  let out = false;
  const tsp = isTspin();
  cellsOf(G.cur).forEach(([x, y], k) => {
    if (y < 0) { out = true; return; }
    G.board[y][x] = G.cur.t + 1;
    if (G.cur.it && k === G.cur.ci) G.items[y][x] = G.cur.it;
  });
  if (out) { game.die(); return; }
  // 폭탄블록(12): 착지한 블록의 중심 주변 3×3 을 한 번에 폭발 제거 + 점수 보너스
  let bombInfo = null;
  let tbDefused = null;
  if (G.cur.bomb) {
    const cs = cellsOf(G.cur);
    let sx = 0, sy = 0; cs.forEach(([x, y]) => { sx += x; sy += y; });
    const cx = Math.max(0, Math.min(COLS - 1, Math.round(sx / cs.length)));
    const cy = Math.max(0, Math.min(ROWS - 1, Math.round(sy / cs.length)));
    // 폭발 범위 안에 있던 시한폭탄은 함께 해체된다
    if (G.tbs) for (let yy = Math.max(0, cy - 1); yy <= Math.min(ROWS - 1, cy + 1); yy++) for (let xx = Math.max(0, cx - 1); xx <= Math.min(COLS - 1, cx + 1); xx++) if (G.tbs[yy] && G.tbs[yy][xx]) tbDefused = [xx, yy];
    const removed = bombExplode(G.board, G.items, cx, cy, G.tbs);
    const bonus = (150 + 25 * removed) * G.level;
    G.score += bonus;
    bombInfo = { cx, cy, removed, bonus };
  }
  const full = [];
  for (let y = 0; y < ROWS; y++) if (G.board[y].every((v) => v > 0)) full.push(y);
  const n = full.length;
  // 줄을 지우면 그 줄에 심겨 있던 시한폭탄은 해체된다(보상 아이템으로 획득되지 않는다)
  if (G.tbs) for (const fy of full) for (let x = 0; x < COLS; x++) if (G.tbs[fy] && G.tbs[fy][x]) { tbDefused = [x, fy]; G.tbs[fy][x] = 0; }
  if (n && G.mode === 'item') {
    for (let i = full.length - 1; i >= 0; i--) for (let x = 0; x < COLS; x++) if (G.items[full[i]][x]) hooks.gainItem(G.items[full[i]][x]);
  }
  const kb = [], ki = [], kt = [];
  for (let y = 0; y < ROWS; y++) if (!full.includes(y)) { kb.push(G.board[y]); ki.push(G.items[y]); kt.push((G.tbs && G.tbs[y]) || new Array(COLS).fill(0)); }
  while (kb.length < ROWS) { kb.unshift(new Array(COLS).fill(0)); ki.unshift(new Array(COLS).fill(0)); kt.unshift(new Array(COLS).fill(0)); }
  G.board = kb; G.items = ki; G.tbs = kt;
  if (tbDefused) { G.tbHit = { x: tbDefused[0], y: tbDefused[1], at: G.clock }; sfx('tbdefuse'); buzz(20); if (ui.fx && ui.fx.tbDefuse) ui.fx.tbDefuse(tbDefused[0], tbDefused[1]); }
  if (n === 4) G.tetrises++;
  if (tsp && n) G.tspins++;
  let atk = 0;
  const tags = [];
  const perfect = n > 0 && G.board.every((r) => r.every((v) => !v));
  if (n) {
    if (ui.themeClear) ui.themeClear(n, full);   // 맵 테마 줄 삭제 반응(별빛·노을빛·반딧불이·파문·네온 파동)
    G.lines += n; bumpLevel(1 + Math.floor(G.lines / 7));
    G.score += (tsp ? [0, 800, 1200, 1600][n] : [0, 100, 300, 500, 800][n]) * G.level;
    atk = tsp ? [0, 2, 4, 6][n] : [0, 0, 1, 2, 4][n];
    if (tbDefused) tags.push('시한폭탄 해체!');
    if (n === 4 || tsp) { if (G.b2b) { atk += 1; tags.push('백투백'); G.score += 150 * G.level; } G.b2b = true; } else G.b2b = false;
    G.combo++;
    if (G.combo - 1 > G.maxCombo) G.maxCombo = G.combo - 1;
    const cb = COMBO_ATK[Math.min(G.combo - 1, COMBO_ATK.length - 1)];
    if (G.combo >= 2) { tags.push('콤보 ' + (G.combo - 1)); G.score += 50 * (G.combo - 1) * G.level; }
    atk += cb;
    if (perfect) { atk += 6; tags.push('올 클리어!'); G.score += 1500 * G.level; }
  } else {
    G.combo = 0;
    if (tsp) G.score += 400 * G.level;
    if (tbDefused) tags.push('시한폭탄 해체!');
  }
  if (atk > 0 && G.pend > 0) { const c = Math.min(G.pend, atk); G.pend -= c; atk -= c; if (hooks.duelOffset) hooks.duelOffset(c, ext && ext.owner); }
  if (atk > 0 && (S.nroom || S.botOn)) game.sendAttack(atk);
  if (n === 0 && G.pend > 0) { const k = Math.min(8, G.pend); G.pend -= k; sfx('rise'); sfx('hit'); buzz([40, 30, 40]); if (ui.fx && ui.fx.garbageLanded) ui.fx.garbageLanded(k); if (!addGarbage(k)) { game.die(); return; } }
  if (bombInfo) {
    say('폭탄 폭발! +' + bombInfo.bonus); sfx('boom'); buzz([60, 30, 90]);
    if (ui.fx && ui.fx.boom) ui.fx.boom(bombInfo.cx, bombInfo.cy, bombInfo.removed);
  }
  const head = tsp ? 'T-스핀' + ['', ' 싱글', ' 더블', ' 트리플'][n] : (n === 4 ? '테트리스!' : n === 3 ? '트리플' : n === 2 ? '더블' : '');
  const msg = [head].concat(tags).filter(Boolean).join(' · ');
  if (msg) say(bombInfo && msg !== '시한폭탄 해체!' ? '폭탄 폭발! · ' + msg : msg);
  if (n) {
    sfx('clear', { n, combo: G.combo - 1, tspin: tsp, perfect });
    buzz(n >= 4 ? [30, 30, 60] : n >= 2 ? [20, 20, 30] : 14);
  } else if (tsp) { sfx('tspin'); buzz(20); }
  else if (hard) { sfx('drop'); buzz(8); }
  else sfx('lock');
  if (ext) return;
  G.canHold = true; G.lockT = 0; G.lockResets = 0; G.acc = 0;
  if (G.variant === 'sprint' && G.lines >= SPRINT_LINES) { game.finishRun(); return; }
  spawnNext();
}
// level goes up every 7 lines, and also by itself every 60 seconds so long matches keep speeding up
export function bumpLevel(v) { if (S.G && v > S.G.level) { S.G.level = v; say('레벨 ' + v); } }
export function update(dt) {
  const G = S.G;
  if (!G || G.over) return;
  let interval = Math.max(60, 820 - (G.level - 1) * 72);
  if (fxOn('fast')) interval = Math.max(35, interval / 3);
  if (fxOn('slow')) interval = interval * 2.2;
  G.clock += dt;
  if (G.variant === 'ultra' && G.clock >= ULTRA_MS) { G.clock = ULTRA_MS; game.finishRun(); return; }
  if (G.variant === 'classic') bumpLevel(1 + Math.floor(G.clock / 60000));   // 시간 가속은 기본 규칙에서만
  G.acc += dt;
  while (G.acc >= interval) { G.acc -= interval; if (!tryMove(0, 1)) { G.acc = 0; break; } }
  if (collide(G.cur, 0, 1)) { G.lockT += dt; if (G.lockT >= 500) lock(); } else G.lockT = 0;
  if (!G.over) tickTimeBombs();
}
// 시한폭탄(13): 카운트다운이 끝난 칸은 터져 방해 줄 2줄이 아래에서 올라온다.
export function tickTimeBombs() {
  const G = S.G;
  if (!G || !G.tbs || G.over) return;
  const boom = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const until = G.tbs[y] && G.tbs[y][x];
    if (until && G.clock >= until) { boom.push([x, y]); G.tbs[y][x] = 0; }
  }
  if (!boom.length) return;
  const c = boom[boom.length - 1];
  G.tbBoom = { x: c[0], y: c[1], at: G.clock };
  say('시한폭탄 폭발! 방해 줄 2줄');
  sfx('tbbomb'); buzz([70, 40, 110]);
  if (ui.fx && ui.fx.tbBoom) ui.fx.tbBoom(c[0], c[1]);
  for (let i = 0; i < boom.length; i++) if (!addGarbage(2)) { game.die(); return; }
}
export function boardStr() {
  const G = S.G;
  if (!G) return null;
  // 시한폭탄이 심긴 블록 칸은 'm'(109) 으로 보내 상대 미니보드에서 붉게 점멸하게 한다
  const rows = G.board.map((r, y) => r.map((v, x) => (v && G.tbs && G.tbs[y] && G.tbs[y][x]) ? 'm' : (v && G.items[y][x] ? String.fromCharCode(96 + G.items[y][x]) : String(v))));
  if (G.cur && S.state === 'play') {
    cellsOf(G.cur).forEach(([x, y], k) => {
      if (y >= 0 && y < ROWS) rows[y][x] = (G.cur.it && k === G.cur.ci) ? String.fromCharCode(96 + G.cur.it) : String(G.cur.t + 1);
    });
  }
  // 합동보드: 구경하는 사람에게는 동료 블록도 함께 보인다
  const mp = S.co && S.co.matePiece;
  if (mp && S.state === 'play') for (const [x, y] of cellsOf(mp)) if (y >= 0 && y < ROWS && x >= 0 && x < COLS) rows[y][x] = String(mp.t + 1);
  return rows.map((r) => r.join('')).join('');
}
