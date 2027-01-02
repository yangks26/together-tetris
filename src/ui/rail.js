// 같이 테트리스 — 상대 미니 보드 레일(친구 화면 · AI 봇 화면): 그리기 · 좌석 · 공격 피드
import { COLS, ROWS, COLORS, WELL, ITEMS, lsSet } from '../config.js';
import { S, el, ui } from '../state.js';
import { fit } from './canvas.js';
import { rivalTap } from '../game/items.js';
import { inTeams, isShare, teamOf, myTeam, isMate, captainOf, members } from '../game/team.js';

export const wideMQ = window.matchMedia ? window.matchMedia('(min-width: 900px) and (min-height: 560px)') : null;
export const isWide = () => !!(wideMQ && wideMQ.matches);
export const shortMQ = window.matchMedia ? window.matchMedia('(orientation: landscape) and (max-height: 520px)') : null;
export const isShort = () => !!(shortMQ && shortMQ.matches);
ui.isWide = isWide; ui.isShort = isShort; ui.wideMQ = wideMQ; ui.shortMQ = shortMQ;

const rivalEls = new Map();
const hueOf = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };

export function drawMini(canvas, m, b) {
  const cols = b ? b.length / ROWS : COLS;
  const c = fit(canvas, cols * m, ROWS * m);
  c.fillStyle = WELL; c.fillRect(0, 0, cols * m, ROWS * m);
  if (!b) return;
  for (let i = 0; i < b.length; i++) {
    const ch = b.charCodeAt(i), v = ch - 48;
    const px = (i % cols) * m, py = Math.floor(i / cols) * m;
    if (ch === 109) {              // 시한폭탄(13)이 심긴 칸 — 붉게 점멸
      const pul = 0.55 + 0.45 * Math.sin(performance.now() / 130 + i);
      c.fillStyle = 'rgba(255,59,48,' + (0.55 + 0.45 * pul).toFixed(3) + ')';
      c.fillRect(px, py, m - 0.5, m - 0.5);
      c.fillStyle = 'rgba(255,224,102,' + (0.3 + 0.7 * pul).toFixed(3) + ')';
      const d = Math.max(1, Math.round(m * 0.32));
      c.fillRect(px + (m - 0.5 - d) / 2, py + (m - 0.5 - d) / 2, d, d);
    }
    else if (ch >= 97 && ch <= 108) { c.fillStyle = ITEMS[ch - 96].color; c.fillRect(px - 0.5, py - 0.5, m + 0.5, m + 0.5); }
    else if (v > 0 && v < 9) {
      c.fillStyle = COLORS[v]; c.fillRect(px, py, m - 0.5, m - 0.5);
      // 휴대폰 미니보드(m>=6)는 칸이 작아 평면 색만으로는 묻히므로 위 밝은 띠·아래 어두운 띠로 입자를 살린다
      if (m >= 6) {
        const e = Math.max(1, Math.round(m * 0.16));
        c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(px, py, m - 0.5, e);
        c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(px, py + m - 0.5 - e, m - 0.5, e);
      }
    }
  }
}
// phone: small strip (or bigger when asked); wide screen: biggest cell that fits all friends as windows
export function railCell(n, wide) {
  if (wide) {
    const W = el.rail.clientWidth - 16, H = el.rail.clientHeight - 16;
    if (W < 120 || H < 120) return 8;
    for (let m = 22; m >= 4; m--) {
      const bw = COLS * m + 18, bh = ROWS * m + 58;
      const cols = Math.max(1, Math.floor((W + 16) / (bw + 16)));
      if (Math.ceil(n / cols) * (bh + 14) <= H + 14) return m;
    }
    return 4;
  }
  if (isShort()) return n <= 2 ? 4 : 3;
  if (S.railCompact) return n <= 2 ? 5 : n <= 4 ? 4 : 3;   // 세로가 아주 좁을 때 layout() 이 자동 축소
  if (S.railBig) return n <= 1 ? 9 : n <= 2 ? 8 : n <= 4 ? 6 : 5;
  // 휴대폰 기본: 상대가 1~2명이면 7px 칸(70×140) — 메인 보드 크기를 줄이지 않는 선(360×780에서 17px 유지)에서 가장 크게
  return n <= 2 ? 7 : n <= 4 ? 5 : 4;
}
// seat numbers: the host is 1, everyone else follows in a fixed order that all players compute the same way
export function seats() {
  const arr = S.others.map((o) => ({ peer: o.peer, hs: o.hs ? 1 : 0 }));
  arr.push({ peer: S.myPeer || '~me', hs: S.iAmHost ? 1 : 0 });
  arr.sort((a, b) => (b.hs - a.hs) || (a.peer < b.peer ? -1 : 1));
  const m = new Map(); arr.forEach((a, i) => m.set(a.peer, i + 1));
  return m;
}
export function flashCard(peer, text) {
  const it = rivalEls.get(peer);
  if (!it) return;
  it.fxo.textContent = text; it.fxo.className = 'fxo show';
  clearTimeout(it.fxT);
  it.fxT = setTimeout(() => { it.fxo.className = 'fxo'; }, 1300);
}
// attacks aimed at other players show up on their card for everyone watching
export function handleFeed() {
  if (S.state !== 'play' && S.state !== 'countdown') return;
  for (const o of S.others) {
    const g = o.g;
    if (g && g.r === S.round) {
      const i = g.i | 0;
      if (i > (S.feedG[o.peer] || 0)) { S.feedG[o.peer] = i; if (g.t && g.t !== S.myPeer && (g.n | 0) > 0) flashCard(g.t, '+' + (g.n | 0)); }
    }
    const it = o.it;
    if (it && it.r === S.round && Array.isArray(it.l)) {
      let top = S.feedI[o.peer] || 0;
      for (const e of it.l.slice(-8).filter((x) => x && typeof x === 'object' && (x.i | 0) > top).sort((p, q) => p.i - q.i)) {
        top = Math.max(top, e.i | 0);
        if (e.t && e.t !== S.myPeer && ITEMS[e.k | 0]) flashCard(e.t, ITEMS[e.k | 0].name + (e.x === 1 ? ' 콤보' : ''));
      }
      S.feedI[o.peer] = top;
    }
  }
}

// 합동보드는 판 하나에 카드 하나: 팀 대표만 보여 주고, 경기 중에는 우리 판(동료)은 뺀다
function railList() {
  if (!isShare() || S.state === 'room' || S.state === 'practice') return S.others;
  return S.others.filter((o) => captainOf(teamOf(o.peer)) === o.peer && !((S.state === 'play' || S.state === 'countdown') && teamOf(o.peer) === myTeam()));
}
const cardName = (o) => {
  if (!isShare() || !teamOf(o.peer)) return o.name;
  return members(teamOf(o.peer)).map((p) => (p === S.myPeer ? S.name : (S.others.find((x) => x.peer === p) || {}).name)).filter(Boolean).join('·');
};
export function renderRail() {
  const wide = isWide();
  const list = railList();
  const waitSeats = wide && S.state === 'practice' && !!S.nroom;   // PC practice: show every seat, empty ones too (the waiting room has its own seat cards now)
  const showRail = waitSeats || (list.length > 0 && S.state !== 'room' && S.state !== 'practice');
  el.rail.hidden = !showRail;
  el.rail.className = 'rail' + (list.length >= 5 && !wide ? ' dense' : '');
  el.rail.dataset.aim = S.armed >= 0 || S.armedAll ? '1' : '0';
  const app = document.getElementById('app');
  if (app) app.classList.toggle('rv', showRail);   // className 덮어쓰기는 layout() 이 붙인 tight 등을 지우므로 classList 로 토글
  el.rzoom.hidden = wide || isShort() || !showRail || !!S.railCompact;
  el.rzoom.textContent = S.railBig ? '작게' : '크게';
  const empties = waitSeats ? Math.max(0, S.roomMax - 1 - S.others.length) : 0;
  const m = railCell(list.length + empties, wide);
  const seatMap = seats();
  el.gchat.hidden = !(wide && showRail && !S.botOn);   // AI 봇 대전에는 채팅 상자가 필요 없다
  const keep = new Set();
  for (const o of list) {
    keep.add(o.peer);
    let it = rivalEls.get(o.peer);
    if (!it) {
      const box = document.createElement('div'); box.className = 'rival';
      const rh = document.createElement('div'); rh.className = 'rh';
      const sn = document.createElement('span'); sn.className = 'sn';
      const nm = document.createElement('span'); nm.className = 'nm';
      const sc = document.createElement('span'); sc.className = 'sc';
      rh.append(sn, nm, sc);
      const cvw = document.createElement('div'); cvw.className = 'cvw';
      const cvs = document.createElement('canvas');
      const fxo = document.createElement('div'); fxo.className = 'fxo';
      cvw.append(cvs, fxo);
      box.append(rh, cvw); el.rail.appendChild(box);
      const peerId = o.peer;
      box.addEventListener('click', () => { rivalTap(peerId); });
      it = { box, cvs, nm, sc, sn, fxo, fxT: 0 }; rivalEls.set(o.peer, it);
    }
    it.nm.textContent = cardName(o);
    it.box.dataset.team = inTeams() && S.state !== 'practice' ? String(teamOf(o.peer) || '') : '';
    it.box.dataset.mate = isMate(o.peer) && S.state !== 'practice' ? '1' : '0';
    it.sn.textContent = String(seatMap.get(o.peer) || '');
    it.nm.style.color = 'hsl(' + hueOf(o.peer) + ' 70% 75%)';
    it.sc.textContent = waitSeats ? (o.st === 'play' ? '경기 중' : (o.hs ? '방장' : (o.rd ? '준비' : '대기'))) + ui.recOf(o.peer, true) : (o.s.toLocaleString('ko-KR') + ui.recOf(o.peer, true));
    it.box.dataset.st = o.st;
    it.box.dataset.win = o.w ? '1' : '0';
    it.box.dataset.rd = waitSeats && o.rd && !o.hs ? '1' : '0';
    it.box.dataset.sel = S.targetSel === o.peer ? '1' : '0';
    drawMini(it.cvs, m, waitSeats ? null : o.b);
  }
  for (const [k, it] of rivalEls) if (!keep.has(k)) { it.box.remove(); rivalEls.delete(k); }
  while (S.emptyEls.length > empties) { const e = S.emptyEls.pop(); e.box.remove(); }
  while (S.emptyEls.length < empties) {
    const box = document.createElement('div'); box.className = 'rival empty';
    const rh = document.createElement('div'); rh.className = 'rh';
    const sn = document.createElement('span'); sn.className = 'sn';
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = '빈 자리';
    const sc = document.createElement('span'); sc.className = 'sc';
    rh.append(sn, nm, sc);
    const cvw = document.createElement('div'); cvw.className = 'cvw';
    const cvs = document.createElement('canvas'); cvw.append(cvs);
    box.append(rh, cvw);
    S.emptyEls.push({ box, cvs, sn });
  }
  S.emptyEls.forEach((e, i) => { e.sn.textContent = String(S.others.length + 2 + i); drawMini(e.cvs, m, null); });
  if (S.emptyEls.length) { for (const o of S.others) { const it = rivalEls.get(o.peer); if (it) el.rail.appendChild(it.box); } S.emptyEls.forEach((e) => el.rail.appendChild(e.box)); }
}

el.rzoom.addEventListener('click', () => { S.railBig = !S.railBig; lsSet('tt-zoom', S.railBig ? '1' : '0'); renderRail(); ui.layoutSoon(); });
ui.renderRail = renderRail;
ui.flashCard = flashCard;
ui.rivalEl = (peer) => { const it = rivalEls.get(peer); return it ? it.box : null; };
ui.seats = seats;
ui.handleFeed = handleFeed;
