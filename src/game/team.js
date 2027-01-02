// 같이 테트리스 — 팀전·합동보드의 편 가르기 (의존: state 뿐)
// 대기방: S.tm(방장이 고른 대전 방식), 각자 고른 편은 presence.tn. 경기 중: S.rm = { tm, teams } (시작할 때 방장이 확정).
import { S } from '../state.js';

export const TM_NAMES = { solo: '개인전', team: '팀전', share: '합동보드' };
export const TM_DESC = {
  solo: '각자 자기 판으로 겨뤄요.',
  team: '파랑팀과 빨강팀으로 나눠요. 공격은 상대 팀에게만 가고, 한 팀이 모두 탈락하면 끝나요.',
  share: '한 팀 두 사람이 넓은 판 하나에서 블록 두 개를 동시에 놓아요. 모두 같은 팀이면 둘이서 협동해요.'
};
export const SIDE_NAMES = ['', '파랑팀', '빨강팀'];
export const cleanTm = (v) => (v === 'team' || v === 'share' ? v : 'solo');
export const cleanTeams = (o) => {
  const out = Object.create(null);
  if (o && typeof o === 'object') for (const k of Object.keys(o).slice(0, 16)) if (k !== '__proto__' && (o[k] === 1 || o[k] === 2)) out[k] = o[k];
  return out;
};

// 대기방의 편: 직접 고른 사람은 그대로, 안 고른 사람은 인원이 적은 편으로 (모두가 같은 순서로 계산한다)
export function lobbyTeams() {
  const all = S.others.map((o) => ({ peer: o.peer, hs: o.hs ? 1 : 0, tn: o.tn }));
  all.push({ peer: S.myPeer || '~me', hs: S.iAmHost ? 1 : 0, tn: S.side });
  all.sort((a, b) => (b.hs - a.hs) || (a.peer < b.peer ? -1 : 1));
  const teams = Object.create(null), n = [0, 0, 0];
  for (const p of all) if (p.tn === 1 || p.tn === 2) { teams[p.peer] = p.tn; n[p.tn]++; }
  for (const p of all) if (!teams[p.peer]) { const t = n[1] <= n[2] ? 1 : 2; teams[p.peer] = t; n[t]++; }
  return teams;
}
export function startProblem() {
  if (!S.nroom || S.tm === 'solo') return '';
  const t = Object.values(lobbyTeams());
  const a = t.filter((x) => x === 1).length, b = t.length - a;
  if (S.tm === 'team') return a && b ? '' : '파랑팀과 빨강팀에 한 명 이상씩 있어야 해요';
  if (a > 2 || b > 2) return '합동보드는 한 팀에 2명까지예요 (모두 4명까지)';
  return t.length >= 2 ? '' : '합동보드는 2명부터 할 수 있어요';
}

export const inTeams = () => !!S.rm && S.rm.tm !== 'solo';
export const isShare = () => !!S.rm && S.rm.tm === 'share';
export const teamOf = (peer) => (inTeams() && peer && S.rm.teams[peer]) || 0;
export const myTeam = () => teamOf(S.myPeer);
export const isEnemy = (peer) => !inTeams() || (!!teamOf(peer) && teamOf(peer) !== myTeam());
export const isMate = (peer) => inTeams() && peer !== S.myPeer && !!myTeam() && teamOf(peer) === myTeam();
export function members(t) { return inTeams() ? Object.keys(S.rm.teams).filter((p) => S.rm.teams[p] === t).sort() : []; }
// 합동보드의 대표(판을 관리하는 사람): 아직 방에 남아 있는 첫 번째 팀원
export function captainOf(t) {
  return members(t).find((p) => p === S.myPeer || S.others.some((o) => o.peer === p)) || null;
}
export const hasFoes = () => inTeams() && members(myTeam() === 1 ? 2 : 1).length > 0;
