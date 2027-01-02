// 같이 테트리스 — 기사 대결 화면: 테트리스 블록으로 만든 두 기사, 선택 버튼 3개, 구경 화면
import { COLORS } from '../config.js';
import { S, el, ui, hooks } from '../state.js';
import { MOVES, T_INTRO, T_CHOOSE, T_SHOW } from '../game/duel.js';
import { paintCell, fit } from './canvas.js';

const W = 320, H = 170;
// 블록 모양마다 다른 기사: [몸통 칸(4×3 안), 색 번호, 이름]
const KNIGHTS = [
  { n: 'T 기사', c: 3, body: [[1, 0], [0, 1], [1, 1], [2, 1]] },
  { n: 'I 창기병', c: 1, body: [[1, -1], [1, 0], [1, 1], [1, 2]] },
  { n: 'O 방패병', c: 2, body: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { n: 'L 검사', c: 7, body: [[0, -1], [0, 0], [0, 1], [1, 1]] },
  { n: 'J 검사', c: 6, body: [[1, -1], [1, 0], [1, 1], [0, 1]] },
  { n: 'S 근위병', c: 4, body: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  { n: 'Z 근위병', c: 5, body: [[0, 0], [1, 0], [1, 1], [2, 1]] }
];
const knightOf = (peer) => { let h = 0; for (const ch of String(peer)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % KNIGHTS.length; };
const nameOf = (peer) => (peer === S.myPeer ? S.name : ((S.others.find((o) => o.peer === peer) || {}).name || '친구'));

function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function weapon(c, move, s) {
  c.lineCap = 'round'; c.lineJoin = 'round';
  if (move === 2) {                                   // 창
    c.strokeStyle = '#9a6b43'; c.lineWidth = s * 0.22; c.beginPath(); c.moveTo(-s * 0.7, 0); c.lineTo(s * 2.3, 0); c.stroke();
    c.fillStyle = '#e8eefb'; c.beginPath(); c.moveTo(s * 3.1, 0); c.lineTo(s * 2.2, -s * 0.38); c.lineTo(s * 2.2, s * 0.38); c.closePath(); c.fill();
  } else if (move === 3) {                            // 방패
    c.fillStyle = '#b9c6e4'; c.strokeStyle = '#ffc857'; c.lineWidth = s * 0.18;
    c.beginPath(); c.moveTo(s * 0.1, -s * 1.05); c.lineTo(s * 1.35, -s * 0.8); c.quadraticCurveTo(s * 1.35, s * 0.6, s * 0.72, s * 1.15); c.quadraticCurveTo(s * 0.1, s * 0.6, s * 0.1, -s * 1.05); c.closePath(); c.fill(); c.stroke();
  } else {                                            // 검
    c.rotate(-0.75);
    c.fillStyle = '#e8eefb'; c.beginPath(); c.moveTo(s * 0.35, -s * 0.2); c.lineTo(s * 2.15, -s * 0.2); c.lineTo(s * 2.55, 0); c.lineTo(s * 2.15, s * 0.2); c.lineTo(s * 0.35, s * 0.2); c.closePath(); c.fill();
    c.strokeStyle = '#ffc857'; c.lineWidth = s * 0.24; c.beginPath(); c.moveTo(s * 0.35, -s * 0.55); c.lineTo(s * 0.35, s * 0.55); c.stroke();
    c.strokeStyle = '#9a6b43'; c.beginPath(); c.moveTo(s * 0.35, 0); c.lineTo(-s * 0.35, 0); c.stroke();
  }
}
// dir: 1 이면 오른쪽을 본다. fall: 0→1 지면 블록으로 흩어진다
function knight(c, k, cx, ground, dir, move, fall, T) {
  const K = KNIGHTS[k], s = 19;
  const xs = K.body.map((b) => b[0]), ys = K.body.map((b) => b[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = (maxX - minX + 1) * s, bh = (maxY - minY + 1) * s, leg = 11;
  const bob = fall ? 0 : Math.sin(T / 260 + cx) * 2;
  const top = ground - leg - bh + bob;
  c.save(); c.translate(cx, 0); c.scale(dir, 1);
  if (fall > 0) {                                     // 흩어지는 블록
    K.body.forEach(([x, y], i) => {
      const px = (x - minX) * s - bw / 2, py = top + (y - minY) * s;
      const q = Math.min(1, fall);
      c.save(); c.translate(px + s / 2 - q * (10 + i * 13), py + s / 2 + q * q * (ground - py - s / 2 - s / 2)); c.rotate(-q * (1 + i * 0.6));
      paintCell(c, -s / 2, -s / 2, s, K.c); c.restore();
    });
    c.restore(); return;
  }
  c.fillStyle = '#46557c';                            // 다리
  round(c, -bw / 2 + 4, ground - leg + bob - 2, 9, leg - bob + 2, 3); c.fill();
  round(c, bw / 2 - 13, ground - leg + bob - 2, 9, leg - bob + 2, 3); c.fill();
  K.body.forEach(([x, y]) => paintCell(c, (x - minX) * s - bw / 2, top + (y - minY) * s, s, K.c));
  // 투구: 맨 윗칸 위에 얹는다
  const head = K.body.filter((b) => b[1] === minY).map((b) => b[0]);
  const hx = ((Math.min(...head) + Math.max(...head)) / 2 - minX + 0.5) * s - bw / 2, hy = top - 15;
  c.fillStyle = COLORS[K.c];                          // 깃털 장식
  c.beginPath(); c.moveTo(hx - 2, hy - 2); c.quadraticCurveTo(hx - 16, hy - 16, hx - 22, hy + 2); c.quadraticCurveTo(hx - 12, hy - 5, hx - 2, hy + 3); c.fill();
  c.fillStyle = '#cfd9ee'; round(c, hx - 12, hy - 4, 24, 21, 10); c.fill();
  c.fillStyle = '#8f9dbd'; c.fillRect(hx - 12, hy + 12, 24, 4);
  c.fillStyle = '#10182a'; round(c, hx - 2, hy + 4, 14, 5, 2); c.fill();
  c.fillStyle = '#ffffff'; c.fillRect(hx + 4, hy + 5, 3, 3);
  c.save(); c.translate(bw / 2 + 2, top + bh * 0.55); weapon(c, move, 16); c.restore();
  c.restore();
}

let shown = '', cv = null;
export function syncDuel() {
  const d = S.duel;
  if (!d) {
    if (shown) { shown = ''; el.duel.hidden = true; }
    return;
  }
  const now = performance.now(), t = now - d.t0;
  const mine = d.a === S.myPeer || d.b === S.myPeer;
  // 내가 대결자면 항상 왼쪽
  const flip = d.b === S.myPeer;
  const left = flip ? d.b : d.a, right = flip ? d.a : d.b;
  if (shown !== d.id) {
    shown = d.id; el.duel.hidden = false;
    el.duelA.textContent = nameOf(left) + ' · ' + KNIGHTS[knightOf(left)].n;
    el.duelB.textContent = nameOf(right) + ' · ' + KNIGHTS[knightOf(right)].n;
    cv = fit(el.duelCv, W, H);
  }
  const res = d.res;
  const choosing = !res && t >= T_INTRO && t < T_INTRO + T_CHOOSE;
  el.duelMoves.hidden = !mine || !!res;
  Array.from(el.duelMoves.children).forEach((b) => {
    const m = Number(b.dataset.m);
    b.disabled = !choosing || !!d.pick;
    b.classList.toggle('on', d.pick === m);
  });
  let sub;
  if (res) sub = !res.w ? '무승부! 벌점 없음' : nameOf(res.w) + ' 승! ' + nameOf(res.w === d.a ? d.b : d.a) + '에게 벌점 ' + d.pot + '줄';
  else if (t < T_INTRO) sub = mine ? '큰 공격이 맞붙었어요! 벌점 ' + d.pot + '줄을 건 승부' : '두 기사의 대결을 구경하세요! 벌점 ' + d.pot + '줄';
  else if (mine) sub = d.pick ? MOVES[d.pick] + ' 준비! 상대를 기다려요' : (choosing ? '하나를 고르세요!' : '결과를 기다려요');
  else sub = '누가 이길까요?';
  if (el.duelSub.textContent !== sub) el.duelSub.textContent = sub;
  el.duelBar.style.width = (res ? 0 : Math.max(0, Math.min(1, 1 - (t - T_INTRO) / T_CHOOSE)) * 100) + '%';
  // 그림
  const c = cv;
  c.clearRect(0, 0, W, H);
  c.fillStyle = '#0a101c'; round(c, 0, 0, W, H, 12); c.fill();
  c.fillStyle = '#1d2942'; c.fillRect(0, H - 22, W, 22);
  c.fillStyle = '#2c3b5a'; for (let x = 0; x < W; x += 20) c.fillRect(x, H - 22, 19, 3);
  const ml = res ? (flip ? res.mb : res.ma) : d.pick, mr = res ? (flip ? res.ma : res.mb) : 0;
  const q = res ? Math.min(1, (now - d.showAt) / 420) : 0;
  const winL = res && res.w === left, winR = res && res.w === right;
  const lunge = res ? Math.sin(Math.min(1, q) * Math.PI / 2) : 0;
  const fall = res ? Math.max(0, Math.min(1, (now - d.showAt - 380) / 700)) : 0;
  const enter = Math.min(1, t / 600);
  knight(c, knightOf(left), -40 + enter * 112 + (winL || (res && !res.w) ? lunge * 52 : 0), H - 22, 1, ml, winR ? fall : 0, now);
  knight(c, knightOf(right), W + 40 - enter * 112 - (winR || (res && !res.w) ? lunge * 52 : 0), H - 22, -1, mr, winL ? fall : 0, now);
  if (res && now - d.showAt > 300 && now - d.showAt < T_SHOW) {
    c.fillStyle = '#ffc857'; c.font = '700 22px "Jua", "Noto Sans KR", sans-serif'; c.textAlign = 'center';
    c.fillText(res.w ? '챙!' : '쨍!', W / 2, 40);
    c.font = '700 13px "Noto Sans KR", sans-serif'; c.fillStyle = '#e9eef8';
    c.fillText((MOVES[ml] || '멈칫') + '   vs   ' + (MOVES[mr] || '멈칫'), W / 2, 60);
  }
}
export function initDuelUi() {
  Array.from(el.duelMoves.children).forEach((b) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); hooks.duelChoose(Number(b.dataset.m)); }));
  window.addEventListener('keydown', (e) => { if (S.duel && /^(Digit|Numpad)[123]$/.test(e.code)) { hooks.duelChoose(Number(e.code.slice(-1))); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}
ui.syncDuel = syncDuel;
