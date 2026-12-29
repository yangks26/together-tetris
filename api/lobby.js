'use strict';
/* 같이 테트리스 — 서버 대기실 API (방 목록 · 접속자 · 대기실 채팅)
 *
 *   GET  /api/lobby?uid=<uid>
 *        → { ok, now, online, users:[{id,n,w,ws}], rooms:[{c,t,m,p,mx,pw,n,st,h,mine}], chat:[...], chatSeq, rev }
 *        ws = 그 사용자의 멀티 승수(클라이언트가 하트비트에 실어 보냄, 명단 표시용).
 *        저장하지 않는다(만료된 항목은 응답에서 걸러 낸다). 인프로세스 캐시(1초)로 Redis GET 횟수를 줄인다.
 *
 *   POST /api/lobby  { op, uid, n, w, room?, text? }
 *        op: 'ping'  — 접속자 하트비트(15초). room 이 있으면 내 방을 등록/갱신, null 이면 내 방 제거.
 *            'room'  — 방 생성/수정/삭제(호스트). room: {...} 등록, null 이면 제거.
 *            'chat'  — 대기실 채팅 한 줄 추가 + 하트비트.
 *            'leave' — 나가기(접속자 + 내 방 즉시 제거).
 *        → GET 과 같은 스냅샷(갱신된 상태).
 *
 * 영구 저장: Upstash Redis 키 together-tetris/lobby-v1.json — 문서 하나에 전부 담아 요청당 GET 1 + (바뀐 경우에만) CAS EVAL 1.
 * 만료: 접속자/방은 마지막 하트비트(seen)에서 55초 뒤 사라진다(유령 방 방지).
 */
const S = require('./_lib/lobby-store');

const UID_RE = /^[a-z0-9_-]{8,32}$/;
const CODE_RE = /^[a-z0-9]{2,8}$/;
const OPS = { ping: 1, room: 1, chat: 1, leave: 1 };
const GONE_MS = 15 * 1000; // leave 뒤 같은 페이지(sid)에서 늦게 도착한 요청을 무시하는 기간

function cleanText(raw, max) {
  if (raw === undefined || raw === null || typeof raw !== 'string') return '';
  let s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}
const cleanName = (raw) => cleanText(raw, 10) || '친구';
const cleanTitle = (raw) => cleanText(raw, 14);
const cleanChat = (raw) => cleanText(raw, 80);

function clampInt(raw, min, max, dflt) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.round(n)));
}

// 방 하나를 서버가 신뢰할 수 있는 형태로 정리한다(권한 필드 hu/seen 은 서버가 채운다).
function cleanRoom(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const c = typeof raw.c === 'string' ? raw.c.toLowerCase() : '';
  if (!CODE_RE.test(c)) return null;
  const mx = clampInt(raw.mx, 2, 8, 4);
  const h = cleanName(raw.h);
  return {
    c,
    k: typeof raw.k === 'string' && /^[a-z0-9]{4,20}$/.test(raw.k) ? raw.k : '',
    t: cleanTitle(raw.t) || (h + '의 방'),
    m: raw.m === 'item' ? 'item' : 'classic',
    p: clampInt(raw.p, 0, 4, 0),
    mx,
    pw: raw.pw === 1 || raw.pw === true ? 1 : 0,
    n: clampInt(raw.n, 1, mx, 1),
    st: raw.st === 'play' ? 'play' : 'wait',
    h,
  };
}

// 만료된 접속자/방/채팅을 실제로 지운다(POST 트랜잭션 안에서만 호출).
function pruneDoc(data, now) {
  const users = data.users || {};
  for (const id of Object.keys(users)) {
    const u = users[id];
    if (!u || typeof u !== 'object' || !(now - Number(u.at || 0) <= S.USER_TTL_MS)) delete users[id];
  }
  const rooms = data.rooms || {};
  for (const c of Object.keys(rooms)) {
    const r = rooms[c];
    if (!r || typeof r !== 'object' || !(now - Number(r.seen || 0) <= S.ROOM_TTL_MS) || !users[r.hu]) delete rooms[c];
  }
  const chat = Array.isArray(data.chat) ? data.chat : [];
  data.chat = chat
    .filter((m) => m && typeof m === 'object' && Number.isFinite(m.i) && typeof m.t === 'string'
      && (now - Number(m.at || 0)) <= S.CHAT_TTL_MS)
    .slice(-S.CHAT_KEEP);
  data.users = users;
  data.rooms = rooms;
  const gone = data.gone && typeof data.gone === 'object' && !Array.isArray(data.gone) ? data.gone : {};
  for (const id of Object.keys(gone)) {
    const g = gone[id];
    if (!g || typeof g !== 'object' || !(now - Number(g.at || 0) <= GONE_MS)) delete gone[id];
  }
  data.gone = gone;
}

// 응답용 스냅샷 — 만료된 항목은 저장소를 건드리지 않고 여기서 걸러 낸다.
function viewSnapshot(data, uid, now) {
  const allUsers = Object.values(data.users || {}).filter((u) => u && (now - Number(u.at || 0)) <= S.USER_TTL_MS);
  const active = new Map(allUsers.map((u) => [u.id, u]));
  const users = allUsers.map((u) => ({ id: u.id, n: cleanName(u.n), w: cleanTitle(u.w), ws: clampInt(u.ws, 0, 99999, 0) }));
  const rooms = Object.values(data.rooms || {})
    .filter((r) => r && active.has(r.hu) && (now - Number(r.seen || 0)) <= S.ROOM_TTL_MS)
    .map((r) => ({ c: r.c, k: r.k || '', t: r.t, m: r.m, p: r.p, mx: r.mx, pw: r.pw, n: r.n, st: r.st, h: r.h, mine: r.hu === uid }));
  const chat = (Array.isArray(data.chat) ? data.chat : [])
    .filter((m) => m && typeof m === 'object' && (now - Number(m.at || 0)) <= S.CHAT_TTL_MS)
    .slice(-S.CHAT_RETURN)
    .map((m) => ({ i: m.i, u: m.u, n: m.n, t: m.t, at: m.at }));
  return {
    ok: true, now, online: users.length, users, rooms, chat,
    chatSeq: data.chatSeq | 0, rev: data.rev | 0,
  };
}

function ownRoomOf(data, uid) {
  const rooms = data.rooms || {};
  for (const c of Object.keys(rooms)) {
    if (rooms[c] && rooms[c].hu === uid) return rooms[c];
  }
  return null;
}

function handleGet(req, res, ip) {
  const rl = S.rateLimit('lobby-get:' + ip, 180, 60 * 1000);
  if (!rl.ok) return S.fail(res, 429, '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', { 'Retry-After': String(rl.retryAfter) });
  const q = req.query && typeof req.query === 'object' ? req.query : {};
  const uid = typeof q.uid === 'string' && UID_RE.test(q.uid) ? q.uid : '';
  return S.readCached(S.emptyDoc).then((data) => {
    S.send(res, 200, viewSnapshot(data, uid, Date.now()));
  }).catch(() => {
    S.fail(res, 500, '대기실을 불러오지 못했습니다.');
  });
}

function handlePost(req, res, ip) {
  const rl = S.rateLimit('lobby-post:' + ip, 120, 60 * 1000);
  if (!rl.ok) return S.fail(res, 429, '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', { 'Retry-After': String(rl.retryAfter) });

  return S.readJsonBody(req).then((body) => {
    const op = body && typeof body.op === 'string' ? body.op : '';
    if (!OPS[op]) return S.fail(res, 400, '알 수 없는 요청입니다.');
    const uid = typeof body.uid === 'string' ? body.uid : '';
    if (!UID_RE.test(uid)) return S.fail(res, 400, '사용자 식별자가 올바르지 않습니다.');

    const name = cleanName(body.n);
    const where = cleanTitle(body.w);
    const ws = clampInt(body.ws, 0, 99999, 0);
    const sid = typeof body.sid === 'string' ? body.sid.slice(0, 24) : '';
    const hasRoom = Object.prototype.hasOwnProperty.call(body, 'room');
    const roomRaw = hasRoom ? body.room : undefined;
    let cleanR = null;
    if (op === 'ping' || op === 'room') {
      if (hasRoom && roomRaw !== null) {
        cleanR = cleanRoom(roomRaw);
        if (!cleanR) return S.fail(res, 400, '방 정보가 올바르지 않습니다.');
      }
    }
    const text = op === 'chat' ? cleanChat(body.text) : '';
    if (op === 'chat' && !text) return S.fail(res, 400, '메시지를 입력해 주세요.');

    const now = Date.now();
    return S.transact(S.emptyDoc, (data) => {
      pruneDoc(data, now);

      if (op === 'leave') {
        delete data.users[uid];
        const mine = ownRoomOf(data, uid);
        if (mine) delete data.rooms[mine.c];
        if (sid) data.gone[uid] = { sid, at: now };
        return { snapshot: viewSnapshot(data, uid, now) };
      }
      // 탭이 닫히며 보낸 leave 직후, 닫히기 전에 출발한 같은 페이지(sid)의 하트비트/방 등록이 늦게 도착해도 무시한다(유령 방 방지).
      // 다른 페이지(sid 가 다르거나 없음)에서 다시 들어오면 바로 정상 처리한다.
      const g = data.gone[uid];
      if (g) {
        if (sid && g.sid === sid) return { skipWrite: true, snapshot: viewSnapshot(data, uid, now) };
        delete data.gone[uid];
      }

      const prev = data.users[uid];
      const hadRoom = ownRoomOf(data, uid);
      let write = false;

      // 접속자 하트비트 — 20초 안에 이미 쓴 사용자이고 이름/위치/승수가 같으면 다시 쓰지 않는다.
      const userFresh = !!prev && prev.n === name && prev.w === where && (prev.ws | 0) === ws && (now - Number(prev.at || 0)) < S.SKIP_FRESH_MS;
      if (!userFresh) write = true;

      if (op === 'ping' || op === 'room') {
        if (hasRoom && roomRaw === null) {
          if (hadRoom) { delete data.rooms[hadRoom.c]; write = true; }
        } else if (cleanR) {
          const cur = data.rooms[cleanR.c];
          if (!cur || cur.hu === uid) {
            if (hadRoom && hadRoom.c !== cleanR.c) { delete data.rooms[hadRoom.c]; write = true; }
            const next = Object.assign({}, cleanR, { hu: uid, seen: now });
            const same = !!cur && cur.t === next.t && cur.m === next.m && cur.p === next.p && cur.mx === next.mx
              && cur.pw === next.pw && cur.n === next.n && cur.st === next.st && cur.h === next.h && cur.k === next.k;
            const roomFresh = same && (now - Number(cur.seen || 0)) < S.SKIP_FRESH_MS;
            if (!roomFresh) write = true;
            data.rooms[cleanR.c] = next;
          }
          // 다른 사람이 같은 코드의 방을 이미 갖고 있으면 건드리지 않는다.
        }
      }

      if (op === 'chat') {
        data.chatSeq = (data.chatSeq | 0) + 1;
        data.chat.push({ i: data.chatSeq, u: uid, n: name, t: text, at: now });
        if (data.chat.length > S.CHAT_KEEP) data.chat = data.chat.slice(-S.CHAT_KEEP);
        write = true;
      }

      data.users[uid] = { id: uid, n: name, w: where, ws, at: now };

      const snapshot = viewSnapshot(data, uid, now);
      if (!write) return { skipWrite: true, snapshot };
      return { snapshot };
    }).then(({ result }) => {
      S.send(res, 200, result.snapshot);
    });
  }).catch((e) => {
    const status = e && e.statusCode ? e.statusCode : 500;
    const msg = status === 413 ? '요청 본문이 너무 큽니다.'
      : status === 400 ? '요청 형식이 올바르지 않습니다.'
      : '대기실 저장 중 오류가 발생했습니다.';
    if (status >= 500) console.error('[lobby] POST failed:', e && (e.message || e));
    S.fail(res, status, msg);
  });
}

module.exports = function handler(req, res) {
  const method = String(req.method || 'GET').toUpperCase();
  const ip = S.clientIp(req);
  if (method === 'GET' || method === 'HEAD') return handleGet(req, res, ip);
  if (method === 'POST') return handlePost(req, res, ip);
  return S.methodNotAllowed(res, ['GET', 'POST']);
};
