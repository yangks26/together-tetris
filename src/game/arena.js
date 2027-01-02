// 같이 테트리스 — 기사 난투의 규칙(화면·통신 없이 계산만). 각자 자기 기사만 움직이고, 맞았는지도 맞는 쪽이 판정한다.
export const AW = 360, AH = 220, GROUND = AH - 24;
export const ACT = { IDLE: 0, SLASH: 1, LUNGE: 2, GUARD: 3, HURT: 4 };
export const T_INTRO = 2500, T_FIGHT = 25000, T_SHOW = 3200;
const SPEED = 125, JUMP = 320, GRAV = 980, HIT_H = 36;
// wind: 예비 동작, on: 맞는 시간, rec: 빈틈
export const SLASH = { wind: 140, on: 120, rec: 200 };
export const LUNGE = { wind: 380, on: 220, rec: 380, speed: 420 };
const total = (k) => k.wind + k.on + k.rec;
const clampX = (x) => Math.max(16, Math.min(AW - 16, x));

// side 1 은 왼쪽, 2 는 오른쪽에서 시작
export function makeFighter(side, index, hp) {
  const x = side === 1 ? 58 + index * 30 : AW - 58 - index * 30;
  return { x, y: 0, vy: 0, dir: side === 1 ? 1 : -1, hp, max: hp, act: ACT.IDLE, t: 0, n: 0, inv: 0, stun: 0, walk: 0 };
}
export function phase(act, t) {
  const k = act === ACT.SLASH ? SLASH : act === ACT.LUNGE ? LUNGE : null;
  if (!k) return null;
  return t < k.wind ? 'wind' : t < k.wind + k.on ? 'on' : t < total(k) ? 'rec' : null;
}
function gravity(f, dt) {
  if (f.y <= 0 && f.vy <= 0) { f.y = 0; f.vy = 0; return; }
  f.vy -= GRAV * dt / 1000; f.y += f.vy * dt / 1000;
  if (f.y <= 0) { f.y = 0; f.vy = 0; }
}
// input: { left, right, guard } 누르고 있는 동안, { jump, slash, lunge } 누른 순간(여기서 소비)
export function step(f, input, dt) {
  const jump = input.jump, slash = input.slash, lunge = input.lunge;
  input.jump = input.slash = input.lunge = false;
  if (f.hp <= 0) return;
  f.inv = Math.max(0, f.inv - dt);
  const mv = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  f.walk = 0;
  if (f.act === ACT.HURT) {
    f.t += dt; if (f.t >= f.stun) { f.act = ACT.IDLE; f.t = 0; }
  } else if (f.act === ACT.SLASH) {
    f.t += dt;
    if (mv) { f.x = clampX(f.x + mv * SPEED * 0.5 * dt / 1000); f.walk = 1; }
    if (f.t >= total(SLASH)) { f.act = ACT.IDLE; f.t = 0; }
  } else if (f.act === ACT.LUNGE) {
    f.t += dt;
    if (phase(f.act, f.t) === 'on') f.x = clampX(f.x + f.dir * LUNGE.speed * dt / 1000);
    if (f.t >= total(LUNGE)) { f.act = ACT.IDLE; f.t = 0; }
  } else {
    if (input.guard && f.y === 0) { f.act = ACT.GUARD; if (mv) f.dir = mv; }
    else {
      f.act = ACT.IDLE;
      if (mv) { f.dir = mv; f.x = clampX(f.x + mv * SPEED * dt / 1000); f.walk = 1; }
      if (jump && f.y === 0) f.vy = JUMP;
    }
    if (slash || (lunge && f.y === 0)) {
      f.act = slash ? ACT.SLASH : ACT.LUNGE; f.t = 0; f.n++;
      if (input.face) f.dir = input.face;               // 공격할 때는 가까운 상대 쪽을 본다
    }
  }
  gravity(f, dt);
}
// 상대의 공격 att({x,y,dir,act,t})가 지금 나(me)에게 닿는가
export function reaches(att, me) {
  if (phase(att.act, att.t) !== 'on') return false;
  const dx = (me.x - att.x) * att.dir;
  const inRange = att.act === ACT.SLASH ? dx >= -8 && dx <= 48 : dx >= -10 && dx <= 34;
  return inRange && Math.abs(att.y - me.y) < HIT_H;
}
// 맞았을 때: 'block'(베기를 막음) | 'break'(돌진이 방패를 깸) | 'hit' | null(무적·탈락)
export function takeHit(me, att) {
  if (me.hp <= 0 || me.inv > 0) return null;
  if (me.act === ACT.GUARD && att.act === ACT.SLASH) { me.inv = 260; return 'block'; }
  const broke = me.act === ACT.GUARD;
  me.hp = Math.max(0, me.hp - (att.act === ACT.LUNGE && !broke ? 2 : 1));
  me.act = ACT.HURT; me.t = 0; me.stun = broke ? 800 : 240; me.inv = broke ? 500 : 620;
  me.x = clampX(me.x + att.dir * (att.act === ACT.LUNGE ? 34 : 20));
  me.vy = Math.max(me.vy, 130);
  return broke ? 'break' : 'hit';
}
// 내 베기가 방패에 막혔을 때
export function recoil(me) {
  if (me.act !== ACT.SLASH || me.hp <= 0) return;
  me.act = ACT.HURT; me.t = 0; me.stun = 380;
  me.x = clampX(me.x - me.dir * 14);
}
// 두 편의 체력: 사람 수가 달라도 합계가 비슷하도록 적은 편이 더 튼튼하다
export const hpFor = (mine, theirs) => Math.round(5 * Math.max(mine, theirs) / mine);
// 기사들이 한 자리에 겹치면 알아보기 어려워서, 내 기사를 살짝 비켜 세운다(돌진 중에는 뚫고 지나간다)
export function separate(me, others, dt) {
  if (me.hp <= 0 || me.act === ACT.LUNGE) return;
  for (const o of others) {
    if (o === me || o.hp <= 0 || Math.abs(o.y - me.y) > 20) continue;
    const d = me.x - o.x;
    if (Math.abs(d) < 22) me.x = clampX(me.x + (d > 0 || (d === 0 && me.dir < 0) ? 1 : -1) * 60 * dt / 1000);
  }
}
