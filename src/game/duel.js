// 같이 테트리스 — 기사 대결: 큰 공격끼리 맞붙으면 두 사람이 베기·찌르기·막기로 겨루고, 진 쪽이 벌점 줄을 모두 받는다.
// 대결을 건 쪽이 심판: presence.du = { id, r, a, b, pot, res }, 두 사람의 선택은 presence.dp = { id, m }.
// 대결 중에는 모두의 판이 멈추고, 끼지 않은 사람들은 같은 화면으로 구경한다.
import { S, ui, hooks } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';
import { isEnemy, isShare, teamOf, captainOf } from './team.js';

export const MOVES = [null, '베기', '찌르기', '막기'];
export const T_INTRO = 1300, T_CHOOSE = 3500, T_GRACE = 1500, T_SHOW = 2600;
const T_RESUME = 900, COOLDOWN = 20000, MIN_OFFSET = 2;
const now = () => performance.now();

// 1 베기 > 2 찌르기 > 3 막기 > 1 베기, 안 고르면(0) 진다
export const beats = (x, y) => (x && !y) || (x === 1 && y === 2) || (x === 2 && y === 3) || (x === 3 && y === 1);

export const frozen = () => !!S.duel || now() < S.resumeAt;
export function resetDuel() {
  const had = !!S.duel;
  S.duel = null; S.duelSeen.clear(); S.duelCool = 0; S.resumeAt = 0;
  if (had && ui.syncDuel) ui.syncDuel();
}
const other = (peer) => S.others.find((o) => o.peer === peer);

function begin(du, ref) {
  S.duelSeen.add(du.id);
  S.duel = { id: du.id, a: du.a, b: du.b, pot: du.pot, ref, t0: now(), pick: 0, res: null, showAt: 0 };
  sfx('garb'); buzz([40, 60, 40, 60, 90]);
}

// 줄을 지워 들어오던 벌점 c줄을 막았을 때 부른다. owner: 그 줄을 지운 사람(합동보드에서는 동료일 수 있다)
export function duelOffset(c, owner) {
  const G = S.G;
  if (!S.nroom || S.botOn || S.state !== 'play' || S.duel || c < MIN_OFFSET || now() < S.duelCool) return false;
  if (S.others.some((o) => o.du && o.du.r === S.round && !o.du.res && !S.duelSeen.has(o.du.id))) return false;
  const foe = other(G.pendFrom);
  if (!foe || foe.r !== S.round || foe.st !== 'play' || !isEnemy(foe.peer)) return false;
  const du = { id: S.myPeer + '-' + (++S.duelN) + '-' + Math.floor(Math.random() * 1e6), r: S.round, a: owner || S.myPeer, b: foe.peer, pot: Math.min(8, c * 2) };
  begin(du, true);
  S.nroom.presence({ du, dp: null }).catch(() => {});
  return true;
}

export function handleDuel() {
  if (!S.nroom || !S.round) return;
  if (S.state !== 'play' && S.state !== 'watch' && S.state !== 'over') return;
  for (const o of S.others) {
    const du = o.du;
    if (!du || du.r !== S.round || typeof du.id !== 'string' || du.id.length > 48) continue;
    if (S.duel && S.duel.id === du.id) {
      if (du.res && !S.duel.res) showResult(du.res);
      continue;
    }
    if (du.res || S.duelSeen.has(du.id)) continue;
    // 거의 동시에 두 대결이 걸리면 모두가 id 가 앞선 쪽을 따른다
    if (S.duel && !(du.id < S.duel.id && now() - S.duel.t0 < T_INTRO)) continue;
    if (typeof du.a !== 'string' || typeof du.b !== 'string') continue;
    begin({ id: du.id, a: du.a, b: du.b, pot: Math.max(0, Math.min(8, du.pot | 0)) }, false);
  }
}

export function choose(m) {
  const d = S.duel;
  if (!d || d.res || d.pick || (d.a !== S.myPeer && d.b !== S.myPeer) || !(m >= 1 && m <= 3)) return;
  const t = now() - d.t0;
  if (t < T_INTRO || t > T_INTRO + T_CHOOSE) return;
  d.pick = m; sfx('hold'); buzz(20);
  if (S.nroom) S.nroom.presence({ dp: { id: d.id, m } }).catch(() => {});
}

const pickOf = (peer) => {
  if (peer === S.myPeer) return S.duel.pick;
  const o = other(peer);
  return o && o.dp && o.dp.id === S.duel.id ? Math.max(0, Math.min(3, o.dp.m | 0)) : 0;
};

function showResult(res) {
  const d = S.duel;
  d.res = { w: typeof res.w === 'string' ? res.w : '', ma: Math.max(0, Math.min(3, res.ma | 0)), mb: Math.max(0, Math.min(3, res.mb | 0)) };
  d.showAt = now();
  sfx(d.res.w ? (d.res.w === S.myPeer ? 'win' : 'hit') : 'shield'); buzz([60, 40, 90]);
}

// 대결 끝: 진 쪽(합동보드는 그 팀의 대표)이 벌점 줄을 받는다
function finish() {
  const d = S.duel;
  S.duel = null; S.duelCool = now() + COOLDOWN; S.resumeAt = now() + T_RESUME;
  if (!d.res || !d.res.w || !S.G || S.state !== 'play') return;
  const loser = d.res.w === d.a ? d.b : d.a;
  const pays = isShare() ? captainOf(teamOf(loser)) : loser;
  if (pays !== S.myPeer) return;
  S.G.pend = Math.min(14, S.G.pend + d.pot);
  S.G.pendFrom = d.res.w;
  sfx('garb'); buzz([50, 30, 50]);
}

export function duelTick() {
  const d = S.duel;
  if (!d) return;
  if (!S.nroom || (S.state !== 'play' && S.state !== 'watch' && S.state !== 'over')) { S.duel = null; return; }
  const t = now() - d.t0;
  if (!d.res) {
    if (d.ref && t > T_INTRO) {
      const ma = pickOf(d.a), mb = pickOf(d.b);
      const gone = (p) => p !== S.myPeer && !other(p);
      if ((ma && mb) || t > T_INTRO + T_CHOOSE + T_GRACE || gone(d.a) || gone(d.b)) {
        const w = gone(d.a) || gone(d.b) ? '' : (beats(ma, mb) ? d.a : beats(mb, ma) ? d.b : '');
        const res = { w, ma, mb };
        S.nroom.presence({ du: { id: d.id, r: S.round, a: d.a, b: d.b, pot: d.pot, res } }).catch(() => {});
        showResult(res);
      }
    } else if (t > T_INTRO + T_CHOOSE + T_GRACE + 4000) finish();   // 심판이 사라졌으면 없던 일로
  } else if (now() - d.showAt > T_SHOW) finish();
}

hooks.duelOffset = duelOffset;
hooks.duelChoose = choose;
