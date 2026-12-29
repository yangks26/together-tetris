// 같이 테트리스 — 진입점: 모듈 초기화 · 프레임 루프 · 온라인 연결 초기화
import { S, el, ui, game, net, hooks } from './state.js';
import { sfx, sfxLog } from './audio/sfx.js';
import { bgmTick } from './audio/bgm.js';
import { update as updateGame } from './game/board.js';
import './game/items.js';
import './game/engine.js';
import { botTick } from './bot/bot.js';
import { initCanvas, draw, drawPreviews, syncHud } from './ui/canvas.js';
import { ITEMS, ITEM_W, pickItem } from './config.js';
import './ui/rail.js';
import { initPanels, syncItems, showPanel } from './ui/panels.js';
import { initFx, fxTick } from './ui/fx.js';
import { initInput, inputTick } from './ui/input.js';
import { initLeaderboard } from './leaderboard.js';
import { startLobby, lobbyPollNow } from './net/lobby.js';
import { makeRoomNS } from './net/room.js';

// ---------- main loop ----------
function frame(now) {
  const dt = Math.min(50, now - S.last); S.last = now;
  if (S.state === 'countdown') {
    const left = S.cdEnd - now, n = Math.ceil(left / 1000);
    if (n !== S.lastCnt) { S.lastCnt = n; el.cnt.textContent = n > 0 ? String(n) : '시작'; sfx(n > 0 ? 'count' : 'go'); }
    if (left <= 0) game.startPlay();
  }
  if (S.state === 'play') {
    if (!S.paused) { updateGame(dt); if (S.botOn) botTick(dt); }
    if (S.botOn) game.botPoll();
    if (S.nroom && now - S.lastPush > 140) game.pushNow();
  } else if (S.state === 'practice') {
    if (!S.paused) updateGame(dt);
  }
  draw();
  if (S.prevDirty) { drawPreviews(); S.prevDirty = false; }
  syncHud();
  syncItems();
  fxTick(dt);
  inputTick(dt);
  game.updatePauseBtn();
  bgmTick();
  requestAnimationFrame(frame);
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && S.state === 'play') game.holdWake(); });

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
showPanel('menu');
try { window.__tt = { S, ui, game, hooks, sfxLog, ITEMS, ITEM_W, pickItem }; } catch (e) {}
requestAnimationFrame(frame);
