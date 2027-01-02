// 같이 테트리스 — 공용 런타임 상태(S) · DOM 참조(el) · 모듈 간 호출 등록소(ui/game/net/hooks)
import { lsGet, lsSet, clampN, cleanName, MAPS } from './config.js';

export const $ = (id) => document.getElementById(id);

export const el = {
  bHold: $('bHold'), cvHold2: $('cvHold2'), cv: $('cv'), cvHold: $('cvHold'), cvNext: $('cvNext'), stage: $('stage'), garbFill: $('garbFill'),
  well: document.querySelector('.well'),
  btnCfg: $('btnCfg'), pCfg: $('pCfg'), updbar: $('updbar'), btnUpd: $('btnUpd'), btnFs: $('btnFs'), btnInstall: $('btnInstall'), btnShare: $('btnShare'), a2hs: $('a2hs'), a2hsSteps: $('a2hsSteps'), a2hsNote: $('a2hsNote'),
  rail: $('rail'), chip: $('chip'), chipText: $('chipText'), dot: $('dot'), btnExit: $('btnExit'), btnPause: $('btnPause'),
  ov: $('ov'), pMenu: $('pMenu'), pRoom: $('pRoom'), pCount: $('pCount'), pOver: $('pOver'), pPause: $('pPause'), pBot: $('pBot'), pRank: $('pRank'),
  nick: $('nick'), code: $('code'), btnNewCode: $('btnNewCode'), btnJoin: $('btnJoin'), btnSolo: $('btnSolo'), btnBot: $('btnBot'), btnRank: $('btnRank'),
  onlineNote: $('onlineNote'), bestNote: $('bestNote'), err: $('err'),
  lobbyStat: $('lobbyStat'), btnCreate: $('btnCreate'), rooms: $('rooms'), roomsEmpty: $('roomsEmpty'), btnSoloItem: $('btnSoloItem'),
  btnQuick: $('btnQuick'), btnEmptyCreate: $('btnEmptyCreate'), lobbyAvatar: $('lobbyAvatar'), roomsSub: $('roomsSub'),
  tabRoomsN: $('tabRoomsN'), tabUsersN: $('tabUsersN'), tabChatDot: $('tabChatDot'), ltabs: Array.from(document.querySelectorAll('.ltab')),
  holdBox: $('holdBox'), rMode: $('rMode'), rMap: $('rMap'), rMax: $('rMax'), rLock: $('rLock'), rSeatsSub: $('rSeatsSub'),
  pCreate: $('pCreate'), rTitle: $('rTitle'), rPw: $('rPw'), btnMake: $('btnMake'), btnMakeCancel: $('btnMakeCancel'), errCreate: $('errCreate'), descCreate: $('descCreate'),
  pPw: $('pPw'), pwTitle: $('pwTitle'), pwIn: $('pwIn'), btnPwGo: $('btnPwGo'), btnPwCancel: $('btnPwCancel'), errPw: $('errPw'),
  roomName: $('roomName'), roomSub: $('roomSub'), mpOver: $('mpOver'),
  pbar: $('pbar'), pbText: $('pbText'), pbReady: $('pbReady'), pbStart: $('pbStart'), pbStop: $('pbStop'), btnPractice: $('btnPractice'), btnWatch: $('btnWatch'),
  pSet: $('pSet'), sTitle: $('sTitle'), btnSetSave: $('btnSetSave'), btnSetCancel: $('btnSetCancel'), btnGear: $('btnGear'), btnReady: $('btnReady'), readyStat: $('readyStat'),
  users: $('users'), gchat: $('gchat'),
  lchatLog: $('lchatLog'), lchatIn: $('lchatIn'), btnLchat: $('btnLchat'), rchatLog: $('rchatLog'), rchatIn: $('rchatIn'), btnRchat: $('btnRchat'),
  gchatLog: $('gchatLog'), gchatIn: $('gchatIn'), btnGchat: $('btnGchat'),
  roomCode: $('roomCode'), btnCopy: $('btnCopy'), plist: $('plist'), btnStart: $('btnStart'),
  cnt: $('cnt'), overTitle: $('overTitle'), overSub: $('overSub'), overStats: $('overStats'), rank: $('rank'), btnAgain: $('btnAgain'), btnMenu: $('btnMenu'),
  toast: $('toast'), stScore: $('stScore'), stLines: $('stLines'), stLevel: $('stLevel'),
  rzoom: $('rzoom'), tray: $('tray'), fxbar: $('fxbar'), cntMode: $('cntMode'), slots: [0, 1, 2, 3, 4].map((i) => $('slot' + i)), btnAll: $('btnAll'), btnOverWatch: $('btnOverWatch'), picker: $('picker'),
  pauseSub: $('pauseSub'), btnResume: $('btnResume'), btnRestart: $('btnRestart'), btnPauseCfg: $('btnPauseCfg'), goal: $('goal'), goalLbl: $('goalLbl'), goalVal: $('goalVal'), pModes: $('pModes'), btnModes: $('btnModes'), modeBests: $('modeBests'), btnPauseQuit: $('btnPauseQuit'),
  teamBox: $('teamBox'), mpTeam: $('mpTeam'), mpSide: $('mpSide'), teamDesc: $('teamDesc'), rTeam: $('rTeam'), coopbar: $('coopbar'), btnSignal: $('btnSignal'),
  duel: $('duel'), duelCv: $('duelCv'), duelSub: $('duelSub'), duelA: $('duelA'), duelB: $('duelB'), duelBar: $('duelBar'), duelPad: $('duelPad'), duelUlt: $('duelUlt'), duelClose: $('duelClose'),
  mpBotMode: $('mpBotMode'), mpBotDiff: $('mpBotDiff'), descBot: $('descBot'), btnBotStart: $('btnBotStart'), btnBotCancel: $('btnBotCancel'),
  rkTabs: $('rkTabs'), rkNote: $('rkNote'), rkList: $('rkList'), rkMine: $('rkMine'), btnRankClose: $('btnRankClose'),
  cfBgm: $('cfBgm'), cfPadHold: $('cfPadHold'), cfMap: $('cfMap')
};

// 모든 가변 런타임 상태를 한 객체에 모은다 — ES 모듈들이 같은 참조를 공유한다.
export const S = {
  state: 'menu', // menu | room | countdown | play | practice | watch | over
  G: null,
  round: null, maxP: 1, cdEnd: 0, lastCnt: -1,
  roomNS: null, roomResolved: false, nroom: null, roomCode: '', connected: false,
  offPeers: null, offConn: null, myPeer: null, others: [],
  iAmHost: false, roomTitle: '', roomMax: 8, roomPw: '', roomLocked: false, joining: false, pendingRoom: null, roomKey: '',
  createMax: Math.max(2, Math.min(8, Number(lsGet('tt-max')) || 4)),
  createMap: Math.max(0, Math.min(4, Number(lsGet('tt-map')) || 0)), roomMap: 0,
  feedG: {}, feedI: {},
  myReady: false, practT: 0, seedGo: false,
  watchPeer: null, watchG: null, tally: Object.create(null), lastTl: Object.create(null), tallied: new Set(),
  setV: { mode: 'classic', map: 0, max: 4 }, emptyEls: [],
  handled: new Set(), seen: {}, seenIt: {},
  tm: 'solo', side: 0, rm: { tm: 'solo', teams: {} }, co: null, foeSeen: false,   // 팀전·합동보드
  duel: null, duelSeen: new Set(), duelN: 0, duelCool: 0, resumeAt: 0,        // 기사 대결
  selMode: lsGet('tt-mode') === 'item' ? 'item' : 'classic',
  targetSel: null, armed: -1, armedAll: false, lastPush: 0, wake: null,
  name: (lsGet('tt-name') || '').slice(0, 10) || ('플레이어' + (10 + Math.floor(Math.random() * 90))),
  cfg: {
    snd: lsGet('tt-snd') !== '0', bgm: lsGet('tt-bgm') !== '0', vol: clampN(lsGet('tt-vol'), 10, 100, 70), vib: lsGet('tt-vib') !== '0',
    size: clampN(lsGet('tt-size'), 0, 2, 1) | 0, speed: clampN(lsGet('tt-speed'), 0, 2, 1) | 0,
    swipe: clampN(lsGet('tt-swipe'), 0, 2, 1) | 0, flip: lsGet('tt-flip') === '1',
    padHold: lsGet('tt-padhold') === '1',
    das: clampN(lsGet('tt-das'), 50, 300, 0), arr: clampN(lsGet('tt-arr'), 10, 150, 0),   // 0 = 위 3단계 설정을 따른다
    map: clampN(lsGet('tt-cfgmap'), 0, 4, 0) | 0   // 혼자하기·AI 대전에 쓰는 내 맵 테마 (tt-cfgmap)
  },
  railBig: lsGet('tt-zoom') === '1',
  cell: 20, ctx: null, hctx: null, hctx2: null, nctx: null, prevDirty: true,
  hud: { s: -1, l: -1, v: -1, p: -1, c: -1 },
  toastT: 0, exitArmed: 0, joinPw: '', cfgBack: 'menu', lobbyTab: 'rooms', roomsKey: '', usersKey: '',
  paused: false, variant: 'classic',
  botOn: false, botDiff: (() => { const v = lsGet('tt-botdiff'); return v === 'pro' ? 'pro' : v === 'hard' ? 'hard' : 'normal'; })(), botMode: lsGet('tt-botmode') === 'item' ? 'item' : 'classic', bot: null,
  updReady: false,
  // lobby
  lobbyUp: false, lobbyFails: 0, lobbyBusy: false, lobbyStarted: false,
  lobbyRooms: [], lobbyUsers: [], lobbyOnline: 0, lobbyChatSeen: 0, lobbyChatPrimed: false,
  lastRm: '', rmPostT: -1e9, rmPostTmr: 0,
  // chat
  chatLogs: { lobby: [], room: [] }, chatSeen: { lobby: new Map(), room: new Map() },
  chatOut: { lobby: { seq: 0, list: [] }, room: { seq: 0, list: [] } }, lastChatT: -1e9,
  trayKey: '', fxKey: '', last: performance.now(),
  rankTab: 'solo', rankData: null,
  rankPosted: new Set(), rankRound: null, soloPosted: 0
};

// 모듈들이 자기 함수를 등록해 서로 호출하는 네임스페이스(순환 import 없이 연결)
export const ui = {};
export const game = {};
export const net = {};
export const hooks = {};

export function applyMap(i) {
  S.roomMap = Math.max(0, Math.min(4, i | 0));
  const root = document.documentElement;
  if (root && root.dataset) root.dataset.map = String(S.roomMap);
}
ui.applyMap = applyMap;

export function say(t, ms) {
  el.toast.textContent = t; el.toast.hidden = false;
  clearTimeout(S.toastT); S.toastT = setTimeout(() => { el.toast.hidden = true; }, ms || 1100);
}
export function setErr(t) { el.err.textContent = t || ''; }
export function readName() {
  const before = S.name;
  S.name = cleanName(el.nick.value) === '친구' && !el.nick.value.trim() ? S.name : cleanName(el.nick.value);
  lsSet('tt-name', S.name);
  if (el.lobbyAvatar) el.lobbyAvatar.textContent = (S.name || '나').slice(0, 1);
  if (net.publishLobby) net.publishLobby();
  if (S.name !== before && net.reassertSoon) net.reassertSoon();
}
ui.setErr = setErr;
net.readName = readName;
export { MAPS };
