// 같이 테트리스 — 합동보드: 두 사람이 14칸 판 하나에 블록 두 개를 동시에 놓는다.
// 각자 자기 블록은 자기 폰이 바로 움직이고(지연 없음), 쌓인 판은 팀 대표(captain)가 관리한다.
//   동료 → 대표: presence.co = { r, p: [t,rot,x,y], locks: [{n,t,rot,x,y,lr}], die }
//   대표 → 동료: presence.sb = { r, b, pend, s, l, lv, ack, p: [t,rot,x,y], ov }
// 떨어지는 블록끼리는 서로 통과하고, 같은 자리에 쌓이면 늦은 쪽이 빈 곳까지 올라간다.
import { COLS, ROWS } from '../config.js';
import { S, game, hooks, ui } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';
import { members, myTeam } from './team.js';
import { collide, cellsOf, lock, unstick } from './board.js';

const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const piece = (a) => (Array.isArray(a) && int(a[0], 0, 6) && int(a[1], 0, 3) && int(a[2], -3, COLS) && int(a[3], -4, ROWS) ? { t: a[0], rot: a[1], x: a[2], y: a[3], it: 0, ci: 0, bomb: 0 } : null);
const pack = (p) => (p ? [p.t, p.rot, p.x, p.y] : null);
const other = (peer) => S.others.find((o) => o.peer === peer);

export function coopInit() {
  const t = myTeam();
  if (!t) return null;
  const m = members(t), cap = m[0];
  return { team: t, isCap: cap === S.myPeer, cap, mate: m.find((p) => p !== S.myPeer) || null,
    lockN: 0, locks: [], done: 0, matePiece: null, sent: '', sentAt: 0, dead: false, sigN: 0, seenSig: 0, flash: null };
}
export const mateName = () => { const o = S.co && other(S.co.mate); return o ? o.name : ''; };

// ---------- 동료(대표가 아닌 쪽): 블록을 놓으면 내 화면에 먼저 쌓고 대표에게 알린다 ----------
export function mateLock(hard) {
  const G = S.G, co = S.co, c = G.cur;
  cellsOf(c).forEach(([x, y]) => { if (y >= 0) G.board[y][x] = c.t + 1; });
  co.locks.push({ n: ++co.lockN, t: c.t, rot: c.rot, x: c.x, y: c.y, lr: G.lastRot ? 1 : 0 });
  if (co.locks.length > 8) co.locks.shift();
  sfx(hard ? 'drop' : 'lock');
  coopSend(true);
}

// ---------- 보내기 (바뀐 것만, 1초에 열댓 번까지) ----------
export function coopSend(force) {
  const co = S.co, G = S.G;
  if (!co || !G || !S.nroom) return;
  const t = performance.now();
  if (!force && t - co.sentAt < 70) return;
  const cur = S.state === 'play' && !G.over ? pack(G.cur) : null;
  const msg = co.isCap
    ? { sb: { r: S.round, b: G.board.map((r) => r.join('')).join(''), pend: G.pend, s: G.score, l: G.lines, lv: G.level, ack: co.done, p: cur, ov: G.over && !G.win ? 1 : 0 } }
    : { co: { r: S.round, p: cur, locks: co.locks.slice(), die: co.dead ? 1 : 0 } };
  const key = JSON.stringify(msg);
  if (key === co.sent) return;
  co.sent = key; co.sentAt = t;
  S.nroom.presence(msg).catch(() => {});
}

// ---------- 받기 ----------
function capReceive(co) {
  const o = other(co.mate), d = o && o.co;
  co.matePiece = null;
  if (!d || d.r !== S.round || S.state !== 'play') return;
  co.matePiece = piece(d.p);
  const G = S.G;
  let changed = false;
  for (const e of (Array.isArray(d.locks) ? d.locks.slice(-8) : []).sort((a, b) => (a && a.n) - (b && b.n))) {
    if (!e || !((e.n | 0) > co.done) || S.state !== 'play') continue;
    co.done = e.n | 0; changed = true;
    const p = piece([e.t, e.rot, e.x, e.y]);
    if (!p) continue;
    // 그 사이에 대표가 같은 자리에 놓았거나 방해 줄이 올라왔으면 빈 곳까지 올린다
    let guard = ROWS;
    while (collide(p) && guard-- > 0) p.y--;
    while (!collide(p, 0, 1)) p.y++;                   // 그 사이 줄이 지워졌으면 바닥까지 내린다
    const own = G.cur, lr = G.lastRot;
    G.cur = p; G.lastRot = e.lr === 1;
    lock(false, { owner: co.mate });
    G.cur = own; G.lastRot = lr; G.over || unstick();
  }
  if (d.die === 1 && S.state === 'play') game.die();
  if (changed) coopSend(true);
}
function mateReceive(co) {
  const o = other(co.cap), d = o && o.sb;
  co.matePiece = null;
  if (!d || d.r !== S.round || S.state !== 'play') return;
  const G = S.G;
  co.matePiece = piece(d.p);
  if (typeof d.b === 'string' && d.b.length === COLS * ROWS) {
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) G.board[y][x] = Math.max(0, Math.min(8, d.b.charCodeAt(y * COLS + x) - 48));
    // 대표가 아직 못 받은 내 블록은 계속 보이게 겹쳐 둔다
    co.locks = co.locks.filter((e) => e.n > (d.ack | 0));
    for (const e of co.locks) for (const [x, y] of cellsOf({ t: e.t, rot: e.rot, x: e.x, y: e.y })) if (y >= 0 && y < ROWS) G.board[y][x] = e.t + 1;
    unstick();
  }
  if ((d.l | 0) > G.lines) { sfx('clear', { n: Math.min(4, (d.l | 0) - G.lines), combo: 0 }); if (ui.themeClear) ui.themeClear(Math.min(4, (d.l | 0) - G.lines), [ROWS - 1]); }
  G.pend = Math.max(0, Math.min(14, d.pend | 0)); G.score = Math.max(0, d.s | 0); G.lines = Math.max(0, d.l | 0); G.level = Math.max(1, d.lv | 0);
  if (d.ov === 1) game.die();
}

export function handleCoop() {
  const co = S.co;
  if (!co || !S.G || S.state !== 'play') return;
  const here = (p) => p === S.myPeer || !!other(p);
  if (co.mate && !here(co.mate)) {
    // 동료가 나갔다: 남은 사람이 판을 이어받아 혼자 계속한다
    if (!co.isCap) { co.isCap = true; co.cap = S.myPeer; co.locks = []; }
    co.mate = null; co.matePiece = null; return;
  }
  if (co.isCap) { if (co.mate) capReceive(co); }
  else mateReceive(co);
  const o = co.mate && other(co.mate), sg = o && o.sg;
  if (sg && sg.r === S.round && (sg.n | 0) > co.seenSig && Array.isArray(sg.c)) {
    co.seenSig = sg.n | 0;
    co.flash = { cells: sg.c.slice(0, 4).filter((c) => Array.isArray(c) && int(c[0], 0, COLS - 1) && int(c[1], 0, ROWS - 1)), name: o.name, until: performance.now() + 2000 };
    sfx('pop'); buzz([30, 40, 30]);
  }
}

// "여기 내가!": 지금 내 블록이 떨어질 자리를 두 사람 화면에 반짝인다
export function signal() {
  const co = S.co, G = S.G;
  if (!co || !G || S.state !== 'play' || !G.cur || G.over) return;
  let gy = 0; while (!collide(G.cur, 0, gy + 1)) gy++;
  const cells = cellsOf(G.cur).map(([x, y]) => [x, y + gy]).filter((c) => c[1] >= 0);
  co.flash = { cells, name: '', until: performance.now() + 1500 };
  sfx('pop');
  if (S.nroom) S.nroom.presence({ sg: { r: S.round, n: ++co.sigN, c: cells } }).catch(() => {});
}

export function coopTick() {
  if (S.co && (S.state === 'play')) coopSend(false);
}
// 내 블록이 나갈 자리가 없으면 팀 전체가 끝난다
export function coopDie() {
  const co = S.co;
  if (!co) return;
  co.dead = true; co.matePiece = null; coopSend(true);
}

hooks.mateLock = mateLock; hooks.coopDie = coopDie; hooks.signal = signal;
