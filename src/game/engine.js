// 같이 테트리스 — 라운드 흐름 · presence · 공격 · 전적 · 방 입장/퇴장 · 일시정지
import { COLS, ROWS, setCols, lsGet, lsSet, cleanName, cleanTitle, cleanTl, rid, num, VARIANTS, fmtTime } from '../config.js';
import { S, el, ui, game, net, hooks, say, applyMap } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';
import { newGame, fillQueue, boardStr, spawnNext } from './board.js';
import { handleItems, aliveRivals } from './items.js';
import { lobbyTeams, cleanTm, cleanTeams, inTeams, isShare, isEnemy, hasFoes, teamOf, myTeam, startProblem, TM_NAMES, SIDE_NAMES } from './team.js';
import { handleDuel, resetDuel } from './duel.js';
import { coopInit, handleCoop } from './coop.js';

// ---------- round flow ----------
export async function holdWake() { try { S.wake = await navigator.wakeLock.request('screen'); } catch (e) { S.wake = null; } }
export function releaseWake() { try { if (S.wake) S.wake.release(); } catch (e) {} S.wake = null; }

// 판 모양(10칸/14칸)과 팀 정보를 이번 경기에 맞춘다. meta 가 없으면 개인전
function setupTeams(meta) {
  const tm = S.nroom && meta ? cleanTm(meta.tm) : 'solo';
  S.rm = { tm, teams: tm === 'solo' ? {} : cleanTeams(meta.teams) };
  S.co = null; S.foeSeen = false; resetDuel();
  setCols(tm === 'share' ? 14 : 10);
  try { document.body.dataset.share = tm === 'share' ? '1' : '0'; } catch (e) {}
  if (tm === 'share') S.co = coopInit();
  if (ui.layoutSoon) ui.layoutSoon();
}
export function beginRound(id, seed, mine, mode, meta) {
  mode = mode === 'item' ? 'item' : 'classic';
  S.round = id; S.handled.add(id); S.seen = {}; S.seenIt = {}; S.feedG = {}; S.feedI = {}; S.maxP = 1; S.armed = -1; S.armedAll = false;
  clearTimeout(S.practT); S.myReady = false; if (S.nroom) S.nroom.presence({ rd: 0 }).catch(() => {});
  setupTeams(meta);
  if (isShare()) mode = 'classic';                                  // 합동보드는 아이템 없이
  S.G = newGame(S.co && !S.co.isCap ? (seed ^ 0x5f3759df) >>> 0 : seed, mode); S.G.variant = (S.nroom || S.botOn) ? 'classic' : S.variant; fillQueue(); S.prevDirty = true;
  el.cntMode.textContent = (inTeams() ? TM_NAMES[S.rm.tm] + ' · ' + (SIDE_NAMES[myTeam()] || '') + ' · ' : '') + (mode === 'item' ? '아이템전' : '기본전');
  if (S.nroom) S.nroom.presence({ du: null, fp: null, co: null, sb: null, sg: null }).catch(() => {});
  S.state = 'countdown'; S.cdEnd = performance.now() + 3000; S.lastCnt = -1; S.paused = false;
  if (S.botOn && hooks.botBegin) hooks.botBegin(id, mode);
  ui.showPanel('count');
  if (S.nroom) {
    if (mine) {
      S.nroom.presence({ go: { id, seed: seed >>> 0, mode, tm: S.rm.tm, tn: S.rm.teams } }).catch(() => {});
      setTimeout(() => { if (S.nroom) S.nroom.presence({ go: null }).catch(() => {}); }, 4500);
    }
    pushNow();
  }
}
export function startPlay() {
  S.state = 'play'; ui.showPanel(null); spawnNext(); S.lastPush = 0; holdWake();
  if (S.botOn && hooks.botStart) hooks.botStart();
  if (document.hidden) setPaused(true);   // 카운트다운 중에 다른 화면으로 갔으면 멈춘 채 시작
}
export function newRoundFromMe(mode) {
  if (S.nroom && startProblem()) { say(startProblem(), 2000); return; }
  const meta = S.nroom && S.tm !== 'solo' ? { tm: S.tm, teams: lobbyTeams() } : null;
  beginRound(rid(), Math.floor(Math.random() * 4294967295), true, mode || S.selMode, meta);
}
export function startSolo(mode, variant) {
  setupTeams(null);
  S.variant = VARIANTS[variant] ? variant : 'classic';
  if (mode) S.selMode = mode;
  S.botOn = false; S.bot = null; S.others = []; S.myPeer = null; S.maxP = 1; S.targetSel = null;
  applyMap(S.cfg.map);   // 혼자하기는 설정에서 고른 맵 테마를 쓴다
  newRoundFromMe(mode);
}
export function endRound() {
  releaseWake();
  pushNow();
  recordRound();
  ui.showPanel('over');
  ui.renderOver();
}
// 경기 기록 저장은 판마다 한 번: 정상 종료·중간 나가기·다시 시작·창 닫기가 모두 이 길을 쓴다
export function recordRound() {
  const G = S.G;
  if (!G || G.recorded || S.state === 'practice') return;
  G.recorded = true;
  if (hooks.onRoundEnd) { try { hooks.onRoundEnd(); } catch (e) {} }
  if (G.variant === 'classic') {
    const best = Number(lsGet('tt-best')) || 0;
    if (G.score > best) lsSet('tt-best', String(G.score));
  }
}
const quittable = () => S.state === 'play' && S.G && !S.G.over && (S.G.score > 0 || S.G.lines > 0);
window.addEventListener('pagehide', () => { if (quittable()) recordRound(); });
// 40줄 완주 / 2분 종료
export function finishRun() {
  const G = S.G;
  if (!G || S.state !== 'play') return;
  G.over = true; G.done = true; S.state = 'over'; sfx('win'); buzz([60, 40, 140]); endRound();
}
export function restartRun() {
  if (S.state === 'practice') { setPaused(false); newPractice(); return; }
  if (S.state !== 'play' || S.nroom) return;
  if (quittable()) recordRound();
  S.paused = false; updatePauseBtn();
  newRoundFromMe(S.G.mode);
}
export function die() {
  if (!S.G || S.state === 'over') return;
  if (S.co && S.state === 'play') { S.G.over = true; hooks.coopDie(); }
  if (S.state === 'practice') { S.G.over = true; sfx('over'); say('다시 해 봐요!'); clearTimeout(S.practT); S.practT = setTimeout(() => { if (S.state === 'practice') newPractice(); }, 1300); return; }
  S.G.over = true; S.G.win = false;
  if (S.botOn) { const b = S.others.find((o) => o.peer === 'bot'); if (b) { b.w = true; b.st = 'over'; } }
  S.state = 'over'; sfx('over'); buzz(220); endRound();
}
// after a match: everybody walks back into the waiting room and gets ready again
export function goRoom() {
  if (!S.nroom || S.state !== 'over') return;
  S.state = 'room'; S.myReady = false; S.G = null; S.prevDirty = true; S.paused = false;
  setupTeams(null);
  S.nroom.presence({ rd: 0, g: null, it: null, du: null, fp: null, co: null, sb: null, sg: null }).catch(() => {});
  pushNow();
  ui.showPanel('room'); ui.refreshRoom(); ui.renderRail(); net.publishLobby(true);
}
export function setReady(v) {
  if (!S.nroom || S.iAmHost || (S.state !== 'room' && S.state !== 'practice')) return;
  S.myReady = !!v;
  S.nroom.presence({ rd: S.myReady ? 1 : 0 }).catch(() => {});
  ui.refreshRoom(); ui.renderPbar(); ui.renderRail();
}
export function readyInfo() {
  const guests = S.others.filter((o) => !o.hs);
  const rdy = guests.filter((o) => o.rd).length;
  const busy = S.others.some((o) => o.st === 'play');
  // for the display count yourself in (the host never needs to be ready)
  const total = guests.length + (S.iAmHost ? 0 : 1), done = rdy + (!S.iAmHost && S.myReady ? 1 : 0);
  return { guests, rdy, busy, total, done, allReady: !busy && rdy === guests.length };
}
// ---- practice: a private solo game while waiting; the host's start ends it automatically ----
export function newPractice() {
  clearTimeout(S.practT);
  setupTeams(null);
  S.G = newGame(Math.floor(Math.random() * 4294967295), 'classic'); fillQueue(); S.prevDirty = true; S.armed = -1; S.armedAll = false;
  S.state = 'practice'; S.paused = false; ui.showPanel(null); spawnNext();
}
export function startPractice() {
  if (!S.nroom || S.state !== 'room') return;
  newPractice();
  S.nroom.presence({ st: 'idle', b: null, s: 0, l: 0, w: 0 }).catch(() => {});
  holdWake(); ui.renderPbar(); ui.renderRail();
}
export function endPractice() {
  if (S.state !== 'practice') return;
  clearTimeout(S.practT); releaseWake();
  S.state = 'room'; S.G = null; S.prevDirty = true; S.paused = false;
  pushNow(); ui.showPanel('room'); ui.refreshRoom(); ui.renderPbar(); ui.renderRail();
}
export function winRound() {
  if (S.state !== 'play') return;
  S.G.over = true; S.G.win = true;
  if (S.botOn) { const b = S.others.find((o) => o.peer === 'bot'); if (b) { b.w = false; b.st = 'over'; } }
  S.state = 'over'; sfx('win'); buzz([60, 40, 60, 40, 140]); endRound();
}

// ---------- pause (혼자 기본전/아이템전, AI 대전, 대기 중 연습 모드에서만) ----------
export const isPausable = () => (S.state === 'play' && !S.nroom) || S.state === 'practice';
export function setPaused(v) {
  if (v && !isPausable()) return;
  if (S.paused === !!v) return;
  S.paused = !!v;
  if (hooks.clearInput) hooks.clearInput();
  if (S.paused) {
    ui.showPanel('pause');
    el.pauseSub.textContent = S.botOn ? 'AI 봇과의 대전을 잠시 멈췄어요.' : (S.nroom ? '연습을 잠시 멈췄어요.' : (S.G && S.G.variant !== 'classic' ? VARIANTS[S.G.variant] + ' · ' + fmtTime(S.G.clock) : '잠시 멈춰 있어요.'));
    releaseWake();
  } else {
    ui.showPanel(null);
    if (S.state === 'play' || S.state === 'practice') holdWake();
  }
  updatePauseBtn();
}
export function togglePause() { if (!isPausable()) return; setPaused(!S.paused); }
export function updatePauseBtn() {
  const show = isPausable();
  if (el.btnPause.hidden === show) el.btnPause.hidden = !show;
  const t = S.paused ? '▶' : '⏸';
  if (el.btnPause.textContent !== t) {
    el.btnPause.textContent = t;
    el.btnPause.setAttribute('aria-label', S.paused ? '계속하기' : '일시정지');
    el.btnPause.title = S.paused ? '계속하기 (P)' : '일시정지 (P / Esc)';
  }
}
export function pauseQuit() {
  if (S.state === 'practice') { setPaused(false); endPractice(); }
  else { setPaused(false); leaveToMenu(); }
}

// ---------- presence ----------
export function pushNow() {
  if (!S.nroom) return;
  S.lastPush = performance.now();
  const st = (S.state === 'countdown' || S.state === 'play') ? 'play' : (S.state === 'over' ? 'over' : 'idle');
  S.nroom.presence({
    n: S.name, st, r: S.round, b: S.G && S.state !== 'practice' ? boardStr() : null,
    s: S.G ? S.G.score : 0, l: S.G ? S.G.lines : 0, w: S.G && S.G.win ? 1 : 0
  }).catch(() => {});
}
// 기본전 공격도 아이템전과 같이 조준(targetSel)한 상대를 우선 공격하고, 미선택/탈락 시 랜덤 생존자를 공격한다.
export function sendAttack(n) {
  if (S.state !== 'play') return;
  const targets = aliveRivals();
  if (!targets.length) return;
  let t = S.targetSel ? targets.find((o) => o.peer === S.targetSel) : null;
  if (!t) t = targets[Math.floor(Math.random() * targets.length)];
  S.G.atkSeq++;
  if (S.botOn && t.peer === 'bot') {
    if (hooks.botReceiveGarbage) hooks.botReceiveGarbage(n);
  } else if (S.nroom) {
    S.nroom.presence({ g: { r: S.round, i: S.G.atkSeq, n, t: t.peer } }).catch(() => {});
  }
  ui.flashCard(t.peer, '+' + n);
}
export function norm(p) {
  const d = p.presence || {};
  return {
    peer: p.peer, name: cleanName(d.n),
    b: typeof d.b === 'string' && (d.b.length === 10 * ROWS || d.b.length === 14 * ROWS) ? d.b : '',
    tn: d.tn === 1 || d.tn === 2 ? d.tn : 0, tm: cleanTm(d.tm),
    du: d.du && typeof d.du === 'object' ? d.du : null, fp: d.fp && typeof d.fp === 'object' ? d.fp : null,
    co: d.co && typeof d.co === 'object' ? d.co : null, sb: d.sb && typeof d.sb === 'object' ? d.sb : null, sg: d.sg && typeof d.sg === 'object' ? d.sg : null,
    s: num(d.s), l: num(d.l),
    st: d.st === 'play' ? 'play' : d.st === 'over' ? 'over' : 'idle',
    r: typeof d.r === 'string' ? d.r.slice(0, 24) : null,
    w: d.w === 1,
    g: d.g && typeof d.g === 'object' ? d.g : null,
    go: d.go && typeof d.go === 'object' ? d.go : null,
    it: d.it && typeof d.it === 'object' ? d.it : null,
    hs: d.hs === 1, md: d.md === 'item' ? 'item' : d.md === 'classic' ? 'classic' : null,
    rt: typeof d.rt === 'string' ? cleanTitle(d.rt) : '', mx: Math.max(0, Math.min(8, d.mx | 0)), pl: d.pl === 1,
    mp: Math.max(0, Math.min(4, d.mp | 0)), cl: Array.isArray(d.cl) ? d.cl : [], rd: d.rd === 1,
    tl: d.tl && typeof d.tl === 'object' ? d.tl : null, lr: typeof d.lr === 'string' ? d.lr.slice(0, 24) : ''
  };
}
let uiAt = 0;
export function onPeers(ch) {
  const all = ch.peers.filter((p) => p.kind === 'viewer');
  const me = all.find((p) => p.sameTab);
  if (me) S.myPeer = me.peer;
  const prevN = S.others.length;
  S.others = all.filter((p) => !p.isMe).map(norm);
  // a round that was already announced before I walked in is not mine to join
  if (S.seedGo) { S.seedGo = false; for (const o of S.others) if (o.go && typeof o.go.id === 'string') S.handled.add(o.go.id); }
  if ((S.state === 'room' || S.state === 'practice') && S.others.length > prevN && prevN > 0 | (S.state === 'room' && S.iAmHost)) sfx('join');
  if (!S.iAmHost) {
    const h = S.others.find((o) => o.hs);
    if (h) {
      if (h.md && h.md !== S.selMode) { S.selMode = h.md; ui.syncMode(); }
      if (h.rt) S.roomTitle = h.rt;
      if (h.mx) S.roomMax = h.mx;
      S.roomLocked = h.pl;
      S.tm = h.tm;
      if (h.mp !== S.roomMap) applyMap(h.mp);
    }
  }
  if (!S.iAmHost) {
    const hh = S.others.find((o) => o.hs);
    if (hh && hh.tl) { S.tally = cleanTl(hh.tl); S.lastTl = S.tally; }
    if (hh && hh.lr) S.tallied.add(hh.lr);
  }
  if (S.state === 'watch' && !watchTarget()) endWatch();
  // 기사 대결 중에는 메시지가 아주 잦으므로 화면 새로 그리기는 가끔만 한다
  if (S.duel && performance.now() - uiAt < 400) { handleStart(); handleCoop(); handleGarbage(); handleItems(); ui.handleFeed(); handleDuel(); checkWin(); tallyRound(); return; }
  uiAt = performance.now();
  ui.renderRail(); ui.updateChip(); handleStart(); handleCoop(); handleGarbage(); handleItems(); ui.handleFeed(); handleDuel(); checkWin(); tallyRound(); ui.refreshRoom(); ui.renderPbar(); ui.renderOver(); net.publishLobby();
  net.chatPump('room', S.others.map((o) => ({ peer: o.peer, name: o.name, cl: o.cl })));
}
// ---- room record: the host counts wins and everybody sees them ----
export function recOf(peer, short) {
  const t = peer && S.tally[peer];
  if (!t || !t[1]) return '';
  return short ? ' ' + t[0] + '승' : ' · ' + t[0] + '승 ' + (t[1] - t[0]) + '패';
}
export function tallyRound() {
  const G = S.state === 'watch' ? S.watchG : (S.state === 'over' ? S.G : null);     // 방장이 탈락 뒤 관전 중이어도 전적을 센다
  if (!S.iAmHost || !S.nroom || !G || !S.round || S.tallied.has(S.round)) return;
  const rs = S.others.filter((o) => o.r === S.round);
  if (!rs.length || rs.some((o) => o.st === 'play')) return;
  S.tallied.add(S.round);
  let players = [{ peer: S.myPeer, win: !!G.win }].concat(rs.map((o) => ({ peer: o.peer, win: o.w })));
  if (inTeams()) {                       // 팀전: 살아남은 팀은 먼저 탈락한 사람까지 모두 1승
    const w = players.find((p) => p.win);
    if (!w) return;                      // 협동(상대 팀 없음)은 전적에 넣지 않는다
    const wt = teamOf(w.peer);
    players = players.map((p) => ({ peer: p.peer, win: teamOf(p.peer) === wt }));
  }
  const here = new Set([S.myPeer].concat(S.others.map((o) => o.peer)));
  const next = Object.create(null);
  for (const k of Object.keys(S.tally)) if (here.has(k)) next[k] = S.tally[k];
  for (const pl of players) { if (!pl.peer) continue; const t = next[pl.peer] || [0, 0]; next[pl.peer] = [t[0] + (pl.win ? 1 : 0), t[1] + 1]; }
  S.tally = next;
  S.nroom.presence({ tl: S.tally, lr: S.round }).catch(() => {});
  ui.refreshRoom(); ui.renderRail(); ui.renderOver();
}

// ---- spectating: join a room while a round is running and just watch — or keep watching after being knocked out ----
export function startWatch() {
  if (!S.nroom || (S.state !== 'room' && S.state !== 'over')) return;
  const pl = S.others.filter((o) => o.st === 'play');
  if (!pl.length) return;
  S.watchG = S.state === 'over' ? S.G : null;        // 탈락 뒤 관전이면 끝나고 결과 화면으로 돌아온다
  S.watchPeer = pl[0].peer; S.targetSel = null; S.co = null;
  S.state = 'watch'; S.G = null; S.prevDirty = true;
  try { document.body.dataset.watch = '1'; } catch (e) {}
  ui.showPanel(null); ui.renderRail(); ui.layoutSoon();
}
export function endWatch() {
  if (S.state !== 'watch') return;
  const mine = S.watchG; S.watchG = null;
  S.watchPeer = null; S.state = mine ? 'over' : 'room'; S.G = mine; S.prevDirty = true;
  try { document.body.dataset.watch = '0'; } catch (e) {}
  if (mine) { ui.showPanel('over'); ui.renderOver(); ui.renderPbar(); ui.renderRail(); ui.layoutSoon(); return; }
  ui.showPanel('room'); ui.refreshRoom(); ui.renderRail(); ui.layoutSoon();
}
export function watchTarget() {
  if (S.state !== 'watch') return null;
  let o = S.others.find((x) => x.peer === S.watchPeer && x.st === 'play');
  if (!o) { o = S.others.find((x) => x.st === 'play'); if (o) S.watchPeer = o.peer; }
  return o || null;
}
export function handleStart() {
  for (const o of S.others) {
    const go = o.go;
    if (!go || typeof go.id !== 'string' || go.id.length > 24 || S.handled.has(go.id)) continue;
    S.handled.add(go.id);
    if (S.nroom && (S.state === 'room' || S.state === 'over' || S.state === 'practice')) beginRound(go.id, Number(go.seed) >>> 0, false, go.mode, { tm: go.tm, teams: go.tn });
  }
}
export function handleGarbage() {
  if (S.state !== 'play' || !S.G) return;
  for (const o of S.others) {
    const g = o.g;
    if (!g || g.r !== S.round || g.t !== S.myPeer) continue;
    const i = g.i | 0;
    if (i > (S.seen[o.peer] || 0)) { S.seen[o.peer] = i; const add = Math.max(0, Math.min(8, g.n | 0)); S.G.pend = Math.min(14, S.G.pend + add); if (add) { S.G.pendFrom = o.peer; sfx('garb'); buzz([30, 20, 30]); } }
  }
}
export function checkWin() {
  if (S.state !== 'play') return;
  if (S.botOn) {
    const b = S.others.find((o) => o.peer === 'bot');
    if (b && b.st !== 'play') winRound();
    return;
  }
  if (!S.nroom) return;
  const rs = S.others.filter((o) => o.r === S.round);
  S.maxP = Math.max(S.maxP, 1 + rs.length);
  if (inTeams()) {
    // 팀전: 상대 팀이 모두 탈락(또는 나감)하면 우리 팀 승리. 상대 팀이 없는 협동은 승패 없이 끝까지
    const foes = rs.filter((o) => isEnemy(o.peer));
    if (foes.length) S.foeSeen = true;
    if (hasFoes() && S.foeSeen && foes.every((o) => o.st !== 'play')) winRound();
    return;
  }
  if (S.maxP >= 2 && rs.every((o) => o.st !== 'play')) winRound();
}
// 봇 대전은 presence 이벤트가 없으므로 프레임 루프에서 공격/승패·상대 미니보드 갱신을 확인한다
let lastBotRail = 0, lastBotRailKey = '';
export function botPoll() {
  if (!S.botOn) return;
  handleGarbage(); handleItems(); ui.handleFeed(); checkWin();
  const o = S.others.find((x) => x.peer === 'bot');
  if (!o) return;
  const now = performance.now();
  const key = (o.st || '') + '|' + (o.r || '') + '|' + (o.w ? 1 : 0);
  if (key !== lastBotRailKey || now - lastBotRail >= 90) {
    lastBotRailKey = key; lastBotRail = now;
    ui.renderRail();
  }
}

// ---------- room enter / leave ----------
export const ENTER_MSG = {
  gone: '방이 사라졌어요. 목록을 다시 확인해 주세요.', full: '방이 가득 찼어요.', pw: '비밀번호가 달라요.',
  exists: '같은 코드의 방이 이미 있어요. 다시 시도해 주세요.', busy: '', failed: '방에 들어가지 못했어요. 잠시 뒤에 다시 눌러 주세요.'
};
export async function enterRoom(code, opts) {
  opts = opts || {};
  if (!S.roomNS) return 'failed';
  if (S.joining) return 'busy';
  S.joining = true; el.btnJoin.disabled = true; el.btnJoin.textContent = '연결 중…'; ui.setErr(''); net.setLobbyStat();
  try {
    S.botOn = false; S.bot = null;
    const r = await S.roomNS.join('tetris-' + code, { mode: opts.mode || 'auto', pw: opts.pw || '', max: opts.max || 8, migrate: true, k: opts.k || '' });
    S.chatLogs.room = []; S.chatSeen.room = new Map(); S.chatOut.room = { seq: 0, list: [] }; net.renderChat('room');
    S.tm = 'solo'; S.side = 0;
    S.joinPw = opts.pw || ''; S.tally = Object.create(null); S.lastTl = S.tally; S.tallied.clear(); S.watchPeer = null;
    S.nroom = r; S.roomCode = code; S.roomKey = (r && r.__k) || opts.k || ''; S.handled.clear(); S.others = []; S.myPeer = null; S.connected = r.connected();
    S.iAmHost = !!r.isHost;
    applyMap(opts.map | 0);
    S.roomTitle = opts.title || (S.iAmHost ? S.name + '의 방' : ''); S.roomMax = opts.max || 8; S.roomPw = S.iAmHost ? (opts.pw || '') : ''; S.roomLocked = !!opts.pw;
    S.seedGo = true;
    S.offPeers = r.onPeers(onPeers, onRoomErr);
    S.offConn = r.onConnection((c) => { S.connected = c; ui.updateChip(); }, onRoomErr);
    if (r.onRole) r.onRole(onRole);
    S.myReady = false;
    const pres = { n: S.name, st: 'idle', rd: 0 };
    if (S.iAmHost) Object.assign(pres, { hs: 1, md: S.selMode, tm: S.tm, rt: S.roomTitle, mx: S.roomMax, pl: S.roomPw ? 1 : 0, mp: S.roomMap });
    r.presence(pres).catch(() => {});
    S.state = 'room'; el.roomCode.textContent = code;
    ui.showPanel('room'); ui.updateChip(); ui.refreshRoom(); net.publishLobby(true);
    if (r && r.__relay) say('직접 연결이 막혀 중계 서버로 이어졌어요');
    return null;
  } catch (e) {
    const c = e && e.code;
    return c === 'gone' || c === 'pw' || c === 'full' || c === 'exists' ? c : 'failed';
  } finally { S.joining = false; el.btnJoin.disabled = false; el.btnJoin.textContent = '입장'; net.setLobbyStat(); }
}
// the host went away: the guests pick a new one and the room carries on
export function onRole(ev) {
  if (!S.nroom || !ev) return;
  if (ev.type === 'migrating') { S.connected = false; ui.updateChip(); say('방장 연결이 끊겼어요. 새 방장을 정하는 중…'); }
  else if (ev.type === 'rejoined') { S.connected = true; ui.updateChip(); say('새 방장에게 다시 연결했어요'); ui.refreshRoom(); ui.renderRail(); ui.renderPbar(); }
  else if (ev.type === 'host') {
    S.connected = true; S.iAmHost = true; S.roomPw = S.joinPw; S.roomLocked = !!S.joinPw; S.myReady = false; S.tally = S.lastTl;
    if (S.nroom.setMax) S.nroom.setMax(S.roomMax);
    S.nroom.presence({ hs: 1, md: S.selMode, tm: S.tm, rt: S.roomTitle, mx: S.roomMax, pl: S.roomPw ? 1 : 0, mp: S.roomMap, rd: 0, tl: S.tally }).catch(() => {});
    ui.updateChip(); say('이제 내가 방장이에요!'); sfx('join');
    ui.refreshRoom(); ui.renderRail(); ui.renderPbar(); net.publishLobby(true);
  }
}
export function onRoomErr(e) {
  if (!S.nroom) return;
  if (!S.iAmHost) {
    // the host's phone is the room: when it goes away the room is closed
    leaveToMenu().then(() => ui.setErr('방에 다시 연결하지 못했어요. 방이 닫혔을 수 있어요.'));
    return;
  }
  if (e && e.code === 'replaced') { leaveToMenu().then(() => ui.setErr('다른 사람이 방장을 이어받아서 방에서 나왔어요.')); return; }
  S.connected = false; ui.updateChip(); say('온라인 연결이 끊겼어요');
}
export async function leaveToMenu() {
  const r = S.nroom;
  if (quittable()) recordRound();
  if (r) {
    if (S.state === 'play' || S.state === 'countdown') { S.state = 'over'; pushNow(); }
    clearTimeout(S.practT);
    if (S.offPeers) S.offPeers(); if (S.offConn) S.offConn();
    S.offPeers = S.offConn = null; S.nroom = null; S.roomCode = ''; S.others = []; S.myPeer = null;
    S.tally = Object.create(null); S.lastTl = S.tally; S.tallied.clear(); S.watchPeer = null; S.watchG = null;
    S.tm = 'solo'; S.side = 0;
    try { document.body.dataset.watch = '0'; } catch (e) {}      // 관전 중에 나가도 조작 버튼이 숨은 채 남지 않게
    S.iAmHost = false; S.roomTitle = ''; S.roomPw = ''; S.roomLocked = false; S.roomMax = 8; S.roomKey = ''; applyMap(S.cfg.map);
    ui.renderRail(); ui.updateChip(); net.publishLobby(true);
    try { await r.leave(); } catch (e) {}
  }
  releaseWake();
  setupTeams(null);
  S.state = 'menu'; S.G = null; S.round = null; S.prevDirty = true; S.myReady = false; S.paused = false;
  S.botOn = false; S.bot = null; S.others = []; S.myPeer = null; S.targetSel = null;
  try { document.body.dataset.watch = '0'; } catch (e) {}
  ui.showPanel('menu'); if (ui.updateBest) ui.updateBest(); net.setLobbyStat(); net.lobbyPollNow();
}

game.holdWake = holdWake; game.releaseWake = releaseWake;
game.beginRound = beginRound; game.startPlay = startPlay; game.newRoundFromMe = newRoundFromMe; game.startSolo = startSolo;
game.endRound = endRound; game.die = die; game.goRoom = goRoom; game.setReady = setReady; game.readyInfo = readyInfo;
game.newPractice = newPractice; game.startPractice = startPractice; game.endPractice = endPractice; game.winRound = winRound;
game.isPausable = isPausable; game.setPaused = setPaused; game.togglePause = togglePause; game.updatePauseBtn = updatePauseBtn; game.pauseQuit = pauseQuit;
game.pushNow = pushNow; game.sendAttack = sendAttack; game.onPeers = onPeers; game.tallyRound = tallyRound; game.recOf = recOf;
game.finishRun = finishRun; game.restartRun = restartRun; game.startWatch = startWatch; game.endWatch = endWatch; game.watchTarget = watchTarget; game.handleStart = handleStart;
game.handleGarbage = handleGarbage; game.handleItems = handleItems; game.checkWin = checkWin; game.botPoll = botPoll;
game.enterRoom = enterRoom; game.leaveToMenu = leaveToMenu; game.ENTER_MSG = ENTER_MSG;
ui.recOf = recOf; ui.watchTarget = watchTarget; ui.ENTER_MSG = ENTER_MSG;
net.enterRoom = enterRoom;
