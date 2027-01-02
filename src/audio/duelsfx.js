// 같이 테트리스 — 기사 대결 효과음. tone/noise 는 부르는 쪽에서 준다(게임·연습판 공용)
export function duelSound(name, tone, noise) {
  switch (name) {
    case 'swing': noise(0.09, 0.08, 0, 2800, 900, 1.2); break;
    case 'swing3': noise(0.16, 0.13, 0, 2200, 450, 1); tone(320, 0.14, 'triangle', 0.07, 0, 110); break;
    case 'dash': noise(0.26, 0.14, 0, 450, 2400, 0.8); break;
    case 'hit': noise(0.1, 0.2, 0, 1200, 300, 0.9); tone(170, 0.15, 'square', 0.15, 0, 55); break;
    case 'crit': noise(0.28, 0.28, 0, 1900, 150, 0.7); tone(95, 0.34, 'sine', 0.34, 0, 36); tone(1500, 0.12, 'square', 0.11, 0.02, 480); tone(1980, 0.22, 'triangle', 0.09, 0.08, 1180); break;
    case 'block': tone(880, 0.07, 'triangle', 0.17); noise(0.07, 0.12, 0, 3200, 1500, 3); break;
    case 'parry': tone(1568, 0.34, 'triangle', 0.2); tone(2093, 0.4, 'sine', 0.15, 0.04); noise(0.1, 0.12, 0, 4200, 2500, 4); break;
    case 'break': noise(0.4, 0.26, 0, 900, 110, 0.8); tone(210, 0.28, 'sawtooth', 0.15, 0, 45); break;
    case 'charge': tone(200, 0.64, 'sawtooth', 0.1, 0, 900); tone(300, 0.64, 'square', 0.05, 0, 1350); break;
    case 'ult': noise(0.6, 0.32, 0, 600, 55, 0.6); tone(72, 0.6, 'sine', 0.38, 0, 28); tone(140, 0.3, 'square', 0.14, 0.02, 40); break;
    case 'ready': tone(880, 0.08, 'square', 0.1); tone(1320, 0.16, 'square', 0.1, 0.08); break;
    case 'ko': tone(320, 0.8, 'sawtooth', 0.2, 0, 36); noise(0.6, 0.22, 0, 500, 55, 0.6); break;
    case 'heart': tone(72, 0.1, 'sine', 0.28, 0, 44); tone(72, 0.1, 'sine', 0.2, 0.17, 44); break;
  }
}
