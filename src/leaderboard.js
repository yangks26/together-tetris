// 같이 테트리스 — 기기 전적(localStorage) + 온라인 전체 랭킹(/api/leaderboard)
// · 기록 갱신/승리 때만 POST 해서 Vercel Blob 무료 한도(Advanced 쓰기 2,000/월)를 아낀다.
import { lsGet, lsSet, cleanName } from './config.js';
import { S, el, ui, hooks } from './state.js';
import { uid } from './net/lobby.js';

const STATS_KEY = 'tt-stats-v1';
const LB_API = '/api/leaderboard';

export function loadStats() {
  const d = { games: 0, wins: 0, botWins: 0, best: 0, maxCombo: 0, multiGames: 0, multiWins: 0, multiBest: 0 };
  try {
    const raw = JSON.parse(lsGet(STATS_KEY) || '{}');
    if (raw && typeof raw === 'object') for (const k of Object.keys(d)) d[k] = Math.max(0, Number(raw[k]) || 0);
  } catch (e) {}
  return d;
}
function saveStats(st) { lsSet(STATS_KEY, JSON.stringify(st)); }

export function renderStats() {
  const st = loadStats();
  const best = Math.max(st.best, Number(lsGet('tt-best')) || 0);
  if (!st.games && !best) el.bestNote.textContent = '아직 경기 기록이 없어요 · 첫 판을 시작해 보세요';
  else el.bestNote.textContent = '내 전적 · 총 ' + st.games.toLocaleString('ko-KR') + '경기 · 멀티 ' + st.multiWins + '승 · 최고 '
    + best.toLocaleString('ko-KR') + '점 · 최대 콤보 ' + st.maxCombo;
  renderMySummary();
}

// 랭킹 탭 상단 요약 카드: 내 순위 · 최고 점수 · 플레이/승률 (불러온 랭킹과 기기 전적만 사용)
function renderMySummary() {
  const st = loadStats();
  const me = S.rankData && S.rankData.me && S.rankData.me.solo;
  const best = Math.max(st.best, me ? (me.s | 0) : 0);
  const set = (id, text) => { const e = document.getElementById(id); if (e) e.textContent = text; };
  set('myRank', me && me.rank ? me.rank + '위' : '-');
  set('myBest', best.toLocaleString('ko-KR'));
  set('myGames', st.games.toLocaleString('ko-KR') + '판');
  const rate = st.multiGames ? Math.round((st.multiWins / st.multiGames) * 100) + '%' : '';
  set('myWinRate', rate ? '승률 ' + rate : (st.games ? '멀티 승률 -' : '기록 없음'));
}

function postRecord(payload) {
  try {
    fetch(LB_API, {
      method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ uid, n: cleanName(S.name) }, payload))
    }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.ok) { S.rankData = null; if (typeof ui.onRankUpdated === 'function') ui.onRankUpdated(); } }).catch(() => {});
  } catch (e) {}
}

// 라운드가 끝날 때(engine.endRound) 호출 — 전적 저장 + 조건부로 온라인 랭킹 등록
function onRoundEnd() {
  if (!S.G) return;
  const G = S.G;
  const round = S.round;
  const online = !!S.nroom && S.others.some((o) => o.r === round);
  const bot = !online && S.botOn;
  const st = loadStats();
  if (G.variant !== 'classic') {   // 새 모드는 랭킹·최고점과 섞지 않고 모드별 기록만 남긴다
    st.games += 1;
    if (G.maxCombo > st.maxCombo) st.maxCombo = G.maxCombo;
    saveStats(st);
    const key = 'tt-best-' + G.variant, prev = Number(lsGet(key)) || 0;
    let fresh = false;
    if (G.variant === 'sprint') { if (G.done && (!prev || G.clock < prev)) { lsSet(key, String(Math.round(G.clock))); fresh = true; } }
    else if (G.score > prev) { lsSet(key, String(G.score)); fresh = true; }
    if (el.overStats) el.overStats.textContent = fresh ? '이 모드 최고 기록 갱신!' : '';
    if (typeof ui.updateBest === 'function') ui.updateBest();
    return;
  }
  const prevBest = st.best, prevMultiBest = st.multiBest;
  st.games += 1;
  if (G.score > st.best) st.best = G.score;
  if (G.maxCombo > st.maxCombo) st.maxCombo = G.maxCombo;
  let posted = '';
  if (online) {
    st.multiGames += 1;
    if (G.win) st.multiWins += 1;
    if (G.score > st.multiBest) st.multiBest = G.score;
    const key = 'm:' + round;
    if (round && !S.rankPosted.has(key) && (G.win || G.score > prevMultiBest)) {
      S.rankPosted.add(key);
      postRecord({ kind: 'multi', win: !!G.win, score: G.score, lines: G.lines, mode: G.mode });
      posted = '멀티 랭킹에 기록했어요';
    }
  } else if (bot) {
    if (G.win) st.botWins += 1;
  } else if (G.score > 0 && G.score > prevBest) {
    postRecord({ kind: 'solo', score: G.score, lines: G.lines, mode: G.mode });
    posted = '솔로 랭킹에 기록했어요';
  }
  saveStats(st);
  const s = el.overStats;
  if (s) {
    const parts = [];
    if (G.score > prevBest && G.score > 0) parts.push('최고 점수 갱신!');
    if (online) parts.push('멀티 ' + st.multiWins + '승');
    parts.push('총 ' + st.games.toLocaleString('ko-KR') + '경기');
    if (st.maxCombo) parts.push('최대 콤보 ' + st.maxCombo);
    if (posted) parts.push(posted);
    s.textContent = parts.join(' · ');
  }
  if (typeof ui.updateBest === 'function') ui.updateBest();
}

async function fetchLeaderboard() {
  try {
    const r = await fetch(LB_API + '?uid=' + encodeURIComponent(uid), { cache: 'no-store' });
    if (!r.ok) throw new Error('http_' + r.status);
    const j = await r.json();
    if (!j || !j.ok) throw new Error('bad');
    S.rankData = j;
    return j;
  } catch (e) { S.rankData = null; return null; }
}

function rankRow(rank, name, mainText, subText, me) {
  const li = document.createElement('li');
  const rk = document.createElement('span'); rk.className = 'rk'; rk.textContent = String(rank);
  const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = name + (me ? ' (나)' : '');
  const sc = document.createElement('span'); sc.className = 'sc'; sc.textContent = mainText;
  const tg = document.createElement('span'); tg.className = 'tag' + (rank === 1 ? ' win' : ''); tg.textContent = subText;
  li.append(rk, nm, sc, tg);
  return li;
}

function renderRank() {
  const j = S.rankData;
  const tab = S.rankTab;
  Array.from(el.rkTabs.children).forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  renderMySummary();
  if (!j) {
    el.rkNote.textContent = '랭킹을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.';
    el.rkList.replaceChildren();
    el.rkMine.textContent = '';
    return;
  }
  const solo = Array.isArray(j.solo) ? j.solo : [];
  const multi = Array.isArray(j.multi) ? j.multi : [];
  const rows = [];
  if (tab === 'multi') {
    el.rkNote.textContent = '온라인 멀티 승수 순위 (동률이면 최고 점수 순) · 상위 ' + multi.length + '명';
    multi.forEach((e, i) => rows.push(rankRow(i + 1, cleanName(e.n), (e.w | 0) + '승', (e.s | 0).toLocaleString('ko-KR') + '점', e.me)));
    const me = j.me && j.me.multi;
    el.rkMine.textContent = me ? '내 기록: ' + (me.w | 0) + '승 · 최고 ' + (me.s | 0).toLocaleString('ko-KR') + '점 · ' + (me.rank | 0) + '위' : '아직 온라인 멀티 승리가 없어요. 방을 만들고 친구와 겨뤄 보세요.';
  } else {
    const mode = tab === 'item' ? 'item' : 'classic';
    const mean = mode === 'item' ? '아이템전' : '기본전';
    const list = solo.filter((e) => (e.m === 'item' ? 'item' : 'classic') === mode);
    el.rkNote.textContent = mean + ' 최고 점수 순위 · 상위 ' + list.length + '명';
    list.forEach((e, i) => rows.push(rankRow(i + 1, cleanName(e.n), (e.s | 0).toLocaleString('ko-KR') + '점', (e.l | 0) + '줄', e.me)));
    const me = j.me && j.me.solo;
    if (me) el.rkMine.textContent = '내 기록: ' + (me.s | 0).toLocaleString('ko-KR') + '점 · ' + (me.l | 0) + '줄 · ' + (me.rank | 0) + '위 (' + (me.m === 'item' ? '아이템전' : '기본전') + ')';
    else el.rkMine.textContent = '아직 ' + mean + ' 기록이 없어요. 혼자 모드에서 최고 점수를 갱신해 보세요.';
  }
  if (!rows.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = tab === 'multi' ? '아직 멀티 기록이 없어요. 첫 승리의 주인공이 되어 보세요!' : '아직 이 모드 기록이 없어요. 첫 번째 기록의 주인공이 되어 보세요!';
    el.rkList.replaceChildren(li);
    el.rkMine.textContent = '';
  } else el.rkList.replaceChildren(...rows);
}

export async function openRank() {
  S.rankData = null;
  if (ui.isWide && ui.isWide()) {
    const host = document.getElementById('rkHost');
    const card = document.getElementById('mrankIn');
    if (host && card && card.parentNode !== host) host.appendChild(card);
    ui.showPanel('rank');
    el.rkNote.textContent = '불러오는 중…';
    el.rkList.replaceChildren();
    el.rkMine.textContent = '';
    renderRank();
    await fetchLeaderboard();
    renderRank();
  } else {
    if (ui.setMtab) ui.setMtab('rank');
  }
}
export function showRank(refresh) {
  if (refresh || !S.rankData) return fetchLeaderboard().then(renderRank);
  renderRank();
}

export function initLeaderboard() {
  S.rankTab = S.selMode === 'item' ? 'item' : 'classic';
  hooks.onRoundEnd = onRoundEnd;
  ui.updateBest = renderStats;
  ui.openRank = openRank;
  ui.showRank = showRank;
  ui.renderRank = renderRank;
  ui.syncRankMode = (mode) => {
    if (S.rankTab !== 'multi') S.rankTab = mode === 'item' ? 'item' : 'classic';
    renderRank();
  };
  ui.onRankUpdated = () => {
    const rankVisible = (el.pMenu && !el.pMenu.hidden && el.pMenu.dataset.mtab === 'rank') || !el.pRank.hidden;
    if (S.state === 'menu' && rankVisible) { S.rankData = null; fetchLeaderboard().then(renderRank); }
  };
  el.btnRank.addEventListener('click', () => { openRank(); });
  el.btnRankClose.addEventListener('click', () => {
    const card = document.getElementById('mrankIn');
    const pane = document.querySelector('#pMenu .mrank');
    if (card && pane && card.parentNode !== pane) pane.insertBefore(card, pane.firstChild);
    ui.showPanel('menu');
  });
  Array.from(el.rkTabs.children).forEach((b) => b.addEventListener('click', () => {
    const t = b.dataset.tab;
    if (t === 'multi') S.rankTab = 'multi';
    else { S.rankTab = t === 'item' ? 'item' : 'classic'; S.selMode = S.rankTab; lsSet('tt-mode', S.selMode); if (ui.syncMode) ui.syncMode(); }
    if (!S.rankData) fetchLeaderboard().then(renderRank); else renderRank();
  }));
  renderStats();
}
