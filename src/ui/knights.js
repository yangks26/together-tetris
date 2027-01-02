// 같이 테트리스 — 기사 난투 그림: 테트리스 블록 몸통의 기사, 성벽 무대, 타격 효과
import { AW, AH, GROUND, ACT, SLASH, LUNGE, phase } from '../game/arena.js';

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

function round(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function sword(c, s) {
  c.fillStyle = '#eef3ff'; c.beginPath(); c.moveTo(s * 0.35, -s * 0.2); c.lineTo(s * 2.1, -s * 0.2); c.lineTo(s * 2.55, 0); c.lineTo(s * 2.1, s * 0.2); c.lineTo(s * 0.35, s * 0.2); c.closePath(); c.fill();
  c.lineCap = 'round'; c.strokeStyle = '#ffc857'; c.lineWidth = s * 0.24; c.beginPath(); c.moveTo(s * 0.35, -s * 0.55); c.lineTo(s * 0.35, s * 0.55); c.stroke();
  c.strokeStyle = '#9a6b43'; c.beginPath(); c.moveTo(s * 0.35, 0); c.lineTo(-s * 0.3, 0); c.stroke();
}
function spear(c, s) {
  c.lineCap = 'round'; c.strokeStyle = '#b07c4f'; c.lineWidth = s * 0.24; c.beginPath(); c.moveTo(-s * 0.9, 0); c.lineTo(s * 2.3, 0); c.stroke();
  c.fillStyle = '#eef3ff'; c.beginPath(); c.moveTo(s * 3.2, 0); c.lineTo(s * 2.2, -s * 0.45); c.lineTo(s * 2.2, s * 0.45); c.closePath(); c.fill();
}
function shield(c, s, glow) {
  c.fillStyle = '#b9c6e4'; c.strokeStyle = '#ffc857'; c.lineWidth = s * 0.2;
  c.beginPath(); c.moveTo(0, -s * 1.15); c.lineTo(s * 1.25, -s * 0.85); c.quadraticCurveTo(s * 1.25, s * 0.6, s * 0.62, s * 1.2); c.quadraticCurveTo(0, s * 0.6, 0, -s * 1.15); c.closePath(); c.fill(); c.stroke();
  if (glow) { c.strokeStyle = 'rgba(160,210,255,.75)'; c.lineWidth = 2.5; c.beginPath(); c.arc(-s * 0.4, 0, s * 2.1, -1.1, 1.1); c.stroke(); }
}

// k: { x, y, dir, act, t, hp, max, walk, id, team(0|1|2), name, me, inv, fall(0~1) }
export function drawKnight(c, k, now, paint, colors) {
  const K = KNIGHTS[knightOf(k.id)], s = 11;
  const tone = k.team === 1 ? 6 : k.team === 2 ? 5 : K.c;          // 팀전은 몸통을 팀 색으로
  const xs = K.body.map((b) => b[0]), ys = K.body.map((b) => b[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = (Math.max(...xs) - minX + 1) * s, bh = (maxY - minY + 1) * s, leg = 8;
  const bob = k.y > 0 || k.hp <= 0 ? 0 : Math.sin(now / (k.walk ? 70 : 300) + k.x * 0.05) * (k.walk ? 2 : 1.2);
  const foot = GROUND - k.y, top = foot - leg - bh + bob;
  const color = k.team ? k.team + 0 : 0;
  c.save();
  c.translate(k.x, 0);
  // 그림자
  c.fillStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.ellipse(0, GROUND + 2, Math.max(8, 16 - k.y * 0.12), 3.5, 0, 0, Math.PI * 2); c.fill();
  if (k.hp <= 0) {                                    // 블록으로 흩어진다
    const q = Math.min(1, k.fall === undefined ? 1 : k.fall);
    K.body.forEach(([x, y], i) => {
      const px = (x - minX) * s - bw / 2, py = top + (y - minY) * s;
      c.save(); c.translate(px + s / 2 + (i - 1.5) * 14 * q, py + s / 2 + q * q * (GROUND - py - s)); c.rotate(q * (i - 1.5) * 1.3);
      c.globalAlpha = 0.75; paint(c, -s / 2, -s / 2, s, tone); c.restore();
    });
    c.restore(); return;
  }
  const lean = k.act === ACT.LUNGE ? (phase(k.act, k.t) === 'wind' ? -0.18 : 0.3) : k.act === ACT.HURT ? -0.28 : 0;
  c.translate(0, foot); c.scale(k.dir, 1); c.rotate(lean); c.translate(0, -foot);
  // 다리
  c.fillStyle = '#5a6a94';
  const sw = k.walk ? Math.sin(now / 60 + k.x) * 3 : 0;
  round(c, -bw / 2 + 2 + sw, foot - leg + bob - 2, 6, leg - bob + 2, 2); c.fill();
  round(c, bw / 2 - 8 - sw, foot - leg + bob - 2, 6, leg - bob + 2, 2); c.fill();
  // 몸통: 개인전은 블록 색, 팀전은 팀 색 테두리와 띠
  const blink = k.inv > 0 && Math.floor(now / 70) % 2 === 0;
  if (blink) c.globalAlpha = 0.45;
  K.body.forEach(([x, y]) => paint(c, (x - minX) * s - bw / 2, top + (y - minY) * s, s, tone));
  if (color) { c.strokeStyle = TEAM[color]; c.lineWidth = 2.5; K.body.forEach(([x, y]) => c.strokeRect((x - minX) * s - bw / 2, top + (y - minY) * s, s, s)); c.fillStyle = TEAM[color]; c.fillRect(-bw / 2, top + bh - 5, bw, 4); }
  // 투구
  const head = K.body.filter((b) => b[1] === minY).map((b) => b[0]);
  const hx = ((Math.min(...head) + Math.max(...head)) / 2 - minX + 0.5) * s - bw / 2, hy = top - 10;
  c.fillStyle = color ? TEAM[color] : colors[K.c];
  c.beginPath(); c.moveTo(hx - 1, hy - 1); c.quadraticCurveTo(hx - 11, hy - 12, hx - 17, hy + 1); c.quadraticCurveTo(hx - 9, hy - 3, hx - 1, hy + 3); c.fill();
  c.fillStyle = '#d6dff2'; round(c, hx - 8, hy - 3, 16, 14, 7); c.fill();
  c.fillStyle = '#10182a'; round(c, hx - 1, hy + 2, 10, 4, 2); c.fill();
  c.fillStyle = k.act === ACT.HURT ? '#ff6b64' : '#fff'; c.fillRect(hx + 4, hy + 3, 2, 2);
  // 무기
  const hand = bw / 2, mid = top + bh * 0.55, u = 10, ph = phase(k.act, k.t);
  c.save(); c.translate(hand, mid);
  if (k.act === ACT.SLASH) {
    const a = ph === 'wind' ? -2.1 : ph === 'on' ? -2.1 + 2.9 * (k.t - SLASH.wind) / SLASH.on : 0.8;
    if (ph === 'on' || (ph === 'rec' && k.t < SLASH.wind + SLASH.on + 80)) {
      c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.arc(0, 0, u * 2.5, -1.7, Math.min(a, 0.8)); c.stroke();
    }
    c.rotate(a); sword(c, u);
  } else if (k.act === ACT.LUNGE) {
    if (ph === 'wind') {                              // 돌진 예고: 번쩍
      c.translate(-8, 0); spear(c, u);
      c.fillStyle = Math.floor(now / 60) % 2 ? '#ffc857' : '#fff'; c.font = '900 16px sans-serif'; c.textAlign = 'center'; c.fillText('!', -hand + 4, -bh - 14);
    } else {
      c.translate(6, 0); spear(c, u);
      if (ph === 'on') { c.strokeStyle = 'rgba(255,200,87,.7)'; c.lineWidth = 2; for (let i = -1; i <= 1; i++) { c.beginPath(); c.moveTo(-bw - 26, i * 8); c.lineTo(-bw - 6, i * 8); c.stroke(); } }
    }
  } else if (k.act === ACT.GUARD) { c.translate(3, -2); shield(c, 12, true); }
  else { c.rotate(-0.85); sword(c, u); }
  c.restore();
  c.restore();
  // 체력과 이름
  const y = Math.max(12, top - 20);
  const pw = Math.min(8, 44 / k.max), x0 = k.x - (pw * k.max) / 2;
  c.fillStyle = 'rgba(8,12,22,.8)'; c.fillRect(x0 - 1.5, y - 1.5, pw * k.max + 3, 8);
  for (let i = 0; i < k.max; i++) { c.fillStyle = i < k.hp ? (k.team ? TEAM[k.team] : '#6fe08a') : '#38415c'; c.fillRect(x0 + i * pw + 0.5, y, pw - 1, 5); }
  c.font = '700 9.5px "Noto Sans KR", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
  c.fillStyle = k.me ? '#ffc857' : '#e9eef8';
  c.fillText(k.me ? '▼ 나' : String(k.name || '').slice(0, 6), k.x, y - 4);
}

export function drawStage(c, now) {
  const g = c.createLinearGradient(0, 0, 0, AH);
  g.addColorStop(0, '#0b1224'); g.addColorStop(1, '#1b2647');
  c.fillStyle = g; c.fillRect(-10, -10, AW + 20, AH + 20);
  c.fillStyle = 'rgba(255,255,255,.65)';
  for (let i = 0; i < 26; i++) { const x = (i * 97) % AW, y = (i * 53) % 90; c.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(now / 900 + i)); c.fillRect(x, y, 1.6, 1.6); }
  c.globalAlpha = 1;
  c.fillStyle = '#fbe6a8'; c.beginPath(); c.arc(AW - 46, 34, 13, 0, Math.PI * 2); c.fill();
  // 성벽
  c.fillStyle = '#17213d'; c.fillRect(0, GROUND - 52, AW, 52);
  for (let x = 0; x < AW; x += 24) c.fillRect(x, GROUND - 62, 14, 10);
  c.fillRect(18, GROUND - 104, 38, 60); c.fillRect(AW - 60, GROUND - 92, 38, 50);
  for (let x = 18; x < 56; x += 14) c.fillRect(x, GROUND - 112, 9, 8);
  for (let x = AW - 60; x < AW - 22; x += 14) c.fillRect(x, GROUND - 100, 9, 8);
  c.fillStyle = '#ffc857'; c.fillRect(33, GROUND - 88, 7, 11); c.fillRect(AW - 45, GROUND - 78, 7, 11);
  // 바닥 블록
  for (let x = 0; x < AW; x += 20) { c.fillStyle = (x / 20) % 2 ? '#3a4a72' : '#43548a'; c.fillRect(x, GROUND, 19, 11); c.fillStyle = '#2a3654'; c.fillRect(x + 10, GROUND + 12, 19, 12); }
}

// fx: [{kind:'hit'|'block'|'break', x, y, t0}]
export function drawFx(c, fx, now) {
  for (const f of fx) {
    const q = (now - f.t0) / 420;
    if (q < 0 || q > 1) continue;
    const y = GROUND - f.y - 30;
    c.save(); c.globalAlpha = 1 - q;
    c.strokeStyle = f.kind === 'block' ? '#a8d4ff' : '#ffc857'; c.lineWidth = 3;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; c.beginPath(); c.moveTo(f.x + Math.cos(a) * (6 + q * 14), y + Math.sin(a) * (6 + q * 14)); c.lineTo(f.x + Math.cos(a) * (13 + q * 24), y + Math.sin(a) * (13 + q * 24)); c.stroke(); }
    c.fillStyle = '#fff'; c.font = '900 14px "Noto Sans KR", sans-serif'; c.textAlign = 'center';
    c.fillText(f.kind === 'block' ? '챙! 막음' : f.kind === 'break' ? '방패 깨짐!' : '퍽!', f.x, y - 18 - q * 12);
    c.restore();
  }
}

export function banner(c, text, sub, color) {
  c.save(); c.textAlign = 'center';
  c.font = '900 34px "Jua", "Noto Sans KR", sans-serif'; c.lineWidth = 6; c.strokeStyle = '#0a101c'; c.lineJoin = 'round';
  c.strokeText(text, AW / 2, 78); c.fillStyle = color || '#ffc857'; c.fillText(text, AW / 2, 78);
  if (sub) { c.font = '700 12px "Noto Sans KR", sans-serif'; c.lineWidth = 4; c.strokeText(sub, AW / 2, 100); c.fillStyle = '#e9eef8'; c.fillText(sub, AW / 2, 100); }
  c.restore();
}
