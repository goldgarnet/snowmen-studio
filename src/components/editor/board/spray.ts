import type { ParticleField } from './particles';
import { play, rand, type Shift } from './motion';

// 눈가루·얼음 조각 뿌리기(board/particles.ts 의 캔버스에 그린다)와 퍼지는 고리.

/** 눈가루·얼음 조각을 칸 크기와 재생 속도에 맞춰 뿌린다. */
export class Spray {
  private readonly p: ParticleField | null;
  private readonly cs: number;
  private readonly pace: number;

  constructor(p: ParticleField | null, cs: number, d: number) {
    this.p = p;
    this.cs = cs;
    this.pace = Math.min(1.5, Math.max(0.5, d / 150));
  }

  /** 땅바닥을 따라 퍼지는 눈안개. */
  puffs(x: number, y: number, count: number, reach = 1, delay = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-0.3, 0.3);
      const speed = rand(0.7, 1.5) * reach * this.cs;
      this.p?.emit({
        kind: 'puff', x: x + Math.cos(angle) * 0.16 * reach * this.cs, y: y + Math.sin(angle) * 0.09 * reach * this.cs,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed * 0.55 - 0.25 * this.cs,
        size: rand(0.16, 0.36) * this.cs, grow: 1.7, drag: 0.04, life: rand(300, 480) * this.pace, delay, alpha: rand(0.6, 0.9),
      });
    }
  }

  /**
   * 큰 공이 두 쪽으로 갈라진 자리: `way` 로 난 금을 따라 부스러기가 튀고 눈안개가 잠깐 머문다. 조각이 그 칸에 남으면(`stays`)
   * 가리지 않게 옅게 스친다.
   */
  cleave(x: number, y: number, way: Shift, stays: boolean): void {
    const { cs, pace } = this;
    const side = { x: Math.abs(way.dr), y: Math.abs(way.dc) };
    for (let i = 0; i < (stays ? 6 : 10); i++) {
      const at = rand(-0.3, 0.3) * cs;
      const out = (i % 2 ? 1 : -1) * rand(0.2, 1.1) * cs;
      this.p?.emit({
        kind: 'puff', x: x + way.dc * at + side.x * out * 0.08, y: y + way.dr * at + side.y * out * 0.08, vx: side.x * out + way.dc * at, vy: side.y * out * 0.8 + way.dr * at - 0.12 * cs,
        size: rand(0.24, 0.42) * cs, grow: 1.6, drag: 0.03, life: (stays ? rand(180, 280) : rand(430, 640)) * pace, alpha: stays ? rand(0.4, 0.6) : rand(0.65, 0.92),
      });
    }
    for (let i = 0; i < 11; i++) {
      const at = rand(-0.32, 0.32) * cs;
      const out = (i % 2 ? 1 : -1) * rand(0.5, 1.7) * cs;
      this.p?.emit({
        kind: 'chunk', x: x + way.dc * at, y: y + way.dr * at, vx: side.x * out + rand(-0.3, 0.3) * cs, vy: side.y * out * 0.7 - rand(0.8, 2) * cs, gravity: 8 * cs, drag: 0.4,
        size: rand(0.07, 0.15) * cs, grow: 0.6, rotation: rand(0, 6), spin: rand(-9, 9), life: rand(380, 600) * pace,
      });
    }
  }

  /** 구르는 공이 지나간 자리에 남는 눈가루. */
  trail(x: number, y: number, way: Shift): void {
    this.p?.emit({
      kind: 'puff', x: x + rand(-0.05, 0.05) * this.cs, y: y + rand(-0.06, 0.03) * this.cs,
      vx: way.dc * rand(0, 0.25) * this.cs, vy: (way.dr * 0.1 - rand(0.1, 0.4)) * this.cs,
      size: rand(0.1, 0.26) * this.cs, grow: 1.9, life: rand(240, 420) * this.pace, alpha: rand(0.45, 0.8),
    });
  }

  /** 땅을 차거나 긁을 때 발밑에서 이는 눈가루. */
  scuff(x: number, y: number, way: Shift, count: number): void {
    for (let i = 0; i < count; i++) {
      this.p?.emit({
        kind: 'puff', x: x + rand(-0.13, 0.13) * this.cs, y: y + rand(-0.05, 0.03) * this.cs,
        vx: (way.dc * rand(0.15, 0.75) + rand(-0.2, 0.2)) * this.cs, vy: rand(-0.55, -0.1) * this.cs,
        size: rand(0.09, 0.25) * this.cs, grow: 1.9, life: rand(250, 420) * this.pace, alpha: rand(0.5, 0.85),
      });
    }
  }

  /** 구멍 테두리에서 피어오르는 먼지. 가운데 모이면 구멍에 흰 공이 남은 것처럼 보인다. */
  rim(x: number, y: number, count: number, delay = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-0.25, 0.25);
      this.p?.emit({
        kind: 'puff', x: x + Math.cos(angle) * 0.46 * this.cs, y: y + Math.sin(angle) * 0.42 * this.cs,
        vx: Math.cos(angle) * rand(0.2, 0.7) * this.cs, vy: (Math.sin(angle) * 0.35 - rand(0.15, 0.4)) * this.cs, drag: 0.05,
        size: rand(0.1, 0.22) * this.cs, grow: 1.9, life: rand(280, 460) * this.pace, delay, alpha: rand(0.45, 0.8),
      });
    }
  }

  /** 색 벽(가운데 `x`, `y`)의 네 변에서 이는 눈가루: 땅에서 솟으면(`up`) 얹혔던 눈이 튀고, 홈에 내려앉으면 낮게 퍼진다. */
  heave(x: number, y: number, up: boolean, delay = 0): void {
    const { cs, pace } = this;
    for (let i = 0; i < 14; i++) {
      const [side, along] = [i % 4, rand(-0.46, 0.46)];
      const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
      const at = { x: x + (dx * 0.47 + (dx ? 0 : along)) * cs, y: y + (dy * 0.47 + (dy ? 0 : along)) * cs };
      const out = up ? rand(0.15, 0.4) : rand(0.3, 0.7);
      this.p?.emit({
        kind: 'puff', ...at, vx: (dx * out + rand(-0.1, 0.1)) * cs, vy: (dy * out * 0.7 - (up ? rand(0.25, 0.6) : rand(0.02, 0.15))) * cs,
        size: rand(0.09, 0.19) * cs, grow: 1.8, drag: 0.05, life: rand(260, 420) * pace, delay: delay + rand(0, 50), alpha: rand(0.5, 0.85),
      });
      if (!up || i % 2) continue;
      this.p?.emit({
        kind: 'chunk', ...at, vx: (dx * rand(0.3, 0.8) + rand(-0.2, 0.2)) * cs, vy: -rand(1, 1.9) * cs, gravity: 8 * cs, drag: 0.4,
        size: rand(0.05, 0.1) * cs, grow: 0.7, rotation: rand(0, 6), spin: rand(-8, 8), life: rand(320, 500) * pace, delay: delay + rand(0, 50),
      });
    }
  }

  /** 튀어 올랐다 떨어지는 조각. `dir` 이 있으면 그쪽으로 몰린다. */
  burst(kind: 'chunk' | 'shard' | 'drop', x: number, y: number, count: number, options: {
    speed?: number; size?: number; dir?: { dr: number; dc: number }; up?: number; delay?: number; last?: number;
  } = {}): void {
    const { speed = 1, size = 1, dir, up = 1.6, delay = 0, last = 1 } = options;
    for (let i = 0; i < count; i++) {
      const angle = dir
        ? Math.atan2(dir.dr, dir.dc) + rand(-0.95, 0.95)
        : (i / count) * Math.PI * 2 + rand(-0.35, 0.35);
      const v = rand(1.1, 2.5) * speed * this.cs;
      this.p?.emit({
        kind, x: x + rand(-0.08, 0.08) * this.cs, y: y + rand(-0.08, 0.08) * this.cs,
        vx: Math.cos(angle) * v, vy: Math.sin(angle) * v * 0.6 - rand(0.5, 1.2) * up * this.cs,
        gravity: 7.5 * this.cs, drag: 0.35, size: rand(0.09, 0.2) * size * this.cs, grow: 0.6,
        rotation: kind === 'drop' ? 0 : rand(0, 6), spin: kind === 'drop' ? 0 : rand(-9, 9), life: rand(360, 560) * this.pace * last, delay,
      });
    }
  }

  /**
   * 부딪힌 자리에서 튀는 눈. `back` 은 튕겨 나오는 쪽: 덩이는 그쪽으로 되튀고, 가루는 부딪힌 면을 따라 양옆으로 퍼진다.
   */
  smash(x: number, y: number, back: Shift, power: number, delay = 0): void {
    const { cs, pace } = this;
    const face = { x: Math.abs(back.dr), y: Math.abs(back.dc) };
    const along = Math.atan2(back.dr, back.dc);
    for (let i = 0; i < Math.round(6 * power); i++) {
      const angle = along + rand(-1.2, 1.2);
      const speed = rand(1.3, 3.2) * Math.sqrt(power) * cs;
      const off = rand(-0.17, 0.17) * cs;
      this.p?.emit({
        kind: 'chunk', x: x + face.x * off, y: y + face.y * off,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed * 0.75 - rand(0.5, 1.6) * cs, gravity: 8.5 * cs, drag: 0.4,
        size: rand(0.08, 0.18) * Math.sqrt(power) * cs, grow: 0.55, rotation: rand(0, 6), spin: rand(-11, 11), life: rand(340, 580) * pace, delay,
      });
    }
    for (let i = 0; i < Math.round(7 * power); i++) {
      const side = i % 2 ? 1 : -1;
      const speed = rand(0.5, 2.3) * Math.sqrt(power) * cs * side;
      this.p?.emit({
        kind: 'puff', x: x + face.x * side * 0.08 * cs, y: y + face.y * side * 0.08 * cs,
        vx: face.x * speed + back.dc * rand(0.1, 1.1) * cs, vy: face.y * speed * 0.85 + back.dr * rand(0.1, 0.8) * cs - 0.2 * cs,
        size: rand(0.17, 0.34) * Math.sqrt(power) * cs, grow: 1.9, drag: 0.02, life: rand(280, 500) * pace, delay, alpha: rand(0.7, 0.95),
      });
    }
  }

  /** 맞은 것의 머리에 얹힌 눈이 부스스 떨어진다. (맞은 것은 흔들지 않는다.) */
  sift(x: number, y: number, width: number, count: number, delay = 0): void {
    for (let i = 0; i < count; i++) {
      const grain = i % 3 !== 0;
      this.p?.emit({
        kind: grain ? 'chunk' : 'puff', x: x + rand(-0.5, 0.5) * width, y: y + rand(-0.03, 0.03) * this.cs,
        vx: rand(-0.2, 0.2) * this.cs, vy: rand(-0.35, 0.1) * this.cs, gravity: (grain ? 6 : 1.4) * this.cs, drag: 0.4,
        size: (grain ? rand(0.05, 0.11) : rand(0.12, 0.2)) * this.cs, grow: grain ? 0.8 : 1.6, rotation: rand(0, 6), spin: rand(-5, 5),
        life: rand(360, 560) * this.pace, delay: delay + rand(0, 90) * this.pace, alpha: grain ? 1 : 0.7,
      });
    }
  }

  /** 눈꽃을 먹은 몸에서 위로 솟는 반짝임 하나. `along` 은 그 몸의 빠르기(초당 칸): 얼마쯤 따라간다. */
  twinkle(x: number, y: number, color: string, delay: number, along: { x: number; y: number }): void {
    this.p?.emit({
      kind: 'star', color, x, y, vx: (along.x * 0.45 + rand(-0.7, 0.7)) * this.cs, vy: (along.y * 0.45 - rand(1.1, 2.5)) * this.cs, drag: 0.09,
      size: rand(0.13, 0.27) * this.cs, grow: 0.25, rotation: rand(-0.3, 0.3), spin: rand(-2.5, 2.5), life: rand(430, 640) * this.pace, delay,
    });
  }

  stars(x: number, y: number, count: number, colors: readonly string[], reach = 1, delay = 0): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-0.25, 0.25);
      const speed = rand(1.4, 3) * reach * this.cs;
      this.p?.emit({
        kind: 'star', color: colors[i % colors.length], x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.5 * this.cs,
        gravity: 1.6 * this.cs, drag: 0.04, size: rand(0.13, 0.27) * this.cs, grow: 0.4, rotation: rand(0, 1), spin: rand(-3, 3),
        life: rand(460, 780) * this.pace, delay,
      });
    }
  }

  sparks(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(1.6, 4.4) * this.cs;
      this.p?.emit({
        kind: 'spark', x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.6 * this.cs, gravity: 5 * this.cs, drag: 0.08,
        size: rand(0.16, 0.34) * this.cs, grow: 0.4, life: rand(220, 420) * this.pace,
      });
    }
  }

  motes(x: number, y: number, count: number, color: string, reach = 1): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + rand(-0.3, 0.3);
      const speed = rand(0.7, 1.8) * reach * this.cs;
      this.p?.emit({
        kind: 'mote', color, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 0.3 * this.cs, drag: 0.05,
        size: rand(0.1, 0.22) * this.cs, grow: 0.3, life: rand(360, 620) * this.pace,
      });
    }
  }

  /** 녹아 오르는 김. */
  steam(x: number, y: number, count: number, delay = 0): void {
    for (let i = 0; i < count; i++) {
      this.p?.emit({
        kind: 'puff', x: x + rand(-0.26, 0.26) * this.cs, y, vx: rand(-0.25, 0.25) * this.cs, vy: rand(-1.3, -0.6) * this.cs, drag: 0.4,
        size: rand(0.2, 0.36) * this.cs, grow: 1.9, life: rand(520, 860) * this.pace, delay: delay + rand(0, 140), alpha: 0.85,
      });
    }
  }
}

/** 퍼지는 고리. */
export function ring(layer: HTMLElement, x: number, y: number, size: number, color: string, ms: number, flat = true, delay = 0): void {
  const element = document.createElement('div');
  element.className = 'fx-ring';
  element.style.left = `${x - size / 2}px`;
  element.style.top = `${y - size / 2}px`;
  element.style.width = `${size}px`;
  element.style.height = `${size}px`;
  element.style.borderColor = color;
  layer.appendChild(element);
  const squash = flat ? 0.55 : 1;
  if (delay) element.style.opacity = '0';
  play(element, [
    { transform: `scale(0.25, ${0.25 * squash})`, opacity: 0.95 },
    { transform: `scale(1, ${squash})`, opacity: 0 },
  ], { duration: ms, delay, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)' })!.onfinish = () => element.remove();
}
