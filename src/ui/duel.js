// 같이 테트리스 — 기사 난투 화면: 무대 그리기, 조작 버튼, 구경 안내
import { COLORS } from '../config.js';
import { S, el, ui } from '../state.js';
import { AW, AH } from '../game/arena.js';
import { T_INTRO, T_FIGHT, press } from '../game/duel.js';
import { drawKnight, drawStage, drawFx, banner } from './knights.js';
import { paintCell, fit } from './canvas.js';

const nameOf = (id) => (id === S.myPeer ? S.name : ((S.others.find((o) => o.peer === id) || {}).name || '친구'));
let shown = '', closed = '', cv = null;

export function syncDuel() {
  const d = S.duel;
  if (!d || d.id === closed) {
    if (shown) { shown = ''; el.duel.hidden = true; }
    return;
  }
  const t = performance.now(), age = t - d.t0;
  if (shown !== d.id) {
    shown = d.id; el.duel.hidden = false;
    el.duelA.textContent = d.A.map(nameOf).join('·');
    el.duelB.textContent = d.B.map(nameOf).join('·');
    el.duelA.dataset.t = d.team ? '1' : ''; el.duelB.dataset.t = d.team ? '2' : '';
    el.duelPad.hidden = !d.me;
    el.duel.classList.toggle('playing', !!d.me);
    cv = fit(el.duelCv, AW, AH);
  }
  el.duelClose.hidden = !!d.me || S.state === 'play';
  let sub;
  if (d.res) sub = !d.res.w ? '무승부! 벌점 없음' : (d.side ? (d.side === d.res.w ? '우리 편 승리! ' : '우리 편 패배… ') : (d.res.w === 1 ? d.A : d.B).map(nameOf).join('·') + ' 승리! ') + '벌점 ' + d.pot + '줄';
  else if (!d.me) sub = '구경 중 · 벌점 ' + d.pot + '줄이 걸렸어요';
  else if (age < T_INTRO) sub = '벌점 ' + d.pot + '줄을 건 승부! 준비하세요';
  else if (d.me.hp <= 0) sub = '쓰러졌어요! 팀원을 응원해요';
  else sub = '베기는 돌진을 끊고 · 돌진은 방패를 깨고 · 방패는 베기를 막아요';
  if (el.duelSub.textContent !== sub) el.duelSub.textContent = sub;
  const left = d.res ? 0 : Math.max(0, Math.min(1, 1 - (age - T_INTRO) / T_FIGHT));
  el.duelBar.style.width = (left * 100) + '%';

  const c = cv;
  c.save();
  if (t - d.shake < 160) c.translate((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
  drawStage(c, t);
  const list = [];
  for (const [id, v] of d.views) list.push(Object.assign({}, v, { id, team: d.team ? v.side : 0, name: nameOf(id), fall: v.diedAt ? (t - v.diedAt) / 600 : 1 }));
  if (d.me) list.push(Object.assign({}, d.me, { id: S.myPeer, team: d.team ? d.side : 0, me: true, fall: d.me.diedAt ? (t - d.me.diedAt) / 600 : 1 }));
  list.sort((a, b) => (a.hp > 0) - (b.hp > 0) || (a.me ? 1 : 0) - (b.me ? 1 : 0));
  for (const k of list) drawKnight(c, k, t, paintCell, COLORS);
  drawFx(c, d.fx, t);
  if (age < T_INTRO) banner(c, age < T_INTRO - 500 ? String(Math.ceil((T_INTRO - 500 - age) / 667)) : '싸워!', d.me ? '빛나는 ▼ 표시가 내 기사예요' : '기사들의 승부가 시작돼요');
  else if (d.res) banner(c, d.res.w ? (d.side ? (d.side === d.res.w ? '승리!' : '패배') : 'K.O.') : '무승부', '', d.side && d.side !== d.res.w ? '#ff8a84' : '#ffc857');
  c.restore();
}

const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump', ArrowDown: 'guard', KeyZ: 'slash', KeyX: 'lunge', KeyC: 'guard', Space: 'slash' };
export function initDuelUi() {
  for (const b of el.duelPad.querySelectorAll('button[data-k]')) {
    const k = b.dataset.k;
    const up = () => { b.classList.remove('on'); press(k, false); };
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) {} b.classList.add('on'); press(k, true); });
    b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  const onKey = (down) => (e) => {
    const k = KEYS[e.code];
    if (!k || !S.duel || !S.duel.me) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) press(k, down);
  };
  window.addEventListener('keydown', onKey(true), true);
  window.addEventListener('keyup', onKey(false), true);
  el.duelClose.addEventListener('click', () => { if (S.duel) { closed = S.duel.id; syncDuel(); } });
}
ui.syncDuel = syncDuel;
