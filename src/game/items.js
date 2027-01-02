// 같이 테트리스 — 아이템전: 획득 · 사용 · 조준(targetSel) · 공격 적용
import { COLS, ROWS, ITEMS, BAG, swirlRows, bombExplode, TIME_BOMB_MS, TIME_BOMB_BOOST_MS, plantTimeBomb, clearBottomRows } from '../config.js';
import { S, ui, hooks, say } from '../state.js';
import { can, unstick } from './board.js';
import { isEnemy, isShare, teamOf, captainOf } from './team.js';
import { sfx, buzz } from '../audio/sfx.js';

export function gainItem(id) {
  const G = S.G;
  if (!G || !ITEMS[id]) return;
  if (G.inv.length >= BAG) { say('가방이 가득 찼어요'); return; }
  G.inv.push(id); say('획득: ' + ITEMS[id].name); sfx('item');
}
export function clearBottom(k) {
  const G = S.G;
  const defused = clearBottomRows(G, k);          // 블록·아이템·시한폭탄을 함께 지운다
  if (defused.length) {
    const c = defused[defused.length - 1];
    G.tbHit = { x: c[0], y: c[1], at: G.clock };
    sfx('tbdefuse'); buzz(20);
    if (ui.fx && ui.fx.tbDefuse) ui.fx.tbDefuse(c[0], c[1]);
  }
  return defused;
}
export function aliveRivals() {
  const live = S.nroom || S.botOn ? S.others : [];
  // 팀전: 상대 팀만. 합동보드: 상대 팀마다 판을 관리하는 대표 한 명
  return live.filter((o) => o.r === S.round && o.st === 'play' && isEnemy(o.peer) && (!isShare() || captainOf(teamOf(o.peer)) === o.peer));
}
// 공격 아이템 발사: 로그 기록 + (발사 측) 슬롯→상대 카드로 날아가는 빔·착탄 이펙트 + 봇 전달
export function sendItem(id, target, boost, slotIdx, delay) {
  const G = S.G;
  G.itSeq++;
  G.itLog.push({ i: G.itSeq, k: id, t: target.peer, x: boost ? 1 : 0 });
  if (G.itLog.length > 8) G.itLog.shift();
  const label = ITEMS[id].name + (boost ? ' 콤보' : '');
  let flying = false;
  if (ui.fx && ui.fx.fire) {
    flying = ui.fx.fire(slotIdx, target.peer, id, boost, delay || 0, () => { if (ui.flashCard) ui.flashCard(target.peer, label); });
  }
  if (!flying) ui.flashCard(target.peer, label);
  if (S.botOn && target.peer === 'bot' && hooks.botReceiveItem) hooks.botReceiveItem(id, boost);
}
export function flushItems() { const G = S.G; if (S.nroom && G) S.nroom.presence({ it: { r: S.round, l: G.itLog.slice() } }).catch(() => {}); }
export function fireOne(i, target) {
  const G = S.G;
  const id = G.inv[i];
  if (!id) return;
  sendItem(id, target, false, i, 0); flushItems(); sfx('use');
  G.inv.splice(i, 1);
  say(ITEMS[id].name + '! → ' + target.name);
}
export function useItem(i) {
  if (!can() || S.G.mode !== 'item') return;
  const G = S.G;
  const id = G.inv[i];
  if (!id) return;
  S.armedAll = false;
  if (ITEMS[id].kind === 'atk') {
    const alive = aliveRivals();
    if (!alive.length) { S.armed = -1; say('공격할 상대가 없어요'); return; }
    if (alive.length === 1) { S.armed = -1; fireOne(i, alive[0]); return; }
    if (S.armed === i) { S.armed = -1; say('조준을 취소했어요'); }
    else { S.armed = i; if (!(ui.usePicker && ui.usePicker())) say('누구에게 보낼까요? 상대 화면을 누르세요'); }   // 휴대폰은 이름표가 바로 뜨므로 안내 말풍선 없음
    return;
  }
  // ---- 자가 아이템 ----
  if (id === 6) {                                   // 청소: 아래 두 줄 제거 + 스윕 섬광·파편·사운드
    const defused = clearBottom(2);
    say(defused.length ? '청소! 시한폭탄 해체!' : '청소!');
    if (ui.fx && ui.fx.sweep) ui.fx.sweep();
  } else if (id === 7) {                             // 방패: 푸른 에너지 막
    G.fx.shield = true; say('방패 준비!');
    if (ui.fx && ui.fx.shieldOn) ui.fx.shieldOn();
  } else if (id === 8) {                             // 감속
    G.fx.slow = G.clock + 8000; say('감속!');
    if (ui.fx && ui.fx.cast) ui.fx.cast(8);
  } else if (id === 11) {                            // 일자러시: 다음 블록 3개를 모두 I 블록으로
    for (let k = 0; k < 3; k++) if (G.queue[k]) G.queue[k] = Object.assign({}, G.queue[k], { t: 0, bomb: 0 });
    S.prevDirty = true; say('일자러시!');
    if (ui.fx && ui.fx.rush) ui.fx.rush();
  } else if (id === 12) {                            // 폭탄블록: 지금(없으면 다음) 블록에 폭탄 속성
    if (G.cur) G.cur.bomb = 1;
    else if (G.queue[0]) G.queue[0] = Object.assign({}, G.queue[0], { bomb: 1 });
    say('폭탄블록!');
    if (ui.fx && ui.fx.fuse) ui.fx.fuse();
  }
  G.inv.splice(i, 1);
  S.armed = -1;
}
export function fireAll() {
  if (!can() || S.G.mode !== 'item') return;
  const G = S.G;
  const idx = [];
  G.inv.forEach((id, i) => { if (ITEMS[id].kind === 'atk') idx.push(i); });
  if (!idx.length) { say('쓸 수 있는 공격 아이템이 없어요'); return; }
  const alive = aliveRivals();
  if (!alive.length) { say('공격할 상대가 없어요'); return; }
  const target = alive.length === 1 ? alive[0] : alive.find((o) => o.peer === S.targetSel);
  if (!target) {
    // 휴대폰: 화면 위까지 손을 올리지 않게 아이템 칸 자리에서 상대를 고른다
    if (ui.usePicker && ui.usePicker()) {
      S.armed = -1; S.armedAll = !S.armedAll;
    } else say('먼저 상대 화면을 눌러 조준하세요');
    return;
  }
  S.armedAll = false;
  const boost = idx.length >= 3;
  idx.forEach((i, k) => sendItem(G.inv[i], target, boost, i, k * 70));
  flushItems();
  G.inv = G.inv.filter((id) => ITEMS[id].kind !== 'atk');
  S.armed = -1; sfx('use');
  say((boost ? '한방 콤보! ×' : '한방 ×') + idx.length + ' → ' + target.name);
}
export function rivalTap(peer) {
  const o = S.others.find((x) => x.peer === peer);
  if (!o) return;
  if (S.state === 'watch') { if (o.st === 'play') { S.watchPeer = peer; S.targetSel = peer; ui.renderRail(); ui.renderPbar(); } return; }
  if (S.state === 'play' && !isEnemy(peer)) { say('우리 편이에요'); return; }
  if (S.armedAll && can() && S.G.mode === 'item') {
    if (!(o.r === S.round && o.st === 'play')) { say('이미 탈락한 상대예요'); return; }
    S.targetSel = peer; fireAll(); ui.renderRail();
    return;
  }
  if (S.armed >= 0 && can() && S.G.mode === 'item') {
    if (!(o.r === S.round && o.st === 'play')) { say('이미 탈락한 상대예요'); return; }
    const i = S.armed; S.armed = -1; S.targetSel = peer;
    fireOne(i, o); ui.renderRail();
    return;
  }
  S.targetSel = S.targetSel === peer ? null : peer;
  if (S.targetSel) say(o.name + ' 조준');
  ui.renderRail();
}
export function cancelAim() { S.armed = -1; S.armedAll = false; }
export function applyAttack(id, from, boost, fromPeer) {
  const G = S.G;
  if (!G || !ITEMS[id]) return;
  if (G.fx.shield) {
    G.fx.shield = false; G.fx.shieldFlash = G.clock + 700;
    say('방패로 막았어요!'); sfx('shield', { block: true });
    if (ui.fx && ui.fx.shieldBlock) ui.fx.shieldBlock();
    return;
  }
  const m = boost ? 1.5 : 1;
  if (id === 1) { G.pend = Math.min(14, G.pend + (boost ? 5 : 3)); if (fromPeer) G.pendFrom = fromPeer; }
  else if (id === 2) G.fx.fast = G.clock + 8000 * m;
  else if (id === 3) G.fx.rev = G.clock + 8000 * m;
  else if (id === 4) { G.fx.fog = G.clock + 6000 * m; G.fx.fogT0 = G.clock; }
  else if (id === 5) { const n = boost ? 5 : 3; for (let i = 0; i < n; i++) G.queue[i] = { t: i % 2 ? 4 : 3, it: 0, ci: 0 }; S.prevDirty = true; }
  else if (id === 9) { swirlRows(G.board, G.items, G.tbs); unstick(); G.fx.swirl = G.clock + 900; S.prevDirty = true; }
  else if (id === 10) G.fx.lockRot = G.clock + 6000 * m;
  else if (id === 13) {                             // 시한폭탄: 상대 블록 칸에 심는다(기본 10초·콤보 7초)
    const ms = boost ? TIME_BOMB_BOOST_MS : TIME_BOMB_MS;
    const cell = plantTimeBomb(G.board, G.items, G.tbs, G.clock + ms);
    if (cell) {
      G.tbHit = { x: cell[0], y: cell[1], until: G.clock + ms, at: G.clock };
      if (ui.fx && ui.fx.tbPlant) ui.fx.tbPlant(cell[0], cell[1]);
    }
  }
  sfx('hit'); buzz([50, 30, 50]);
  if (ui.fx && ui.fx.boardHit) ui.fx.boardHit(id, boost);
  say(from + '의 ' + ITEMS[id].name + (boost ? ' 콤보!' : '!'));
}
export function handleItems() {
  if (S.state !== 'play' || !S.G || S.G.mode !== 'item') return;
  for (const o of S.others) {
    const a = o.it;
    if (!a || a.r !== S.round || !Array.isArray(a.l)) continue;
    let top = S.seenIt[o.peer] || 0;
    const fresh = a.l.slice(-8).filter((e) => e && typeof e === 'object' && (e.i | 0) > top).sort((p, q) => p.i - q.i);
    for (const e of fresh) {
      top = Math.max(top, e.i | 0);
      const k = e.k | 0;
      if (e.t === S.myPeer && k >= 1 && ITEMS[k] && ITEMS[k].kind === 'atk') applyAttack(k, o.name, e.x === 1, o.peer);
    }
    S.seenIt[o.peer] = top;
  }
}

// 봇·테스트에서도 같은 규칙을 쓰도록 다시 내보낸다
export { swirlRows, bombExplode };
hooks.gainItem = gainItem;
// 테스트·다른 모듈에서 같은 경로를 쓰도록 노출
hooks.applyAttack = applyAttack; hooks.useItem = useItem; hooks.fireOne = fireOne; hooks.fireAll = fireAll; hooks.sendItem = sendItem;
