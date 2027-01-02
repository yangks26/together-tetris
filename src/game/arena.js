// 같이 테트리스 — 기사 난투의 규칙(화면·통신 없이 계산만). 각자 자기 기사만 움직이고, 맞았는지도 맞는 쪽이 판정한다.
export const AW = 360, AH = 220, GROUND = AH - 24;
export const ACT = { IDLE: 0, SLASH: 1, LUNGE: 2, GUARD: 3, HURT: 4, ULT: 5 };
export const T_INTRO = 2500, T_FIGHT = 30000, T_SHOW = 3600;
const SPEED = 125, JUMP = 320, GRAV = 980;
// wind: 예비 동작, on: 맞는 시간, rec: 빈틈
export const SLASHES = [
  { wind: 110, on: 90, rec: 190, dmg: 9 },
  { wind: 100, on: 90, rec: 200, dmg: 10 },
  { wind: 210, on: 110, rec: 330, dmg: 16 }          // 3타 마무리: 느리지만 세게 날려 보낸다
];
export const LUNGE = { wind: 360, on: 220, rec: 400, speed: 430, dmg: 18 };
export const ULT = { wind: 640, on: 160, rec: 460, radius: 100, dmg: 32 };
export const PARRY_MS = 200, CRIT = 1.7;
export const STOP = { hit: 55, block: 40, crit: 120, break: 130, parry: 140, ult: 160 };   // 맞는 순간 화면이 멈칫하는 시간
const clampX = (x) => Math.max(18, Math.min(AW - 18, x));
const gain = (f, n) => { f.gauge = Math.min(100, f.gauge + n); };

// side 1 은 왼쪽, 2 는 오른쪽에서 시작
export function makeFighter(side, index, hp) {
  const x = side === 1 ? 62 + index * 34 : AW - 62 - index * 34;
  return { x, y: 0, vy: 0, dir: side === 1 ? 1 : -1, hp, max: hp, act: ACT.IDLE, t: 0, n: 0, c: 0, queued: false, inv: 0, stun: 0, open: 0, gt: 0, gcd: 0, gauge: 0, walk: 0 };
}
const spec = (act, c) => (act === ACT.SLASH ? SLASHES[Math.max(0, Math.min(2, (c || 1) - 1))] : act === ACT.LUNGE ? LUNGE : act === ACT.ULT ? ULT : null);
export function phase(act, t, c) {
  const k = spec(act, c);
  if (!k) return null;
  return t < k.wind ? 'wind' : t < k.wind + k.on ? 'on' : t < k.wind + k.on + k.rec ? 'rec' : null;
}
function gravity(f, dt) {
  if (f.y <= 0 && f.vy <= 0) { f.y = 0; f.vy = 0; return; }
  f.vy -= GRAV * dt / 1000; f.y += f.vy * dt / 1000;
  if (f.y <= 0) { f.y = 0; f.vy = 0; }
}
function begin(f, act, c, face) {
  f.act = act; f.c = c; f.t = 0; f.n++; f.queued = false;
  if (face) f.dir = face;                                // 공격할 때는 가까운 상대 쪽을 본다
}
// input: { left, right, guard } 누르고 있는 동안, { jump, slash, lunge, ult } 누른 순간(여기서 소비)
export function step(f, input, dt) {
  const { jump, slash, lunge, ult, face } = input;
  input.jump = input.slash = input.lunge = input.ult = false;
  if (f.hp <= 0) return;
  f.inv = Math.max(0, f.inv - dt); f.open = Math.max(0, f.open - dt); f.gcd = Math.max(0, f.gcd - dt);
  const mv = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  f.walk = 0;
  if (f.act === ACT.HURT) {
    f.t += dt; if (f.t >= f.stun) { f.act = ACT.IDLE; f.t = 0; }
  } else if (f.act === ACT.SLASH) {
    const k = spec(ACT.SLASH, f.c);
    f.t += dt;
    if (slash && f.c < 3) f.queued = true;               // 연타하면 다음 베기로 이어진다
    if (mv) { f.x = clampX(f.x + mv * SPEED * 0.4 * dt / 1000); f.walk = 1; }
    if (f.queued && f.t >= k.wind + k.on + 40) begin(f, ACT.SLASH, f.c + 1, face);
    else if (f.t >= k.wind + k.on + k.rec) { f.act = ACT.IDLE; f.t = 0; f.c = 0; }
  } else if (f.act === ACT.LUNGE || f.act === ACT.ULT) {
    const k = spec(f.act);
    f.t += dt;
    if (f.act === ACT.LUNGE && phase(f.act, f.t) === 'on') f.x = clampX(f.x + f.dir * LUNGE.speed * dt / 1000);
    if (f.act === ACT.ULT && f.t >= k.wind) { f.y = 0; f.vy = 0; }    // 내려찍기
    if (f.t >= k.wind + k.on + k.rec) { f.act = ACT.IDLE; f.t = 0; }
  } else {
    if (input.guard && f.y === 0 && f.gcd === 0) {
      if (f.act !== ACT.GUARD) { f.act = ACT.GUARD; f.gt = 0; } else f.gt += dt;
      if (mv) f.dir = mv;
    } else {
      if (f.act === ACT.GUARD) f.gcd = 240;              // 방패를 연타해서 쉽게 튕겨내지 못하게
      f.act = ACT.IDLE;
      if (mv) { f.dir = mv; f.x = clampX(f.x + mv * SPEED * dt / 1000); f.walk = 1; }
      if (jump && f.y === 0) f.vy = JUMP;
    }
    if (ult && f.gauge >= 100 && f.y === 0) { f.gauge = 0; begin(f, ACT.ULT, 0, face); f.vy = 300; }
    else if (slash) begin(f, ACT.SLASH, 1, face);
    else if (lunge && f.y === 0) begin(f, ACT.LUNGE, 0, face);
  }
  gravity(f, dt);
}
// 상대의 공격 att({x,y,dir,act,t,c})가 지금 나(me)에게 닿는가
export function reaches(att, me) {
  if (phase(att.act, att.t, att.c) !== 'on') return false;
  if (att.act === ACT.ULT) return Math.abs(me.x - att.x) <= ULT.radius && me.y < 18;   // 점프로 피한다
  const dx = (me.x - att.x) * att.dir;
  const inRange = att.act === ACT.SLASH ? dx >= -10 && dx <= (att.c === 3 ? 66 : 56) : dx >= -12 && dx <= 40;
  return inRange && Math.abs(att.y - me.y) < 44;
}
// 맞았을 때: { k: 'hit'|'crit'|'block'|'parry'|'break'|'ult', d: 피해, w: 크리티컬 이유 } | null(무적·탈락)
export function takeHit(me, att) {
  if (me.hp <= 0 || me.inv > 0) return null;
  const isUlt = att.act === ACT.ULT;
  if (me.act === ACT.GUARD && !isUlt) {
    if (me.gt <= PARRY_MS) { me.inv = 340; me.gcd = 0; gain(me, 28); return { k: 'parry', d: 0, w: '' }; }
    if (att.act === ACT.SLASH) { me.inv = 260; me.x = clampX(me.x + att.dir * 7); gain(me, 4); return { k: 'block', d: 0, w: '' }; }
    return hurt(me, att, { k: 'break', d: 10, w: '' }, 850, 260, 22, 100, 850);
  }
  // 크리티컬: 튕겨나 빈틈일 때, 상대가 준비·마무리 동작일 때(카운터), 등 뒤에서
  const ph = phase(me.act, me.t, me.c);
  const why = me.open > 0 ? '빈틈' : ph === 'wind' || ph === 'rec' ? '카운터' : (att.x - me.x) * me.dir < -8 ? '뒤치기' : '';
  const s = spec(att.act, att.c), d = Math.round(s.dmg * (why && !isUlt ? CRIT : 1));
  const res = { k: isUlt ? 'ult' : why ? 'crit' : 'hit', d, w: isUlt ? '' : why };
  if (isUlt) return hurt(me, att, res, 750, 750, 48, 260, 0);
  if (att.act === ACT.SLASH && att.c < 3) return hurt(me, att, res, 290, 170, 12, 60, 0);   // 연타 중간타는 붙잡아 둔다
  return hurt(me, att, res, 420, 640, 42, 190, 0);
}
function hurt(me, att, res, stun, inv, knock, pop, open) {
  me.hp = Math.max(0, me.hp - res.d);
  me.act = ACT.HURT; me.t = 0; me.c = 0; me.queued = false; me.stun = stun; me.inv = inv; me.open = open;
  const dir = att.act === ACT.ULT ? (me.x >= att.x ? 1 : -1) : att.dir;
  me.x = clampX(me.x + dir * knock);
  me.vy = Math.max(me.vy, pop);
  gain(me, 12);
  return res;
}
// 내 공격의 결과(상대가 알려 줌)에 맞춰 내 상태를 바꾼다
export function landed(me, res) {
  if (me.hp <= 0) return;
  if (res.k === 'block') {
    if (me.act !== ACT.SLASH) return;
    me.act = ACT.HURT; me.t = 0; me.c = 0; me.stun = 340; me.x = clampX(me.x - me.dir * 14);
  } else if (res.k === 'parry') {                        // 튕겨나 한동안 빈틈
    me.act = ACT.HURT; me.t = 0; me.c = 0; me.queued = false; me.stun = 950; me.open = 950; me.x = clampX(me.x - me.dir * 20); me.vy = Math.max(me.vy, 90);
  } else if (res.k !== 'ult') gain(me, res.k === 'crit' ? 24 : 16);
}
// 두 편의 체력: 사람 수가 달라도 합계가 비슷하도록 적은 편이 더 튼튼하다
export const hpFor = (mine, theirs) => Math.round(140 * Math.max(mine, theirs) / mine);
// 기사들이 한 자리에 겹치면 알아보기 어려워서, 내 기사를 살짝 비켜 세운다(돌진 중에는 뚫고 지나간다)
export function separate(me, others, dt) {
  if (me.hp <= 0 || me.act === ACT.LUNGE || me.act === ACT.ULT) return;
  for (const o of others) {
    if (o === me || o.hp <= 0 || Math.abs(o.y - me.y) > 24) continue;
    const d = me.x - o.x;
    if (Math.abs(d) < 32) me.x = clampX(me.x + (d > 0 || (d === 0 && me.dir < 0) ? 1 : -1) * 95 * dt / 1000);
  }
}
