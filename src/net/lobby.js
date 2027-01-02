// 같이 테트리스 — 서버 대기실(/api/lobby) 클라이언트: 방 목록 카드 · 접속자 · 대기실 채팅 · 빠른 입장
// 통신 최소화: 메뉴(대기실) 화면에서만 3.5초마다 GET, 12초마다 하트비트 POST(방이 있으면 방 정보도 함께),
// 방 상태가 바뀔 때만(방 생성/수정/삭제) POST. 탭이 숨겨지면 아무것도 보내지 않는다 → 서버가 55초 뒤 유령 방을 정리한다.
import { cleanName, cleanTitle, cleanChat, cleanCode, MAPS, lsGet } from '../config.js';
import { S, el, ui, net, say, setErr } from '../state.js';

const LOBBY_API = '/api/lobby';
const LOBBY_POLL_MS = 3500;
const LOBBY_BEAT_MS = 12000;   // 12초 하트비트 + 서버 SKIP_FRESH_MS(30초) → 변동 없으면 저장 생략(약 36초마다 1회)
export const uid = (function () {
  const gen = () => {
    try {
      const a = new Uint8Array(8); crypto.getRandomValues(a);
      return Array.from(a, (b) => ('0' + b.toString(16)).slice(-2)).join('');
    } catch (e) { return (Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2)).slice(0, 16); }
  };
  let v = '';
  try { v = sessionStorage.getItem('tt-uid') || ''; if (!v) { v = gen(); sessionStorage.setItem('tt-uid', v); } } catch (e) {}
  if (!v) { v = lsGet('tt-uid') || ''; if (!v) { v = gen(); setLs('tt-uid', v); } }
  return v;
})();
function setLs(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
// 이 페이지(탭)의 세션 id — 닫히며 보낸 leave 뒤 늦게 도착하는 요청을 서버가 구분할 수 있게 한다
export const SID = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
// 내 멀티 승수(기기 전적) — 접속자 명단에 함께 보여 주려고 대기실 하트비트에 실어 보낸다.
function myWs() {
  try { const st = JSON.parse(lsGet('tt-stats-v1') || '{}'); return Math.max(0, Math.min(99999, Number(st && st.multiWins) || 0)); } catch (e) { return 0; }
}
export const hueOf = (s) => { let h = 0; s = String(s || ''); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360; return h; };

function myRm() {
  if (!S.nroom || !S.iAmHost) return null;
  const playing = S.state === 'play' || S.state === 'countdown' || S.others.some((o) => o.st === 'play');
  return { c: S.roomCode, k: S.roomKey, p: S.roomMap, t: S.roomTitle || '이름 없는 방', m: S.selMode, mx: S.roomMax, pw: S.roomPw ? 1 : 0, n: Math.max(1, Math.min(S.roomMax, S.others.length + 1)), st: playing ? 'play' : 'wait', h: S.name };
}
function lobbyWhere() { return S.nroom ? (S.roomTitle || '방') : ''; }

export function lobbyReq(method, body) {
  const opt = { method, cache: 'no-store', headers: {} };
  if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const url = LOBBY_API + (method === 'GET' ? '?uid=' + encodeURIComponent(uid) : '');
  return fetch(url, opt).then((r) => {
    if (!r.ok) throw new Error('http_' + r.status);
    return r.json();
  }).then((j) => { if (!j || !j.ok) throw new Error('bad_lobby'); return j; });
}
function lobbyPost(body) { return lobbyReq('POST', Object.assign({ uid, sid: SID, ws: myWs() }, body)); }
function lobbyDown() {
  S.lobbyFails++;
  if (S.lobbyUp) S.lobbyUp = false;
  setLobbyStat();
}
function lobbyOK(j) { S.lobbyUp = true; S.lobbyFails = 0; applyLobby(j); }

export function lookupRoomKey(code) {
  return lobbyReq('GET').then((j) => {
    const rm = (Array.isArray(j.rooms) ? j.rooms : []).find((r) => r && r.c === code);
    return rm && typeof rm.k === 'string' ? rm.k : '';
  }).catch(() => '');
}
net.lookupRoomKey = lookupRoomKey;

function cleanRm(d) {
  if (!d || typeof d !== 'object') return null;
  const c = cleanCode(d.c);
  if (c.length < 3 || c !== d.c) return null;
  const mx = Math.max(2, Math.min(8, d.mx | 0));
  return { c, k: typeof d.k === 'string' && /^[a-z0-9]{4,20}$/.test(d.k) ? d.k : '', p: Math.max(0, Math.min(4, d.p | 0)), t: cleanTitle(d.t) || '이름 없는 방', m: d.m === 'item' ? 'item' : 'classic', mx, pw: d.pw === 1, n: Math.max(1, Math.min(mx, d.n | 0)), st: d.st === 'play' ? 'play' : 'wait', h: cleanName(d.h), mine: d.mine === true };
}
function applyLobby(j) {
  S.lobbyOnline = Math.max(0, j.online | 0);
  const rooms = [], seen = new Set();
  for (const raw of (Array.isArray(j.rooms) ? j.rooms : [])) {
    const rm = cleanRm(raw); if (!rm || seen.has(rm.c)) continue;
    seen.add(rm.c); rooms.push(rm);
  }
  rooms.sort((x, y) => (x.st === 'wait' ? 0 : 1) - (y.st === 'wait' ? 0 : 1) || y.n - x.n || (x.t < y.t ? -1 : 1));
  S.lobbyRooms = rooms;
  S.lobbyUsers = (Array.isArray(j.users) ? j.users : []).map((u) => ({ id: String(u.id || ''), name: cleanName(u.n), where: cleanTitle(u.w), ws: Math.max(0, Math.min(99999, Number(u.ws) || 0)), me: String(u.id || '') === uid }));
  S.lobbyUsers.sort((a, b) => (Number(b.me) - Number(a.me)) || (b.ws - a.ws) || (a.name < b.name ? -1 : 1));
  applyLobbyChat(j.chat);
  renderRooms(); renderUsers(); setLobbyStat();
}

// 내 상태(접속자 + 내 방)를 서버에 반영한다. force 가 아니면 바뀐 게 있을 때만 보낸다.
export function publishLobby(force) {
  const key = S.name + '|' + lobbyWhere() + '|' + JSON.stringify(myRm());
  if (!force && key === S.lastRm) return;
  S.lastRm = key;
  if (!S.lobbyStarted || S.rmPostTmr) return;   // 예약된 전송이 있으면 그때 최신 상태로 보낸다
  const wait = 900 - (performance.now() - S.rmPostT);
  if (wait > 0) { S.rmPostTmr = setTimeout(() => { S.rmPostTmr = 0; pushLobbyState(); }, wait); return; }
  pushLobbyState();
}
function pushLobbyState() {
  if (!S.lobbyStarted || document.hidden) return;
  S.rmPostT = performance.now();
  const mine = myRm();
  lobbyPost({ op: mine ? 'room' : 'ping', n: S.name, w: lobbyWhere(), room: mine }).then(lobbyOK).catch(lobbyDown);
}
// 12초 하트비트 — 접속자 유지 + (방장이면) 방 정보 유지. 응답으로 최신 대기실 스냅샷을 받는다.
// 서버는 내용이 그대로면 Blob PUT 을 생략한다(무료 Advanced 쓰기 한도 절약).
export function lobbyBeat() {
  if (!S.lobbyStarted || document.hidden) return;
  const mine = myRm();
  lobbyPost({ op: mine ? 'room' : 'ping', n: S.name, w: lobbyWhere(), room: mine }).then((j) => {
    S.lastRm = S.name + '|' + lobbyWhere() + '|' + JSON.stringify(myRm());
    lobbyOK(j);
  }).catch(lobbyDown);
}
// 이름을 바꾼 직후: 페이지를 열 때 보낸 초기 하트비트가 늦게 도착해 옛 이름으로 덮어쓰지 않도록, 잠시 뒤 현재 이름으로 한 번 더 알린다.
let reT = 0;
export function reassertSoon() {
  if (reT) return;
  reT = setTimeout(() => { reT = 0; if (S.lobbyStarted && !document.hidden) lobbyBeat(); }, 900);
}
export function lobbyPollNow() {
  if (!S.lobbyStarted || document.hidden || S.state !== 'menu' || S.lobbyBusy) return;
  S.lobbyBusy = true;
  lobbyReq('GET').then((j) => { S.lobbyBusy = false; lobbyOK(j); })
    .catch(() => { S.lobbyBusy = false; lobbyDown(); });
}
function lobbyVisible() {
  if (!S.lobbyStarted || document.hidden) return;
  lobbyBeat();          // 다시 보이면 바로 접속자/방 복구
  lobbyPollNow();
}
export function lobbyLeaveBeacon() {
  try { if (S.nroom && typeof S.nroom.leave === 'function') { const rr = S.nroom; S.nroom = null; rr.leave(); } } catch (e) {}
  try {
    const body = JSON.stringify({ op: 'leave', uid, sid: SID });
    if (navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      if (navigator.sendBeacon(LOBBY_API, blob)) return;
    }
    fetch(LOBBY_API, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body });
  } catch (e) {}
}
export function startLobby() {
  if (S.lobbyStarted) return;
  S.lobbyStarted = true;
  setLobbyStat();
  lobbyBeat();                                   // 첫 등록(hello)
  setInterval(() => { if (!document.hidden) lobbyBeat(); }, LOBBY_BEAT_MS);
  setInterval(lobbyPollNow, LOBBY_POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lobbyVisible(); });
  window.addEventListener('pagehide', lobbyLeaveBeacon);
  window.addEventListener('online', () => { lobbyBeat(); lobbyPollNow(); });
}

export function setLobbyStat() {
  el.lobbyStat.textContent = !S.roomNS ? '온라인 연결 도구를 불러오지 못했어요.'
    : S.lobbyUp ? '지금 ' + S.lobbyOnline + '명이 대기실에 있어요'
    : S.lobbyFails > 1 ? '대기실에 연결하지 못했어요. 다시 시도하는 중…' : '대기실에 연결하는 중…';
  if (el.connText) el.connText.textContent = !S.roomNS ? '온라인 연결 도구를 불러오지 못했어요'
    : S.lobbyUp ? '온라인 대기실 연결됨'
    : S.lobbyFails > 1 ? '대기실에 다시 연결하는 중…' : '온라인 대기실 연결 중…';
  if (el.connDot) el.connDot.className = 'dot-on' + (S.lobbyUp ? '' : ' off');
  const blocked = !S.roomNS || S.joining;
  el.btnCreate.disabled = blocked;
  if (el.btnQuick) el.btnQuick.disabled = blocked;
  if (el.tabUsersN) el.tabUsersN.textContent = S.lobbyOnline ? String(S.lobbyOnline) : '';
  if (el.lobbyAvatar) el.lobbyAvatar.textContent = (S.name || '나').slice(0, 1);
}

function elc(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function renderRooms() {
  // an unchanged list is left alone, so a tap that lands while the lobby refreshes is not swallowed
  const key = JSON.stringify(S.lobbyRooms);
  if (key === S.roomsKey) return;
  S.roomsKey = key;
  const rows = S.lobbyRooms.map((rm, idx) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'room ' + rm.m + ' ' + rm.st + (rm.n >= rm.mx ? ' full' : '') + (rm.mine ? ' mine' : '');
    b.dataset.code = rm.c;
    const top = elc('span', 'rc-top');
    top.append(elc('span', 'c c-no', String(idx + 1).padStart(3, '0')), elc('span', 'c c-title', rm.t));
    const lock = elc('span', 'rc-lock' + (rm.pw ? ' on' : ''), rm.pw ? '🔒' : '');
    if (rm.pw) { lock.setAttribute('aria-label', '비밀번호 방'); lock.title = '비밀번호 방'; }
    top.append(lock);
    const mid = elc('span', 'rc-mid');
    mid.append(elc('span', 'c c-kind', rm.m === 'item' ? '아이템전' : '기본전'), elc('span', 'c c-map', MAPS[rm.p] || MAPS[0]), elc('span', 'c c-code', '#' + rm.c));
    const bot = elc('span', 'rc-bot');
    const note = rm.mine ? (rm.pw ? '내 방 · 잠금' : '내 방') : '';
    bot.append(elc('span', 'c c-host', rm.h), elc('span', 'c c-note', note), elc('span', 'rc-sp'), elc('span', 'c c-cnt', rm.n + '/' + rm.mx), elc('span', 'c c-st' + (rm.st === 'wait' ? ' wait' : ''), rm.st === 'play' ? '게임 중' : '대기 중'));
    b.append(top, mid, bot);
    b.addEventListener('click', () => tapRoom(rm));
    li.appendChild(b);
    return li;
  });
  if (rows.length) {
    const addLi = document.createElement('li');
    addLi.className = 'roomadd';
    const addB = document.createElement('button');
    addB.type = 'button'; addB.className = 'addroom'; addB.id = 'btnAddRoom';
    addB.append(elc('span', 'plus', '＋'), elc('span', '', '새 방 만들기'));
    addB.addEventListener('click', () => el.btnCreate.click());
    addLi.appendChild(addB);
    rows.push(addLi);
  }
  el.rooms.replaceChildren(...rows);
  el.roomsEmpty.hidden = rows.length > 0;
  const wait = S.lobbyRooms.filter((r) => r.st === 'wait').length;
  const play = S.lobbyRooms.length - wait;
  el.roomsSub.textContent = S.lobbyRooms.length ? (S.lobbyRooms.length + '개 방' + (wait ? ' · 대기 중 ' + wait : '') + (play ? ' · 게임 중 ' + play : '')) : (S.lobbyUp ? '방을 만들어 보세요' : '');
  el.tabRoomsN.textContent = S.lobbyRooms.length ? String(S.lobbyRooms.length) : '';
}
function renderUsers() {
  const key = JSON.stringify(S.lobbyUsers);
  if (key === S.usersKey) return;
  S.usersKey = key;
  el.users.replaceChildren(...S.lobbyUsers.map((u) => {
    const li = document.createElement('li');
    if (u.me) li.className = 'me';
    const av = document.createElement('span');
    av.className = 'uav'; av.textContent = (u.name || '?').slice(0, 1);
    av.style.background = 'hsl(' + hueOf(u.id || u.name) + ' 62% 68%)';
    const n = document.createElement('span'); n.className = 'un'; n.textContent = u.name + (u.me ? ' (나)' : '');
    li.append(av, n);
    if (u.ws > 0) { const ws = document.createElement('span'); ws.className = 'uws'; ws.textContent = u.ws + '승'; li.append(ws); }
    const w = document.createElement('span'); w.className = 'uw'; w.textContent = u.where || '대기실';
    li.append(w);
    return li;
  }));
}

// 모바일 탭(방 목록 | 접속자 | 채팅). PC 넓은 화면에서는 탭 없이 전부 펼쳐진다.
export function setLobbyTab(tab) {
  tab = tab === 'users' || tab === 'chat' ? tab : 'rooms';
  S.lobbyTab = tab;
  if (el.pMenu) el.pMenu.dataset.ltab = tab;
  for (const b of (el.ltabs || [])) {
    const on = b.dataset.ltab === tab;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  if (tab === 'chat' && el.tabChatDot) el.tabChatDot.hidden = true;
}
function syncSocial() { setLobbyTab(S.lobbyTab); }

// ---- chat (대기실: 서버 스냅샷의 채팅 목록 / 방 안: 기존처럼 presence 로 주고받는다) ----
function chatEls(kind) { return kind === 'lobby' ? [el.lchatLog] : [el.rchatLog, el.gchatLog]; }
export function renderChat(kind) {
  const log = S.chatLogs[kind].slice(-60);
  for (const ul of chatEls(kind)) {
    ul.replaceChildren(...log.map((m) => {
      const li = document.createElement('li'); if (m.me) li.className = 'me';
      const b = document.createElement('b'); b.textContent = m.n;
      li.append(b, m.t); return li;
    }));
    ul.scrollTop = ul.scrollHeight;
  }
}
export function pushChat(kind, who, text, mine) {
  S.chatLogs[kind].push({ n: who, t: text, me: !!mine });
  if (S.chatLogs[kind].length > 120) S.chatLogs[kind].shift();
  renderChat(kind);
  if (kind === 'lobby' && !mine && S.state === 'menu' && S.lobbyTab !== 'chat' && el.tabChatDot) el.tabChatDot.hidden = false;
}
export function chatPump(kind, peers) {
  const seen = S.chatSeen[kind];
  for (const p of peers) {
    const list = (Array.isArray(p.cl) ? p.cl : []).filter((e) => e && typeof e === 'object' && Number.isFinite(e.i) && typeof e.t === 'string');
    const top = list.reduce((m, e) => Math.max(m, e.i), 0);
    if (!seen.has(p.peer)) { seen.set(p.peer, top); continue; }   // what was already there when we met them is old news
    let s = seen.get(p.peer);
    for (const e of list.filter((x) => x.i > s).sort((x, y) => x.i - y.i)) {
      s = e.i;
      const t = cleanChat(e.t);
      if (t) pushChat(kind, p.name, t, false);
    }
    seen.set(p.peer, s);
  }
}
function applyLobbyChat(list) {
  const msgs = (Array.isArray(list) ? list : []).filter((m) => m && Number.isFinite(m.i) && typeof m.t === 'string').sort((a, b) => a.i - b.i);
  if (!S.lobbyChatPrimed) {
    S.lobbyChatPrimed = true;
    S.lobbyChatSeen = msgs.reduce((mx, m) => Math.max(mx, m.i | 0), 0);
    // 들어왔을 때 최근 몇 줄만 보여 준다(오래된 말은 다시 보여 주지 않는다)
    const recent = msgs.filter((m) => Date.now() - Number(m.at || 0) < 5 * 60 * 1000).slice(-8);
    if (recent.length) {
      S.chatLogs.lobby = recent.map((m) => ({ n: cleanName(m.n), t: cleanChat(m.t), me: m.u === uid }));
      renderChat('lobby');
    }
  }
  for (const m of msgs) {
    const i = m.i | 0;
    if (i <= S.lobbyChatSeen) continue;
    S.lobbyChatSeen = i;
    const t = cleanChat(m.t); if (!t) continue;
    pushChat('lobby', cleanName(m.n), t, m.u === uid);
  }
}
export function sendChat(kind, text) {
  text = cleanChat(text);
  if (!text) return false;
  const now = performance.now();
  if (now - S.lastChatT < 600) return false;
  if (kind === 'lobby') {
    net.readName();
    S.lastChatT = now;
    lobbyPost({ op: 'chat', n: S.name, w: lobbyWhere(), text }).then(lobbyOK).catch(() => { say('채팅을 보내지 못했어요'); });
    return true;
  }
  if (!S.nroom) return false;
  S.lastChatT = now;
  const o = S.chatOut.room;
  o.seq++; o.list.push({ i: o.seq, t: text }); if (o.list.length > 6) o.list.shift();
  S.nroom.presence({ cl: o.list.slice() }).catch(() => {});
  pushChat('room', S.name, text, true);
  return true;
}
async function tapRoom(rm) {
  net.readName(); setErr('');
  if (S.joining) return;
  if (rm.mine) { say('내가 만든 방이에요'); return; }
  if (rm.n >= rm.mx) { setErr('방이 가득 찼어요.'); return; }
  if (rm.pw) { S.pendingRoom = rm; el.pwTitle.textContent = rm.t; el.pwIn.value = ''; el.errPw.textContent = ''; ui.showPanel('pw'); return; }
  const err = await net.enterRoom(rm.c, { mode: 'join', title: rm.t, max: rm.mx, map: rm.p, k: rm.k });
  if (err) setErr(ui.ENTER_MSG[err]);
}
// 빠른 입장: 대기 중인 공개 방(잠금 아님·자리 있음)에 바로 들어간다. 없으면 안내하고 방 만들기를 제안한다.
async function quickJoin() {
  net.readName(); setErr('');
  if (!S.roomNS || S.joining) return;
  if (S.lobbyBusy || !S.lobbyUp) { try { const j = await lobbyReq('GET'); lobbyOK(j); } catch (e) {} }
  const mine = S.nroom ? S.nroom : null;
  if (mine) { say('이미 방에 있어요'); return; }
  const open = S.lobbyRooms.filter((rm) => rm.st === 'wait' && !rm.mine && !rm.pw && rm.n < rm.mx);
  if (open.length) { await tapRoom(open[0]); return; }
  const waiting = S.lobbyRooms.filter((rm) => rm.st === 'wait' && !rm.mine).length;
  setErr(waiting ? '바로 들어갈 수 있는 공개 방이 없어요(잠금·정원 초과 제외). 새 방을 만들어 친구를 기다려 보세요.' : '지금 열린 방이 없어요. 방 만들기로 첫 방을 열어 보세요.');
  try { el.btnCreate.classList.remove('pulse'); void el.btnCreate.offsetWidth; el.btnCreate.classList.add('pulse'); setTimeout(() => el.btnCreate.classList.remove('pulse'), 900); } catch (e) {}
  say('열린 방이 없어요');
}
async function createRoom() {
  net.readName(); el.errCreate.textContent = '';
  const title = cleanTitle(el.rTitle.value) || (S.name + '의 방');
  const pw = el.rPw.value.trim().slice(0, 8);
  let err = 'exists';
  const codes = [];
  if (S.createCode) codes.push(S.createCode);
  while (codes.length < 5) codes.push(ui.rndCode(5));
  for (const c of codes) { err = await net.enterRoom(c, { mode: 'create', title, pw, max: S.createMax, map: S.createMap, k: ui.rndCode(10) }); if (err !== 'exists') break; }
  if (err) { if (err === 'exists' && typeof ui.regenCreateCode === 'function') ui.regenCreateCode(); el.errCreate.textContent = ui.ENTER_MSG[err]; }
}

net.publishLobby = publishLobby;
net.renderChat = renderChat;
net.pushChat = pushChat;
net.chatPump = chatPump;
net.setLobbyStat = setLobbyStat;
net.syncSocial = syncSocial;
net.setLobbyTab = setLobbyTab;
net.sendChat = sendChat;
net.startLobby = startLobby;
net.lobbyPollNow = lobbyPollNow;
net.lobbyBeat = lobbyBeat;
net.reassertSoon = reassertSoon;
net.createRoom = createRoom;
net.tapRoom = tapRoom;
net.quickJoin = quickJoin;
ui.syncSocial = syncSocial;
ui.setLobbyTab = setLobbyTab;
