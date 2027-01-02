// 같이 테트리스 — 기사 난투 그림: 테트리스 블록 몸통의 기사, 성벽 무대, 타격 연출, 체력 표시
import { AW, AH, GROUND, ACT, SLASHES, LUNGE, ULT, phase } from '../game/arena.js';

// 블록 모양마다 다른 기사: 몸통 칸, 색 번호, 이름
export const KNIGHTS = [
  { n: 'T 기사', c: 3, body: [[1, 0], [0, 1], [1, 1], [2, 1]] },
  { n: 'I 창기병', c: 1, body: [[1, -1], [1, 0], [1, 1], [1, 2]] },
  { n: 'O 방패병', c: 2, body: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  { n: 'L 검사', c: 7, body: [[0, -1], [0, 0], [0, 1], [1, 1]] },
  { n: 'J 검사', c: 6, body: [[1, -1], [1, 0], [1, 1], [0, 1]] },
  { n: 'S 근위병', c: 4, body: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  { n: 'Z 근위병', c: 5, body: [[0, 0], [1, 0], [1, 1], [2, 1]] }
];
export const knightOf = (id) => { let h = 0; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % KNIGHTS.length; };
const TEAM = [null, '#4f8dff', '#ff6b64'];
const FONT = '"Jua", "Noto Sans KR", sans-serif';
const SCALE = 1.22;

function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function label(c, text, x, y, size, color, line) {
  c.font = '900 ' + size + 'px ' + FONT; c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = line || Math.max(3, size * 0.22);
  c.strokeStyle = '#0a101c'; c.strokeText(text, x, y); c.fillStyle = color; c.fillText(text, x, y);
}
function sword(c, s) {
  c.fillStyle = '#eef3ff'; c.beginPath(); c.moveTo(s * 0.35, -s * 0.22); c.lineTo(s * 2.15, -s * 0.22); c.lineTo(s * 2.65, 0); c.lineTo(s * 2.15, s * 0.22); c.lineTo(s * 0.35, s * 0.22); c.closePath(); c.fill();
  c.fillStyle = '#9fb0d4'; c.fillRect(s * 0.35, 0, s * 1.8, s * 0.2);
  c.lineCap = 'round'; c.strokeStyle = '#ffc857'; c.lineWidth = s * 0.26; c.beginPath(); c.moveTo(s * 0.35, -s * 0.58); c.lineTo(s * 0.35, s * 0.58); c.stroke();
  c.strokeStyle = '#9a6b43'; c.beginPath(); c.moveTo(s * 0.35, 0); c.lineTo(-s * 0.3, 0); c.stroke();
}
function spear(c, s) {
  c.lineCap = 'round'; c.strokeStyle = '#b07c4f'; c.lineWidth = s * 0.24; c.beginPath(); c.moveTo(-s * 0.9, 0); c.lineTo(s * 2.3, 0); c.stroke();
  c.fillStyle = '#eef3ff'; c.beginPath(); c.moveTo(s * 3.3, 0); c.lineTo(s * 2.2, -s * 0.48); c.lineTo(s * 2.2, s * 0.48); c.closePath(); c.fill();
}
function shield(c, s, fresh) {
  c.fillStyle = fresh ? '#e8f4ff' : '#b9c6e4'; c.strokeStyle = '#ffc857'; c.lineWidth = s * 0.2;
  c.beginPath(); c.moveTo(0, -s * 1.15); c.lineTo(s * 1.25, -s * 0.85); c.quadraticCurveTo(s * 1.25, s * 0.6, s * 0.62, s * 1.2); c.quadraticCurveTo(0, s * 0.6, 0, -s * 1.15); c.closePath(); c.fill(); c.stroke();
  c.strokeStyle = fresh ? '#fff' : 'rgba(160,210,255,.7)'; c.lineWidth = fresh ? 4 : 2.5; c.beginPath(); c.arc(-s * 0.4, 0, s * 2.1, -1.1, 1.1); c.stroke();
}
function trail(c, u, from, to, width, color) {
  c.strokeStyle = color; c.lineCap = 'round';
  for (let i = 0; i < 3; i++) { c.globalAlpha = 0.75 - i * 0.22; c.lineWidth = width - i * width * 0.25; c.beginPath(); c.arc(0, 0, u * (2.6 - i * 0.28), from, to); c.stroke(); }
  c.globalAlpha = 1;
}

// k: { x, y, dir, act, t, c, hp, max, walk, id, team, name, me, inv, open, full, gt, fall(0~1) }
function drawKnight(c, k, now, paint, colors, lag) {
  const K = KNIGHTS[knightOf(k.id)], s = 11;
  const tone = k.team === 1 ? 6 : k.team === 2 ? 5 : K.c;          // 팀전은 몸통을 팀 색으로
  const xs = K.body.map((b) => b[0]), ys = K.body.map((b) => b[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = (Math.max(...xs) - minX + 1) * s, bh = (maxY - minY + 1) * s, leg = 8;
  const bob = k.y > 0 || k.hp <= 0 ? 0 : Math.sin(now / (k.walk ? 70 : 300) + k.x * 0.05) * (k.walk ? 2 : 1.2);
  const foot = GROUND - k.y, top = foot - leg - bh + bob;
  const accent = k.team ? TEAM[k.team] : colors[K.c];
  c.fillStyle = 'rgba(0,0,0,.38)'; c.beginPath(); c.ellipse(k.x, GROUND + 2, Math.max(9, 20 - k.y * 0.14), 4, 0, 0, Math.PI * 2); c.fill();
  c.save();
  c.translate(k.x, foot); c.scale(SCALE, SCALE); c.translate(-k.x, -foot);
  c.translate(k.x, 0);
  if (k.hp <= 0) {                                    // 블록으로 흩어진다
    const q = Math.min(1, k.fall === undefined ? 1 : k.fall);
    K.body.forEach(([x, y], i) => {
      const px = (x - minX) * s - bw / 2, py = top + (y - minY) * s;
      c.save(); c.translate(px + s / 2 + (i - 1.5) * 17 * q, py + s / 2 + q * q * (GROUND - py - s) - Math.sin(q * Math.PI) * 14); c.rotate(q * (i - 1.5) * 2.2);
      c.globalAlpha = 0.8; paint(c, -s / 2, -s / 2, s, tone); c.restore();
    });
    c.restore(); return;
  }
  const ph = phase(k.act, k.t, k.c);
  const ultUp = k.act === ACT.ULT && ph === 'wind';
  if (k.full || ultUp) {                              // 필살기 준비: 금빛 기운
    const g = c.createRadialGradient(0, top + bh / 2, 4, 0, top + bh / 2, 34);
    g.addColorStop(0, 'rgba(255,214,90,.55)'); g.addColorStop(1, 'rgba(255,214,90,0)');
    c.fillStyle = g; c.beginPath(); c.arc(0, top + bh / 2, 34, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#ffe08a'; for (let i = 0; i < 5; i++) { const p = (now / 600 + i * 0.2) % 1; c.globalAlpha = 1 - p; c.fillRect(Math.sin(i * 2.4) * 18, foot - p * (bh + 30), 2.5, 2.5); } c.globalAlpha = 1;
  }
  const lean = k.act === ACT.LUNGE ? (ph === 'wind' ? -0.2 : 0.34) : k.act === ACT.HURT ? -0.3 : k.act === ACT.SLASH && k.c === 3 ? (ph === 'wind' ? -0.18 : 0.22) : k.walk ? 0.07 : 0;
  c.translate(0, foot); c.scale(k.dir, 1); c.rotate(lean); c.translate(0, -foot);
  // 망토
  const wave = Math.sin(now / 110 + k.x * 0.1) * (k.walk || k.act === ACT.LUNGE ? 5 : 2), fly = k.walk || k.act === ACT.LUNGE || k.y > 0 ? 9 : 0;
  c.fillStyle = accent; c.globalAlpha = 0.85; c.beginPath(); c.moveTo(-bw / 2 + 5, top + 3); c.quadraticCurveTo(-bw / 2 - 12 - fly, top + bh * 0.4 + wave, -bw / 2 - 10 - fly * 1.6, foot - 3 - fly + wave); c.lineTo(-bw / 2 + 6, foot - leg); c.closePath(); c.fill(); c.globalAlpha = 1;
  // 다리
  c.fillStyle = '#5a6a94';
  const sw = k.walk ? Math.sin(now / 60 + k.x) * 3.5 : 0;
  round(c, -bw / 2 + 2 + sw, foot - leg + bob - 2, 6, leg - bob + 2, 2); c.fill();
  round(c, bw / 2 - 8 - sw, foot - leg + bob - 2, 6, leg - bob + 2, 2); c.fill();
  const flash = k.act === ACT.HURT && k.t < 90;
  if (k.inv > 0 && !flash && Math.floor(now / 70) % 2 === 0) c.globalAlpha = 0.55;
  K.body.forEach(([x, y]) => { const px = (x - minX) * s - bw / 2, py = top + (y - minY) * s; paint(c, px, py, s, tone); if (flash) { c.fillStyle = 'rgba(255,255,255,.8)'; c.fillRect(px + 1, py + 1, s - 2, s - 2); } });
  if (k.team) { c.strokeStyle = '#0d1426'; c.lineWidth = 1; c.fillStyle = '#ffc857'; c.fillRect(-bw / 2 + 1, top + bh - 4, bw - 2, 2.5); }
  // 투구
  const head = K.body.filter((b) => b[1] === minY).map((b) => b[0]);
  const hx = ((Math.min(...head) + Math.max(...head)) / 2 - minX + 0.5) * s - bw / 2, hy = top - 10;
  c.fillStyle = accent;
  c.beginPath(); c.moveTo(hx - 1, hy - 1); c.quadraticCurveTo(hx - 11, hy - 13, hx - 18 - fly / 2, hy + 1 + wave / 2); c.quadraticCurveTo(hx - 9, hy - 3, hx - 1, hy + 3); c.fill();
  c.fillStyle = flash ? '#fff' : '#d6dff2'; round(c, hx - 8, hy - 3, 16, 14, 7); c.fill();
  c.fillStyle = '#10182a'; round(c, hx - 1, hy + 2, 10, 4, 2); c.fill();
  c.fillStyle = k.act === ACT.HURT ? '#ff6b64' : ultUp ? '#ffc857' : '#fff'; c.fillRect(hx + 4, hy + 3, 2.5, 2);
  // 무기
  const hand = bw / 2, mid = top + bh * 0.55, u = 10.5;
  c.save(); c.translate(hand, mid);
  if (k.act === ACT.SLASH) {
    const sp = SLASHES[Math.max(0, (k.c || 1) - 1)], q = Math.max(0, Math.min(1, (k.t - sp.wind) / sp.on));
    const from = k.c === 2 ? 1.5 : k.c === 3 ? -2.8 : -2.1, to = k.c === 2 ? -1.5 : k.c === 3 ? 1.35 : 0.85;
    const a = ph === 'wind' ? from : from + (to - from) * (ph === 'on' ? q : 1);
    if (ph === 'on' || (ph === 'rec' && k.t < sp.wind + sp.on + 90)) trail(c, u * (k.c === 3 ? 1.35 : 1.05), Math.min(from, a), Math.max(from, a), k.c === 3 ? 11 : 7, k.c === 3 ? '#ffd45e' : '#dfeaff');
    c.rotate(a); sword(c, u * (k.c === 3 ? 1.35 : 1));
  } else if (k.act === ACT.LUNGE) {
    if (ph === 'wind') { c.translate(-9, 0); spear(c, u); }
    else {
      c.translate(6, 0); spear(c, u);
      if (ph === 'on') { c.strokeStyle = 'rgba(255,200,87,.75)'; c.lineWidth = 2.5; for (let i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(-bw - 34 - (i & 1) * 10, i * 6); c.lineTo(-bw - 6, i * 6); c.stroke(); } }
    }
  } else if (k.act === ACT.ULT) { c.rotate(ph === 'wind' ? -1.75 : 1.25); sword(c, u * 1.6); }
  else if (k.act === ACT.GUARD) { c.translate(3, -2); shield(c, 12.5, k.gt !== undefined && k.gt <= 200); }
  else { c.rotate(-0.85); sword(c, u); }
  c.restore();
  c.restore();
  // 머리 위: 체력(깎인 만큼 흰 잔상) · 이름 · 상태
  const y = Math.max(34, foot - (leg + bh + 22) * SCALE);
  const w = 34, x0 = k.x - w / 2;
  c.fillStyle = 'rgba(8,12,22,.85)'; c.fillRect(x0 - 1.5, y - 1.5, w + 3, 7);
  c.fillStyle = '#fff'; c.fillRect(x0, y, w * lag / k.max, 4);
  c.fillStyle = k.hp <= k.max * 0.3 ? '#ffb13d' : k.team ? TEAM[k.team] : '#6fe08a'; c.fillRect(x0, y, w * k.hp / k.max, 4);
  label(c, k.me ? '▼ 나' : String(k.name || '').slice(0, 6), k.x, y - 4, 10, k.me ? '#ffc857' : '#e9eef8', 3);
  if (k.open > 0) for (let i = 0; i < 3; i++) { const a = now / 170 + i * 2.1; label(c, '★', k.x + Math.cos(a) * 14, y + 14 + Math.sin(a) * 4, 11, '#ffe08a', 2.5); }
  if (k.act === ACT.LUNGE && ph === 'wind') label(c, '!', k.x, y - 15, 19, Math.floor(now / 60) % 2 ? '#ffc857' : '#fff');
}

function drawStage(c, now) {
  const g = c.createLinearGradient(0, 0, 0, AH);
  g.addColorStop(0, '#070d1f'); g.addColorStop(0.7, '#1c2750'); g.addColorStop(1, '#2a2f55');
  c.fillStyle = g; c.fillRect(-20, -20, AW + 40, AH + 40);
  c.fillStyle = '#fff';
  for (let i = 0; i < 30; i++) { const x = (i * 97) % AW, y = (i * 53) % 100; c.globalAlpha = 0.2 + 0.5 * Math.abs(Math.sin(now / 900 + i)); c.fillRect(x, y, 1.6, 1.6); }
  c.globalAlpha = 1;
  c.fillStyle = 'rgba(251,230,168,.16)'; c.beginPath(); c.arc(AW - 66, 52, 22, 0, Math.PI * 2); c.fill();
  c.fillStyle = '#fbe6a8'; c.beginPath(); c.arc(AW - 66, 52, 13, 0, Math.PI * 2); c.fill();
  // 성벽과 깃발
  c.fillStyle = '#131c36'; c.fillRect(-20, GROUND - 52, AW + 40, 52);
  for (let x = 0; x < AW; x += 24) c.fillRect(x, GROUND - 62, 14, 10);
  c.fillRect(18, GROUND - 104, 38, 60); c.fillRect(AW - 60, GROUND - 92, 38, 50);
  for (let x = 18; x < 56; x += 14) c.fillRect(x, GROUND - 112, 9, 8);
  for (let x = AW - 60; x < AW - 22; x += 14) c.fillRect(x, GROUND - 100, 9, 8);
  [[37, GROUND - 128, '#4f8dff'], [AW - 41, GROUND - 116, '#ff6b64']].forEach(([x, y, col]) => {
    c.fillStyle = '#6a7398'; c.fillRect(x, y, 2, 22);
    c.fillStyle = col; c.beginPath(); c.moveTo(x + 2, y); c.quadraticCurveTo(x + 13, y + 3 + Math.sin(now / 200 + x) * 3, x + 23, y + 2 + Math.sin(now / 200 + x + 1) * 3); c.lineTo(x + 2, y + 12); c.fill();
  });
  // 횃불
  for (const x of [37, AW - 41, AW / 2 - 62, AW / 2 + 62]) {
    const y = GROUND - 40, f = Math.sin(now / 70 + x) * 2;
    const gl = c.createRadialGradient(x, y - 4, 1, x, y - 4, 24);
    gl.addColorStop(0, 'rgba(255,160,60,.4)'); gl.addColorStop(1, 'rgba(255,160,60,0)');
    c.fillStyle = gl; c.beginPath(); c.arc(x, y - 4, 24, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#6a4a30'; c.fillRect(x - 2, y, 4, 12);
    c.fillStyle = '#ff8a3d'; c.beginPath(); c.moveTo(x - 4, y); c.quadraticCurveTo(x, y - 13 - f, x + 4, y); c.fill();
    c.fillStyle = '#ffd45e'; c.beginPath(); c.moveTo(x - 2, y); c.quadraticCurveTo(x, y - 7 - f, x + 2, y); c.fill();
  }
  // 바닥 블록
  for (let x = -20; x < AW + 20; x += 20) { c.fillStyle = (x / 20) % 2 ? '#3a4a72' : '#43548a'; c.fillRect(x, GROUND, 19, 11); c.fillStyle = '#2a3654'; c.fillRect(x + 10, GROUND + 12, 19, 16); }
}

// 필살기: 범위 표시와 하늘에서 떨어지는 거대한 블록, 착지 충격파
function drawUlt(c, k, now, paint) {
  if (k.act !== ACT.ULT || k.hp <= 0) return;
  const ph = phase(k.act, k.t, 0), R = ULT.radius, S = 30;
  const tone = k.team === 1 ? 6 : k.team === 2 ? 5 : KNIGHTS[knightOf(k.id)].c;
  if (ph === 'wind') {
    const q = k.t / ULT.wind;
    c.fillStyle = 'rgba(255,90,60,' + (0.14 + 0.16 * Math.abs(Math.sin(now / 80))) + ')'; c.fillRect(k.x - R, GROUND - 5, R * 2, 9);
    c.strokeStyle = '#ffc857'; c.lineWidth = 1.5; c.setLineDash([5, 4]); c.strokeRect(k.x - R, GROUND - 5, R * 2, 9); c.setLineDash([]);
    const y = -S * 2 + q * q * (GROUND - 20);
    c.globalAlpha = 0.92; [[-1.5, 0], [-0.5, 0], [0.5, 0], [-0.5, 1]].forEach(([dx, dy]) => paint(c, k.x + dx * S, y + dy * S, S, tone)); c.globalAlpha = 1;
    label(c, '필살! 블록 강타', k.x < 90 ? 90 : k.x > AW - 90 ? AW - 90 : k.x, 52, 15, '#ffc857');
  } else {
    const q = Math.min(1, (k.t - ULT.wind) / (ULT.on + 200));
    c.strokeStyle = 'rgba(255,214,90,' + (1 - q) + ')'; c.lineWidth = 7 * (1 - q) + 1;
    c.beginPath(); c.ellipse(k.x, GROUND, R * q + 14, (R * q + 14) * 0.3, 0, Math.PI, Math.PI * 2); c.stroke();
    for (let i = -4; i <= 4; i++) { if (!i) continue; const px = k.x + i * R / 4.4, h = Math.sin(Math.min(1, q * 1.4) * Math.PI) * (26 - Math.abs(i) * 3); c.globalAlpha = 1 - q; paint(c, px - 6, GROUND - h - 10, 12, 8); }
    c.globalAlpha = 1;
  }
}

const COLOR = { hit: '#fff', crit: '#ffd23f', block: '#a8d4ff', parry: '#8ef0ff', break: '#ffa24a', ult: '#ffd23f' };
// fx: [{ k, x, y, d, w, t0 }]
function drawFx(c, fx, now, paint) {
  for (const f of fx) {
    const age = now - f.t0;
    if (age < 0 || age > 800) continue;
    const big = f.k === 'crit' || f.k === 'ult' || f.k === 'break' || f.k === 'parry';
    const y = GROUND - f.y - 34, q = age / 420;
    if (q <= 1) {
      c.save(); c.globalAlpha = 1 - q; c.strokeStyle = COLOR[f.k]; c.lineCap = 'round';
      const n = big ? 12 : 8, len = big ? 40 : 22;
      for (let i = 0; i < n; i++) { const a = i * Math.PI * 2 / n + f.t0 % 1; c.lineWidth = i % 2 ? 2 : 4; c.beginPath(); c.moveTo(f.x + Math.cos(a) * (5 + q * len * 0.6), y + Math.sin(a) * (5 + q * len * 0.6)); c.lineTo(f.x + Math.cos(a) * (12 + q * len), y + Math.sin(a) * (12 + q * len)); c.stroke(); }
      if (f.k === 'parry' || f.k === 'block') { c.lineWidth = 3; c.beginPath(); c.arc(f.x, y, 8 + q * (big ? 46 : 22), 0, Math.PI * 2); c.stroke(); }
      c.restore();
    }
    // 튀는 블록 조각
    if (f.d > 0) {
      const s = age / 1000, n = big ? 12 : 6;
      c.globalAlpha = Math.max(0, 1 - age / 800);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI + (i + 0.5) / n * Math.PI, v = 70 + (i * 37) % 90;
        const px = f.x + Math.cos(a) * v * s, py = Math.min(GROUND - 3, y + Math.sin(a) * v * s + 320 * s * s);
        paint(c, px - 3, py - 3, big ? 7 : 6, i % 3 === 0 ? 2 : f.tone || 1);
      }
      c.globalAlpha = 1;
    }
    c.save(); c.globalAlpha = age < 550 ? 1 : 1 - (age - 550) / 250;
    const pop = age < 110 ? 1.5 - age / 220 : 1, lift = Math.min(1, age / 500) * 22;
    const head = f.k === 'crit' ? (f.w === '카운터' ? '카운터!' : f.w === '뒤치기' ? '뒤치기!' : '크리티컬!') : f.k === 'parry' ? '튕겨내기!' : f.k === 'block' ? '막음' : f.k === 'break' ? '방패 깨짐!' : '';
    const tx = Math.max(44, Math.min(AW - 44, f.x));
    if (f.d > 0) label(c, '-' + f.d, tx, y - 8 - lift, Math.round((big ? 27 : 17) * pop), f.k === 'crit' || f.k === 'ult' ? '#ff5a4e' : '#fff');
    if (head) label(c, head, tx, y - 34 - lift * 0.6, Math.round((big ? 18 : 13) * pop), COLOR[f.k]);
    c.restore();
  }
}

// 큰 타격·마지막 일격에는 그 자리로 화면을 당긴다
function camera(c, view) {
  const now = view.now;
  let z = 1, fx = AW / 2, fy = AH / 2, shake = 0;
  for (const f of view.fx) {
    const age = now - f.t0;
    const dur = f.k === 'crit' || f.k === 'parry' || f.k === 'break' ? 330 : f.k === 'ult' ? 300 : 0;
    if (dur && age < dur) { const a = Math.sin(Math.min(1, age / dur) * Math.PI); if (1 + a * 0.16 > z) { z = 1 + a * 0.16; fx = f.x; fy = GROUND - 40; } }
    const s = { hit: 3, block: 2, crit: 7, parry: 5, break: 7, ult: 9 }[f.k] || 0;
    if (age < 220) shake = Math.max(shake, s * (1 - age / 220));
  }
  if (view.ko && now - view.ko.t < 1500) { const q = (now - view.ko.t) / 1500, a = Math.min(1, q * 5) * Math.min(1, (1 - q) * 3); z = Math.max(z, 1 + a * 0.4); fx = view.ko.x; fy = GROUND - 40; }
  fx = Math.max(AW / (2 * z), Math.min(AW - AW / (2 * z), fx)); fy = Math.max(AH / (2 * z), Math.min(AH - AH / (2 * z), fy));
  c.translate(AW / 2 + (Math.random() - 0.5) * shake, AH / 2 + (Math.random() - 0.5) * shake); c.scale(z, z); c.translate(-fx, -fy);
}

function sideBar(c, side, x, w, flip, lag) {
  c.fillStyle = 'rgba(8,12,22,.8)'; round(c, x - 2, 5, w + 4, 13, 4); c.fill();
  const bar = (v, col) => { const len = w * Math.max(0, v) / side.max; c.fillStyle = col; c.fillRect(flip ? x + w - len : x, 7, len, 9); };
  bar(lag, '#fff'); bar(side.hp, side.color);
  c.font = '700 9.5px "Noto Sans KR", sans-serif'; c.textAlign = flip ? 'right' : 'left'; c.lineWidth = 3; c.strokeStyle = '#0a101c';
  const tx = flip ? x + w : x; c.strokeText(side.name, tx, 28); c.fillStyle = '#e9eef8'; c.fillText(side.name, tx, 28);
}

// view: { now, list, fx, mem, sides:[왼쪽,오른쪽]{hp,max,name,color}, secs, ko:{t,x}|null, banner:{text,sub,color}|null, danger, paint, colors }
export function drawScene(c, view) {
  const { now, list, mem, paint, colors } = view;
  const dt = Math.min(60, now - (mem.t || now)); mem.t = now;
  // 체력 잔상: 실제 체력까지 천천히 따라 내려온다
  const follow = (key, v) => { let l = mem[key]; if (l === undefined || l < v) l = v; else l = Math.max(v, l - dt * 0.035); mem[key] = l; return l; };
  c.save();
  camera(c, view);
  drawStage(c, now);
  for (const k of list) drawUlt(c, k, now, paint);
  for (const k of list) drawKnight(c, k, now, paint, colors, follow('k' + k.id, k.hp));
  drawFx(c, view.fx, now, paint);
  c.restore();
  // 화면 번쩍임
  for (const f of view.fx) { const age = now - f.t0; const a = f.k === 'ult' ? 0.55 : f.k === 'crit' || f.k === 'break' ? 0.34 : f.k === 'parry' ? 0.25 : 0; if (a && age < 140) { c.fillStyle = 'rgba(255,255,255,' + a * (1 - age / 140) + ')'; c.fillRect(0, 0, AW, AH); } }
  if (view.danger) {                                   // 내 체력이 얼마 없으면 가장자리가 붉게 뛴다
    const g = c.createRadialGradient(AW / 2, AH / 2, 80, AW / 2, AH / 2, 220);
    g.addColorStop(0, 'rgba(255,40,40,0)'); g.addColorStop(1, 'rgba(255,40,40,' + (0.28 + 0.22 * Math.abs(Math.sin(now / 240))) + ')');
    c.fillStyle = g; c.fillRect(0, 0, AW, AH);
  }
  sideBar(c, view.sides[0], 8, 148, false, follow('A', view.sides[0].hp));
  sideBar(c, view.sides[1], AW - 156, 148, true, follow('B', view.sides[1].hp));
  label(c, String(view.secs), AW / 2, 19, view.secs <= 5 ? 20 : 17, view.secs <= 5 ? '#ff6b64' : '#ffc857');
  const b = view.banner;
  if (b) { label(c, b.text, AW / 2, 82, 36, b.color || '#ffc857', 7); if (b.sub) label(c, b.sub, AW / 2, 104, 12, '#e9eef8', 4); }
}
