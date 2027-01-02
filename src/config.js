// 같이 테트리스 — 상수 · 피스/회전 · 아이템 · 공용 유틸 (의존성 없음)

export const ROWS = 20;
export let COLS = 10;                 // 합동보드는 14칸 — 가져다 쓰는 모듈에도 바로 반영된다(라이브 바인딩)
export const setCols = (n) => { COLS = n === 14 ? 14 : 10; };
const rootCss = getComputedStyle(document.documentElement);
export const tok = (n) => rootCss.getPropertyValue(n).trim();
export const COLORS = [null, tok('--p-i'), tok('--p-o'), tok('--p-t'), tok('--p-s'), tok('--p-z'), tok('--p-j'), tok('--p-l'), tok('--p-g')];
export const WELL = tok('--well'), GRID = tok('--grid'), ACCENT = tok('--accent');
export const dpr = Math.min(window.devicePixelRatio || 1, 3);

// 빌드 버전 — version.json 의 v 와 같아야 새 버전 알림이 동작한다 (tests/build_manifest.py 가 맞춘다)
export const BUILD = '20270103-0055';

// ---------- storage helpers ----------
export const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

// ---------- pieces ----------
export const TYPES = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'];
export const BASE = {
  I: [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]],
  O: [[1,1],[1,1]],
  T: [[0,1,0],[1,1,1],[0,0,0]],
  S: [[0,1,1],[1,1,0],[0,0,0]],
  Z: [[1,1,0],[0,1,1],[0,0,0]],
  J: [[1,0,0],[1,1,1],[0,0,0]],
  L: [[0,0,1],[1,1,1],[0,0,0]]
};
export const rotCW = (m) => { const n = m.length, r = []; for (let y = 0; y < n; y++) { r.push([]); for (let x = 0; x < n; x++) r[y].push(m[n - 1 - x][y]); } return r; };
export const SHAPES = TYPES.map((t) => { const a = [BASE[t]]; for (let i = 1; i < 4; i++) a.push(rotCW(a[i - 1])); return a; });
// Super Rotation System wall kicks (written with y pointing up, flipped when used)
export const SRS_JLSTZ = { '01': [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]], '10': [[0,0],[1,0],[1,-1],[0,2],[1,2]], '12': [[0,0],[1,0],[1,-1],[0,2],[1,2]], '21': [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],
  '23': [[0,0],[1,0],[1,1],[0,-2],[1,-2]], '32': [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]], '30': [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]], '03': [[0,0],[1,0],[1,1],[0,-2],[1,-2]] };
export const SRS_I = { '01': [[0,0],[-2,0],[1,0],[-2,-1],[1,2]], '10': [[0,0],[2,0],[-1,0],[2,1],[-1,-2]], '12': [[0,0],[-1,0],[2,0],[-1,2],[2,-1]], '21': [[0,0],[1,0],[-2,0],[1,-2],[-2,1]],
  '23': [[0,0],[2,0],[-1,0],[2,1],[-1,-2]], '32': [[0,0],[-2,0],[1,0],[-2,-1],[1,2]], '30': [[0,0],[1,0],[-2,0],[1,-2],[-2,1]], '03': [[0,0],[-1,0],[2,0],[-1,2],[2,-1]] };
export const COMBO_ATK = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5];

// item mode: one cell of some pieces carries an item; clearing that cell's row earns it
export const ITEMS = [null,
  { name: '쓰레기', ch: '쓰', color: '#f0504d', kind: 'atk', desc: '상대 판에 방해 줄 3개를 보내요.' },
  { name: '가속', ch: '속', color: '#f0504d', kind: 'atk', desc: '상대 블록이 8초 동안 3배 빨리 떨어져요.' },
  { name: '반전', ch: '반', color: '#f0504d', kind: 'atk', desc: '상대 좌우 조작이 8초 동안 뒤집혀요.' },
  { name: '먹물', ch: '먹', color: '#f0504d', kind: 'atk', desc: '상대의 쌓인 블록이 6초 동안 가려져요.' },
  { name: '나쁜블록', ch: '나', color: '#f0504d', kind: 'atk', desc: '상대의 다음 블록 3개가 S, Z로 바뀌어요.' },
  { name: '청소', ch: '청', color: '#3d8bff', kind: 'self', desc: '내 판 아래 두 줄을 지워요. 그 줄의 아이템은 사라져요.' },
  { name: '방패', ch: '방', color: '#3d8bff', kind: 'self', desc: '다음에 오는 공격 아이템 하나를 막아요.' },
  { name: '감속', ch: '감', color: '#3d8bff', kind: 'self', desc: '내 블록이 8초 동안 느리게 떨어져요.' },
  { name: '회오리', ch: '회', color: '#f0504d', kind: 'atk', desc: '상대 보드에 쌓인 줄의 블록 배치를 무작위로 뒤섞어요.' },
  { name: '회전잠금', ch: '잠', color: '#f0504d', kind: 'atk', desc: '상대가 6초 동안 블록을 회전할 수 없어요.' },
  { name: '일자러시', ch: '일', color: '#3d8bff', kind: 'self', desc: '내 다음 블록 3개가 모두 일자(I) 블록으로 바뀌어요.' },
  { name: '폭탄블록', ch: '폭', color: '#3d8bff', kind: 'self', desc: '지금 블록에 폭탄을 달아 착지하는 순간 주변 3×3을 폭발시켜요.' },
  { name: '시한폭탄', ch: '시', color: '#ff3b30', kind: 'atk', desc: '상대 블록 칸에 시한폭탄을 심어요. 시간 안에 그 줄을 지우지 못하면 2줄이 올라와요.' }
];
// 가중치(합 140): 공격 92 · 자가 48 — 신규 4종에 10씩, 시한폭탄(13)에 10 배분
export const ITEM_W = [0, 18, 12, 12, 10, 10, 12, 10, 6, 10, 10, 10, 10, 10];
export const BAG = 5;

// 시한폭탄(13): 타이머(ms)와 병행 배열(tbs) 공용 헬퍼 — 사람 보드(G)와 봇 보드(B)가 같은 규칙을 쓴다.
export const TIME_BOMB_ID = 13;
export const TIME_BOMB_MS = 10000;        // 기본 카운트다운 10초
export const TIME_BOMB_BOOST_MS = 7000;   // 콤보 부스트 7초
export const newTbs = () => Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
// 시한폭탄을 심을 블록 칸을 고른다: 빈 칸이 적어 곧 지울 수 있는 줄 우선, 바닥 두 줄은 살짝 후순위,
// 이미 폭탄·아이템이 있는 칸은 피한다. 지울 만한 칸이 없으면 null.
export function findBombCell(board, tbs, items) {
  const cands = [];
  for (let y = 0; y < ROWS; y++) {
    let filled = 0, empties = 0;
    for (let x = 0; x < COLS; x++) { if (board[y][x]) filled++; else empties++; }
    if (!filled || !empties) continue;             // 빈 줄 · 꽉 찬 줄은 제외
    const low = y >= ROWS - 2 ? 7 : 0;
    for (let x = 0; x < COLS; x++) {
      if (!board[y][x]) continue;
      const hasBomb = !!(tbs && tbs[y] && tbs[y][x]);
      const hasItem = !!(items && items[y][x]);
      cands.push({ x, y, s: empties * 10 + low + (hasBomb ? 1000 : 0) + (hasItem ? 3 : 0) });
    }
  }
  if (!cands.length) return null;
  cands.sort((a, b) => a.s - b.s);
  const best = cands.filter((c) => c.s === cands[0].s);
  const p = best[Math.floor(Math.random() * best.length)];
  return [p.x, p.y];
}
// 블록 칸에 시한폭탄을 심는다(until: 보드 시계 기준 절대 시각 ms). 보드가 완전히 비어 있으면
// 바닥 줄에 회색 블록(8) 1칸을 놓고 그 칸에 심는다. 심은 [x, y] 반환.
export function plantTimeBomb(board, items, tbs, until) {
  let cell = findBombCell(board, tbs, items);
  if (!cell) {
    let empty = true;
    for (let y = 0; y < ROWS && empty; y++) for (let x = 0; x < COLS; x++) if (board[y][x]) { empty = false; break; }
    if (empty) {
      const x = Math.floor(Math.random() * COLS);
      board[ROWS - 1][x] = 8;                      // 바닥 줄 회색 방해 블록 1칸
      cell = [x, ROWS - 1];
    } else {
      for (let y = ROWS - 1; y >= 0 && !cell; y--) for (let x = 0; x < COLS; x++) if (board[y][x] && !(tbs[y] && tbs[y][x])) { cell = [x, y]; break; }
      if (!cell) return null;
    }
  }
  const [x, y] = cell;
  if (!tbs[y]) tbs[y] = new Array(COLS).fill(0);
  tbs[y][x] = until;
  return cell;
}
// 아래 k줄 제거(청소 6): 블록·아이템·시한폭탄을 함께 지우고 해체된 시한폭탄 칸 [x,y] 목록을 돌려준다.
export function clearBottomRows(obj, k) {
  const { board, items, tbs } = obj;
  const defused = [];
  for (let y = ROWS - k; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (tbs && tbs[y] && tbs[y][x]) defused.push([x, y]);
  board.splice(ROWS - k, k); items.splice(ROWS - k, k); if (tbs) tbs.splice(ROWS - k, k);
  for (let i = 0; i < k; i++) { board.unshift(new Array(COLS).fill(0)); items.unshift(new Array(COLS).fill(0)); if (tbs) tbs.unshift(new Array(COLS).fill(0)); }
  return defused;
}

// 회오리(9): 비어 있지 않은 각 줄의 블록·빈칸·아이템(과 시한폭탄)을 한 줄 안에서 무작위로 섞는다(보드·봇 공용).
export function swirlRows(board, items, tbs) {
  let rows = 0;
  for (let y = 0; y < board.length; y++) {
    const row = board[y];
    if (!row.some((v) => v > 0)) continue;
    const pairs = row.map((v, x) => [v, items[y][x] || 0, tbs && tbs[y] ? (tbs[y][x] || 0) : 0]);
    for (let i = pairs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = pairs[i]; pairs[i] = pairs[j]; pairs[j] = t; }
    for (let x = 0; x < row.length; x++) { board[y][x] = pairs[x][0]; items[y][x] = pairs[x][1]; if (tbs && tbs[y]) tbs[y][x] = pairs[x][2]; }
    rows++;
  }
  return rows;
}
// 폭탄블록(12): 중심(cx, cy) 주변 3×3의 블록·아이템·시한폭탄을 제거하고 지워진 블록 수를 돌려준다.
export function bombExplode(board, items, cx, cy, tbs) {
  let removed = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) continue;
    if (board[y][x]) removed++;
    board[y][x] = 0; items[y][x] = 0;
    if (tbs && tbs[y]) tbs[y][x] = 0;
  }
  return removed;
}
export function pickItem(r) {
  let total = 0; for (let i = 1; i < ITEM_W.length; i++) total += ITEM_W[i];
  let x = r * total;
  for (let i = 1; i < ITEM_W.length; i++) { x -= ITEM_W[i]; if (x < 0) return i; }
  return 1;
}
export const MODE_DESC = {
  classic: '줄을 지우면 상대 판에 방해 줄이 쌓여요. 연속으로 지우는 콤보, 4줄 지우기와 T-스핀의 연속(백투백)은 더 많이 보내요.',
  item: '블록 한 칸에 아이템이 숨어 있어요. 그 줄을 지우면 얻고(최대 5개), 칸을 눌러 쓰세요. 상대가 여럿이면 아이템을 누른 뒤 상대 화면을 눌러 보내요. 공격 아이템 3개 이상을 "한방"으로 쓰면 콤보 보너스가 붙어요.'
};

export function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export const MAPS = ['기본맵', '밤하늘', '노을', '숲속', '바다'];
export const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';

export const clampN = (v, a, b, d) => { if (v === null || v === undefined || v === '') return d; v = Number(v); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
export const PS = [0.86, 1, 1.18];
export const REPS = [{ mv: { delay: 230, rate: 85 }, dn: { delay: 160, rate: 60 } }, { mv: { delay: 160, rate: 55 }, dn: { delay: 120, rate: 40 } }, { mv: { delay: 110, rate: 34 }, dn: { delay: 80, rate: 26 } }];
export const SWIPE = [1.3, 0.95, 0.7];
// 아이템 블록: 한 번 나오면 최소 ITEM_GAP개는 일반 블록, 그 뒤 ITEM_CHANCE 확률(평균 12개에 1번꼴)
export const ITEM_CHANCE = 0.12;
export const ITEM_GAP = 4;
export const SPRINT_LINES = 40;
export const ULTRA_MS = 120000;
export const VARIANTS = { classic: '기본', relax: '느긋하게', sprint: '40줄 빨리 지우기', ultra: '2분 점수전' };
export const fmtTime = (ms, tenth) => {
  const t = Math.max(0, ms) / 1000, m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + (tenth ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0'));
};

export const rid = () => Math.random().toString(36).slice(2, 10);
export const rndCode = (n) => { let s = ''; for (let i = 0; i < (n || 4); i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)]; return s; };

const CTRL_RE = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g;
export const cleanTitle = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 14);
export const cleanCode = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
export const cleanChat = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
export const num = (x) => (Number.isFinite(x) ? Math.max(0, Math.min(9999999, x | 0)) : 0);
export function cleanName(s) {
  const t = String(s == null ? '' : s).replace(CTRL_RE, '').trim().slice(0, 10);
  return t || '친구';
}
export function cleanTl(o) {
  const r = Object.create(null);
  if (!o || typeof o !== 'object') return r;
  let n = 0;
  for (const k of Object.keys(o)) {
    if (k.length > 40 || ++n > 40 || k === '__proto__') continue;
    const v = o[k];
    if (Array.isArray(v)) r[k] = [Math.max(0, Math.min(9999, v[0] | 0)), Math.max(0, Math.min(9999, v[1] | 0))];
  }
  return r;
}
