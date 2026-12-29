// 같이 테트리스 — AI 봇 1:1 대전 (휴리스틱 배치 + 가비지/아이템 주고받기)
// 봇은 S.others 의 'bot' 항목으로 표현되어, 레일 표시·공격·아이템·승패 판정이 기존 멀티플레이 경로를 그대로 탄다.
import { COLS, ROWS, SHAPES, ITEMS, BAG, COMBO_ATK, pickItem, lsSet, swirlRows, bombExplode, newTbs, plantTimeBomb, clearBottomRows, TIME_BOMB_MS, TIME_BOMB_BOOST_MS } from '../config.js';
import { S, game, ui, hooks, applyMap } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';

export const BOT_PEER = 'bot';
export const BOT_NAME = 'AI 봇';
const DIFF = {
  normal: { fallMs: 340, spawnDelay: 200, mistake: 0.2, itemMin: 1800, itemMax: 3400, label: '보통' },
  hard: { fallMs: 180, spawnDelay: 70, mistake: 0, itemMin: 900, itemMax: 1900, label: '어려움' },
  // PRO: 프로게이머급 — 75ms 낙하·25ms 스폰·실수 0 + 홀드 + 2수 앞 탐색 + 우물(4줄 테트리스)·콤보·시한폭탄 해체 전략
  pro: { fallMs: 75, spawnDelay: 25, mistake: 0, itemMin: 450, itemMax: 950, label: 'PRO', pro: true }
};

const botEntry = () => (S.others || []).find((o) => o.peer === BOT_PEER) || null;
const shapeCells = (t, rot) => {
  const m = SHAPES[t][rot], n = m.length, out = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) out.push([x, y]);
  return out;
};
function fits(board, t, rot, x, y) {
  for (const [cx, cy] of shapeCells(t, rot)) {
    const bx = x + cx, by = y + cy;
    if (bx < 0 || bx >= COLS || by >= ROWS) return false;
    if (by >= 0 && board[by][bx]) return false;
  }
  return true;
}

function fillQueue(B) {
  while (B.queue.length < 7) {
    const bag = [0, 1, 2, 3, 4, 5, 6];
    for (let i = 6; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; }
    for (const t of bag) {
      const e = { t, it: 0, ci: 0 };
      if (B.mode === 'item' && Math.random() < 0.3) { e.it = pickItem(Math.random()); e.ci = Math.floor(Math.random() * 4); }
      B.queue.push(e);
    }
  }
}

function landingY(board, t, rot, x) {
  let y = -4;
  if (!fits(board, t, rot, x, y)) return null;
  while (fits(board, t, rot, x, y + 1)) y++;
  for (const [, cy] of shapeCells(t, rot)) if (y + cy < 0) return null; // 천장에 걸침 = 둘 수 없음
  return y;
}

// 배치 평가 가중치 — 높이·구멍·울퉁불퉁함을 줄이면서, 2줄 이상 지우기(공격)를 노린다.
// (window.__ttBotW 로 실험용으로 덮어쓸 수 있음)
const W0 = { agg: 0.51, holes: 0.95, bump: 0.2, maxH: 0.25, l1: 0.5, l2: 3.0, l3: 8.0, l4: 18.0, singleAvoidMaxH: 8, singleAvoid: -12.0 };
function weights() { try { return Object.assign({}, W0, window.__ttBotW || {}); } catch (e) { return W0; } }

function evaluate(bd, lines, w) {
  let agg = 0, holes = 0, bump = 0, maxH = 0;
  const heights = new Array(COLS).fill(0);
  for (let x = 0; x < COLS; x++) {
    let h = 0, seen = false, hl = 0;
    for (let y = 0; y < ROWS; y++) {
      if (bd[y][x]) { if (!seen) { seen = true; h = ROWS - y; } }
      else if (seen) hl++;
    }
    heights[x] = h; agg += h; holes += hl; if (h > maxH) maxH = h;
  }
  for (let x = 0; x < COLS - 1; x++) bump += Math.abs(heights[x] - heights[x + 1]);
  let ls = 0;
  if (lines === 1) ls = (maxH <= w.singleAvoidMaxH ? w.singleAvoid : w.l1);
  else if (lines === 2) ls = w.l2;
  else if (lines === 3) ls = w.l3;
  else if (lines >= 4) ls = w.l4;
  return ls - agg * w.agg - holes * w.holes - bump * w.bump - maxH * w.maxH;
}

// 모든 회전·x 위치를 시뮬레이션해 가장 좋은 배치를 고른다(구멍·높이·울퉁불퉁함 최소화 + 줄 클리어 보상)
function chooseMove(B, e, mistake, lockRot) {
  const w = weights();
  const cands = [];
  const seenRot = new Set();
  for (let rot = 0; rot < (lockRot ? 1 : 4); rot++) {
    const key = SHAPES[e.t][rot].map((r) => r.join('')).join('/');
    if (seenRot.has(key)) continue;
    seenRot.add(key);
    for (let x = -3; x < COLS; x++) {
      const y = landingY(B.board, e.t, rot, x);
      if (y === null) continue;
      // 시뮬레이션 보드
      const bd = B.board.map((r) => r.slice());
      const cells = shapeCells(e.t, rot);
      cells.forEach(([cx, cy], k) => { const bx = x + cx, by = y + cy; if (by >= 0) bd[by][bx] = e.t + 1; });
      let lines = 0;
      for (let yy = 0; yy < ROWS; yy++) if (bd[yy].every((v) => v > 0)) lines++;
      if (lines) {
        const keep = bd.filter((r, yy) => !(r.every((v) => v > 0)));
        while (keep.length < ROWS) keep.unshift(new Array(COLS).fill(0));
        for (let yy = 0; yy < ROWS; yy++) bd[yy] = keep[yy];
      }
      cands.push({ rot, x, y, score: evaluate(bd, lines, w) });
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  if (mistake > 0 && cands.length > 2 && Math.random() < mistake) {
    return cands[1 + Math.floor(Math.random() * Math.min(2, cands.length - 1))];
  }
  return cands[0];
}

// ================= PRO 엔진 =================
// 공정한 규칙(같은 가방·공격량·아이템·시한폭탄·회전잠금) 위에서 사람 프로게이머처럼 둔다.
//  · 모든 회전·x 위치를 시뮬레이션하고, 상위 K개의 수에 대해 다음 블록(queue[0])의 최선 수까지 합산한다(2수 앞 탐색).
//  · 현재 블록과 홀드 블록(첫 홀드면 queue[0])을 모두 평가해 더 높은 쪽을 고른다(한 턴 1회 홀드).
//  · 판이 낮고 위기가 없으면 오른쪽 9열 1칸 우물을 비워 두고 4줄 테트리스를 노린다.
//  · 콤보 진행 중·대기 방해 줄(pend>0)·판 높음(maxH>=12)·임박한 시한폭탄은 즉각 줄 삭제를 우선한다.
//  · 시한폭탄(tbs)은 폭발 전 그 줄을 지우는 배치에 큰 가산점, 못 지우면 그 줄을 채우는 배치에 가산점.
//  (window.__ttBotWPro 로 실험용으로 덮어쓸 수 있음)
const WPRO = {
  agg: 0.55, holes: 1.05, holesDanger: 1.8, bump: 0.28, maxH: 0.35,
  l1: 0.35, l2: 2.6, l3: 8.0, l4: 26.0, b2b: 3.0,
  comboLine: 3.2, pendLine: 2.6, dangerLine: 1.8, dangerMaxH: 12,
  wellCol: COLS - 1, wellLow: 8, wellFill: 4.0, wellDepth: 1.0, wellBreak: 0,
  tbDefuse: 55.0, tbUrgent: 90.0, tbUrgentMs: 3000, tbFill: 1.6,
  nextW: 0.6, lookK: 10, holdMargin: 0.25
};
function proWeights() { try { return Object.assign({}, WPRO, window.__ttBotWPro || {}); } catch (e) { return WPRO; } }

function topHeight(bd) {
  let maxH = 0;
  for (let x = 0; x < COLS; x++) for (let y = 0; y < ROWS; y++) if (bd[y][x]) { const h = ROWS - y; if (h > maxH) maxH = h; break; }
  return maxH;
}

function collectBombs(B) {
  const out = [];
  const tbs = B.tbs;
  if (!tbs) return out;
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const until = tbs[y][x];
    if (until && until > B.clock) out.push({ x, y, left: until - B.clock });
  }
  return out;
}

function proContext(B, w) {
  const bombs = collectBombs(B);
  const maxH0 = topHeight(B.board);
  const urgent = bombs.some((b) => b.left <= w.tbUrgentMs);
  const well = maxH0 <= w.wellLow && maxH0 < w.dangerMaxH && B.combo === 0 && B.pend === 0 && !urgent;
  return { combo: B.combo, pend: B.pend, b2b: B.b2b, maxH0, bombs, tbUrgent: urgent, well };
}

// 첫 수를 둔 뒤 다음 블록을 평가할 문맥(콤보·대기 줄·백투백·시한폭탄 위치 이동)
function childContext(ctx, cand, w) {
  const cleared = cand.cleared;
  const lines = cand.lines;
  const atk = lines ? ([0, 0, 1, 2, 4][lines] + (lines >= 4 && ctx.b2b ? 1 : 0)) : 0;
  const pend = lines > 0 ? Math.max(0, ctx.pend - atk) : ctx.pend;
  const combo = lines > 0 ? ctx.combo + 1 : 0;
  const b2b = lines >= 4 ? true : (lines > 0 ? false : ctx.b2b);
  const bombs = [];
  if (ctx.bombs && ctx.bombs.length) {
    for (let i = 0; i < ctx.bombs.length; i++) {
      const b = ctx.bombs[i];
      if (cleared.indexOf(b.y) >= 0) continue;
      let shift = 0;
      for (let k = 0; k < cleared.length; k++) if (cleared[k] > b.y) shift++;
      bombs.push({ x: b.x, y: b.y + shift, left: b.left });
    }
  }
  const maxH0 = topHeight(cand.bd);
  const urgent = bombs.some((b) => b.left <= w.tbUrgentMs);
  const well = maxH0 <= w.wellLow && maxH0 < w.dangerMaxH && combo === 0 && pend === 0 && !urgent;
  return { combo, pend, b2b, maxH0, bombs, tbUrgent: urgent, well };
}

// 현재 블록의 모든 착지(회전·x)를 시뮬레이션해 (보드, 지운 줄, 지운 행) 목록을 만든다.
function enumeratePro(board, t, lockRot) {
  const out = [];
  const seenRot = new Set();
  for (let rot = 0; rot < (lockRot ? 1 : 4); rot++) {
    const key = SHAPES[t][rot].map((r) => r.join('')).join('/');
    if (seenRot.has(key)) continue;
    seenRot.add(key);
    const cells = shapeCells(t, rot);
    for (let x = -3; x < COLS; x++) {
      const y = landingY(board, t, rot, x);
      if (y === null) continue;
      const bd = board.map((r) => r.slice());
      const placed = [];
      for (let k = 0; k < cells.length; k++) {
        const bx = x + cells[k][0], by = y + cells[k][1];
        placed.push([bx, by]);
        if (by >= 0) bd[by][bx] = t + 1;
      }
      const cleared = [];
      for (let yy = 0; yy < ROWS; yy++) {
        if (!bd[yy].every((v) => v > 0)) continue;
        cleared.push(yy);
      }
      if (cleared.length) {
        const keep = [];
        for (let yy = 0; yy < ROWS; yy++) if (cleared.indexOf(yy) < 0) keep.push(bd[yy]);
        while (keep.length < ROWS) keep.unshift(new Array(COLS).fill(0));
        for (let yy = 0; yy < ROWS; yy++) bd[yy] = keep[yy];
      }
      out.push({ rot, x, y, lines: cleared.length, cleared, cells: placed, bd });
    }
  }
  return out;
}

// PRO 배치 평가
function evalPro(bd, lines, cleared, ctx, placed, w) {
  let agg = 0, holes = 0, bump = 0, maxH = 0;
  const heights = new Array(COLS).fill(0);
  for (let x = 0; x < COLS; x++) {
    let h = 0, seen = false, hl = 0;
    for (let y = 0; y < ROWS; y++) {
      if (bd[y][x]) { if (!seen) { seen = true; h = ROWS - y; } }
      else if (seen) hl++;
    }
    heights[x] = h; agg += h; holes += hl; if (h > maxH) maxH = h;
  }
  for (let x = 0; x < COLS - 1; x++) {
    if (ctx.well && x === w.wellCol - 1) continue;   // 우물(9열)은 8열과의 높이차를 울퉁불퉁함에서 제외
    bump += Math.abs(heights[x] - heights[x + 1]);
  }
  const danger = ctx.maxH0 >= w.dangerMaxH || ctx.pend > 0 || ctx.tbUrgent;
  let s = 0;
  if (lines === 1) s += w.l1; else if (lines === 2) s += w.l2; else if (lines === 3) s += w.l3; else if (lines >= 4) s += w.l4;
  if (lines >= 4 && ctx.b2b) s += w.b2b;
  if (lines > 0) {
    if (ctx.combo > 0) s += w.comboLine * lines;        // 콤보가 이어지면 즉시 콤보 클리어
    if (ctx.pend > 0) s += w.pendLine * lines;          // 들어올 방해 줄이 있으면 즉시 상쇄
    if (ctx.maxH0 >= w.dangerMaxH) s += w.dangerLine * lines;   // 판이 높으면 즉시 정리
  }
  s -= agg * w.agg;
  s -= holes * (danger ? w.holesDanger : w.holes);
  s -= bump * w.bump;
  s -= maxH * w.maxH;
  // 우물 전략: 판이 낮고 위기가 없으면 9열 1칸 우물을 비워 두고 4줄 테트리스를 노린다
  if (ctx.well && lines < 4) {
    let filledWell = 0;
    for (let y = 0; y < ROWS; y++) if (bd[y][w.wellCol]) filledWell++;
    const depth = Math.max(0, heights[w.wellCol - 1] - heights[w.wellCol]);
    s -= filledWell * w.wellFill;
    s += depth * w.wellDepth;
    if (lines > 0) s -= lines * (w.wellBreak || 0);   // 우물을 깨는 1~3줄 클리어는 억제하고 4줄 테트리스를 노린다
  }
  // 시한폭탄: 폭발 전 그 줄을 지우면 큰 가산점(해체), 못 지우면 그 줄을 채우는 배치에 가산점
  if (ctx.bombs && ctx.bombs.length) {
    for (let i = 0; i < ctx.bombs.length; i++) {
      const b = ctx.bombs[i];
      const urg = b.left <= w.tbUrgentMs;
      if (cleared && cleared.indexOf(b.y) >= 0) { s += w.tbDefuse + (urg ? w.tbUrgent : 0); continue; }
      if (placed) {
        for (let k = 0; k < placed.length; k++) if (placed[k][1] === b.y) { s += w.tbFill * (urg ? 2.5 : 1); break; }
      }
    }
  }
  return s;
}

// 한 블록의 최선 배치. nextT 가 있으면 상위 K개(K=lookK)에 대해 다음 블록의 최선 수까지 합산한다(2수 앞 탐색).
function bestProPlan(B, t, lockRot, nextT, w, ctx) {
  const cands = enumeratePro(B.board, t, lockRot);
  if (!cands.length) return null;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    c.s1 = evalPro(c.bd, c.lines, c.cleared, ctx, c.cells, w);
  }
  cands.sort((a, b) => b.s1 - a.s1);
  const hasNext = nextT !== null && nextT !== undefined && w.nextW > 0;
  if (!hasNext) { const b0 = cands[0]; b0.total = b0.s1; b0.s2 = 0; return b0; }
  const K = Math.max(1, Math.min(cands.length, w.lookK | 0 || 10));
  let best = cands[0], bestT = -Infinity;
  for (let i = 0; i < K; i++) {
    const c = cands[i];
    const ctx2 = childContext(ctx, c, w);
    const nxt = enumeratePro(c.bd, nextT, lockRot);
    let s2 = -1e6;
    for (let j = 0; j < nxt.length; j++) {
      const n = nxt[j];
      const sc = evalPro(n.bd, n.lines, n.cleared, ctx2, n.cells, w);
      if (sc > s2) s2 = sc;
    }
    c.s2 = s2;
    c.total = c.s1 + w.nextW * s2;
    if (c.total > bestT) { bestT = c.total; best = c; }
  }
  best.total = bestT;
  return best;
}

// 현재 블록 vs 홀드 블록(첫 홀드면 queue[0])을 모두 평가해 더 높은 쪽을 고른다.
function choosePro(B, e, lockRot) {
  const w = proWeights();
  const ctx = proContext(B, w);
  const q = B.queue;
  const nextA = q[0] ? q[0].t : null;
  let holdT = null, nextB = null;
  if (B.canHold) {
    if (B.hold) { holdT = B.hold.t; nextB = q[0] ? q[0].t : null; }
    else if (q[0]) { holdT = q[0].t; nextB = q[1] ? q[1].t : null; }
  }
  const planA = bestProPlan(B, e.t, lockRot, nextA, w, ctx);
  let planB = null;
  if (holdT !== null) planB = bestProPlan(B, holdT, lockRot, nextB, w, ctx);
  if (planB && (!planA || planB.total > planA.total + w.holdMargin)) return { plan: planB, hold: true };
  return { plan: planA, hold: false };
}

function botBoardStr(B) {
  // 시한폭탄이 심긴 블록 칸은 'm'(109) — 상대 레일 미니보드에서 붉게 점멸
  const rows = B.board.map((r, y) => r.map((v, x) => (v && B.tbs && B.tbs[y] && B.tbs[y][x]) ? 'm' : (v && B.items[y][x] ? String.fromCharCode(96 + B.items[y][x]) : String(v))));
  if (B.cur) {
    shapeCells(B.cur.t, B.cur.rot).forEach(([cx, cy], k) => {
      const x = B.cur.x + cx, y = B.cur.y + cy;
      if (y >= 0 && y < ROWS && x >= 0 && x < COLS) rows[y][x] = (B.cur.it && k === B.cur.ci) ? String.fromCharCode(96 + B.cur.it) : String(B.cur.t + 1);
    });
  }
  return rows.map((r) => r.join('')).join('');
}

function updateEntry() {
  const B = S.bot; const o = botEntry();
  if (!B || !o) return;
  o.b = botBoardStr(B);
  o.s = B.score; o.l = B.lines;
  o.st = B.alive ? 'play' : 'over';
  o.r = S.round;
}

function spawnBotPiece() {
  const B = S.bot;
  if (!B || !B.alive) return;
  fillQueue(B);
  let e = B.queue.shift();
  fillQueue(B);
  const locked = B.clock < (B.lockRotUntil || 0);   // 회전잠금(10): 회전 0(기본 자세)만 허용
  // 한 턴 1회 홀드 규칙 — 블록이 착지해 다음 블록이 나올 때마다 다시 홀드할 수 있다
  B.canHold = true;
  let plan = null;
  if (B.diff.pro) {
    const r = choosePro(B, e, locked);
    plan = r.plan;
    if (!plan) { botDie(); return; }
    if (r.hold) {
      // 홀드·스왑 모두 bomb(폭탄블록 12) 속성을 함께 보존한다(사람 holdPiece 와 같은 규칙)
      if (B.hold) { const h = B.hold; B.hold = { t: e.t, it: e.it, ci: e.ci, bomb: e.bomb ? 1 : 0 }; e = { t: h.t, it: h.it, ci: h.ci, bomb: h.bomb ? 1 : 0 }; }
      else { const nx = B.queue.shift(); fillQueue(B); B.hold = { t: e.t, it: e.it, ci: e.ci, bomb: e.bomb ? 1 : 0 }; e = nx; }
      B.canHold = false; B.holdUses++;
    }
  } else {
    plan = chooseMove(B, e, B.diff.mistake, locked);
    if (!plan) { botDie(); return; }
  }
  let y0 = Math.max(-3, plan.y - 5);
  if (!fits(B.board, e.t, plan.rot, plan.x, y0)) y0 = plan.y;
  B.cur = { t: e.t, it: e.it, ci: e.ci, rot: plan.rot, x: plan.x, y: y0, landing: plan.y, bomb: e.bomb ? 1 : 0 };
  B.stepAcc = 0; B.lockT = 0;
  updateEntry();
}

function addBotGarbage(k) {
  const B = S.bot;
  const hole = Math.floor(Math.random() * COLS);
  for (let i = 0; i < k; i++) {
    if (B.board[0].some((v) => v > 0)) return false;
    B.board.shift(); B.items.shift(); if (B.tbs) B.tbs.shift();
    const row = new Array(COLS).fill(8); row[hole] = 0;
    B.board.push(row); B.items.push(new Array(COLS).fill(0)); if (B.tbs) B.tbs.push(new Array(COLS).fill(0));
  }
  return true;
}

// 시한폭탄(13): 봇 보드에서도 카운트다운이 끝나면 방해 줄 2줄이 올라온다.
function botTickTimeBombs() {
  const B = S.bot;
  if (!B || !B.tbs || !B.alive) return;
  const boom = [];
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const until = B.tbs[y] && B.tbs[y][x];
    if (until && B.clock >= until) { boom.push([x, y]); B.tbs[y][x] = 0; }
  }
  if (!boom.length) return;
  const c = boom[boom.length - 1];
  B.lastTbBoom = { x: c[0], y: c[1], at: B.clock };
  if (ui.flashCard) ui.flashCard(BOT_PEER, '시한폭탄 폭발! +2줄');
  sfx('tbbomb'); buzz([40, 20, 60]);
  for (let i = 0; i < boom.length; i++) if (!addBotGarbage(2)) { updateEntry(); botDie(); return; }
  updateEntry();
}

function botDie() {
  const B = S.bot;
  if (!B || !B.alive) return;
  B.alive = false; B.cur = null;
  B.board = B.board.map((r) => r.slice()); B.items = B.items.map((r) => r.slice());
  if (B.tbs) B.tbs = B.tbs.map((r) => r.slice());
  updateEntry();
  if (game.checkWin) game.checkWin();
}

function sendBotGarbage(atk) {
  const B = S.bot, o = botEntry();
  if (!o) return;
  B.gSeq++;
  const g = { r: S.round, i: B.gSeq, n: atk, t: S.myPeer || 'me' };
  B.g = g; o.g = g;
}

function lockBot() {
  const B = S.bot;
  const cur = B.cur; if (!cur) return;
  B.pieces = (B.pieces || 0) + 1;
  const cells = shapeCells(cur.t, cur.rot).map(([x, y]) => [cur.x + x, cur.y + y]);
  let out = false;
  cells.forEach(([x, y], k) => {
    if (y < 0) { out = true; return; }
    B.board[y][x] = cur.t + 1;
    if (cur.it && k === cur.ci) B.items[y][x] = cur.it;
  });
  B.cur = null;
  if (out) { botDie(); return; }
  // 폭탄블록(12): 봇 블록도 착지 순간 중심 주변 3×3 폭발 제거 + 보너스
  let tbDefused = null;
  if (cur.bomb) {
    let sx = 0, sy = 0; cells.forEach(([x, y]) => { sx += x; sy += y; });
    const cx = Math.max(0, Math.min(COLS - 1, Math.round(sx / cells.length)));
    const cy = Math.max(0, Math.min(ROWS - 1, Math.round(sy / cells.length)));
    if (B.tbs) for (let yy = Math.max(0, cy - 1); yy <= Math.min(ROWS - 1, cy + 1); yy++) for (let xx = Math.max(0, cx - 1); xx <= Math.min(COLS - 1, cx + 1); xx++) if (B.tbs[yy] && B.tbs[yy][xx]) tbDefused = [xx, yy];
    const removed = bombExplode(B.board, B.items, cx, cy, B.tbs);
    const bonus = (150 + 25 * removed) * B.level;
    B.score += bonus;
    B.lastBoom = { cx, cy, removed, bonus, at: B.clock };
  }
  const full = [];
  for (let y = 0; y < ROWS; y++) if (B.board[y].every((v) => v > 0)) full.push(y);
  const n = full.length;
  if (B.tbs) for (const fy of full) for (let x = 0; x < COLS; x++) if (B.tbs[fy] && B.tbs[fy][x]) { tbDefused = [x, fy]; B.tbs[fy][x] = 0; }
  if (n && B.mode === 'item') {
    for (let i = full.length - 1; i >= 0; i--) for (let x = 0; x < COLS; x++) {
      const it = B.items[full[i]][x];
      if (it) { if (B.inv.length < BAG) B.inv.push(it); }
    }
  }
  if (n) {
    const kb = [], ki = [], kt = [];
    for (let y = 0; y < ROWS; y++) if (!full.includes(y)) { kb.push(B.board[y]); ki.push(B.items[y]); kt.push((B.tbs && B.tbs[y]) || new Array(COLS).fill(0)); }
    while (kb.length < ROWS) { kb.unshift(new Array(COLS).fill(0)); ki.unshift(new Array(COLS).fill(0)); kt.unshift(new Array(COLS).fill(0)); }
    B.board = kb; B.items = ki; if (B.tbs) B.tbs = kt;
  }
  if (tbDefused) {
    B.lastTbDefuse = { x: tbDefused[0], y: tbDefused[1], at: B.clock };
    if (ui.flashCard) ui.flashCard(BOT_PEER, '시한폭탄 해체!');
    sfx('tbdefuse');
  }
  let atk = 0;
  if (n) {
    B.lines += n;
    B.level = 1 + Math.floor(B.lines / 7);
    B.score += [0, 100, 300, 500, 800][n] * B.level;
    atk = [0, 0, 1, 2, 4][n];
    if (n === 4) { if (B.b2b) atk += 1; B.b2b = true; } else B.b2b = false;
    B.combo++;
    atk += COMBO_ATK[Math.min(B.combo - 1, COMBO_ATK.length - 1)];
  } else B.combo = 0;
  if (atk > 0 && B.pend > 0) { const c = Math.min(B.pend, atk); B.pend -= c; atk -= c; }
  if (atk > 0) sendBotGarbage(atk);
  if (n === 0 && B.pend > 0) { const k = Math.min(8, B.pend); B.pend -= k; if (!addBotGarbage(k)) { updateEntry(); botDie(); return; } }
  updateEntry();
  B.spawnWait = B.diff.spawnDelay;
}

function botUseItem() {
  const B = S.bot;
  if (B.mode !== 'item' || !B.inv.length) return;
  const id = B.inv[0];
  if (!id) return;
  const o = botEntry();
  if (ITEMS[id].kind === 'atk') {
    // 가끔 아껴 두었다가 3개 이상이면 '한방'으로 보낸다
    if (B.inv.length < 3 && Math.random() < 0.45) return;
    const boost = B.inv.length >= 3;
    const idxs = B.inv.map((v, i) => (ITEMS[v].kind === 'atk' ? i : -1)).filter((i) => i >= 0);
    const send = boost ? idxs.slice(0, 3) : [0];
    for (const i of send) {
      const k = B.inv[i];
      B.itSeq++;
      B.itLog.push({ i: B.itSeq, k, t: S.myPeer || 'me', x: boost ? 1 : 0 });
      if (B.itLog.length > 8) B.itLog.shift();
    }
    if (o) o.it = { r: S.round, l: B.itLog.slice() };
    B.inv = B.inv.filter((v, i) => !send.includes(i) || ITEMS[v].kind !== 'atk');
    return;
  }
  if (id === 6) {
    const defused = clearBottomRows(B, 2);
    if (defused.length) {
      const c = defused[defused.length - 1];
      B.lastTbDefuse = { x: c[0], y: c[1], at: B.clock };
      if (ui.flashCard) ui.flashCard(BOT_PEER, '시한폭탄 해체!');
      sfx('tbdefuse');
    }
  } else if (id === 7) { B.shield = true; }
  else if (id === 8) { B.slowUntil = B.clock + 8000; }
  else if (id === 11) {                             // 일자러시: 봇의 다음 블록 3개를 I 블록으로
    for (let k = 0; k < 3; k++) if (B.queue[k]) B.queue[k] = { t: 0, it: B.queue[k].it || 0, ci: B.queue[k].ci || 0 };
    B.rushUntil = B.clock + 700;
  } else if (id === 12) {                           // 폭탄블록: 봇의 현재(없으면 다음) 블록에 폭탄
    if (B.cur) B.cur.bomb = 1;
    else if (B.queue[0]) B.queue[0] = { t: B.queue[0].t, it: B.queue[0].it || 0, ci: B.queue[0].ci || 0, bomb: 1 };
  }
  B.inv.splice(0, 1);
  updateEntry();
}

export function botReceiveGarbage(n) {
  const B = S.bot;
  if (!B || !B.alive) return;
  B.pend = Math.min(14, B.pend + Math.max(0, n | 0));
}

export function botReceiveItem(id, boost) {
  const B = S.bot;
  if (!B || !B.alive) return;
  if (B.shield) { B.shield = false; return; }
  const m = boost ? 1.5 : 1;
  if (id === 1) B.pend = Math.min(14, B.pend + (boost ? 5 : 3));
  else if (id === 2) B.fastUntil = B.clock + 8000 * m;
  else if (id === 3) B.slowUntil = Math.max(B.slowUntil, B.clock + 2000);
  else if (id === 4) { /* 먹물: 봇은 영향 없음 */ }
  else if (id === 5) { for (let i = 0; i < 3; i++) B.queue[i] = { t: i % 2 ? 4 : 3, it: 0, ci: 0 }; }
  else if (id === 9) { swirlRows(B.board, B.items, B.tbs); B.swirlUntil = B.clock + 900 * m; updateEntry(); }
  else if (id === 10) B.lockRotUntil = B.clock + 6000 * m;
  else if (id === 13) {                               // 시한폭탄: 봇 보드 블록 칸에 심는다(기본 10초·콤보 7초)
    const ms = boost ? TIME_BOMB_BOOST_MS : TIME_BOMB_MS;
    const cell = plantTimeBomb(B.board, B.items, B.tbs, B.clock + ms);
    if (cell) { B.lastTbPlant = { x: cell[0], y: cell[1], until: B.clock + ms, at: B.clock }; sfx('tbplant'); updateEntry(); }
  }
}

function botBegin(round, mode) {
  const diff = DIFF[S.botDiff] || DIFF.normal;
  const B = {
    mode: mode === 'item' ? 'item' : 'classic', diff,
    board: Array.from({ length: ROWS }, () => new Array(COLS).fill(0)),
    items: Array.from({ length: ROWS }, () => new Array(COLS).fill(0)),
    tbs: newTbs(), lastTbPlant: null, lastTbBoom: null, lastTbDefuse: null,
    queue: [], cur: null, hold: null, canHold: true, holdUses: 0, pieces: 0,
    score: 0, lines: 0, level: 1, pend: 0, combo: 0, b2b: false,
    clock: 0, stepAcc: 0, lockT: 0, spawnWait: 900, alive: true,
    inv: [], itSeq: 0, itLog: [], gSeq: 0, g: null, it: null,
    shield: false, slowUntil: 0, fastUntil: 0, itemT: 1200,
    lockRotUntil: 0, swirlUntil: 0, rushUntil: 0, lastBoom: null
  };
  S.bot = B;
  S.myPeer = 'me';
  S.maxP = 2;
  const entry = {
    peer: BOT_PEER, name: BOT_NAME + ' · ' + diff.label,
    b: '', s: 0, l: 0, st: 'play', r: round, w: false, g: null, it: null,
    go: null, hs: false, md: B.mode, rt: '', mx: 2, pl: false, mp: 0, cl: [], rd: false, tl: null, lr: ''
  };
  S.others = [entry];
  S.feedG = {}; S.feedI = {}; S.seen = {}; S.seenIt = {};
  updateEntry();
}

function botStart() {
  const B = S.bot;
  if (!B) return;
  B.spawnWait = 700; B.cur = null; B.clock = 0;
  updateEntry();
}

export function botTick(dt) {
  const B = S.bot;
  if (!S.botOn || !B || S.paused || S.state !== 'play' || !B.alive) return;
  B.clock += dt;
  botTickTimeBombs();
  if (!B.alive) return;
  if (!B.cur) {
    B.spawnWait -= dt;
    if (B.spawnWait <= 0) spawnBotPiece();
    return;
  }
  B.itemT -= dt;
  if (B.itemT <= 0) {
    botUseItem();
    B.itemT = B.diff.itemMin + Math.random() * (B.diff.itemMax - B.diff.itemMin);
  }
  let fall = B.diff.fallMs;
  if (B.clock < B.slowUntil) fall *= 2.2;
  if (B.clock < B.fastUntil) fall = Math.max(40, fall / 3);
  if (B.cur.y < B.cur.landing) {
    B.stepAcc += dt;
    while (B.stepAcc >= fall && B.cur && B.cur.y < B.cur.landing) { B.stepAcc -= fall; B.cur.y++; }
    if (B.cur && B.cur.y >= B.cur.landing) { B.stepAcc = 0; B.lockT = 0; }
  } else {
    B.lockT += dt;
    if (B.lockT >= 240) lockBot();
  }
  if (B.alive) updateEntry();
}

// 사람이 봇을 죽였을 때 / 내가 죽었을 때의 표시는 엔진(die/winRound)에서 처리하고, 여기서는 시작만 담당한다.
export function startBotGame(mode, diff) {
  S.botOn = true;
  S.botMode = mode === 'item' ? 'item' : 'classic';
  S.botDiff = diff === 'pro' ? 'pro' : diff === 'hard' ? 'hard' : 'normal';
  lsSet('tt-botmode', S.botMode); lsSet('tt-botdiff', S.botDiff);
  S.selMode = S.botMode;
  applyMap(S.cfg.map);   // AI 대전도 설정에서 고른 맵 테마를 쓴다
  if (game.newRoundFromMe) game.newRoundFromMe(S.botMode);
}

hooks.botBegin = botBegin;
hooks.botStart = botStart;
hooks.botReceiveItem = botReceiveItem;
hooks.botReceiveGarbage = botReceiveGarbage;

// 테스트·검증용 순수 함수 묶음 (게임 흐름에는 관여하지 않음 — E2E 가 2수 앞 탐색·홀드 판단을 직접 확인한다)
export const __proEngine = { WPRO, proWeights, proContext, enumeratePro, evalPro, bestProPlan, choosePro };
