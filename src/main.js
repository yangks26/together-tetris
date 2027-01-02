// 같이 테트리스 — 진입점: 모듈 초기화 · 프레임 루프 · 온라인 연결 초기화
import { S, el, ui, game, net, hooks } from './state.js';
import { sfx, sfxLog } from './audio/sfx.js';
import { bgmTick } from './audio/bgm.js';
import { update as updateGame } from './game/board.js';
import './game/items.js';
import './game/engine.js';
import { frozen, duelTick } from './game/duel.js';
import { coopTick, mateName } from './game/coop.js';
import { initDuelUi, syncDuel } from './ui/duel.js';
import { botTick } from './bot/bot.js';
import { initCanvas, draw, drawPreviews, syncHud } from './ui/canvas.js';
import { ITEMS, ITEM_W, pickItem, SPRINT_LINES, ULTRA_MS, fmtTime } from './config.js';
import './ui/rail.js';
import { initPanels, syncItems, showPanel } from './ui/panels.js';
import { initFx, fxTick } from './ui/fx.js';
import { initInput, inputTick } from './ui/input.js';
import { initLeaderboard } from './leaderboard.js';
import { startLobby, lobbyPollNow } from './net/lobby.js';
import { makeRoomNS } from './net/room.js';

// ---------- main loop ----------
function step(now, dt) {
  if (S.state === 'countdown') {
    const left = S.cdEnd - now, n = Math.ceil(left / 1000);
    if (n !== S.lastCnt) { S.lastCnt = n; el.cnt.textContent = n > 0 ? String(n) : '시작'; sfx(n > 0 ? 'count' : 'go'); }
    if (left <= 0) game.startPlay();
  }
  if (S.state === 'play') {
    if (!S.paused && !frozen()) { updateGame(dt); if (S.botOn) botTick(dt); }
    if (S.co) coopTick();
    if (S.botOn) game.botPoll();
    if (S.nroom && now - S.lastPush > 140) game.pushNow();
  } else if (S.state === 'practice') {
    if (!S.paused) updateGame(dt);
  }
  duelTick();
}
function frame(now) {
  const dt = Math.min(50, Math.max(0, now - S.last)); S.last = now;
  step(now, dt);
  draw();
  if (S.prevDirty) { drawPreviews(); S.prevDirty = false; }
  syncHud();
  syncItems();
  syncDuel();
  syncCoopBar();
  syncGoal();
  fxTick(dt);
  inputTick(dt);
  game.updatePauseBtn();
  bgmTick();
  requestAnimationFrame(frame);
}

ui.mateName = mateName;
function syncCoopBar() {
  const on = !!S.co && !!S.co.mate && (S.state === 'play' || S.state === 'countdown');
  if (el.coopbar.hidden === on) { el.coopbar.hidden = !on; ui.layoutSoon(); }
}
// 40줄·2분 모드의 남은 목표
function syncGoal() {
  const G = S.G;
  const on = !!G && (G.variant === 'sprint' || G.variant === 'ultra') && (S.state === 'play' || S.state === 'countdown');
  if (el.goal.hidden === on) { el.goal.hidden = !on; ui.layoutSoon(); }
  if (!on) return;
  const lbl = G.variant === 'sprint' ? '남은 줄' : '남은 시간';
  const val = G.variant === 'sprint' ? String(Math.max(0, SPRINT_LINES - G.lines)) : fmtTime(Math.ceil((ULTRA_MS - G.clock) / 1000) * 1000);
  if (el.goalLbl.textContent !== lbl) el.goalLbl.textContent = lbl;
  if (el.goalVal.textContent !== val) el.goalVal.textContent = val;
}

// 혼자/AI 대전: 화면을 벗어나면 자동 일시정지
const autoPause = () => { if (game.isPausable()) game.setPaused(true); };
window.addEventListener('blur', autoPause);

// 온라인 방: 화면이 가려져 프레임이 멈춰도 내 판은 계속 흘러가게 해 상대가 기다리지 않게 한다
let bgTimer = 0;
function bgTick() {
  if (!S.nroom || (S.state !== 'play' && S.state !== 'countdown')) return;
  const now = performance.now();
  let left = Math.min(65000, now - S.last);   // 숨은 탭은 타이머가 1분까지 느려질 수 있다
  S.last = now;
  while (left > 0 && (S.state === 'play' || S.state === 'countdown')) { const dt = Math.min(50, left); left -= dt; step(now - left, dt); }
}
document.addEventListener('visibilitychange', () => {
  clearInterval(bgTimer); bgTimer = 0;
  if (document.hidden) { autoPause(); bgTimer = setInterval(bgTick, 250); return; }
  if (S.state === 'play' && !S.paused) game.holdWake();
});

// ---------- online init ----------
(function initOnline() {
  const P = window.Peer || (window.peerjs && window.peerjs.Peer);
  S.roomNS = makeRoomNS(P);
  S.roomResolved = true;
  el.btnJoin.disabled = !S.roomNS;
  el.onlineNote.textContent = S.roomNS
    ? '방은 서버 대기실에서 보여 주고, 방 안 연결은 친구와 직접(P2P) 또는 중계로 이어져요.'
    : '온라인 연결 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요. 혼자 하기는 가능해요.';
  startLobby();
})();

initFx();
initCanvas();
initLeaderboard();
initInput();
initPanels();
initDuelUi();
showPanel('menu');
try { window.__tt = { S, ui, game, hooks, sfxLog, ITEMS, ITEM_W, pickItem }; } catch (e) {}
requestAnimationFrame(frame);
