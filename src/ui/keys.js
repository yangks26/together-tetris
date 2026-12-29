// 같이 테트리스 — 키 설정(바꾸기·저장·안내 문구)
import { lsGet, lsSet } from '../config.js';

const ACTIONS = [['left', '왼쪽'], ['right', '오른쪽'], ['down', '아래'], ['cw', '회전'], ['ccw', '반대 회전'], ['drop', '낙하'], ['hold', '보관'], ['fire', '한방']];
const DEFAULTS = { left: ['ArrowLeft'], right: ['ArrowRight'], down: ['ArrowDown'], cw: ['ArrowUp', 'KeyX'], ccw: ['KeyZ'], drop: ['Space'], hold: ['KeyC', 'ShiftLeft', 'ShiftRight'], fire: ['KeyF'] };
const RESERVED = /^(Escape|KeyP|Tab|Enter|Digit[1-5]|Meta|Control|Alt)/;   // 일시정지·아이템·브라우저 키

function load() {
  const map = {};
  let saved = {};
  try { saved = JSON.parse(lsGet('tt-keys') || '{}') || {}; } catch (e) {}
  for (const [a] of ACTIONS) map[a] = Array.isArray(saved[a]) && saved[a].length ? saved[a].map(String) : DEFAULTS[a].slice();
  return map;
}
let keys = load();

export function actionOf(code) {
  const i = /^Digit([1-5])$/.exec(code);
  if (i) return 'item' + (i[1] - 1);
  const hit = ACTIONS.find(([a]) => keys[a].includes(code));
  return hit ? hit[0] : null;
}
const NAMES = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: '오른쪽 Shift' };
const label = (code) => NAMES[code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, '숫자패드 ');

function renderHint() {
  const hint = document.getElementById('keyhint');
  if (!hint) return;
  const b = (a) => '<b>' + label(keys[a][0]).replace(/[<>&]/g, '') + '</b>';
  hint.innerHTML = b('left') + b('right') + ' 이동 · ' + b('cw') + ' 회전 · ' + b('down') + ' 아래 · ' + b('drop') + ' 낙하 · ' + b('hold') + ' 보관 · <b>1~5</b> 아이템 · ' + b('fire') + ' 한방 · <b>P</b> 일시정지';
}

function assign(action, code) {
  const old = keys[action][0];
  for (const [a] of ACTIONS) {
    if (a === action) continue;
    keys[a] = keys[a].filter((c) => c !== code);
    if (!keys[a].length) keys[a] = [old];   // 빼앗긴 동작에는 원래 키를 넘겨 빈칸이 없게 한다
  }
  keys[action] = [code];
}

export function initKeyConfig() {
  const box = document.getElementById('cfKeys');
  let waiting = null;
  const render = () => {
    box.replaceChildren(...ACTIONS.map(([a, name]) => {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.dataset.act = a;
      btn.textContent = name + ' : ' + (waiting === a ? '키를 누르세요' : keys[a].map(label).join(', '));
      if (waiting === a) btn.className = 'on';
      btn.addEventListener('click', () => { waiting = waiting === a ? null : a; render(); });
      return btn;
    }));
    renderHint();
  };
  window.addEventListener('keydown', (e) => {
    if (!waiting) return;
    if (!box.offsetParent) { waiting = null; render(); return; }   // 설정을 닫았으면 취소
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.code !== 'Escape') {
      if (RESERVED.test(e.code) || !e.code) return;
      assign(waiting, e.code); lsSet('tt-keys', JSON.stringify(keys));
    }
    waiting = null; render();
  }, true);
  document.getElementById('cfKeysReset').addEventListener('click', () => { lsSet('tt-keys', ''); keys = load(); waiting = null; render(); });
  render();
}
