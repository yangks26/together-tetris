// 같이 테트리스 — 패널/메뉴/방/설정/게임오버 UI 와이어링 · 아이템 트레이 · PWA
import { BUILD, COLS, ITEMS, MODE_DESC, SHAPES, MAPS, cleanName, cleanTitle, cleanCode, lsGet, lsSet, rndCode, clampN, VARIANTS, REPS, fmtTime } from '../config.js';
import { initKeyConfig } from './keys.js';
import { S, el, $, ui, game, net, hooks, say, setErr, readName, applyMap } from '../state.js';
import { sfx, buzz } from '../audio/sfx.js';
import { iconEl } from './canvas.js';
import { startBotGame } from '../bot/bot.js';
import { useItem, fireAll, aliveRivals, rivalTap, cancelAim } from '../game/items.js';

// ---------- 친구에게 공유하기 (#btnShare) ----------
// 모바일 등 navigator.share 지원 환경 → 시스템 공유 시트 / 미지원(PC 등) → 링크 복사 + 안내 토스트
export const SHARE_URL = 'https://together-tetris.vercel.app';
const SHARE_TITLE = '같이 테트리스';
const SHARE_TEXT = '같이 테트리스 한 판 어때요? AI PRO 대전 · 실시간 멀티 대전!';
function legacyCopy(t) {
  try {
    const ta = document.createElement('textarea');
    ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0;';
    (document.body || document.documentElement).appendChild(ta);
    ta.focus(); ta.select();
    try { ta.setSelectionRange(0, t.length); } catch (e) {}
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    ta.remove();
    return !!ok;
  } catch (e) { return false; }
}
async function copyShareLink(t) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(t);
      return 'clipboard';
    }
  } catch (e) {}
  if (legacyCopy(t)) return 'execCommand';
  throw new Error('copy failed');
}
async function shareGame() {
  const nav = window.navigator || {};
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ title: SHARE_TITLE, text: SHARE_TEXT, url: SHARE_URL });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;   // 사용자가 공유 시트를 닫은 경우는 조용히 끝낸다
      // 공유 시트를 열지 못한 경우(권한·미지원 등)는 링크 복사로 대체
    }
  }
  try {
    await copyShareLink(SHARE_URL);
    say('링크를 복사했어요!', 2200);
    try { sfx('pop'); } catch (e) {}
  } catch (e) {
    say('링크를 복사하지 못했어요', 2200);
  }
}

// ---------- 새 버전 알림 ----------
function renderUpd() { el.updbar.hidden = !(S.updReady && !el.pMenu.hidden); }
async function checkUpdate() {
  try {
    if (typeof fetch !== 'function' || BUILD.indexOf('__') === 0) return;
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j && j.v && j.v !== BUILD) { S.updReady = true; renderUpd(); }
  } catch (e) {}
}
el.btnUpd.addEventListener('click', () => { try { location.reload(); } catch (e) {} });

// 판을 버리는 버튼은 두 번 눌러야 실행
let armedBtn = null, armedT = 0;
function disarm() {
  if (!armedBtn) return;
  clearTimeout(armedT); armedBtn.textContent = armedBtn.dataset.label; armedBtn = null;
}
function confirmTap(btn, run) {
  btn.dataset.label = btn.textContent;
  btn.addEventListener('click', () => {
    if (armedBtn === btn) { disarm(); run(); return; }
    disarm(); armedBtn = btn; btn.textContent = '한 번 더 누르면 ' + btn.dataset.label;
    armedT = setTimeout(disarm, 2500);
  });
}

export function showPanel(which) {
  // full-screen layers: lobby (menu + its dialogs) and waiting room (room + room settings). Others stay as centered modals.
  const back = S.cfgBack;
  const roomish = which === 'room' || which === 'set' || (which === 'cfg' && back === 'room');
  const menush = which === 'menu' || which === 'create' || which === 'pw' || which === 'bot' || which === 'modes' || which === 'rank' || which === 'info' || (which === 'cfg' && back === 'menu');
  const full = roomish || menush;
  el.ov.hidden = which === null;
  el.pMenu.hidden = which !== 'menu';
  renderUpd();
  el.pCreate.hidden = which !== 'create';
  el.pPw.hidden = which !== 'pw';
  el.pSet.hidden = which !== 'set';
  el.pCfg.hidden = which !== 'cfg';
  el.pBot.hidden = which !== 'bot';
  el.pModes.hidden = which !== 'modes';
  if (el.pInfo) el.pInfo.hidden = which !== 'info';
  disarm();
  el.pPause.hidden = which !== 'pause';
  el.pRank.hidden = which !== 'rank';
  el.btnCfg.hidden = !(S.state === 'menu' || S.state === 'room' || S.state === 'over');
  el.ov.classList.toggle('full', full);
  try {
    if (full) document.body.dataset.screen = roomish ? 'room' : 'menu';
    else delete document.body.dataset.screen;
  } catch (e) {}
  net.syncSocial();
  ui.renderRail();
  el.pRoom.hidden = which !== 'room';
  el.pCount.hidden = which !== 'count';
  el.pOver.hidden = which !== 'over';
  el.btnExit.hidden = S.state === 'menu';
  ui.renderPbar();
}

export function updateChip() {
  el.chip.hidden = !S.nroom;
  if (S.nroom) { el.chipText.textContent = (S.roomTitle || ('방 ' + S.roomCode)) + ' · ' + (S.others.length + 1) + '명' + (S.connected ? '' : ' · 연결 중…'); el.dot.className = 'dot' + (S.connected ? ' on' : ''); }
}
function liRow(nameText, scoreText, tagText, tagCls, rank) {
  const li = document.createElement('li');
  if (rank) { const rk = document.createElement('span'); rk.className = 'rk'; rk.textContent = rank; li.appendChild(rk); }
  const n = document.createElement('span'); n.className = 'nm'; n.textContent = nameText; li.appendChild(n);
  if (scoreText !== null) { const s = document.createElement('span'); s.className = 'sc'; s.textContent = scoreText; li.appendChild(s); }
  const t = document.createElement('span'); t.className = 'tag' + (tagCls ? ' ' + tagCls : ''); t.textContent = tagText; li.appendChild(t);
  return li;
}
const hueOf = (s) => { let h = 0; s = String(s || ''); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };
function seatCard(p) {
  const li = document.createElement('li');
  li.className = 'seat' + (p.me ? ' me' : '') + (p.host ? ' host' : '');
  const no = document.createElement('span'); no.className = 'seat-no'; no.textContent = String(p.seat); no.style.setProperty('--h', String(hueOf(p.key || p.name)));
  const mid = document.createElement('div'); mid.className = 'seat-mid';
  const nm = document.createElement('div'); nm.className = 'seat-nm';
  if (p.host) { const cr = document.createElement('span'); cr.className = 'crown'; cr.textContent = '♛'; cr.title = '방장'; nm.append(cr); }
  const nx = document.createElement('span'); nx.className = 'nmx'; nx.textContent = p.name; nm.append(nx);
  if (p.me) { const mb = document.createElement('span'); mb.className = 'meb'; mb.textContent = '나'; nm.append(mb); }
  const sub = document.createElement('div'); sub.className = 'seat-sub';
  sub.textContent = (p.playing ? '경기 중' : (p.host ? '방장' : (p.ready ? '준비 완료' : '대기 중'))) + (p.rec || '');
  mid.append(nm, sub);
  const tag = document.createElement('span');
  tag.className = 'tag' + (p.host ? ' host' : (p.playing ? ' play' : (!p.host && p.ready ? ' ready' : '')));
  tag.textContent = p.playing ? '경기 중' : (p.host ? '방장' : (p.ready ? '준비' : '대기'));
  li.append(no, mid, tag);
  return li;
}
function emptySeat(n) {
  const li = document.createElement('li'); li.className = 'seat empty';
  const no = document.createElement('span'); no.className = 'seat-no'; no.textContent = String(n);
  const mid = document.createElement('div'); mid.className = 'seat-mid';
  const nm = document.createElement('div'); nm.className = 'seat-nm'; nm.append(Object.assign(document.createElement('span'), { className: 'nmx', textContent: '빈 자리' }));
  const sub = document.createElement('div'); sub.className = 'seat-sub'; sub.textContent = '친구를 기다리는 중';
  mid.append(nm, sub); li.append(no, mid);
  return li;
}
export function refreshRoom() {
  if (S.state !== 'room' || !S.nroom) return;
  el.roomName.textContent = S.roomTitle || ('방 ' + S.roomCode);
  const myKey = S.myPeer || '~me';
  const seatMap = ui.seats();
  const mySeat = seatMap.get(myKey);
  const locked = S.iAmHost ? !!S.roomPw : S.roomLocked;
  el.roomSub.textContent = (S.others.length + 1) + '/' + S.roomMax + '명' + (locked ? ' · 비밀번호 방' : '') + (S.selMode === 'item' ? ' · 아이템전' : ' · 기본전') + (ui.isWide() && mySeat ? ' · 내 자리 ' + mySeat + '번' : '');
  // room info chips + seat cards (players first by seat, then empty seats up to the max)
  if (el.rMode) el.rMode.textContent = S.selMode === 'item' ? '아이템전' : '기본전';
  if (el.rMap) el.rMap.textContent = MAPS[S.roomMap] || MAPS[0];
  if (el.rMax) el.rMax.textContent = S.roomMax + '명';
  if (el.rLock) el.rLock.textContent = locked ? '비밀번호' : '누구나';
  if (el.rSeatsSub) el.rSeatsSub.textContent = (S.others.length + 1) + '/' + S.roomMax + '명';
  const players = [{ key: myKey, name: S.name, me: true, host: S.iAmHost, ready: S.myReady, playing: false, rec: game.recOf(S.myPeer), seat: seatMap.get(myKey) || 1 }];
  for (const o of S.others) players.push({ key: o.peer, name: o.name, me: false, host: o.hs, ready: !!o.rd, playing: o.st === 'play', rec: game.recOf(o.peer), seat: seatMap.get(o.peer) || (players.length + 1) });
  players.sort((a, b) => a.seat - b.seat);
  const cards = players.map(seatCard);
  for (let n = players.length + 1; n <= S.roomMax; n++) cards.push(emptySeat(n));
  el.plist.replaceChildren(...cards);
  const { guests, rdy, busy, allReady, total, done } = game.readyInfo();
  el.btnPractice.hidden = false;
  el.btnWatch.hidden = !busy;
  el.btnGear.hidden = !S.iAmHost;
  el.btnReady.hidden = S.iAmHost;
  el.btnReady.textContent = S.myReady ? '준비 취소' : '준비';
  el.btnReady.classList.toggle('on', S.myReady);
  el.btnReady.disabled = busy;
  el.btnStart.hidden = !(S.iAmHost && allReady);
  el.btnStart.textContent = guests.length ? '게임 시작' : '혼자 시작하기';
  el.readyStat.textContent = busy ? '진행 중인 경기가 끝나길 기다리는 중이에요'
    : S.iAmHost ? (guests.length ? (allReady ? '모두 준비했어요! 게임을 시작하세요' : '준비 ' + rdy + '/' + guests.length + ' · 모두 준비하면 시작 버튼이 나와요') : '친구를 기다리거나 혼자 시작할 수 있어요')
    : (S.myReady ? '준비 완료! 방장이 시작하길 기다려요' : '준비 버튼을 눌러 주세요 (' + done + '/' + total + ' 준비)');
}
export function renderOver() {
  if (S.state !== 'over' || !S.G) return;
  const G = S.G;
  const rs = S.others.filter((o) => o.r === S.round);
  const versus = S.maxP >= 2 || rs.length > 0;
  const list = [{ name: S.name + ' (나)', peer: S.myPeer, s: G.score, l: G.lines, st: 'over', w: G.win }, ...rs]
    .sort((a, b) => (Number(b.w) - Number(a.w)) || (Number(b.st === 'play') - Number(a.st === 'play')) || (b.s - a.s));
  el.overTitle.textContent = versus ? (G.win ? '우승!' : '탈락') : (G.done ? (G.variant === 'sprint' ? '40줄 완주!' : '시간 종료!') : '게임 오버');
  const best = Math.max(Number(lsGet('tt-best')) || 0, G.variant === 'classic' ? G.score : 0);
  el.overSub.textContent = '점수 ' + G.score.toLocaleString('ko-KR') + ' · ' + G.lines + '줄 · 최고 ' + best.toLocaleString('ko-KR') + (G.maxCombo ? ' · 최대 콤보 ' + G.maxCombo : '');
  if (G.variant !== 'classic') el.overSub.textContent = VARIANTS[G.variant] + ' · 점수 ' + G.score.toLocaleString('ko-KR') + ' · ' + G.lines + '줄' + (G.maxCombo ? ' · 최대 콤보 ' + G.maxCombo : '');
  el.overSub.textContent += ' · 플레이 ' + fmtTime(G.clock, G.variant === 'sprint') + ' · 테트리스 ' + G.tetrises + '번' + (G.tspins ? ' · T-스핀 ' + G.tspins + '번' : '');
  el.rank.hidden = !versus;
  if (versus) {
    el.rank.replaceChildren(...list.map((e, i) => liRow(e.name + game.recOf(e.peer), e.s.toLocaleString('ko-KR'), e.w ? '우승' : e.st === 'play' ? '경기 중' : '탈락', e.w ? 'win' : e.st === 'play' ? 'play' : '', String(i + 1))));
  }
  const canWatch = !!S.nroom && rs.some((o) => o.st === 'play');
  el.btnOverWatch.hidden = !canWatch;
  el.btnAgain.classList.toggle('primary', !canWatch);
  const toRoom = !!S.nroom && S.others.length > 0;
  const busy = S.nroom && !toRoom && rs.some((o) => o.st === 'play');
  el.mpOver.hidden = !!S.nroom;
  el.btnAgain.disabled = !!busy;
  el.btnAgain.textContent = toRoom ? '대기방으로' : (busy ? '경기가 끝나길 기다리는 중' : (S.botOn ? 'AI와 다시 대결' : '다시 시작'));
}
export function renderPbar() {
  if (!el.pbar) return;
  const watching = S.state === 'watch' && !!S.nroom;
  const on = (S.state === 'practice' || watching) && !!S.nroom;
  el.pbar.hidden = !on;
  if (!on) return;
  el.pbStop.textContent = watching ? (S.watchG ? '결과 보기' : '대기방으로') : '연습 끝';
  if (watching) {
    const w = game.watchTarget();
    el.pbReady.hidden = true; el.pbStart.hidden = true;
    el.pbText.textContent = '관전 중' + (w ? ' · ' + w.name + ' (친구 화면을 눌러 바꿔요)' : '');
    return;
  }
  const r = game.readyInfo();
  el.pbReady.hidden = S.iAmHost;
  el.pbReady.textContent = S.myReady ? '준비 취소' : '준비';
  el.pbReady.classList.toggle('on', S.myReady);
  el.pbReady.disabled = r.busy;
  el.pbStart.hidden = !(S.iAmHost && r.allReady);
  el.pbStart.textContent = r.guests.length ? '게임 시작' : '혼자 시작하기';
  el.pbText.textContent = '연습 중 · ' + (r.busy ? '진행 중인 경기가 끝나길 기다려요'
    : S.iAmHost ? (r.guests.length ? (r.allReady ? '모두 준비 완료!' : '준비 ' + r.rdy + '/' + r.guests.length) : '친구를 기다려요')
    : (S.myReady ? '준비 완료 · 방장이 시작하면 바로 넘어가요' : '준비하면 방장에게 알려요 (' + r.done + '/' + r.total + ')'));
}
export function openSettings() {
  if (!S.nroom || !S.iAmHost || S.state !== 'room') return;
  S.setV.mode = S.selMode; S.setV.map = S.roomMap; S.setV.max = S.roomMax;
  el.sTitle.value = S.roomTitle; syncSet(); showPanel('set');
}
function syncSet() {
  Array.from($('mpSetMode').children).forEach((b) => b.classList.toggle('on', b.dataset.mode === S.setV.mode));
  Array.from($('mpSetMap').children).forEach((b) => b.classList.toggle('on', Number(b.dataset.map) === S.setV.map));
  Array.from($('mpSetMax').children).forEach((b) => { const n = Number(b.dataset.n); b.classList.toggle('on', n === S.setV.max); b.disabled = n < S.others.length + 1; });
}
function applySettings() {
  if (!S.nroom || !S.iAmHost) return;
  const title = cleanTitle(el.sTitle.value) || S.roomTitle;
  const mx = Math.max(S.setV.max, S.others.length + 1, 2);
  S.selMode = S.setV.mode; lsSet('tt-mode', S.selMode); syncMode();
  S.roomTitle = title; ui.applyMap(S.setV.map); S.roomMax = mx;
  if (S.nroom.setMax) S.nroom.setMax(mx);
  S.nroom.presence({ md: S.selMode, rt: S.roomTitle, mx: S.roomMax, mp: S.roomMap }).catch(() => {});
  updateChip(); showPanel('room'); refreshRoom(); ui.renderRail(); net.publishLobby(true);
}

// ---------- item tray and effect bar ----------
const FX_LIST = [['fast', 2, false], ['rev', 3, false], ['fog', 4, false], ['slow', 8, true], ['lockRot', 10, false], ['swirl', 9, false]];
function renderTray() {
  const G = S.G;
  el.slots.forEach((b, i) => {
    const id = G && G.inv[i];
    b.className = 'slot' + (id ? ' full ' + (ITEMS[id].kind === 'atk' ? 'atk' : 'def') : '') + (i === S.armed ? ' armed' : '');
    if (id) { b.replaceChildren(iconEl(id, 38)); b.setAttribute('aria-label', ITEMS[id].name); b.title = ITEMS[id].name; }
    else { b.replaceChildren(); b.setAttribute('aria-label', '빈칸'); b.title = ''; }
  });
}
// ---------- 휴대폰: 아이템을 보낼 상대를 아이템 칸 자리에서 고르기 ----------
// 터치 화면(또는 좁은 화면)에서만 띄운다. PC 는 지금처럼 상대 화면을 눌러 조준.
function usePicker() {
  try { return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 900; } catch (e) { return false; }
}
let pickKey = '', pickAt = 0;
function pickButton(cls, run) {
  const b = document.createElement('button'); b.type = 'button'; b.className = cls;
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (performance.now() - pickAt < 200) return;      // 아이템 칸을 두 번 두드려 바로 발사되는 것 방지
    run(); syncItems();
  });
  return b;
}
function syncPicker(on) {
  if (!el.picker) return;
  const open = on && S.state === 'play' && (S.armed >= 0 || S.armedAll) && usePicker();
  if (!open) {
    if (pickKey) { pickKey = ''; el.picker.hidden = true; el.picker.replaceChildren(); }
    return;
  }
  const r = el.tray.getBoundingClientRect();
  const rivals = aliveRivals();      // 위쪽 상대 화면과 같은 순서
  const key = [S.armed, S.armedAll, S.targetSel, Math.round(r.left), Math.round(r.width), Math.round(r.bottom),
    ...rivals.map((o) => o.peer + ':' + o.name)].join('|');
  if (key === pickKey) return;
  if (!pickKey) pickAt = performance.now();
  pickKey = key;
  const btns = rivals.map((o) => {
    const b = pickButton('pk' + (S.targetSel === o.peer ? ' sel' : ''), () => rivalTap(o.peer));
    const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = o.name;
    nm.style.color = 'hsl(' + hueOf(o.peer) + ' 70% 78%)';
    b.setAttribute('aria-label', o.name + '에게 보내기');
    b.append(nm);
    return b;
  });
  const no = pickButton('pk no', cancelAim); no.textContent = '✕'; no.setAttribute('aria-label', '취소');
  btns.push(no);
  // 아이템 칸 자리 안에서만 바뀐다 — 게임판은 가리지 않는다
  const st = el.picker.style;
  const oneRow = getComputedStyle(el.tray).gridTemplateColumns.split(' ').length >= 5;
  if (oneRow) {                     // 세로 화면: 한 줄. 사람이 많으면 좌우 여백까지 써서 이름표를 넓힌다
    const side = rivals.length > 4 ? Math.max(0, Math.min(r.left - 4, window.innerWidth - r.right - 4)) : 0;
    st.gridTemplateColumns = 'repeat(' + rivals.length + ', minmax(0, 1fr)) ' + (rivals.length > 4 ? '26px' : '48px');
    st.left = (r.left - side) + 'px'; st.width = (r.width + side * 2) + 'px';
    st.height = r.height + 'px';
  } else {                          // 가로 화면: 아이템 칸이 옆에 네모로 있어 같은 모양(3칸씩)으로
    st.gridTemplateColumns = 'repeat(3, minmax(0, 1fr))';
    st.left = r.left + 'px'; st.width = r.width + 'px'; st.height = 'auto';
  }
  st.gridAutoRows = oneRow ? r.height + 'px' : 'minmax(' + Math.floor((r.height - 5) / 2) + 'px, auto)';
  st.top = r.top + 'px';
  el.picker.replaceChildren(...btns);
  el.picker.hidden = false;
}

export function syncItems() {
  const G = S.G;
  const on = !!G && G.mode === 'item';
  el.tray.hidden = !on;
  if (S.armed >= 0 && !(on && S.state === 'play' && G.inv[S.armed] && ITEMS[G.inv[S.armed]].kind === 'atk')) S.armed = -1;
  if (S.armedAll && !(on && S.state === 'play' && G.inv.some((id) => ITEMS[id].kind === 'atk'))) S.armedAll = false;
  el.rail.dataset.aim = S.armed >= 0 || S.armedAll ? '1' : '0';
  syncPicker(on);
  const key = on ? G.inv.join(',') + '|' + S.armed : '';
  if (key !== S.trayKey) {
    S.trayKey = key; renderTray();
    const n = on ? G.inv.filter((id) => ITEMS[id].kind === 'atk').length : 0;
    el.btnAll.textContent = n ? '한방 ×' + n : '한방';
    el.btnAll.disabled = !n;
  }
  const parts = [];
  if (on && S.state === 'play') {
    for (const [k, iid, good] of FX_LIST) if (G.fx[k] > G.clock) parts.push([Math.ceil((G.fx[k] - G.clock) / 1000), good, iid]);
    if (G.fx.shield) parts.push(['', true, 7]);
    if (G.cur && G.cur.bomb) parts.push(['', false, 12]);
    if (G.tbs) {                                   // 시한폭탄(13): 가장 급한 폭탄의 남은 초
      let min = 0;
      for (let y = 0; y < G.tbs.length; y++) for (let x = 0; x < G.tbs[y].length; x++) {
        const u = G.tbs[y][x]; if (!u) continue;
        const l = u - G.clock; if (l > 0 && (!min || l < min)) min = l;
      }
      if (min) parts.push([Math.max(1, Math.ceil(min / 1000)), false, 13]);
    }
  }
  const fk = parts.map((p) => p[2] + ':' + p[0]).join('|');
  if (fk !== S.fxKey) {
    S.fxKey = fk;
    el.fxbar.replaceChildren(...parts.map(([t, good, iid]) => { const s = document.createElement('span'); s.className = 'fx' + (good ? ' good' : ''); s.append(iconEl(iid, 18)); if (t !== '') s.append(String(t)); return s; }));
  }
}
export function syncMode() {
  ['mpCreate', 'mpOver'].forEach((id) => Array.from($(id).children).forEach((b) => b.classList.toggle('on', b.dataset.mode === S.selMode)));
  if (el.mSeg) Array.from(el.mSeg.children).forEach((b) => b.classList.toggle('on', b.dataset.mode === S.selMode));
  const dr = $('descRoom'), dd = $('descOver');
  if (dr) dr.textContent = MODE_DESC[S.selMode];
  if (el.descCreate) el.descCreate.textContent = MODE_DESC[S.selMode];
  if (dd) dd.textContent = MODE_DESC[S.selMode];
  if (ui.syncRankMode) ui.syncRankMode(S.selMode);
}
function setMode(mode) {
  S.selMode = mode === 'item' ? 'item' : 'classic';
  lsSet('tt-mode', S.selMode); syncMode();
  if (S.nroom && S.iAmHost) { S.nroom.presence({ md: S.selMode }).catch(() => {}); net.publishLobby(); refreshRoom(); }
}

// ---------- create-room code preview (방 만들기 안의 새 코드) ----------
function refreshCreateCode(newOne) {
  if (newOne || !S.createCode) S.createCode = rndCode(5);
  if (el.newCode) el.newCode.textContent = S.createCode;
}

// ---------- mobile 3-tab lobby shell: 데스크톱 대시보드 ↔ 모바일 3탭에 같은 요소를 옮겨 끼운다 ----------
let lobbyWide = null;
function layoutLobbyShell(force) {
  if (!el.pMenu) return;
  const wide = typeof force === 'boolean' ? force : !!(ui.isWide && ui.isWide());
  if (wide === lobbyWide) return;
  lobbyWide = wide;
  const q = (id) => document.getElementById(id);
  const lme = el.pMenu.querySelector('.lme');
  const ltabs = el.pMenu.querySelector('.ltabs');
  const lbody = el.pMenu.querySelector('.lbody');
  const lcode = el.pMenu.querySelector('.lcode');
  const lfoot = q('lfootBox');
  const rankCard = q('mrankIn');
  if (el.code) el.code.placeholder = wide ? '방 코드' : '방 코드 입력 (예: 4mwh)';
  if (wide) {
    if (q('lmeHost')) q('lmeHost').appendChild(lme);
    const acts = q('lactsBox');
    if (acts) [el.btnCreate, el.btnQuick, el.btnSolo, el.btnSoloItem, el.btnModes, el.btnBot, el.btnRank].forEach((b) => acts.appendChild(b));
    if (q('ltabsHost')) q('ltabsHost').appendChild(ltabs);
    const side = q('lsideRest');
    if (side) {
      side.appendChild(lcode);
      lfoot.className = 'lfoot'; side.appendChild(lfoot);
      side.appendChild(el.btnInfo); side.appendChild(el.err);
    }
    if (!el.pRank.hidden) { const host = q('rkHost'); if (host && rankCard && rankCard.parentNode !== host) host.appendChild(rankCard); }
  } else {
    if (!el.pRank.hidden) showPanel('menu');
    if (q('mHomeTop')) q('mHomeTop').appendChild(lme);
    const hm = q('mHomeMain');
    if (hm) [el.btnSolo, el.btnBot, el.btnModes].forEach((b) => hm.appendChild(b));
    const mt = q('mMultiTop');
    if (mt) mt.append(el.btnCreate, el.btnQuick);
    const park = q('mPark');
    if (park) park.append(el.btnSoloItem, el.btnRank, el.btnInfo);
    if (q('mMultiTabs')) q('mMultiTabs').appendChild(ltabs);
    if (q('mMultiCode')) q('mMultiCode').appendChild(lcode);
    if (q('mMultiErr')) q('mMultiErr').appendChild(el.err);
    if (q('mMultiBody')) q('mMultiBody').appendChild(lbody);
    lfoot.className = 'mutil';
    if (q('mHomeUtil')) q('mHomeUtil').appendChild(lfoot);
    const rp = q('mRankPane') || el.pMenu.querySelector('.mrank');
    if (rp && rankCard && rankCard.parentNode !== rp) rp.insertBefore(rankCard, rp.firstChild);
  }
}
function setMtab(tab) {
  tab = tab === 'multi' || tab === 'rank' ? tab : 'home';
  S.mtab = tab;
  if (el.pMenu) el.pMenu.dataset.mtab = tab;
  for (const b of (el.mTabs || [])) { const on = b.dataset.mtab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }
  if (tab === 'rank') { if (ui.showRank) ui.showRank(true); }
  else if (tab === 'multi') { try { net.setLobbyTab(S.lobbyTab); } catch (e) {} }
}
function fillGuide(ul) {
  for (let i = 1; i < ITEMS.length; i++) {
    const li = document.createElement('li');
    const tx = document.createElement('span'); tx.textContent = ITEMS[i].name + ' · ' + ITEMS[i].desc;
    li.append(iconEl(i, 28), tx); ul.appendChild(li);
  }
}
function syncBotPanel() {
  Array.from(el.mpBotMode.children).forEach((b) => b.classList.toggle('on', b.dataset.mode === S.botMode));
  Array.from(el.mpBotDiff.children).forEach((b) => b.classList.toggle('on', b.dataset.v === S.botDiff));
  const dd = { normal: '보통 — 봇이 가끔 실수하고 느긋하게 쌓아요.', hard: '어려움 — 봇이 거의 실수하지 않고 빠르게 쌓아요.', pro: 'PRO — 홀드와 2수 앞 탐색으로 4줄 테트리스·콤보·시한폭탄 해체까지 노리는 프로게이머급 AI예요.' };
  el.descBot.textContent = MODE_DESC[S.botMode] + ' 난이도: ' + (dd[S.botDiff] || dd.normal);
}
function applyCfg() {
  try {
    document.body.dataset.flip = S.cfg.flip ? '1' : '0';
    document.body.dataset.padhold = S.cfg.padHold ? '1' : '0';
  } catch (e) {}
  ui.layoutSoon();   // --ps(패드 크기)·간격은 layout()이 화면 높이에 맞춰 자동 보정해 적용한다
}

// ---------- settings panel ----------
function syncCfg() {
  const mark = (id, v) => Array.from($(id).children).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === v));
  mark('cfSnd', S.cfg.snd ? 1 : 0); mark('cfVib', S.cfg.vib ? 1 : 0);
  mark('cfSize', S.cfg.size); mark('cfSpeed', S.cfg.speed); mark('cfSwipe', S.cfg.swipe); mark('cfFlip', S.cfg.flip ? 1 : 0);
  mark('cfBgm', S.cfg.bgm ? 1 : 0);
  if (el.cfPadHold) mark('cfPadHold', S.cfg.padHold ? 1 : 0);
  if (el.cfMap) Array.from(el.cfMap.children).forEach((b) => b.classList.toggle('on', Number(b.dataset.map) === S.cfg.map));
  const rep = REPS[S.cfg.speed].mv;
  $('cfDas').value = String(S.cfg.das || rep.delay); $('cfArr').value = String(S.cfg.arr || rep.rate);
  $('cfDasVal').textContent = $('cfDas').value + 'ms'; $('cfArrVal').textContent = $('cfArr').value + 'ms';
  $('cfVol').value = String(S.cfg.vol); $('cfVol').disabled = !S.cfg.snd;
  let canVib = false; try { canVib = !!navigator.vibrate; } catch (e) {}
  $('cfVibNote').textContent = canVib ? '' : '이 기기(아이폰 등)는 진동을 지원하지 않아요.';
}
function pick(id, fn) { Array.from($(id).children).forEach((b) => b.addEventListener('click', () => { fn(Number(b.dataset.v)); syncCfg(); })); }

function setupPwa() {
  const nav = (typeof navigator !== 'undefined' && navigator) || {};
  const ua = nav.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  const inApp = /KAKAOTALK|NAVER\(inapp|FBAN|FBAV|Instagram|Line\/|DaumApps/i.test(ua);
  // 삼성 인터넷은 메뉴 위치(≡)와 이름(현재 페이지 추가)이 크롬과 달라서 따로 안내한다
  const isSamsung = isAndroid && !inApp && /SamsungBrowser/i.test(ua);
  const mm = (q) => { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } };
  const standalone = () => !!nav.standalone || mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || mm('(display-mode: minimal-ui)');
  const root = document.documentElement || {};
  const reqFs = root.requestFullscreen || root.webkitRequestFullscreen;
  const fsOn = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  let deferred = null;
  const isMobile = isIOS || isAndroid;
  // 카카오톡 안에서는 설치가 안 되므로, 버튼 한 번으로 Chrome/Safari 에서 다시 연다(방 코드 등 주소는 그대로)
  const isKakao = isMobile && /KAKAOTALK/i.test(ua);
  // 인앱 브라우저(카톡·네이버·인스타 등)에서는 브라우저 밖으로 먼저 나가야 설치할 수 있어서 그 안내를 맨 앞에 둔다
  const inAppFirst = isIOS
    ? '오른쪽 아래(또는 위) ⋮ 메뉴 → “다른 브라우저로 열기”(Safari) → Safari의 공유 버튼에서 “홈 화면에 추가”(앱으로 설치)를 눌러요.'
    : '오른쪽 아래(또는 위) ⋮ 메뉴 → “다른 브라우저로 열기”를 눌러요.';
  const steps = isIOS
    ? ['화면 아래(또는 위)에 있는 공유 버튼(네모에서 화살표가 나온 모양)을 눌러요.', '메뉴를 위로 밀어서 “홈 화면에 추가”를 눌러요.', '오른쪽 위 “추가”를 누르면 끝! 이제 홈 화면의 아이콘으로 열면 주소창 없이 꽉 찬 화면이에요.']
    : isSamsung
      ? ['화면 아래(또는 위)의 ≡ 메뉴를 눌러요.', '“현재 페이지 추가” → “홈 화면”을 눌러요.', '“추가”를 누르면 끝! 이제 홈 화면의 아이콘으로 열 수 있어요.']
      : [inApp ? '열린 브라우저의 메뉴를 눌러요. (크롬은 오른쪽 위 ⋮, 삼성 인터넷은 아래 ≡)' : '브라우저 오른쪽 위의 ⋮ 메뉴를 눌러요.', inApp ? '“홈 화면에 추가” 또는 “앱 설치”를 눌러요. (삼성 인터넷은 “현재 페이지 추가” → “홈 화면”)' : '“홈 화면에 추가” 또는 “앱 설치”를 눌러요.', '“추가”(또는 “설치”)를 누르면 끝! 홈 화면의 아이콘으로 열면 주소창이 없어요.'];
  if (inApp) steps.unshift(inAppFirst);
  const note = isIOS
    ? (inApp ? '지금은 카카오톡 같은 앱 안에서 열린 것 같아요. 오른쪽 아래(또는 위) 메뉴에서 “Safari로 열기”를 먼저 누른 뒤 위 순서대로 해 주세요.' : '아이폰은 사파리(Safari)에서만 추가할 수 있어요. 애플 정책상 버튼 한 번으로 자동 추가는 안 돼요.')
    : (inApp ? '지금은 카카오톡 같은 앱 안에서 열린 것 같아요. 크롬으로 넘어가지 않으면 크롬 앱을 직접 열고 together-tetris.vercel.app 을 입력해 주세요.'
      : (isSamsung ? '비밀 모드에서는 설치가 안 될 수 있어요. 일반 탭에서 열어 주세요.' : ''));
  function ensureSteps() {
    if (el.a2hsSteps.children.length) return;
    steps.forEach((t) => { const li = document.createElement('li'); li.textContent = t; el.a2hsSteps.appendChild(li); });
    el.a2hsNote.textContent = note;
    el.a2hsNote.hidden = !note;
  }
  function refresh() {
    const inStandalone = standalone();
    el.btnFs.hidden = !reqFs || (inStandalone && !fsOn());
    const fs = fsOn();
    el.btnFs.textContent = fs ? '⤡' : '⛶';
    el.btnFs.setAttribute('aria-label', fs ? '전체 화면 끄기' : '전체 화면');
    // beforeinstallprompt 가 없어도(카톡 인앱·iOS 등) 모바일에서는 '앱으로 설치' 버튼을 항상 보여 주고, 누르면 홈 화면 추가 방법을 연다
    el.btnInstall.hidden = inStandalone || !(deferred || isMobile);
    el.btnInstall.textContent = isKakao ? '📲 ' + (isIOS ? 'Safari' : 'Chrome') + '에서 열기' : '📲 앱으로 설치';
    el.a2hs.hidden = inStandalone || !(isIOS || inApp || (isAndroid && !deferred));
    if (!el.a2hs.hidden) ensureSteps();
  }
  el.btnFs.addEventListener('click', () => {
    try {
      if (fsOn()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { const r = reqFs.call(root); if (r && r.catch) r.catch(() => {}); }
    } catch (e) {}
  });
  const openByKakao = () => { try { window.location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(window.location.href); } catch (e) {} };
  // openExternal 은 '기본 브라우저'(갤럭시는 대개 삼성 인터넷)로 열린다. 안드로이드에서는 intent 로 크롬을 지정해서 연다.
  function openOutside() {
    if (!isAndroid) { openByKakao(); return; }
    // 크롬이 안 열리면(화면이 그대로면) 기본 브라우저로라도 연다
    const timer = setTimeout(() => { cancel(); if (document.visibilityState !== 'hidden') openByKakao(); }, 2000);
    function cancel() {
      clearTimeout(timer);
      window.removeEventListener('pagehide', cancel);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    }
    window.addEventListener('pagehide', cancel);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    try {
      const l = window.location;
      l.href = 'intent://' + l.host + l.pathname + l.search + '#Intent;scheme=' + l.protocol.replace(':', '') + ';package=com.android.chrome;end';
    } catch (e) {}
  }
  el.btnInstall.addEventListener('click', () => {
    if (deferred) {
      const d = deferred; deferred = null; refresh();
      try { d.prompt(); } catch (e) {}
      return;
    }
    if (isKakao) openOutside();
    // 자동 설치 프롬프트가 없는 환경(카톡에서 바깥 브라우저가 안 열린 경우 포함): 홈 화면에 추가 안내(#a2hs)를 펼쳐 바로 보여 준다
    try {
      el.a2hs.hidden = false;
      ensureSteps();
      el.a2hs.open = true;
      el.a2hs.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    } catch (e) {}
  });
  try {
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; refresh(); });
    window.addEventListener('appinstalled', () => { deferred = null; refresh(); });
    document.addEventListener('fullscreenchange', refresh);
    document.addEventListener('webkitfullscreenchange', refresh);
  } catch (e) {}
  try { if (nav.serviceWorker && typeof location !== 'undefined' && location.protocol === 'https:') nav.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}
  refresh();
}

// ---------- wiring ----------
export function initPanels() {
  el.nick.value = S.name;
  el.code.value = cleanCode(lsGet('tt-code')) || '';
  refreshCreateCode(true);
  if (ui.updateBest) ui.updateBest();
  fillGuide($('guideRoom'));
  try {
    document.addEventListener('visibilitychange', () => { if (!document.hidden) checkUpdate(); });
    setTimeout(checkUpdate, 1500);
    setInterval(checkUpdate, 5 * 60 * 1000);
  } catch (e) {}

  ['mpCreate', 'mpOver'].forEach((id) => Array.from($(id).children).forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode))));
  if (el.mSeg) Array.from(el.mSeg.children).forEach((b) => b.addEventListener('click', () => { setMode(b.dataset.mode); try { sfx('pop'); } catch (e) {} }));
  for (const b of (el.mTabs || [])) b.addEventListener('click', () => setMtab(b.dataset.mtab));
  if (el.connLine) el.connLine.addEventListener('click', () => showPanel('info'));
  if (el.btnInfo) el.btnInfo.addEventListener('click', () => showPanel('info'));
  if (el.btnInfoClose) el.btnInfoClose.addEventListener('click', () => showPanel('menu'));
  Array.from($('mpMap').children).forEach((b) => b.addEventListener('click', () => { S.createMap = Number(b.dataset.map); lsSet('tt-map', String(S.createMap)); syncMap(); }));
  function syncMap() { Array.from($('mpMap').children).forEach((b) => b.classList.toggle('on', Number(b.dataset.map) === S.createMap)); }
  syncMap();
  function wireChat(kind, input, btn) {
    const go = () => { if (net.sendChat(kind, input.value)) { input.value = ''; if (kind === 'room') input.blur(); } };
    btn.addEventListener('click', go);
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); go(); } });
  }
  el.nick.addEventListener('change', () => { if (S.state === 'menu') readName(); });
  for (const b of (el.ltabs || [])) b.addEventListener('click', () => { net.setLobbyTab(b.dataset.ltab); if (b.dataset.ltab === 'chat') { try { el.lchatIn.scrollIntoView({ block: 'nearest' }); } catch (e) {} } });
  if (el.btnQuick) el.btnQuick.addEventListener('click', () => { net.quickJoin(); });
  if (el.btnEmptyCreate) el.btnEmptyCreate.addEventListener('click', () => el.btnCreate.click());
  wireChat('lobby', el.lchatIn, el.btnLchat);
  wireChat('room', el.rchatIn, el.btnRchat);
  wireChat('room', el.gchatIn, el.btnGchat);
  if (ui.wideMQ && ui.wideMQ.addEventListener) ui.wideMQ.addEventListener('change', net.syncSocial);
  function syncMax() { Array.from($('mpMax').children).forEach((b) => b.classList.toggle('on', Number(b.dataset.n) === S.createMax)); }
  Array.from($('mpMax').children).forEach((b) => b.addEventListener('click', () => { S.createMax = Number(b.dataset.n); lsSet('tt-max', String(S.createMax)); syncMax(); }));
  syncMax();
  el.btnCreate.addEventListener('click', () => {
    readName(); setErr('');
    el.rTitle.value = S.name + '의 방'; el.rPw.value = ''; el.errCreate.textContent = '';
    refreshCreateCode(true); syncMode(); showPanel('create');
  });
  el.btnMake.addEventListener('click', () => { if (!S.joining) net.createRoom(); });
  el.btnMakeCancel.addEventListener('click', () => { showPanel('menu'); });
  el.btnPwGo.addEventListener('click', async () => {
    if (!S.pendingRoom || S.joining) return;
    el.errPw.textContent = '';
    const rm = S.pendingRoom;
    const err = await net.enterRoom(rm.c, { mode: 'join', title: rm.t, max: rm.mx, map: rm.p, k: rm.k, pw: el.pwIn.value.trim() });
    if (err === 'pw') el.errPw.textContent = game.ENTER_MSG.pw;
    else if (err) { showPanel('menu'); setErr(game.ENTER_MSG[err]); }
  });
  el.btnPwCancel.addEventListener('click', () => { S.pendingRoom = null; showPanel('menu'); });
  el.slots.forEach((b, i) => b.addEventListener('pointerdown', (e) => { e.preventDefault(); useItem(i); }));
  el.btnAll.addEventListener('pointerdown', (e) => { e.preventDefault(); fireAll(); });
  syncMode();
  el.code.addEventListener('input', () => { el.code.value = cleanCode(el.code.value); });
  el.btnNewCode.addEventListener('click', () => { refreshCreateCode(true); });
  el.btnJoin.addEventListener('click', () => {
    readName();
    const code = cleanCode(el.code.value);
    if (code.length < 2) { setErr('방 코드는 2글자 이상 입력해 주세요.'); return; }
    lsSet('tt-code', code);
    net.enterRoom(code, { mode: 'auto', title: S.name + '의 방' }).then((err) => {
      if (err) setErr(err === 'pw' ? '비밀번호가 필요한 방이에요. 대기실 목록에서 들어와 주세요.' : game.ENTER_MSG[err]);
    });
  });
  el.btnSolo.addEventListener('click', () => { readName(); setErr(''); game.startSolo((ui.isWide && ui.isWide()) ? 'classic' : S.selMode); });
  el.btnSoloItem.addEventListener('click', () => { readName(); setErr(''); game.startSolo('item'); });
  // ---- AI 봇 대전 ----
  el.btnBot.addEventListener('click', () => { readName(); setErr(''); syncBotPanel(); showPanel('bot'); });
  Array.from(el.mpBotMode.children).forEach((b) => b.addEventListener('click', () => { S.botMode = b.dataset.mode === 'item' ? 'item' : 'classic'; syncBotPanel(); }));
  Array.from(el.mpBotDiff.children).forEach((b) => b.addEventListener('click', () => { S.botDiff = b.dataset.v === 'pro' ? 'pro' : b.dataset.v === 'hard' ? 'hard' : 'normal'; syncBotPanel(); }));
  el.btnBotStart.addEventListener('click', () => { readName(); setErr(''); startBotGame(S.botMode, S.botDiff); });
  el.btnBotCancel.addEventListener('click', () => { showPanel('menu'); });
  el.btnStart.addEventListener('click', () => { if (S.nroom && S.iAmHost && !el.btnStart.hidden && !el.btnStart.disabled) game.newRoundFromMe(); });
  el.btnReady.addEventListener('click', () => { game.setReady(!S.myReady); });
  el.pbReady.addEventListener('click', () => { game.setReady(!S.myReady); });
  el.btnPractice.addEventListener('click', game.startPractice);
  el.pbStop.addEventListener('click', () => { if (S.state === 'watch') game.endWatch(); else game.endPractice(); });
  el.btnWatch.addEventListener('click', game.startWatch);
  el.btnOverWatch.addEventListener('click', () => { game.startWatch(); ui.renderPbar(); });

  // ---- settings panel ----
  pick('cfSnd', (v) => { S.cfg.snd = v === 1; lsSet('tt-snd', v ? '1' : '0'); if (S.cfg.snd) { sfx('pop'); } });
  pick('cfBgm', (v) => { S.cfg.bgm = v === 1; lsSet('tt-bgm', v ? '1' : '0'); if (S.cfg.bgm) sfx('pop'); });
  pick('cfVib', (v) => { S.cfg.vib = v === 1; lsSet('tt-vib', v ? '1' : '0'); if (S.cfg.vib) buzz(40); });
  pick('cfSize', (v) => { S.cfg.size = v; lsSet('tt-size', String(v)); applyCfg(); });
  pick('cfSpeed', (v) => { S.cfg.speed = v; lsSet('tt-speed', String(v)); S.cfg.das = S.cfg.arr = 0; lsSet('tt-das', ''); lsSet('tt-arr', ''); });
  [['cfDas', 'das', 50, 300], ['cfArr', 'arr', 10, 150]].forEach(([id, k, lo, hi]) => $(id).addEventListener('input', () => {
    S.cfg[k] = clampN($(id).value, lo, hi, 0); lsSet('tt-' + k, String(S.cfg[k])); syncCfg();
  }));
  initKeyConfig();
  pick('cfSwipe', (v) => { S.cfg.swipe = v; lsSet('tt-swipe', String(v)); });
  pick('cfFlip', (v) => { S.cfg.flip = v === 1; lsSet('tt-flip', v ? '1' : '0'); applyCfg(); });
  if (el.cfMap) Array.from(el.cfMap.children).forEach((b) => b.addEventListener('click', () => {
    S.cfg.map = Math.max(0, Math.min(4, Number(b.dataset.map) | 0));
    lsSet('tt-cfgmap', String(S.cfg.map));
    if (!S.nroom) applyMap(S.cfg.map);   // 방에서는 방장이 고른 맵이 우선 — 선택은 저장해 두고 혼자할 때 적용
    syncCfg();
  }));
  if (el.cfPadHold) pick('cfPadHold', (v) => { S.cfg.padHold = v === 1; lsSet('tt-padhold', v ? '1' : '0'); applyCfg(); });
  $('cfVol').addEventListener('input', () => { S.cfg.vol = clampN($('cfVol').value, 10, 100, 70); lsSet('tt-vol', String(S.cfg.vol)); });
  $('cfVol').addEventListener('change', () => { sfx('pop'); });
  el.btnCfg.addEventListener('click', () => {
    if (S.state !== 'menu' && S.state !== 'room' && S.state !== 'over') return;
    S.cfgBack = S.state === 'menu' ? 'menu' : S.state === 'room' ? 'room' : 'over';
    syncCfg(); showPanel('cfg');
  });
  el.btnPauseCfg.addEventListener('click', () => { S.cfgBack = 'pause'; syncCfg(); showPanel('cfg'); });
  $('btnCfgDone').addEventListener('click', () => { showPanel(S.cfgBack); if (S.cfgBack === 'room') refreshRoom(); if (S.cfgBack === 'over') renderOver(); });
  applyCfg();
  if (!S.nroom) applyMap(S.cfg.map);   // 내가 고른 맵 테마로 시작
  el.pbStart.addEventListener('click', () => { if (S.nroom && S.iAmHost && !el.pbStart.hidden) game.newRoundFromMe(); });
  el.btnGear.addEventListener('click', openSettings);
  el.btnSetCancel.addEventListener('click', () => { showPanel('room'); refreshRoom(); });
  el.btnSetSave.addEventListener('click', applySettings);
  Array.from($('mpSetMode').children).forEach((b) => b.addEventListener('click', () => { S.setV.mode = b.dataset.mode === 'item' ? 'item' : 'classic'; syncSet(); }));
  Array.from($('mpSetMap').children).forEach((b) => b.addEventListener('click', () => { S.setV.map = Number(b.dataset.map) | 0; syncSet(); }));
  Array.from($('mpSetMax').children).forEach((b) => b.addEventListener('click', () => { if (!b.disabled) { S.setV.max = Number(b.dataset.n); syncSet(); } }));
  el.btnAgain.addEventListener('click', () => {
    if (el.btnAgain.disabled) return;
    if (S.botOn) startBotGame(S.botMode, S.botDiff);
    else if (S.nroom && S.others.length > 0) game.goRoom();
    else game.startSolo(S.G ? S.G.mode : S.selMode, S.variant);
  });
  el.btnMenu.addEventListener('click', () => { game.leaveToMenu(); });
  el.btnCopy.addEventListener('click', () => {
    const done = () => { el.btnCopy.textContent = '복사했어요'; setTimeout(() => { el.btnCopy.textContent = '코드 복사'; }, 1400); };
    try { navigator.clipboard.writeText(S.roomCode).then(done, () => { el.btnCopy.textContent = '코드를 직접 알려 주세요'; }); }
    catch (e) { el.btnCopy.textContent = '코드를 직접 알려 주세요'; }
  });
  // ---- 친구에게 공유하기 (로비) ----
  if (el.btnShare) el.btnShare.addEventListener('click', shareGame);
  // ---- 일시정지 ----
  el.btnPause.addEventListener('click', () => game.togglePause());
  el.btnResume.addEventListener('click', () => game.setPaused(false));
  confirmTap(el.btnPauseQuit, () => game.pauseQuit());
  confirmTap(el.btnRestart, () => game.restartRun());
  // ---- 혼자 모드 선택 ----
  el.btnModes.addEventListener('click', () => {
    readName(); setErr('');
    const sp = Number(lsGet('tt-best-sprint')) || 0, ul = Number(lsGet('tt-best-ultra')) || 0, rx = Number(lsGet('tt-best-relax')) || 0;
    el.modeBests.textContent = '내 기록 · 40줄 ' + (sp ? fmtTime(sp, true) : '없음') + ' · 2분 ' + (ul ? ul.toLocaleString('ko-KR') + '점' : '없음') + ' · 느긋하게 ' + (rx ? rx.toLocaleString('ko-KR') + '점' : '없음');
    showPanel('modes');
  });
  Array.from(el.pModes.querySelectorAll('[data-variant]')).forEach((b) => b.addEventListener('click', () => game.startSolo('classic', b.dataset.variant)));
  $('btnModesClose').addEventListener('click', () => showPanel('menu'));
  // ---- 로비 레이아웃(모바일 3탭 ↔ PC 대시보드) ----
  layoutLobbyShell();
  if (ui.wideMQ && ui.wideMQ.addEventListener) ui.wideMQ.addEventListener('change', () => layoutLobbyShell());
  setMtab(S.mtab);
  // ---- 전체 화면 / 앱 설치 ----
  setupPwa();
  el.btnExit.addEventListener('click', () => {
    if (S.state === 'play' || S.state === 'countdown' || S.state === 'practice') {
      if (!S.exitArmed) {
        el.btnExit.classList.add('armed'); el.btnExit.textContent = '한 번 더 누르면 나가요';
        S.exitArmed = setTimeout(() => { S.exitArmed = 0; el.btnExit.classList.remove('armed'); el.btnExit.textContent = '나가기'; }, 2500);
        return;
      }
    }
    clearTimeout(S.exitArmed); S.exitArmed = 0; el.btnExit.classList.remove('armed'); el.btnExit.textContent = '나가기';
    game.leaveToMenu();
  });
}

ui.showPanel = showPanel; ui.updateChip = updateChip; ui.refreshRoom = refreshRoom; ui.renderOver = renderOver; ui.renderPbar = renderPbar;
ui.openSettings = openSettings; ui.usePicker = usePicker; ui.syncItems = syncItems; ui.syncMode = syncMode;
ui.setErr = setErr; ui.rndCode = rndCode; ui.applyCfg = applyCfg;
ui.shareGame = shareGame;
ui.setMtab = setMtab; ui.layoutLobbyShell = layoutLobbyShell;
ui.getCreateCode = () => S.createCode; ui.regenCreateCode = () => refreshCreateCode(true);
