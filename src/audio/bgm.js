// 같이 테트리스 — 절차적 Web Audio BGM (경쾌한 테트리스풍 8마디 루프)
// · 첫 사용자 제스처 이후에만 AudioContext 가 만들어진다(src/audio/sfx.js 의 ensureAudio).
// · 설정의 'BGM' 토글(S.cfg.bgm)과 게임 진행 상태(play/practice/countdown)에 따라 시작/정지한다.
// · 외부 음원 파일 없이 오실레이터로 멜로디·베이스·퍼커션을 직접 합성한다.
import { S } from '../state.js';
import { getAC } from './sfx.js';

const BPM = 138;
const BEAT_S = 60 / BPM;
// [MIDI note, beats] — 0 = 쉼표. 8마디(32박) 루프
const MELODY = [
  [76, 1], [71, .5], [72, .5], [74, 1], [72, .5], [71, .5],
  [69, .5], [69, .5], [72, .5], [76, .5], [74, 1], [72, .5], [71, .5],
  [72, .5], [74, .5], [76, 1], [72, 1], [69, 1],
  [69, 1], [72, .5], [74, .5], [76, .5], [74, .5], [72, .5], [71, .5],
  [74, 1], [77, .5], [81, .5], [79, .5], [77, .5], [76, 1],
  [76, .5], [72, .5], [76, .5], [74, .5], [72, .5], [71, .5], [71, .5], [72, .5],
  [72, .5], [74, .5], [76, 1], [72, 1], [69, 1],
  [69, 1], [0, 1], [0, 2]
];
// 마디별 베이스 근음 (A2=45, D2=38, E2=40)
const BASS_ROOTS = [45, 45, 45, 45, 50, 45, 40, 45];
const freq = (n) => 440 * Math.pow(2, (n - 69) / 12);

const st = {
  playing: false, timer: 0, master: null, gain: null,
  beat: 0, eighth: 0, nextNoteT: 0, nextBassT: 0,
  lastVol: -1, loop: 0
};

function ensureMaster(ac) {
  if (!st.gain || !ac) {
    try {
      st.gain = ac.createGain();
      st.gain.gain.value = 0.0001;
      const comp = ac.createDynamicsCompressor ? ac.createDynamicsCompressor() : null;
      if (comp) { st.gain.connect(comp); comp.connect(ac.destination); }
      else st.gain.connect(ac.destination);
      st.master = st.gain;
      st.lastVol = -1;
    } catch (e) { st.gain = null; }
  }
  return st.gain;
}

function blip(ac, out, f, t, dur, type, vol, slideTo) {
  try {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(f, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.03);
  } catch (e) {}
}

function schedule(ac, out, horizon) {
  const tEnd = ac.currentTime + horizon;
  // 멜로디
  let guard = 0;
  while (st.nextNoteT < tEnd && guard++ < 64) {
    const ev = MELODY[st.loop];
    const beats = ev[1], note = ev[0];
    const t = st.nextNoteT, dur = beats * BEAT_S;
    if (note > 0) {
      blip(ac, out, freq(note), t, Math.min(dur * 0.86, 0.42), 'square', 0.055);
      // 살짝 밝은 옥타브 배음
      blip(ac, out, freq(note + 12), t, Math.min(dur * 0.5, 0.18), 'triangle', 0.022);
    }
    st.nextNoteT += dur;
    st.beat += beats;
    st.loop = (st.loop + 1) % MELODY.length;
  }
  // 베이스 + 퍼커션 (8분음표 단위)
  guard = 0;
  const eighth = BEAT_S / 2;
  while (st.nextBassT < tEnd && guard++ < 128) {
    const full = st.eighth % (BASS_ROOTS.length * 8); // 8마디 × 8(8분음표)
    const bar = Math.floor(full / 8);
    const pos = full % 8;
    const root = BASS_ROOTS[bar];
    const t = st.nextBassT;
    if (pos === 0 || pos === 3 || pos === 4 || pos === 6) {
      const n = (pos === 0 || pos === 4) ? root : root + 7;
      blip(ac, out, freq(n), t, eighth * 0.9, 'triangle', 0.10);
    }
    if (pos === 2 || pos === 6) blip(ac, out, 1500, t, 0.02, 'square', 0.012); // 가벼운 박자
    if (pos === 0) blip(ac, out, 110, t, 0.06, 'sine', 0.09, 60); // 킥
    st.nextBassT += eighth;
    st.eighth++;
  }
}

function start(ac) {
  const out = ensureMaster(ac);
  if (!out) return;
  st.playing = true;
  st.loop = 0; st.beat = 0; st.eighth = 0;
  st.nextNoteT = ac.currentTime + 0.08;
  st.nextBassT = ac.currentTime + 0.08;
  try { document.documentElement.dataset.bgm = '1'; } catch (e) {}
  schedule(ac, out, 0.3);
  clearInterval(st.timer);
  st.timer = setInterval(() => {
    const a = getAC();
    if (!a || !st.playing) return;
    const g = ensureMaster(a);
    if (g) {
      const v = Math.max(0.0001, Math.pow(S.cfg.vol / 100, 1.2) * 0.62);
      if (Math.abs(v - st.lastVol) > 0.005) {
        st.lastVol = v;
        try { g.gain.setTargetAtTime(v, a.currentTime, 0.05); } catch (e) {}
      }
    }
    schedule(a, g, 0.28);
  }, 100);
}

function stop(ac) {
  st.playing = false;
  clearInterval(st.timer); st.timer = 0;
  try { document.documentElement.dataset.bgm = '0'; } catch (e) {}
  if (ac && st.gain) { try { st.gain.gain.setTargetAtTime(0.0001, ac.currentTime, 0.04); } catch (e) {} }
}

export function bgmWanted() {
  if (!S.cfg.bgm || !S.cfg.snd) return false;
  if (S.paused) return false;
  return S.state === 'play' || S.state === 'practice' || S.state === 'countdown';
}

// 프레임 루프에서 매 프레임 호출: 상태/설정에 맞춰 BGM 시작·정지
export function bgmTick() {
  const ac = getAC();
  const want = bgmWanted();
  if (want) {
    if (!ac) return; // 첫 사용자 제스처 전에는 AudioContext 가 없다
    if (ac.state === 'suspended') { try { ac.resume(); } catch (e) {} }
    if (ac.state !== 'running') return;
    if (!st.playing) start(ac);
  } else if (st.playing) {
    stop(ac);
  } else {
    try { if (document.documentElement.dataset.bgm !== '0') document.documentElement.dataset.bgm = '0'; } catch (e) {}
  }
}
export function bgmIsPlaying() { return st.playing; }
export function bgmStop() { stop(getAC()); }
