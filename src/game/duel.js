// 같이 테트리스 — 기사 난투: 큰 공격끼리 맞붙으면 판이 멈추고 기사를 직접 조종해 싸운다. 진 편이 벌점 줄을 받는다.
// 개인전은 1:1, 팀전·합동보드는 살아 있는 팀원 모두가 참가한다. 나머지는 같은 화면으로 구경한다.
// 통신: 대결을 건 쪽이 심판 presence.du = { id, r, A, B, pot, res }, 참가자는 presence.fp = { id, x, y, d, h, a, n, c, g, o, t, ev, q }.
// ev 는 "내가 맞은 일" 목록 [{ s, f(때린 사람), k, d, w }] — 때린 쪽은 이걸 보고 튕겨나거나 필살기 게이지를 채운다.
import { S, el as dom, ui, hooks } from '../state.js';
import { sfx, buzz, duelSfx } from '../audio/sfx.js';
import { inTeams, isEnemy, isMate, isShare, teamOf, captainOf } from './team.js';
import { ACT, LUNGE, STOP, T_INTRO, T_FIGHT, T_SHOW, makeFighter, step, separate, phase, reaches, takeHit, landed, hpFor } from './arena.js';

export { T_INTRO, T_FIGHT, T_SHOW };
const T_RESUME = 1200, COOLDOWN = 30000, MIN_OFFSET = 2, SIDE_MAX = 4;
const SEND_MS = 70, BEAT_MS = 500, SILENT_MS = 3000;
const now = () => performance.now();

export const frozen = () => !!S.duel || now() < S.resumeAt;
export function resetDuel() {
  const had = !!S.duel;
  S.duel = null; S.duelSeen.clear(); S.duelCool = 0; S.resumeAt = 0;
  if (had && ui.syncDuel) ui.syncDuel();
}
const other = (peer) => S.others.find((o) => o.peer === peer);
const alive = (o) => o.r === S.round && o.st === 'play';

function begin(du, ref) {
  S.duelSeen.add(du.id);
  const A = du.A, B = du.B, t = now();
  const d = { id: du.id, A, B, pot: du.pot, ref, t0: t, last: t, team: inTeams(), me: null, side: 0, views: new Map(), fx: [], res: null, showAt: 0,
    input: { left: false, right: false, guard: false, jump: false, slash: false, lunge: false, ult: false }, ev: [], evSeq: 0, sentSig: '', sentAt: 0, q: 0,
    stop: 0, fought: 0, ko: null, mem: {}, heart: 0, ready: false };
  [A, B].forEach((list, s) => list.forEach((id, i) => {
    const hp = hpFor(list.length, (s ? A : B).length);
    const f = makeFighter(s + 1, i, hp);
    if (id === S.myPeer) { d.me = f; d.side = s + 1; }
    else d.views.set(id, Object.assign(f, { side: s + 1, tx: f.x, ty: 0, msg: null, heard: t, hitN: 0, evS: 0, full: false, gone: false }));
  }));
  S.duel = d;
  sfx('garb'); buzz([40, 60, 40, 60, 90]);
}

// 줄을 지워 들어오던 벌점 c줄을 막았을 때 부른다
export function duelOffset(c) {
  const G = S.G;
  if (!S.nroom || S.botOn || S.state !== 'play' || S.duel || c < MIN_OFFSET || now() < S.duelCool) return false;
  if (S.others.some((o) => o.du && o.du.r === S.round && !o.du.res && !S.duelSeen.has(o.du.id))) return false;
  const foe = other(G.pendFrom);
  if (!foe || !alive(foe) || !isEnemy(foe.peer)) return false;
  let A = [S.myPeer], B = [foe.peer];
  if (inTeams()) {
    A = A.concat(S.others.filter((o) => alive(o) && isMate(o.peer)).map((o) => o.peer)).slice(0, SIDE_MAX);
    B = B.concat(S.others.filter((o) => alive(o) && teamOf(o.peer) === teamOf(foe.peer) && o.peer !== foe.peer).map((o) => o.peer)).slice(0, SIDE_MAX);
  }
  const du = { id: S.myPeer + '-' + (++S.duelN) + '-' + Math.floor(Math.random() * 1e6), r: S.round, A, B, pot: Math.min(8, c * 2) };
  begin(du, true);
  S.nroom.presence({ du, fp: null }).catch(() => {});
  return true;
}

const ids = (v) => Array.isArray(v) && v.length >= 1 && v.length <= SIDE_MAX && v.every((x) => typeof x === 'string' && x.length <= 48);
export function handleDuel() {
  if (!S.nroom || !S.round) return;
  if (S.state !== 'play' && S.state !== 'watch' && S.state !== 'over') return;
  for (const o of S.others) {
    const du = o.du;
    if (!du || du.r !== S.round || typeof du.id !== 'string' || du.id.length > 80) continue;
    if (S.duel && S.duel.id === du.id) {
      if (du.res && !S.duel.res) showResult(du.res);
      continue;
    }
    if (du.res || S.duelSeen.has(du.id)) continue;
    // 거의 동시에 두 대결이 걸리면 모두가 id 가 앞선 쪽을 따른다
    if (S.duel && !(du.id < S.duel.id && now() - S.duel.t0 < T_INTRO)) continue;
    if (!ids(du.A) || !ids(du.B)) continue;
    begin({ id: du.id, A: du.A, B: du.B, pot: Math.max(0, Math.min(8, du.pot | 0)) }, false);
  }
}

// 누르고 있기(left/right/guard) · 누른 순간(jump/slash/lunge)
export function press(key, down) {
  const d = S.duel;
  if (!d || !d.me || d.res) return;
  if (key === 'left' || key === 'right' || key === 'guard') d.input[key] = down;
  else if (down && now() - d.t0 >= T_INTRO) d.input[key] = true;
}

const num = (v, lo, hi, dflt) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt);
const KINDS = ['hit', 'crit', 'block', 'parry', 'break', 'ult'], WHY = ['', '빈틈', '카운터', '뒤치기'];
// 타격 연출·소리·멈칫. victim: 맞은 기사, id: 그 사람, mine: 내가 때렸거나 맞았다
function impact(d, res, victim, mine) {
  const t = now();
  d.fx.push({ k: res.k, d: res.d, w: res.w, x: victim.x, y: victim.y, t0: t, tone: d.team ? (victim.side === 1 ? 6 : 5) : 1 });
  if (d.fx.length > 14) d.fx.shift();
  duelSfx(res.k);
  if (mine) { d.stop = Math.max(d.stop, t + STOP[res.k]); buzz(res.k === 'crit' || res.k === 'ult' || res.k === 'break' ? [60, 30, 90] : res.k === 'block' ? 20 : 45); }
}
function died(d, f) { f.diedAt = now(); d.ko = { t: f.diedAt, x: f.x }; duelSfx('ko'); }
// 공격을 시작하는 소리
function swingSound(f) { duelSfx(f.act === ACT.SLASH ? (f.c === 3 ? 'swing3' : 'swing') : f.act === ACT.LUNGE ? 'dash' : 'charge'); }

// 다른 참가자가 보낸 상태를 반영한다
function readViews(d, t) {
  for (const [id, v] of d.views) {
    const o = other(id);
    if (!o) { v.gone = true; v.hp = 0; continue; }
    const m = o.fp;
    if (!m || m === v.msg || m.id !== d.id) continue;
    v.msg = m; v.heard = t;
    v.tx = num(m.x, 0, 360, v.tx); v.ty = num(m.y, 0, 200, 0); v.dir = m.d === -1 ? -1 : 1;
    v.full = m.g >= 100; v.open = m.o ? 1 : 0;
    const a = m.a | 0, n = m.n | 0, c = num(m.c, 0, 3, 0) | 0;
    if (n > v.n && (a === ACT.SLASH || a === ACT.LUNGE || a === ACT.ULT)) { v.act = a; v.c = c; v.t = 0; v.n = n; swingSound(v); }
    else if (a === ACT.HURT) { if (v.act !== a) { v.act = a; v.t = 0; v.c = 0; } }
    else if (a === ACT.GUARD) { if (v.act !== a) { v.act = a; v.t = 0; v.gt = 0; } }
    else if (v.act === ACT.GUARD || v.act === ACT.HURT) { v.act = ACT.IDLE; v.t = 0; }
    // 이 사람이 맞은 일
    if (Array.isArray(m.ev)) for (const e of m.ev.slice(-4)) {
      if (!e || !(e.s > v.evS) || KINDS.indexOf(e.k) < 0) continue;
      v.evS = e.s;
      const res = { k: e.k, d: num(e.d, 0, 99, 0) | 0, w: WHY.indexOf(e.w) >= 0 ? e.w : '' };
      const mine = e.f === S.myPeer && !!d.me;
      impact(d, res, v, mine);
      if (mine) landed(d.me, res);
    }
    const hp = num(m.h, 0, v.max, v.hp);
    if (hp === 0 && v.hp > 0) died(d, v);
    v.hp = hp;
  }
}
function moveViews(d, dt) {
  const k = Math.min(1, dt / 55);
  for (const v of d.views.values()) {
    const dx = v.tx - v.x;
    v.walk = Math.abs(dx) > 1.5 ? 1 : 0;
    v.x += dx * k; v.y += (v.ty - v.y) * k;
    if (v.act === ACT.LUNGE && phase(v.act, v.t) === 'on') {        // 돌진은 늦게 오는 위치를 기다리지 않고 앞으로 보여 준다
      v.x = Math.max(18, Math.min(342, v.x + v.dir * LUNGE.speed * dt / 1000));
      if ((v.tx - v.x) * v.dir < 0) v.tx = v.x;
    }
    if (v.act === ACT.GUARD) v.gt += dt;
    if (v.act === ACT.HURT) v.t += dt;
    if (v.act === ACT.SLASH || v.act === ACT.LUNGE || v.act === ACT.ULT) { v.t += dt; if (!phase(v.act, v.t, v.c)) { v.act = ACT.IDLE; v.t = 0; } }
  }
}
function publish(d, t) {
  const f = d.me;
  const msg = { id: d.id, x: Math.round(f.x), y: Math.round(f.y), d: f.dir, h: f.hp, a: f.act, n: f.n, c: f.c, g: f.gauge >= 100 ? 100 : 0, o: f.open > 0 ? 1 : 0, ev: d.ev };
  const key = f.act + ':' + f.n + ':' + f.hp + ':' + d.evSeq + ':' + msg.o;
  const sig = JSON.stringify(msg);
  if (key === d.urgent && t - d.sentAt < (sig === d.sentSig ? BEAT_MS : SEND_MS)) return;
  d.sentSig = sig; d.sentAt = t; d.urgent = key;
  msg.q = ++d.q; msg.ev = d.ev.slice();
  if (S.nroom) S.nroom.presence({ fp: msg }).catch(() => {});
}
// 내 기사를 한 걸음 움직이고, 상대 공격에 맞았는지 본다
function play(d, t, dt) {
  const f = d.me, hp = f.hp, n = f.n;
  let near = null;
  for (const v of d.views.values()) if (v.side !== d.side && v.hp > 0 && (!near || Math.abs(v.x - f.x) < Math.abs(near.x - f.x))) near = v;
  d.input.face = near ? (near.x >= f.x ? 1 : -1) : 0;
  step(f, d.input, dt);
  separate(f, d.views.values(), dt);
  if (f.n !== n) swingSound(f);
  for (const [id, v] of d.views) {
    if (v.side === d.side || v.hp <= 0 || v.hitN === v.n || !reaches(v, f)) continue;
    const res = takeHit(f, v);
    if (!res) continue;
    v.hitN = v.n;
    d.ev.push({ s: ++d.evSeq, f: id, k: res.k, d: res.d, w: res.w });
    if (d.ev.length > 4) d.ev.shift();
    impact(d, res, f, true);
  }
  if (hp > 0 && f.hp === 0) died(d, f);
  const full = f.gauge >= 100;
  if (full && !d.ready) duelSfx('ready');
  d.ready = full;
  if (f.hp > 0 && f.hp <= f.max * 0.3 && t - d.heart > 950) { d.heart = t; duelSfx('heart'); }
}

function showResult(res) {
  const d = S.duel;
  const w = res.w === 1 || res.w === 2 ? res.w : 0;
  d.res = { w }; d.showAt = now(); d.stop = 0;
  // 심판이 본 남은 체력에 맞춘다
  if (res.hp && typeof res.hp === 'object') for (const [id, v] of d.views) if (res.hp[id] === 0 && v.hp > 0) { v.hp = 0; died(d, v); }
  d.input.left = d.input.right = d.input.guard = false;
  if (dom.duelPad) dom.duelPad.querySelectorAll('button.on').forEach((b) => b.classList.remove('on'));
  sfx(w ? (d.side === w ? 'win' : 'hit') : 'shield'); buzz([60, 40, 90]);
}
function judge(d, el) {
  const hpOf = (id) => {
    if (id === S.myPeer) return d.me ? d.me.hp : 0;
    const v = d.views.get(id);
    if (!v || v.gone) return 0;
    // 화면을 꺼 두는 등 소식이 끊긴 사람은 쓰러진 것으로 본다(가만히 있으면 안 맞는 꼼수 방지)
    return el > T_INTRO + SILENT_MS && now() - v.heard > SILENT_MS ? 0 : v.hp;
  };
  const maxOf = (list, s) => list.length * hpFor(list.length, (s === 1 ? d.B : d.A).length);
  const a = d.A.reduce((n, id) => n + hpOf(id), 0), b = d.B.reduce((n, id) => n + hpOf(id), 0);
  const timeUp = el > T_INTRO + T_FIGHT;
  if (a > 0 && b > 0 && !timeUp) return;
  const fa = a / maxOf(d.A, 1), fb = b / maxOf(d.B, 2);
  const res = { w: fa > fb ? 1 : fb > fa ? 2 : 0, hp: {} };
  d.A.concat(d.B).forEach((id) => { res.hp[id] = hpOf(id); });
  S.nroom.presence({ du: { id: d.id, r: S.round, A: d.A, B: d.B, pot: d.pot, res } }).catch(() => {});
  showResult(res);
}

// 대결 끝: 진 편이 벌점 줄을 나눠 받는다(합동보드는 그 팀의 대표가 모두)
function finish() {
  const d = S.duel;
  S.duel = null; S.duelCool = now() + COOLDOWN; S.resumeAt = now() + T_RESUME;
  if (!d.res || !d.res.w || !S.G || S.state !== 'play') return;
  const losers = d.res.w === 1 ? d.B : d.A, winners = d.res.w === 1 ? d.A : d.B;
  let add = 0;
  if (isShare()) { if (captainOf(teamOf(losers[0])) === S.myPeer) add = d.pot; }
  else {
    const here = losers.filter((id) => id === S.myPeer || (other(id) && alive(other(id))));
    const i = here.indexOf(S.myPeer);
    if (i >= 0) add = Math.floor(d.pot / here.length) + (i < d.pot % here.length ? 1 : 0);
  }
  if (!add) return;
  S.G.pend = Math.min(14, S.G.pend + add);
  S.G.pendFrom = winners[0];
  sfx('garb'); buzz([50, 30, 50]);
}

export function duelTick() {
  const d = S.duel;
  if (!d) return;
  if (!S.nroom || (S.state !== 'play' && S.state !== 'watch' && S.state !== 'over')) { S.duel = null; return; }
  const t = now(), el = t - d.t0;
  const dt = Math.min(100, t - d.last); d.last = t;
  readViews(d, t);
  const held = t < d.stop;                             // 큰 타격 순간에는 잠깐 멈칫
  if (!held) moveViews(d, dt);
  if (d.me && el >= T_INTRO && !d.res && !held) play(d, t, dt);
  if (d.me && !document.hidden) publish(d, t);        // 화면을 끈 사람은 소식이 끊겨 쓰러진 것으로 친다
  if (!d.res) {
    if (d.ref && el > T_INTRO) judge(d, el);
    else if (el > T_INTRO + T_FIGHT + 5000) finish();      // 심판이 사라졌으면 없던 일로
  } else if (t - d.showAt > T_SHOW) finish();
}

hooks.duelOffset = duelOffset;
