// 같이 테트리스 — 기사 난투 화면: 무대 그리기, 조작 버튼, 구경 안내
import { COLORS } from '../config.js';
import { S, el, ui } from '../state.js';
import { AW, AH } from '../game/arena.js';
import { T_INTRO, T_FIGHT, press } from '../game/duel.js';
import { drawScene } from './knights.js';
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
  else if (d.me.gauge >= 100) sub = '필살기 준비 완료! 상대가 점프하면 빗나가요';
  else sub = TIPS[Math.floor((age - T_INTRO) / 4200) % TIPS.length];
  if (el.duelSub.textContent !== sub) el.duelSub.textContent = sub;
  const left = d.res ? 0 : Math.max(0, Math.min(1, 1 - (age - T_INTRO) / T_FIGHT));
  el.duelBar.style.width = (left * 100) + '%';
  if (d.me) {                                          // 필살기 버튼: 차오르는 게이지
    el.duelUlt.style.setProperty('--g', Math.round(d.me.gauge) + '%');
    el.duelUlt.classList.toggle('ready', d.me.gauge >= 100 && d.me.hp > 0);
  }

  const list = [], sum = [null, { hp: 0, max: 0 }, { hp: 0, max: 0 }];
  const add = (f, side, id, extra) => {
    sum[side].hp += f.hp; sum[side].max += f.max;
    list.push(Object.assign({}, f, { id, team: d.team ? side : 0, fall: f.diedAt ? (t - f.diedAt) / 750 : 1 }, extra));
  };
  for (const [id, v] of d.views) add(v, v.side, id, { name: nameOf(id) });
  if (d.me) add(d.me, d.side, S.myPeer, { me: true, full: d.me.gauge >= 100 });
  list.sort((a, b) => (a.hp > 0) - (b.hp > 0) || (a.me ? 1 : 0) - (b.me ? 1 : 0));
  const side = (n, ids) => ({ hp: sum[n].hp, max: sum[n].max || 1, name: ids.map(nameOf).join('·'), color: n === 1 ? '#4f8dff' : '#ff6b64' });
  let banner = null;
  if (age < T_INTRO) banner = { text: age < T_INTRO - 500 ? String(Math.ceil((T_INTRO - 500 - age) / 667)) : '싸워!', sub: d.me ? '▼ 표시가 내 기사예요' : '기사들의 승부가 시작돼요' };
  else if (d.res && t - d.showAt > (d.ko && t - d.ko.t < 1500 ? 900 : 0)) banner = { text: d.res.w ? (d.side ? (d.side === d.res.w ? '승리!' : '패배') : 'K.O.!') : '무승부', color: d.side && d.res.w && d.side !== d.res.w ? '#ff8a84' : '#ffc857' };
  drawScene(cv, {
    now: t, list, fx: d.fx, mem: d.mem, ko: d.ko, banner, paint: paintCell, colors: COLORS,
    sides: [side(1, d.A), side(2, d.B)],
    secs: d.res ? 0 : Math.max(0, Math.min(T_FIGHT / 1000, Math.ceil((T_INTRO + T_FIGHT - age) / 1000))),
    danger: !!d.me && !d.res && d.me.hp > 0 && d.me.hp <= d.me.max * 0.3
  });
}

const TIPS = [
  '상대가 휘두르거나 빈틈일 때 때리면 크리티컬!',
  '맞기 직전에 방패를 올리면 튕겨내요',
  '베기를 연타하면 3연속, 마지막이 제일 세요',
  '때리고 맞으면 필살기 게이지가 차요',
  '돌진은 방패를 깨고, 등 뒤 공격은 크리티컬!'
];
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'jump', ArrowDown: 'guard', KeyZ: 'slash', KeyX: 'lunge', KeyC: 'guard', Space: 'slash', KeyV: 'ult' };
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
