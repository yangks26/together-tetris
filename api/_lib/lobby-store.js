'use strict';
/* 같이 테트리스 — 서버 대기실 저장소 (Upstash Redis REST + 짧은 인프로세스 읽기 캐시)
 *
 * 2026-12-26 — Vercel Blob 무료 한도(Advanced Requests 월 2,000) 초과를 막기 위해
 * 저장 백엔드를 Vercel Marketplace 의 Upstash for Redis(무료 플랜)로 옮겼다.
 *  - 연결: Marketplace 연결이 주입한 KV_REST_API_URL · KV_REST_API_TOKEN
 *    (구형 이름 UPSTASH_REDIS_REST_URL · UPSTASH_REDIS_REST_TOKEN 도 허용).
 *  - 키: 예전 Blob pathname 그대로 together-tetris/lobby-v1.json · leaderboard-v1.json.
 *  - 읽기: Redis GET 1회. 쓰기: 내용이 바뀐 경우에만 Lua CAS(EVAL) 1회로 조건부 저장.
 *  - 변화 없는 하트비트: SKIP_FRESH_MS(30초) 안이면 쓰기 생략, USER/ROOM TTL 55초와 균형
 *    (12초 하트비트 → 약 36초마다 1회 저장, 하트비트 1회 누락에도 19초 여유).
 *  - 지난 내용과 JSON 이 완전히 같으면 transactAt 이 저장 자체를 생략한다(변화 없음 = 명령 0).
 *  - Redis 환경변수가 없는 로컬 테스트 등에서만 예전 Vercel Blob(private) 구현으로 폴백한다.
 *  - 이 파일의 readJson/putJson/transactAt 은 리더보드(api/leaderboard.js)에서도 재사용한다.
 */
const LOBBY_PATH = 'together-tetris/lobby-v1.json';

const USER_TTL_MS = 55 * 1000;   // 12초 하트비트 기준, 몇 번 놓쳐도 견디도록 55초에 만료
const ROOM_TTL_MS = 55 * 1000;   // 방장 하트비트가 55초 없으면 방도 사라짐
const SKIP_FRESH_MS = 30 * 1000; // 이 시간 안에 이미 쓴 사용자/방은 내용이 같으면 저장 생략(변동 없는 하트비트 최적화)
const CHAT_KEEP = 40;            // 저장소에 보관하는 최대 채팅 수
const CHAT_RETURN = 20;          // 응답에 담아 보내는 최근 채팅 수
const CHAT_TTL_MS = 10 * 60 * 1000;
const MAX_BODY_BYTES = 4096;
const MEM_TTL_MS = 1000;         // GET 인프로세스 캐시(초 단위)

const REDIS_URL = String(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '')
  .trim().replace(/\/+$/, '');
const REDIS_TOKEN = String(process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const USE_REDIS = !!(REDIS_URL && REDIS_TOKEN);

let mem = { doc: null, ts: 0 };

function emptyDoc() {
  return { v: 1, rev: 0, chatSeq: 0, updatedAt: null, users: {}, rooms: {}, chat: [] };
}

/* Vercel Blob 서빙 응답(get)은 압축 전송일 때 약한 ETag(W/"…")를 돌려준다.
 * 반면 put 의 ifMatch(x-if-match)는 스토어의 강한 ETag("…")와 비교하므로 W/ 접두사를 떼어 낸다.
 * (Blob 폴백 경로에서만 사용 — 2026-12-25 대기실 문서가 ~1KB를 넘어 압축 응답이 되며 POST 500 발생 → 수정) */
function strongEtag(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  return s.indexOf('W/') === 0 ? s.slice(2) : s;
}

function normalizeDoc(data) {
  const d = data && typeof data === 'object' && !Array.isArray(data) ? data : emptyDoc();
  if (typeof d.rev !== 'number') d.rev = 0;
  if (typeof d.chatSeq !== 'number') d.chatSeq = 0;
  if (!d.users || typeof d.users !== 'object' || Array.isArray(d.users)) d.users = {};
  if (!d.rooms || typeof d.rooms !== 'object' || Array.isArray(d.rooms)) d.rooms = {};
  if (!Array.isArray(d.chat)) d.chat = [];
  return d;
}

// ---------- Upstash Redis REST (의존성 없이 fetch 만 사용) ----------
/* 낙관적 동시성: 읽어 둔 원문(ARGV[1])과 지금 저장된 값이 같을 때만 새 원문(ARGV[2])으로 바꾼다.
 * ARGV[1] 이 빈 문자열이면 "키가 아직 없을 때만" 쓴다(첫 쓰기 경쟁 감지). 성공 1, 충돌 0. */
const CAS_SCRIPT =
  "local cur = redis.call('GET', KEYS[1]) " +
  "if ARGV[1] == '' then " +
    "if cur then return 0 end " +
  "elseif cur ~= ARGV[1] then return 0 end " +
  "redis.call('SET', KEYS[1], ARGV[2]) " +
  "return 1";

async function redis(command) {
  let res;
  try {
    res = await fetch(REDIS_URL, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + REDIS_TOKEN,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
      cache: 'no-store',
    });
  } catch (e) {
    const err = new Error('redis_unreachable');
    err.statusCode = 503;
    throw err;
  }
  const text = await res.text();
  let out = null;
  try { out = text ? JSON.parse(text) : null; } catch (e) { out = null; }
  if (!res.ok || !out || out.error !== undefined) {
    const detail = out && out.error ? String(out.error).slice(0, 160) : ('http_' + res.status);
    const err = new Error('redis_error: ' + detail);
    err.statusCode = 503;
    throw err;
  }
  return out.result;
}

async function redisReadJson(pathname, fallbackFactory) {
  const raw = await redis(['GET', pathname]);
  if (raw === null || raw === undefined || raw === '') {
    return { data: fallbackFactory(), etag: null, exists: false };
  }
  const text = typeof raw === 'string' ? raw : String(raw);
  let data;
  try { data = text ? JSON.parse(text) : fallbackFactory(); } catch (e) { data = fallbackFactory(); }
  return { data: normalizeDoc(data), etag: text, exists: true };
}

async function redisPutJson(pathname, data, etag, exists) {
  const next = JSON.stringify(data);
  const prev = exists && etag != null ? String(etag) : '';
  if (prev === next) return { pathname, etag: next };   // 내용이 그대로면 명령을 보내지 않는다
  const ok = await redis(['EVAL', CAS_SCRIPT, '1', pathname, prev, next]);
  if (Number(ok) !== 1) {
    const err = new Error('precondition_failed');
    err.name = 'PreconditionFailedError';
    err.statusCode = 409;
    throw err;
  }
  return { pathname, etag: next };
}

// ---------- Vercel Blob 폴백 (Redis 환경변수가 없을 때만 사용) ----------
let blobMod = null;
function blobLib() {
  if (!blobMod) blobMod = require('@vercel/blob');
  return blobMod;
}

async function blobReadJson(pathname, fallbackFactory) {
  const { get, BlobNotFoundError } = blobLib();
  try {
    const res = await get(pathname, { access: 'private', useCache: false });
    if (!res || res.statusCode !== 200 || !res.stream) {
      return { data: fallbackFactory(), etag: null, exists: false };
    }
    const text = await new Response(res.stream).text();
    let data;
    try { data = text ? JSON.parse(text) : fallbackFactory(); } catch (e) { data = fallbackFactory(); }
    return {
      data: normalizeDoc(data),
      etag: strongEtag(res.blob && res.blob.etag),
      exists: true,
    };
  } catch (e) {
    if (e instanceof BlobNotFoundError || e.name === 'BlobNotFoundError') {
      return { data: fallbackFactory(), etag: null, exists: false };
    }
    throw e;
  }
}

async function blobPutJson(pathname, data, etag, exists) {
  const { put } = blobLib();
  const opts = {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: !!exists,
    contentType: 'application/json',
    cacheControlMaxAge: 60,
  };
  const match = strongEtag(etag);
  if (exists && match) opts.ifMatch = match;
  return put(pathname, JSON.stringify(data), opts);
}

function isConflictError(e) {
  if (!e) return false;
  if (e.statusCode === 409 || e.status === 409) return true;
  if (blobMod && blobMod.BlobPreconditionFailedError && e instanceof blobMod.BlobPreconditionFailedError) return true;
  const name = String(e.name || '');
  const msg = String(e.message || '');
  if (name === 'BlobPreconditionFailedError' || name === 'PreconditionFailedError') return true;
  if (/already exists|precondition|conflict|409/i.test(msg)) return true;
  return false;
}

async function readJson(pathname, fallbackFactory) {
  return USE_REDIS ? redisReadJson(pathname, fallbackFactory) : blobReadJson(pathname, fallbackFactory);
}

async function putJson(pathname, data, etag, exists) {
  return USE_REDIS ? redisPutJson(pathname, data, etag, exists) : blobPutJson(pathname, data, etag, exists);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET 용: 아주 짧은 인프로세스 캐시 */
async function readCached(fallbackFactory) {
  const now = Date.now();
  if (mem.doc && now - mem.ts < MEM_TTL_MS) return mem.doc;
  const { data } = await readJson(LOBBY_PATH, fallbackFactory);
  mem = { doc: data, ts: Date.now() };
  return data;
}

function dropMem() { mem = { doc: null, ts: 0 }; }

/**
 * POST 용: 임의의 저장 키를 읽어 mutate(data)로 수정하고 조건부로 저장한다.
 *  - mutate 반환값에 { skipWrite: true } 가 있으면 저장하지 않는다(중복/과호출 방지).
 *  - 저장 전 내용(JSON)이 수정 전과 완전히 같아도 저장하지 않는다(변화 없는 쓰기 차단).
 */
async function transactAt(pathname, fallbackFactory, mutate, maxAttempts = 6) {
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const { data, etag, exists } = await readJson(pathname, fallbackFactory);
    const before = JSON.stringify(data);
    const result = mutate(data) || {};
    if (result.skipWrite || JSON.stringify(data) === before) {
      if (pathname === LOBBY_PATH) mem = { doc: data, ts: Date.now() };
      return { data, result, wrote: false };
    }
    data.updatedAt = new Date().toISOString();
    data.rev = (data.rev | 0) + 1;
    try {
      await putJson(pathname, data, etag, exists);
      if (pathname === LOBBY_PATH) mem = { doc: data, ts: Date.now() };
      return { data, result, wrote: true };
    } catch (e) {
      lastErr = e;
      if (!isConflictError(e)) throw e;
      await sleep(40 + attempt * 70 + Math.floor(Math.random() * 50));
    }
  }
  throw lastErr || new Error('update_conflict');
}
function transact(fallbackFactory, mutate, maxAttempts = 6) {
  return transactAt(LOBBY_PATH, fallbackFactory, mutate, maxAttempts);
}

// ---------- HTTP 도우미 ----------
function send(res, status, body, extraHeaders) {
  const headers = Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, max-age=0',
    'X-Content-Type-Options': 'nosniff',
  }, extraHeaders || {});
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function fail(res, status, error, extraHeaders) {
  send(res, status, { ok: false, error }, extraHeaders);
}

function methodNotAllowed(res, allowed) {
  send(res, 405, { ok: false, error: 'method_not_allowed' }, { Allow: allowed.join(', ') });
}

function clientIp(req) {
  const h = req.headers || {};
  const xff = String(h['x-vercel-forwarded-for'] || h['x-forwarded-for'] || '');
  const first = xff.split(',')[0].trim();
  if (first) return first;
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

const buckets = new Map();
function rateLimit(bucketKey, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(bucketKey);
  if (!b || now - b.start >= windowMs) {
    b = { start: now, count: 0 };
    buckets.set(bucketKey, b);
  }
  b.count += 1;
  if (buckets.size > 4000) {
    for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
  }
  const retryAfter = Math.max(1, Math.ceil((b.start + windowMs - now) / 1000));
  return { ok: b.count <= limit, count: b.count, limit, retryAfter };
}

async function readJsonBody(req) {
  const cl = Number((req.headers && req.headers['content-length']) || 0);
  if (cl > MAX_BODY_BYTES) {
    const err = new Error('too_large');
    err.statusCode = 413;
    throw err;
  }
  let raw = req.body;
  if (raw === undefined || raw === null) {
    raw = await new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY_BYTES) {
          const err = new Error('too_large');
          err.statusCode = 413;
          reject(err);
          try { req.destroy(); } catch (_) { /* noop */ }
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });
  }
  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
      const err = new Error('too_large');
      err.statusCode = 413;
      throw err;
    }
    if (!raw.trim()) return {};
    try { return JSON.parse(raw); } catch (e) {
      const err = new Error('invalid_json');
      err.statusCode = 400;
      throw err;
    }
  }
  if (Buffer.isBuffer(raw)) {
    if (raw.length > MAX_BODY_BYTES) {
      const err = new Error('too_large');
      err.statusCode = 413;
      throw err;
    }
    try { return raw.length ? JSON.parse(raw.toString('utf8')) : {}; } catch (e) {
      const err = new Error('invalid_json');
      err.statusCode = 400;
      throw err;
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    const err = new Error('invalid_json');
    err.statusCode = 400;
    throw err;
  }
  return raw;
}

module.exports = {
  LOBBY_PATH, USER_TTL_MS, ROOM_TTL_MS, SKIP_FRESH_MS, CHAT_KEEP, CHAT_RETURN, CHAT_TTL_MS,
  MAX_BODY_BYTES, MEM_TTL_MS, USE_REDIS,
  emptyDoc, normalizeDoc, strongEtag,
  readJson, readCached, dropMem, transact, transactAt, putJson, isConflictError,
  send, fail, methodNotAllowed, clientIp, rateLimit, readJsonBody,
};
