'use strict';
/* 같이 테트리스 — 전체 랭킹 API (온라인 전적)
 *
 *   GET  /api/leaderboard?uid=<uid>
 *        → { ok, now, rev, solo:[{rank,n,s,l,m,me}], multi:[{rank,n,w,s,me}], me:{ solo:{s,l,rank,m}|null, multi:{w,s,rank}|null } }
 *        저장하지 않는다(2초 인프로세스 캐시로 Redis GET 횟수 절감).
 *
 *   POST /api/leaderboard  { uid, n, kind:'solo'|'multi', score, lines, mode, win }
 *        → GET 과 같은 스냅샷.
 *        클라이언트는 게임 종료 시 솔로 최고점 갱신 / 멀티 승리·최고점 갱신 때만 POST 한다.
 *        개선이 없으면 transactAt 이 변화 없는 저장을 생략한다(Redis 명령 절약).
 *
 * 영구 저장: Upstash Redis 키 together-tetris/leaderboard-v1.json (예전 Blob pathname 그대로)
 *   { v:1, rev, updatedAt, solo:[{u,n,s,l,m,at}], multi:[{u,n,w,s,at}] }  (상위 TOP_KEEP 명만 보관)
 *   u(uid)는 저장만 하고 응답에는 내 항목 여부(me)만 담는다.
 */
const S = require('./_lib/lobby-store');

const LB_PATH = 'together-tetris/leaderboard-v1.json';
const UID_RE = /^[a-z0-9_-]{8,32}$/;
const TOP_KEEP = 50;
const TOP_RETURN = 20;
const MAX_SCORE = 9999999;
const MEM_TTL_MS = 2000;

let mem = { doc: null, ts: 0 };

function emptyLb() { return { v: 1, rev: 0, updatedAt: null, solo: [], multi: [] }; }
function normalize(data) {
  const d = data && typeof data === 'object' && !Array.isArray(data) ? data : emptyLb();
  if (typeof d.rev !== 'number') d.rev = 0;
  if (!Array.isArray(d.solo)) d.solo = [];
  if (!Array.isArray(d.multi)) d.multi = [];
  d.solo = d.solo.filter((e) => e && typeof e === 'object' && typeof e.u === 'string');
  d.multi = d.multi.filter((e) => e && typeof e === 'object' && typeof e.u === 'string');
  return d;
}
function cleanText(raw, max) {
  if (raw === undefined || raw === null || typeof raw !== 'string') return '';
  let s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return Array.from(s).slice(0, max).join('');
}
const cleanName = (raw) => cleanText(raw, 10) || '친구';
function clampInt(raw, min, max, dflt) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, Math.round(n)));
}
function sortLb(d) {
  d.solo.sort((a, b) => (b.s - a.s) || (a.at - b.at));
  d.multi.sort((a, b) => (b.w - a.w) || (b.s - a.s) || (a.at - b.at));
  if (d.solo.length > TOP_KEEP) d.solo.length = TOP_KEEP;
  if (d.multi.length > TOP_KEEP) d.multi.length = TOP_KEEP;
}
function view(d, uid, now) {
  const solo = d.solo.slice(0, TOP_RETURN).map((e, i) => ({ rank: i + 1, n: cleanName(e.n), s: e.s | 0, l: e.l | 0, m: e.m === 'item' ? 'item' : 'classic', me: e.u === uid }));
  const multi = d.multi.slice(0, TOP_RETURN).map((e, i) => ({ rank: i + 1, n: cleanName(e.n), w: e.w | 0, s: e.s | 0, me: e.u === uid }));
  const me = { solo: null, multi: null };
  if (uid) {
    const si = d.solo.findIndex((e) => e.u === uid);
    if (si >= 0) me.solo = { s: d.solo[si].s | 0, l: d.solo[si].l | 0, rank: si + 1, m: d.solo[si].m === 'item' ? 'item' : 'classic' };
    const mi = d.multi.findIndex((e) => e.u === uid);
    if (mi >= 0) me.multi = { w: d.multi[mi].w | 0, s: d.multi[mi].s | 0, rank: mi + 1 };
  }
  return { ok: true, now, rev: d.rev | 0, solo, multi, me };
}
async function readCached() {
  const now = Date.now();
  if (mem.doc && now - mem.ts < MEM_TTL_MS) return mem.doc;
  const { data } = await S.readJson(LB_PATH, emptyLb);
  const d = normalize(data);
  mem = { doc: d, ts: Date.now() };
  return d;
}

function handleGet(req, res, ip) {
  const rl = S.rateLimit('lb-get:' + ip, 120, 60 * 1000);
  if (!rl.ok) return S.fail(res, 429, '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', { 'Retry-After': String(rl.retryAfter) });
  const q = req.query && typeof req.query === 'object' ? req.query : {};
  const uid = typeof q.uid === 'string' && UID_RE.test(q.uid) ? q.uid : '';
  return readCached().then((d) => { S.send(res, 200, view(d, uid, Date.now())); })
    .catch(() => S.fail(res, 500, '랭킹을 불러오지 못했습니다.'));
}

function handlePost(req, res, ip) {
  const rl = S.rateLimit('lb-post:' + ip, 40, 60 * 1000);
  if (!rl.ok) return S.fail(res, 429, '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.', { 'Retry-After': String(rl.retryAfter) });
  return S.readJsonBody(req).then((body) => {
    const uid = body && typeof body.uid === 'string' ? body.uid : '';
    if (!UID_RE.test(uid)) return S.fail(res, 400, '사용자 식별자가 올바르지 않습니다.');
    const kind = body.kind === 'multi' ? 'multi' : body.kind === 'solo' ? 'solo' : '';
    if (!kind) return S.fail(res, 400, '알 수 없는 랭킹 종류입니다.');
    const name = cleanName(body.n);
    const score = clampInt(body.score, 0, MAX_SCORE, 0);
    const lines = clampInt(body.lines, 0, 1000000, 0);
    const mode = body.mode === 'item' ? 'item' : 'classic';
    const win = body.win === true || body.win === 1;
    if (kind === 'solo' && score <= 0) return S.fail(res, 400, '기록할 점수가 없습니다.');
    if (kind === 'multi' && !win && score <= 0) return S.fail(res, 400, '기록할 전적이 없습니다.');

    const now = Date.now();
    return S.transactAt(LB_PATH, emptyLb, (data) => {
      const d = normalize(data);
      const list = kind === 'solo' ? d.solo : d.multi;
      let e = list.find((x) => x.u === uid);
      if (!e) {
        e = kind === 'solo' ? { u: uid, n: name, s: 0, l: 0, m: mode, at: now } : { u: uid, n: name, w: 0, s: 0, at: now };
        list.push(e);
      }
      e.n = name;
      if (kind === 'solo') {
        if (score > (e.s | 0)) { e.s = score; e.l = lines; e.m = mode; e.at = now; }
      } else {
        let improved = false;
        if (win) { e.w = Math.min(999999, (e.w | 0) + 1); improved = true; }
        if (score > (e.s | 0)) { e.s = score; improved = true; }
        if (improved) e.at = now;   // 개선이 없으면 at 도 바꾸지 않는다 → 내용이 같아 transactAt 이 저장을 생략
      }
      sortLb(d);
      return { snapshot: view(d, uid, now) };
    }).then(({ result, data }) => {
      mem = { doc: normalize(data), ts: Date.now() };
      S.send(res, 200, result.snapshot);
    });
  }).catch((e) => {
    const status = e && e.statusCode ? e.statusCode : 500;
    const msg = status === 413 ? '요청 본문이 너무 큽니다.'
      : status === 400 ? '요청 형식이 올바르지 않습니다.'
      : '랭킹 저장 중 오류가 발생했습니다.';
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
module.exports.LB_PATH = LB_PATH; // 테스트/문서용
