// 눈가루 같은 작은 조각들 — 캔버스 한 장에 모아 그린다. 조각이 하나도 없으면 아무 일도 하지 않는다.
// 갈라지는 공(shards.ts)처럼 스스로 그리는 것은 그 밑에 깐다.

export type ParticleKind = 'puff' | 'chunk' | 'flake' | 'drop' | 'spark' | 'mote' | 'star' | 'shard';

export interface ParticleInit {
  kind: ParticleKind;
  /** Board pixels (0,0 = the board's top-left corner). */
  x: number;
  y: number;
  vx?: number;          // px / s
  vy?: number;
  gravity?: number;     // px / s²
  drag?: number;        // speed kept after one second (0..1)
  life: number;         // ms
  delay?: number;       // ms
  size: number;         // px
  grow?: number;        // size at the end, relative to the start
  rotation?: number;    // rad
  spin?: number;        // rad / s
  alpha?: number;
  color?: string;       // star · mote
}

interface Particle extends Required<Omit<ParticleInit, 'color'>> {
  color: string;
  age: number;
}

/** Draws itself in board pixels at a frame (its time, as on document.timeline). False when it is over. */
export type Picture = (g: CanvasRenderingContext2D, now: number) => boolean;

const MAX_PARTICLES = 420;
const STAMP = 64;
const TAU = Math.PI * 2;

const stamps = new Map<string, HTMLCanvasElement>();

// 조각 그림은 한 번만 그려 두고 찍는다.
function stamp(kind: ParticleKind, color: string): HTMLCanvasElement {
  const key = `${kind}|${color}`;
  const known = stamps.get(key);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = STAMP;
  canvas.height = STAMP;
  const g = canvas.getContext('2d')!;
  g.translate(STAMP / 2, STAMP / 2);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const r = STAMP / 2;
  switch (kind) {
    case 'puff': {
      const fill = g.createRadialGradient(-r * 0.12, -r * 0.16, 0, 0, 0, r * 0.98);
      fill.addColorStop(0, 'rgba(255,255,255,0.98)');
      fill.addColorStop(0.34, 'rgba(250,253,255,0.82)');
      fill.addColorStop(0.68, 'rgba(228,241,253,0.32)');
      fill.addColorStop(1, 'rgba(206,227,247,0)');
      g.fillStyle = fill;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      break;
    }
    case 'chunk': {
      // 뭉친 눈에서 떨어져 나온 부스러기: 모가 난 덩이, 아래쪽 면은 그늘.
      const lump = new Path2D('M-20 5L-15 -13L-2 -19L6 -14L18 -11L22 4L13 17L1 14L-10 19Z');
      const under = new Path2D('M-20 5L-9 3L2 6L10 1L22 4L13 17L1 14L-10 19Z');
      g.lineWidth = 9;
      g.strokeStyle = 'rgba(74,110,164,0.85)';
      g.stroke(lump);
      g.lineWidth = 4;
      g.strokeStyle = '#ffffff';
      g.stroke(lump);
      g.fillStyle = '#ffffff';
      g.fill(lump);
      g.fillStyle = '#c4daf3';
      g.fill(under);
      break;
    }
    case 'flake':
      for (const [width, style] of [[r * 0.3, 'rgba(255,255,255,0.95)'], [r * 0.14, '#5f9ada']] as const) {
        g.lineWidth = width;
        g.strokeStyle = style;
        for (let i = 0; i < 6; i++) {
          g.save();
          g.rotate((i * TAU) / 6);
          g.beginPath();
          g.moveTo(0, 0);
          g.lineTo(0, -r * 0.78);
          g.moveTo(-r * 0.24, -r * 0.66);
          g.lineTo(0, -r * 0.44);
          g.lineTo(r * 0.24, -r * 0.66);
          g.stroke();
          g.restore();
        }
      }
      break;
    case 'drop':
      g.beginPath();
      g.moveTo(0, -r * 0.8);
      g.bezierCurveTo(r * 0.2, -r * 0.3, r * 0.56, 0, r * 0.56, r * 0.3);
      g.arc(0, r * 0.3, r * 0.56, 0, Math.PI);
      g.bezierCurveTo(-r * 0.56, 0, -r * 0.2, -r * 0.3, 0, -r * 0.8);
      g.closePath();
      g.fillStyle = '#6cc4f5';
      g.fill();
      g.lineWidth = r * 0.12;
      g.strokeStyle = 'rgba(36,98,158,0.9)';
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.beginPath();
      g.ellipse(-r * 0.2, r * 0.2, r * 0.12, r * 0.22, 0.3, 0, TAU);
      g.fill();
      break;
    case 'spark': {
      const fill = g.createLinearGradient(-r, 0, r, 0);
      fill.addColorStop(0, 'rgba(255,70,20,0)');
      fill.addColorStop(0.6, 'rgba(255,140,40,0.95)');
      fill.addColorStop(1, 'rgba(255,250,220,1)');
      g.fillStyle = fill;
      g.beginPath();
      g.ellipse(0, 0, r * 0.94, r * 0.16, 0, 0, TAU);
      g.fill();
      break;
    }
    case 'mote': {
      const fill = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.95);
      fill.addColorStop(0, '#ffffff');
      fill.addColorStop(0.28, color);
      fill.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = fill;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
      break;
    }
    case 'star':
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const radius = i % 2 ? r * 0.22 : r * 0.9;
        const angle = (i * TAU) / 8 - Math.PI / 2;
        g.lineTo(Math.cos(angle) * radius, Math.sin(angle) * radius);
      }
      g.closePath();
      g.fillStyle = color;
      g.fill();
      g.lineWidth = r * 0.08;
      g.strokeStyle = 'rgba(255,255,255,0.95)';
      g.stroke();
      break;
    case 'shard':
      g.beginPath();
      g.moveTo(-r * 0.1, -r * 0.82);
      g.lineTo(r * 0.56, -r * 0.12);
      g.lineTo(r * 0.2, r * 0.76);
      g.lineTo(-r * 0.6, r * 0.2);
      g.closePath();
      g.fillStyle = '#cfe8fb';
      g.fill();
      g.beginPath();
      g.moveTo(-r * 0.1, -r * 0.82);
      g.lineTo(r * 0.56, -r * 0.12);
      g.lineTo(-r * 0.06, r * 0.06);
      g.closePath();
      g.fillStyle = '#ffffff';
      g.fill();
      g.beginPath();
      g.moveTo(-r * 0.1, -r * 0.82);
      g.lineTo(r * 0.56, -r * 0.12);
      g.lineTo(r * 0.2, r * 0.76);
      g.lineTo(-r * 0.6, r * 0.2);
      g.closePath();
      g.lineWidth = r * 0.11;
      g.strokeStyle = 'rgba(44,84,136,0.85)';
      g.stroke();
      break;
  }
  stamps.set(key, canvas);
  return canvas;
}

export class ParticleField {
  private readonly canvas: HTMLCanvasElement;
  private list: Particle[] = [];
  private pictures: Picture[] = [];
  private raf = 0;
  private last = 0;
  private margin = 0;
  private scale = 1;
  private followers: { element: Element; until: number; every: number; next: number; emit: (x: number, y: number) => void }[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  /** Fit the canvas to the board, with room around it for pieces that fly off the edge. */
  resize(width: number, height: number, margin: number): void {
    const scale = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round((width + margin * 2) * scale);
    const h = Math.round((height + margin * 2) * scale);
    if (this.canvas.width === w && this.canvas.height === h && this.margin === margin) return;
    // 창 크기가 바뀌어도 날던 조각은 새 칸 크기에 맞춰 계속 난다(margin = 칸 한 변).
    const k = this.margin > 0 ? margin / this.margin : 1;
    if (k !== 1) {
      for (const p of this.list) {
        p.x *= k; p.y *= k; p.vx *= k; p.vy *= k; p.gravity *= k; p.size *= k;
      }
    }
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.style.left = `${-margin}px`;
    this.canvas.style.top = `${-margin}px`;
    this.canvas.style.width = `${width + margin * 2}px`;
    this.canvas.style.height = `${height + margin * 2}px`;
    this.margin = margin;
    this.scale = scale;
  }

  emit(init: ParticleInit): void {
    if (this.list.length >= MAX_PARTICLES) return;
    this.list.push({
      vx: 0, vy: 0, gravity: 0, drag: 0.2, delay: 0, grow: 1, rotation: 0, spin: 0, alpha: 1, color: '#fff',
      ...init, age: 0,
    });
    this.start();
  }

  show(picture: Picture): void {
    this.pictures.push(picture);
    this.start();
  }

  /** Shed pieces along the way of a moving element (the flying soul). */
  follow(element: Element, durationMs: number, everyMs: number, emit: (x: number, y: number) => void): void {
    const now = performance.now();
    this.followers.push({ element, until: now + durationMs, every: everyMs, next: now, emit });
    this.start();
  }

  clear(): void {
    this.list = [];
    this.pictures = [];
    this.followers = [];
  }

  dispose(): void {
    this.clear();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private start(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    const dt = Math.min(48, now - this.last);
    this.last = now;
    if (this.followers.length > 0) this.shed(now);

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.pictures = this.pictures.filter((picture) => {
      g.setTransform(this.scale, 0, 0, this.scale, this.margin * this.scale, this.margin * this.scale);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      return picture(g, now);
    });
    const step = dt / 1000;
    const alive: Particle[] = [];
    for (const p of this.list) {
      p.age += dt;
      const t = (p.age - p.delay) / p.life;
      if (t >= 1) continue;
      alive.push(p);
      if (t < 0) continue;
      const keep = Math.pow(p.drag, step);
      p.vx *= keep;
      p.vy = p.vy * keep + p.gravity * step;
      p.x += p.vx * step;
      p.y += p.vy * step;
      p.rotation += p.spin * step;
      // 빠르게 나타나 끝에서 스러진다.
      const fade = t < 0.08 ? t / 0.08 : t > 0.55 ? 1 - (t - 0.55) / 0.45 : 1;
      const size = p.size * (1 + (p.grow - 1) * t);
      if (size <= 0 || fade <= 0) continue;
      const angle = p.kind === 'spark' ? Math.atan2(p.vy, p.vx) : p.rotation;
      const s = (size / STAMP) * this.scale;
      const cos = Math.cos(angle) * s;
      const sin = Math.sin(angle) * s;
      g.setTransform(cos, sin, -sin, cos, (p.x + this.margin) * this.scale, (p.y + this.margin) * this.scale);
      g.globalAlpha = p.alpha * fade;
      g.globalCompositeOperation = p.kind === 'spark' ? 'lighter' : 'source-over';
      g.drawImage(stamp(p.kind, p.color), -STAMP / 2, -STAMP / 2);
    }
    this.list = alive;
    if (alive.length > 0 || this.followers.length > 0 || this.pictures.length > 0) {
      this.raf = requestAnimationFrame(this.tick);
    } else {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  };

  private shed(now: number): void {
    const box = this.canvas.getBoundingClientRect();
    const zoom = this.canvas.offsetWidth > 0 ? box.width / this.canvas.offsetWidth : 1;
    this.followers = this.followers.filter((f) => {
      if (now >= f.until || !f.element.isConnected) return false;
      if (now >= f.next) {
        f.next = now + f.every;
        const rect = f.element.getBoundingClientRect();
        f.emit(
          (rect.left + rect.width / 2 - box.left) / zoom - this.margin,
          (rect.top + rect.height / 2 - box.top) / zoom - this.margin,
        );
      }
      return true;
    });
  }
}
