// 같이 테트리스 — Web Audio 효과음 · 진동
import { S } from '../state.js';
import { duelSound } from './duelsfx.js';

let AC = null;

// 첫 사용자 제스처(포인터/키/터치) 뒤에만 AudioContext 를 만든다.
export function ensureAudio() {
  try {
    if (!AC) { const C = window.AudioContext || window.webkitAudioContext; if (C) AC = new C(); }
    if (AC && AC.state === 'suspended') AC.resume();
  } catch (e) { AC = null; }
  return AC;
}
export function getAC() { return AC; }
export function audio() {
  if (!S.cfg.snd && !S.cfg.bgm) return null;
  return ensureAudio();
}
export function ensureContext() { return ensureAudio(); }

export function tone(f, d, type, v, t0, f2) {
  if (!S.cfg.snd) return;
  const a = audio(); if (!a) return;
  try {
    const t = a.currentTime + (t0 || 0), o = a.createOscillator(), g = a.createGain();
    o.type = type || 'square'; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(20, f2), t + d);
    const vol = Math.max(0.0002, (v || 0.15) * S.cfg.vol / 100);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + d + 0.03);
  } catch (e) {}
}
// 필터 통과 노이즈(휘몰이·폭발·먹물·바람 소리) — 버퍼는 0.6초짜리 하나만 만들어 재사용한다
let NOISE = null;
function noiseBuf(a) {
  if (NOISE && NOISE.sampleRate === a.sampleRate) return NOISE;
  const len = Math.floor(a.sampleRate * 0.6);
  const b = a.createBuffer(1, len, a.sampleRate), ch = b.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
  NOISE = b; return b;
}
export function noise(d, v, t0, f0, f1, q) {
  if (!S.cfg.snd) return;
  const a = audio(); if (!a) return;
  try {
    const t = a.currentTime + (t0 || 0);
    const src = a.createBufferSource(); src.buffer = noiseBuf(a);
    src.playbackRate.value = 1;
    const flt = a.createBiquadFilter(); flt.type = 'bandpass'; flt.Q.value = q || 1.1;
    flt.frequency.setValueAtTime(Math.max(30, f0 || 800), t);
    if (f1) flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + d);
    const g = a.createGain(); const vol = Math.max(0.0002, (v || 0.1) * S.cfg.vol / 100);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    src.connect(flt); flt.connect(g); g.connect(a.destination);
    src.start(t, 0, Math.min(0.6, d + 0.05)); src.stop(t + d + 0.05);
  } catch (e) {}
}
export const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

// 최근 효과음 기록(테스트·디버그용) — 실제 소리 출력과 별개로 호출 사실을 남긴다.
export const sfxLog = [];
function logSfx(name) { sfxLog.push({ n: name, t: Math.round(performance.now()) }); if (sfxLog.length > 64) sfxLog.shift(); }

let lastSfx = {};
export function sfx(name, a) {
  if (!S.cfg.snd) return;
  const nowT = performance.now();
  if (name === 'move' && nowT - (lastSfx.move || 0) < 40) return;
  lastSfx[name] = nowT;
  logSfx(name);
  switch (name) {
    case 'move': tone(300, 0.03, 'square', 0.03); break;
    case 'rot': tone(520, 0.05, 'square', 0.07); break;
    case 'hold': tone(380, 0.05, 'triangle', 0.12); tone(560, 0.06, 'triangle', 0.12, 0.05); break;
    case 'drop': tone(170, 0.14, 'sine', 0.32, 0, 55); break;
    case 'lock': tone(210, 0.06, 'triangle', 0.14); break;
    case 'clear': {
      const n = a.n, sh = Math.min(12, a.combo | 0), base = 72 + sh;
      const seq = n >= 4 ? [0, 4, 7, 12, 16] : n === 3 ? [0, 4, 7, 12] : n === 2 ? [0, 7, 12] : [0, 7];
      seq.forEach((o, i) => tone(NOTE(base + o), 0.14, n >= 4 ? 'sawtooth' : 'square', n >= 4 ? 0.12 : 0.1, i * 0.055));
      if (a.tspin) { tone(NOTE(base + 19), 0.25, 'sawtooth', 0.1, seq.length * 0.055); }
      if (a.perfect) [0, 4, 7, 12, 16, 19, 24].forEach((o, i) => tone(NOTE(76 + o), 0.2, 'triangle', 0.14, 0.3 + i * 0.07));
      break;
    }
    case 'tspin': tone(NOTE(67), 0.1, 'sawtooth', 0.1); tone(NOTE(74), 0.18, 'sawtooth', 0.1, 0.07); break;
    case 'garb': tone(120, 0.28, 'sawtooth', 0.18, 0, 60); break;
    case 'rise': tone(90, 0.18, 'square', 0.14, 0, 50); break;
    case 'hit': tone(200, 0.2, 'sawtooth', 0.16, 0, 70); tone(150, 0.2, 'square', 0.1, 0.06, 60); noise(0.12, 0.1, 0, 900, 200, 0.9); break;
    case 'shield': {
      const on = a && a.on, blk = a && a.block;
      if (blk) { tone(520, 0.26, 'triangle', 0.13, 0, 1100); tone(NOTE(88), 0.2, 'sine', 0.11, 0.08); noise(0.2, 0.08, 0, 1400, 500, 1.4); break; }
      if (on) { tone(NOTE(76), 0.1, 'sine', 0.12); tone(NOTE(83), 0.12, 'sine', 0.12, 0.08); tone(NOTE(88), 0.18, 'sine', 0.12, 0.16); break; }
      tone(900, 0.12, 'triangle', 0.14); tone(1300, 0.16, 'triangle', 0.12, 0.08); break;
    }
    case 'item': tone(NOTE(84), 0.09, 'sine', 0.16); tone(NOTE(91), 0.14, 'sine', 0.16, 0.08); break;
    case 'use': tone(1100, 0.16, 'square', 0.1, 0, 300); break;
    case 'beam': tone(1400, 0.09, 'square', 0.08, 0, 480); tone(900, 0.07, 'triangle', 0.07, 0.02, 320); break;
    case 'sweep': noise(0.38, 0.14, 0, 2600, 320, 0.9); tone(1600, 0.3, 'sine', 0.07, 0, 420); tone(NOTE(84), 0.12, 'triangle', 0.09, 0.12); tone(NOTE(88), 0.16, 'triangle', 0.08, 0.2); break;
    case 'ink': noise(0.22, 0.13, 0, 380, 120, 0.8); tone(190, 0.2, 'sine', 0.14, 0, 55); break;
    case 'rev': tone(NOTE(72), 0.09, 'triangle', 0.12, 0, NOTE(60)); tone(NOTE(60), 0.12, 'triangle', 0.12, 0.09, NOTE(72)); break;
    case 'fast': [0, 4, 7, 12].forEach((o, i) => tone(NOTE(72 + o), 0.08, 'sawtooth', 0.08, i * 0.05)); break;
    case 'slow': [12, 7, 4, 0].forEach((o, i) => tone(NOTE(72 + o), 0.12, 'triangle', 0.1, i * 0.07)); break;
    case 'lockrot': tone(150, 0.07, 'square', 0.12); tone(110, 0.09, 'square', 0.12, 0.07); noise(0.06, 0.08, 0, 2600, 1400, 2); break;
    case 'bad': tone(NOTE(55), 0.16, 'sawtooth', 0.1); tone(NOTE(54), 0.16, 'sawtooth', 0.1, 0.09); break;
    case 'swirl': for (let i = 0; i < 6; i++) tone(620 - i * 70, 0.08, 'sine', 0.09, i * 0.045, 940 - i * 60); noise(0.35, 0.07, 0, 500, 1800, 2); break;
    case 'boom': noise(0.45, 0.22, 0, 700, 80, 0.7); tone(120, 0.4, 'sine', 0.26, 0, 38); tone(70, 0.3, 'square', 0.12, 0.02, 40); break;
    case 'rush': for (let i = 0; i < 5; i++) tone(NOTE(76 + i * 4), 0.09, 'square', 0.08, i * 0.04); tone(1320, 0.2, 'sine', 0.08, 0.16, 1980); break;
    case 'fuse': tone(880, 0.06, 'square', 0.08); tone(1180, 0.08, 'square', 0.08, 0.07); break;
    case 'tbplant': tone(NOTE(76), 0.07, 'square', 0.09); tone(NOTE(69), 0.09, 'square', 0.09, 0.08); noise(0.12, 0.07, 0.04, 1500, 480, 1.6); break;
    case 'tbdefuse': [76, 80, 84].forEach((n, i) => tone(NOTE(n), 0.1, 'triangle', 0.12, i * 0.055)); tone(1320, 0.16, 'sine', 0.08, 0.15, 1760); break;
    case 'tbbomb': noise(0.55, 0.24, 0, 620, 70, 0.6); tone(96, 0.5, 'sine', 0.28, 0, 34); tone(60, 0.36, 'square', 0.12, 0.02, 36); tone(1320, 0.07, 'square', 0.08); break;
    case 'count': tone(660, 0.12, 'square', 0.12); break;
    case 'go': tone(990, 0.28, 'square', 0.14); tone(1320, 0.3, 'square', 0.1, 0.05); break;
    case 'over': [67, 64, 60, 55].forEach((n, i) => tone(NOTE(n), 0.22, 'triangle', 0.18, i * 0.14)); break;
    case 'win': [72, 76, 79, 84, 79, 84, 88].forEach((n, i) => tone(NOTE(n), 0.2, 'square', 0.1, i * 0.1)); break;
    case 'join': tone(NOTE(76), 0.08, 'sine', 0.12); tone(NOTE(83), 0.12, 'sine', 0.12, 0.08); break;
    case 'pop': tone(700, 0.05, 'sine', 0.1); break;
  }
}

let lastVib = 0;
export function buzz(p) {
  if (!S.cfg.vib) return;
  try { if (navigator.vibrate) { const t = performance.now(); if (t - lastVib < 25) return; lastVib = t; navigator.vibrate(p); } } catch (e) {}
}

// 첫 사용자 제스처에서 AudioContext 를 깨운다
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => {
  try { window.addEventListener(ev, () => { ensureAudio(); }, { passive: true }); } catch (e) {}
});

// 기사 대결 효과음(설정의 효과음·음량을 따른다)
export function duelSfx(name) {
  if (!S.cfg.snd) return;
  logSfx('duel:' + name);
  duelSound(name, tone, noise);
}
