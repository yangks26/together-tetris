// 같이 테트리스 — 입력: PC 키보드 자체 DAS/ARR 반복 · 모바일 패드(멀티터치 pointerId 독립) · 보드 제스처
import { REPS, SWIPE } from '../config.js';
import { S, el, ui, game, hooks } from '../state.js';
import { can, move, softStep, rotate, hardDrop, holdPiece } from '../game/board.js';
import { useItem, fireAll } from '../game/items.js';
import { actionOf } from './keys.js';

// 좌우 반복 속도: 3단계 기본값, 세부 조절을 했으면 그 값
const mvRep = () => ({ delay: S.cfg.das || REPS[S.cfg.speed].mv.delay, rate: S.cfg.arr || REPS[S.cfg.speed].mv.rate });

// ---------- pad buttons: 버튼마다 한 pointerId 만 소유한다(양손 멀티터치에서 서로 간섭하지 않게) ----------
export function bindBtn(btn, act, rep) {
  let pid = null, timer = null, iv = null;
  const stop = (e) => {
    if (!e || e.pointerId === undefined) return;
    if (pid === null || e.pointerId !== pid) return;   // 다른 손가락의 up/cancel 은 무시
    pid = null;
    clearTimeout(timer); clearInterval(iv); timer = iv = null;
    btn.classList.remove('on');
  };
  btn.addEventListener('pointerdown', (e) => {
    // 이 버튼을 이미 누르고 있는 손가락이 있으면 두 번째 손가락은 무시(두 pointerId 가 한 버튼을 중복 트리거하지 않게)
    if (pid !== null) { e.preventDefault(); return; }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    pid = e.pointerId;
    try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    btn.classList.add('on'); act();
    const r = typeof rep === 'function' ? rep() : rep;
    if (r) timer = setTimeout(() => { iv = setInterval(() => { act(); }, r.rate); }, r.delay);
  });
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => btn.addEventListener(ev, stop));
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('dragstart', (e) => e.preventDefault());
  // 브라우저가 터치 롱프레스로 텍스트 선택/컨텍스트 메뉴를 띄우지 않게
  btn.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
}

// ---------- keyboard: 자체 DAS/ARR 루프 (OS 키 반복에 맡기지 않는다) ----------
const held = { left: false, right: false, down: false };
let order = [];            // 눌린 좌우 키 순서 — 마지막에 누른 키가 우선(좌우 동시 입력 시 최신 키 우선)
let dasT = 0, arrAcc = 0, dasOn = false, downT = 0, downAcc = 0, downOn = false;

function dirNow() {
  for (let i = order.length - 1; i >= 0; i--) {
    const k = order[i];
    if (held[k]) return k === 'right' ? 1 : -1;
  }
  return 0;
}
function pressDir(k) {
  held[k] = true;
  order = order.filter((x) => x !== k); order.push(k);
  dasT = 0; arrAcc = 0; dasOn = false;
  move(k === 'right' ? 1 : -1);
}
function releaseDir(k) {
  if (!held[k]) return;
  held[k] = false;
  order = order.filter((x) => x !== k);
  const d = dirNow();
  if (d !== 0) { dasT = 0; arrAcc = 0; dasOn = false; move(d); }   // 반대쪽 키가 아직 눌려 있으면 즉시 그 방향으로
}
export function clearInput() {
  held.left = held.right = held.down = false; order = [];
  dasOn = false; downOnReset();
  dasT = arrAcc = downT = downAcc = 0;
}
function downOnReset() { downOn = false; }

// 프레임 루프에서 매 프레임 호출(dt ms)
export function inputTick(dt) {
  if (!can()) return;
  if (held.left || held.right) {
    const rep = mvRep();
    const dir = dirNow();
    if (!dasOn) {
      dasT += dt;
      if (dasT >= rep.delay) { dasOn = true; arrAcc = 0; move(dir); }
    } else {
      arrAcc += dt;
      let guard = 0;
      while (arrAcc >= rep.rate && guard++ < 8) { arrAcc -= rep.rate; move(dir); }
    }
  }
  if (held.down) {
    const dn = REPS[S.cfg.speed].dn;
    if (!downOn) {
      downT += dt;
      if (downT >= dn.delay) { downOn = true; downAcc = 0; }
    } else {
      downAcc += dt;
      let guard = 0;
      while (downAcc >= dn.rate && guard++ < 8) { downAcc -= dn.rate; softStep(); }
    }
  }
}

window.addEventListener('keydown', (e) => {
  const tag = e.target && e.target.tagName;
  if (tag && /INPUT|TEXTAREA/.test(tag)) return;
  // 일시정지: 혼자 모드/연습에서만 Esc · P
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (!e.repeat && game.isPausable && game.isPausable()) {
      if (S.paused && !el.pCfg.hidden) ui.showPanel('pause');   // 설정에서 Esc → 일시정지 화면으로
      else game.togglePause();
      e.preventDefault();
    }
    return;
  }
  if (!can() || e.ctrlKey || e.metaKey || e.altKey) return;
  const act = actionOf(e.code);
  if (!act) return;
  if (!e.repeat) switch (act) {   // 키 반복은 무시하고 자체 DAS/ARR 를 쓴다
    case 'left': case 'right': pressDir(act); break;
    case 'down': held.down = true; downT = 0; downAcc = 0; downOn = false; softStep(); break;
    case 'cw': rotate(1); break;
    case 'ccw': rotate(-1); break;
    case 'drop': hardDrop(); break;
    case 'hold': holdPiece(); break;
    case 'fire': fireAll(); break;
    default: useItem(Number(act.slice(4)));
  }
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  const act = actionOf(e.code);
  if (act === 'left' || act === 'right') releaseDir(act);
  else if (act === 'down') { held.down = false; downOn = false; }
});
window.addEventListener('blur', clearInput);

// ---------- board gestures: 빠른 아래 플릭 = hardDrop, 천천히 누르며 내리기 = softStep ----------
let gs = null;
el.cv.addEventListener('pointerdown', (e) => {
  if (!can()) return;
  if (gs && gs.pid !== e.pointerId) return;   // 보드 제스처는 한 손가락만 추적
  try { el.cv.setPointerCapture(e.pointerId); } catch (err) {}
  gs = {
    pid: e.pointerId, x0: e.clientX, y0: e.clientY, lx: e.clientX, ly: e.clientY,
    t0: performance.now(), lastY: e.clientY, lastT: performance.now(), moved: false, mode: 'tap' // tap | drag | flick
  };
});
el.cv.addEventListener('pointermove', (e) => {
  if (!gs || e.pointerId !== gs.pid || !can()) return;
  const now = performance.now();
  const step = S.cell * SWIPE[S.cfg.swipe];
  const dx = e.clientX - gs.x0, dy = e.clientY - gs.y0;
  // 가로 이동
  while (e.clientX - gs.lx >= step) { move(1); gs.lx += step; gs.moved = true; }
  while (gs.lx - e.clientX >= step) { move(-1); gs.lx -= step; gs.moved = true; }
  if (Math.abs(dx) >= step) gs.moved = true;
  if (gs.mode === 'flick') { gs.lastY = e.clientY; gs.lastT = now; return; }
  const elapsed = Math.max(1, now - gs.t0);
  // 짧은 시간의 빠른 아래 플릭 → softStep 을 먹이지 않고 hardDrop 후보로 표시
  if (gs.mode === 'tap' && dy > S.cell * 1.8 && elapsed < 260 && (dy / elapsed) > 0.65 && Math.abs(dx) < S.cell * 2) {
    gs.mode = 'flick'; gs.moved = true;
    gs.lastY = e.clientY; gs.lastT = now;
    return;
  }
  // 천천히 누르며 내리기 → softStep 만 부드럽게 (위로 되돌릴 때 몰아치지 않게 ly 보정)
  while (e.clientY - gs.ly >= step * 1.2) { softStep(); gs.ly += step * 1.2; gs.moved = true; if (gs.mode === 'tap') gs.mode = 'drag'; }
  if (e.clientY < gs.ly) gs.ly = e.clientY;
  gs.lastY = e.clientY; gs.lastT = now;
});
const endGesture = (e) => {
  if (!gs || (e.pointerId !== undefined && e.pointerId !== gs.pid)) return;
  const g = gs; gs = null;
  if (e.type !== 'pointerup' || !can()) return;
  const now = performance.now(), dt = now - g.t0, dx = e.clientX - g.x0, dy = e.clientY - g.y0;
  if (g.mode === 'flick') { hardDrop(); return; }
  if (!g.moved && Math.hypot(dx, dy) < 10 && dt < 300) { rotate(1); return; }
  if (g.mode === 'drag') return;   // 이미 softStep 으로 내렸다 — 여기서 hardDrop 을 터뜨리지 않는다
  if (dy > S.cell * 3 && dt < 260 && Math.abs(dx) < S.cell * 2) hardDrop();
};
el.cv.addEventListener('pointerup', endGesture);
el.cv.addEventListener('pointercancel', endGesture);

export function initInput() {
  bindBtn(document.getElementById('bLeft'), () => move(-1), mvRep);
  bindBtn(document.getElementById('bRight'), () => move(1), mvRep);
  bindBtn(document.getElementById('bDown'), () => softStep(), () => REPS[S.cfg.speed].dn);
  bindBtn(document.getElementById('bHold'), () => { if (can()) holdPiece(); });
  bindBtn(document.getElementById('bRot'), () => rotate(1));
  bindBtn(document.getElementById('bDrop'), () => hardDrop());
  // 보관은 판 왼쪽의 '보관' 탭 박스를 누른다 — 기본 패드에는 보관 버튼이 없다(설정에서 켜기 가능)
  const hb = el.holdBox || el.cvHold;
  hb.addEventListener('pointerdown', (e) => { e.preventDefault(); if (can()) holdPiece(); });
  hb.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); if (can()) holdPiece(); } });
}

hooks.clearInput = clearInput;
