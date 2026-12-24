import { TICK_MS } from '../../../utils/animation';
import { ballWidth } from './assets';
import { impact, type Stage } from './crash';
import { corners } from './keyframes';
import { cellOf, part, rand, type MotionInfo } from './motion';
import type { ParticleField } from './particles';
import { perform, type Moment } from './perform';
import type { Actor, TurnPlan } from './score';
import { breakUp, type Drawn, type Seat } from './shards';
import { Spray } from './spray';
import { motionAt, type Motion, type Track } from './track';

// 악보(score.ts · perform.ts)를 화면에서 연주한다.
//
// 물체마다 턴 전체의 움직임을 애니메이션 하나로 건다. 그래서 턴 도중에 화면(React)이 몇 번을 다시 그려도 움직임은 멎지
// 않는다 — 다시 그리는 일은 버튼·문·숫자 같은 판의 상태만 바꾸고, 물체가 어디에 있는지는 이 애니메이션만 정한다.
// 다음 턴이 끼어들면 물체가 지금 있는 자리와 빠르기에서 새 악보를 이어 가고, 새 턴과 상관없는 것은 하던 것을 끝까지 한다.

/** How long a thing takes to disappear in a hole, in ticks. */
const FALL = 1.25;
/** How long a thing waits at the end of its way for the board to come there too, in ms. */
const PATIENCE = 1500;
/** How far the snow on a ball turns per cell it rolls. Grid.css (.ball-skin) says the same for a ball at rest. */
const ROLL = 0.9;

/** One turn being played. Several can overlap. */
interface Turn {
  /** When it began (performance.now). Moves when the pace changes. */
  start: number;
  moments: Moment[];
  /** The next moment to come. */
  next: number;
}

/** The part of one thing in a turn. */
interface Voice {
  /** Its name. A body that the soul leaves gets a new one and goes on with what it was doing. */
  id: string;
  turn: Turn;
  track: Track;
  /** Null until it is on the board: half of a ball that has not split yet. */
  element: HTMLElement | null;
  animations: Animation[];
  /** The cells on its way, and how far along them the board has come. */
  way: readonly string[];
  shown: number;
  /** It left the board: what has its name after that is another thing. */
  lost: boolean;
  /** When it drops into a hole, and when it is done, in ticks of its turn. */
  falls: number | null;
  end: number;
  /** It becomes something else at the end (pieces, a snowman): nothing of it stays. */
  gone: boolean;
  part: Actor['part'];
  /** Where it left snow behind it the last time. */
  trail: { x: number; y: number };
}

export interface Scene {
  board: HTMLElement;
  /** The layer above the things: what is no longer on the board ends its part there. And the one under them. */
  layer: HTMLElement;
  ground: HTMLElement;
  particles: ParticleField | null;
  cellSize: number;
  /** A tick now, in ms. */
  tickMs: number;
}

export class Conductor {
  private scene: Scene | null = null;
  private rate = 1;
  private voices = new Map<string, Voice>();
  private turns = new Set<Turn>();
  private elements: ReadonlyMap<string, HTMLElement> = new Map();
  private places: ReadonlyMap<string, MotionInfo> = new Map();
  /** Halves of a ball that are still drawn as pieces (shards.ts), and the turn it broke in. */
  private pieces = new Map<string, Turn>();
  private raf = 0;

  /**
   * What the board shows now; called after every commit, before anything else. With `jump` the board
   * was replaced (undo, reset): everything is in its place at once.
   */
  commit(scene: Scene, elements: ReadonlyMap<string, HTMLElement>, places: ReadonlyMap<string, MotionInfo>, jump: boolean): void {
    const resized = this.scene !== null && this.scene.cellSize !== scene.cellSize;
    const before = this.places;
    if (jump) this.stop();
    else this.rename(before, places);
    this.scene = scene;
    this.elements = elements;
    this.places = places;
    this.setPace(TICK_MS / Math.max(1, scene.tickMs));

    for (const voice of this.voices.values()) {
      const element = elements.get(voice.id);
      if (element && element !== voice.element) this.play(voice, element);
      else if (resized && voice.element) this.play(voice, voice.element);
      // 구멍에 빠지는 것은 판에서 사라진 뒤에도 마저 떨어진다. 떼었다 붙여도 걸어 둔 애니메이션은 이어진다.
      if (!element && voice.falls !== null && voice.element && !voice.element.isConnected) {
        voice.element.removeAttribute('data-motion-id');
        voice.element.classList.add('is-ghost');
        scene.layer.appendChild(voice.element);
      }
    }
    if (!jump) {
      for (const [id, to] of places) {
        const from = before.get(id);
        if (!from || cellOf(from) === cellOf(to)) continue;
        const voice = this.voices.get(id);
        const at = voice?.way.indexOf(cellOf(to), voice.shown) ?? -1;
        if (at < 0) this.slide(id, from, to);
        else voice!.shown = at;
      }
    }
    this.moveBeams();
  }

  /**
   * Names change hands when the soul moves. The body it leaves goes on under a new name; and a name that became free
   * may be given to something else, which has nothing to do with what the old one was doing.
   */
  private rename(before: ReadonlyMap<string, MotionInfo>, places: ReadonlyMap<string, MotionInfo>): void {
    for (const [id, voice] of [...this.voices]) {
      if (places.has(id)) {
        if (voice.lost) this.end(id);
        continue;
      }
      if (!voice.element) continue; // 아직 갈라지지 않은 공의 반쪽
      voice.lost = true;
      const was = before.get(id);
      if (was?.type !== 'player') continue;
      const heir = [...places].find(([other, at]) => at.type === 'snowman' && !before.has(other) && cellOf(at) === cellOf(was));
      if (!heir) continue;
      this.voices.delete(id);
      [voice.id] = heir;
      voice.lost = false;
      this.voices.set(voice.id, voice);
    }
  }

  /** Starts a turn; the board still shows where it begins. By the clock it began at `start`; everything goes on from where it is. */
  begin(plan: TurnPlan, start = this.now()): void {
    const { scene } = this;
    if (!scene) return;
    const turn: Turn = { start, moments: [], next: 0 };
    const { tracks, moments } = perform(plan, (id, later) => this.where(id, later), Math.min(1, this.ticks(turn)));
    turn.moments = moments;
    this.turns.add(turn);
    for (const { id, cells, runs, part } of plan.actors.values()) {
      this.end(id);
      const track = tracks.get(id);
      if (!track) continue;
      const last = runs.at(-1)?.end;
      const rests = track.from + (track.x.length - 1) * track.step;
      const falls = last === 'fall' ? moments.find((moment) => moment.kind === 'fall' && moment.id === id)?.at ?? rests : null;
      const voice: Voice = {
        id, turn, track, element: null, animations: [], way: cells.map(cellOf), shown: 0, lost: false, falls, gone: last === 'flat' || last === 'merge',
        end: falls === null ? rests : Math.max(rests, falls + FALL), trail: { x: track.x[0], y: track.y[0] }, part,
      };
      this.voices.set(id, voice);
      const element = part === 'whole' ? this.elements.get(id) : undefined;
      if (element) this.play(voice, element);
    }
    this.breakUp(plan, turn);
    this.wake();
  }

  /** The ball that breaks in this turn: its crack and its pieces are drawn on the canvas, the ball and the new ones are elements. */
  private breakUp(plan: TurnPlan, turn: Turn): void {
    const ball = [...plan.actors.values()].find(({ runs }) => runs.at(-1)?.end === 'flat');
    const voice = ball && this.voices.get(ball.id);
    const burst = turn.moments.find(({ kind }) => kind === 'burst');
    const skin = voice?.element?.querySelector<HTMLElement>('.ball');
    if (!ball || !voice?.element || !skin || !burst) return;
    const halves = [...plan.actors.values()].filter(({ part }) => part === 'half' || part === 'ghost');
    for (const { id } of halves) this.pieces.set(id, turn);
    const seat = this.seatOf(voice.element);
    const { track } = voice;
    this.scene!.particles?.show(breakUp({
      size: ball.mass[0], way: burst.way, cracks: turn.moments.find(({ kind }) => kind === 'crack')?.at ?? burst.at, bursts: burst.at, seat, skin,
      ball: (t) => (this.voices.get(ball.id) === voice || t >= burst.at ? drawnAt(track, t) : null),
      halves: halves.map(({ id, runs: [{ from, to, over }], ways, mass, part: kind }) => ({
        way: (ways[0] ?? over)!, blocked: from === to, seat: () => { const element = this.elements.get(id); return element ? this.seatOf(element) : null; },
        radius: ballWidth(mass[mass.length - 1]) / 2, drawn: () => (this.pieces.get(id) === turn ? this.drawn(id, kind) : null),
        // 둥글어졌다: 이제부터는 판의 물체가 보인다.
        done: () => { if (this.pieces.get(id) === turn) this.reveal(id); },
      })),
    }, () => this.scene!.cellSize, (now) => this.ticks(turn, now)));
  }

  private reveal(id: string): void {
    this.pieces.delete(id);
    const seat = this.elements.get(id)?.querySelector<HTMLElement>('.obj-seat');
    if (seat) seat.style.visibility = '';
  }

  /** How a half looks right now, wherever it is: in its own turn, taken along by the next one, or at rest. */
  private drawn(id: string, kind: Actor['part']): Drawn | null {
    const voice = this.voices.get(id);
    if (voice) return drawnAt(voice.track, this.ticks(voice.turn));
    const at = this.places.get(id);
    return at && kind !== 'ghost' ? { x: at.col, y: at.row, sx: 1, sy: 1, lift: 0 } : null;
  }

  /** How a cell places what stands in it: beside a corner wall, in a tunnel, in a closed colour wall (Grid.css .obj-seat). */
  private seatOf(element: HTMLElement): Seat {
    const cell = element.getBoundingClientRect();
    const seat = element.querySelector('.obj-seat')!.getBoundingClientRect();
    return {
      x: (seat.left + seat.width / 2 - cell.left) / cell.width - 0.5, y: (seat.top + seat.height / 2 - cell.top) / cell.height - 0.5,
      scale: seat.width / cell.width,
    };
  }

  /** Everything is where its cell is, at once. */
  stop(): void {
    const lasers = [...this.voices.values()].some(({ track }) => track.type === 'laser');
    if (lasers) for (const beam of this.scene!.board.querySelectorAll<HTMLElement>('.beam')) shiftBeam(beam, 0, 0);
    for (const id of [...this.voices.keys()]) this.end(id);
    for (const id of [...this.pieces.keys()]) this.reveal(id);
    for (const crack of this.scene?.board.querySelectorAll('.ball-crack') ?? []) crack.remove();
    this.turns.clear();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** The time until a thing stands still, in ms. */
  left(id: string): number {
    const voice = this.voices.get(id);
    return voice && this.scene ? Math.max(0, voice.end - this.ticks(voice.turn)) * this.scene.tickMs : 0;
  }

  /** The turn itself shows how this thing leaves the board: it drops into a hole, breaks, or becomes part of a snowman. */
  takesAway(id: string): boolean {
    const voice = this.voices.get(id);
    return !!voice && (voice.gone || voice.falls !== null);
  }

  /** The turn itself brings this thing in: it is half of a ball that splits, or the snowman that two halves become. */
  bringsIn(id: string): boolean {
    return this.voices.has(id);
  }

  /** The middle of a thing as it is drawn in `ms`, in cells from the top left corner of the board. */
  middle(id: string, ms = 0): { x: number; y: number } | null {
    const voice = this.voices.get(id);
    const at = this.places.get(id);
    if (!voice) return at ? { x: at.col + 0.5, y: at.row + 0.5 } : null;
    const { x, y, lift } = drawnAt(voice.track, this.ticks(voice.turn, this.now() + ms));
    return { x: x + 0.5, y: y + 0.5 - lift };
  }

  // ── 시간 ──

  // document.timeline 과 같은 시계다. 다만 그쪽은 마지막 프레임의 때라서, 판을 그리느라 늦어지면 그만큼 뒤처져 있다.
  private now(): number {
    return performance.now();
  }

  private ticks(turn: Turn, at = this.now()): number {
    return ((at - turn.start) * this.rate) / TICK_MS;
  }

  /** The pace changed: everything goes on from where it is. */
  private setPace(rate: number): void {
    if (Math.abs(rate - this.rate) < 0.001) return;
    const now = this.now();
    for (const turn of this.turns) turn.start = now - ((now - turn.start) * this.rate) / rate;
    this.rate = rate;
    for (const { animations, turn } of this.voices.values()) for (const animation of animations) this.tune(animation, turn);
  }

  private tune(animation: Animation, turn: Turn): void {
    animation.playbackRate = this.rate;
    animation.startTime = turn.start;
  }

  // ── 한 물체의 몫 ──

  /** Hands a thing its part: where it goes, how it is pressed, how its snow rolls. */
  private play(voice: Voice, element: HTMLElement): void {
    const { track, turn } = voice;
    const { cellSize: cs } = this.scene!;
    const { x, y, sx, sy, rot, lift } = track;
    for (const animation of voice.animations) animation.cancel();
    voice.element = element;
    voice.animations = [];
    const seat = element.querySelector<HTMLElement>('.obj-seat');
    if (this.pieces.has(voice.id) && seat) seat.style.visibility = 'hidden';

    const last = x.length - 1;
    const add = (target: Element | null, frames: Keyframe[], timing: KeyframeAnimationOptions) => {
      const animation = target?.animate(frames, timing);
      if (!animation) return;
      this.tune(animation, turn);
      voice.animations.push(animation);
    };
    /** Draws some channels of the track; those that never change need nothing. */
    const draw = (target: Element | null, channels: number[][], slack: number[], frame: (k: number) => Keyframe) => {
      if (!target || last < 1 || channels.every((list, c) => list.every((value) => Math.abs(value - list[last]) < slack[c] * 0.1))) return;
      add(target, corners(channels, slack).map((k) => ({ ...frame(k), offset: k / last })), {
        duration: last * track.step * TICK_MS, delay: track.from * TICK_MS, fill: 'both',
      });
    };
    const px = (cells: number) => Math.round(cells * cs * 100) / 100;
    const round = (value: number) => Math.round(value * 1000) / 1000;

    draw(element, [x, y], [0.003, 0.003], (k) => ({ transform: `translate(${px(x[k])}px, ${px(y[k])}px)` }));
    const ball = track.type === 'snowball';
    if (ball) {
      draw(element.querySelector('.ball-skin'), [x, y], [0.01, 0.01], (k) => ({ backgroundPosition: `${px(x[k] * ROLL)}px ${px(y[k] * ROLL)}px` }));
    }
    // 기준점이 발밑이라, 공은 줄어든 만큼 올려 가운데를 지킨다. 그림자는 발밑을 따라간다.
    const rise = sy.map((value) => (ball ? -track.half * (1 - value) : 0));
    draw(part(element, 'body'), [sx, sy, rot], [0.006, 0.006, 0.3], (k) => ({
      transform: `translateY(${px(rise[k])}px) rotate(${round(rot[k])}deg) scale(${round(sx[k])}, ${round(sy[k])})`,
    }));
    draw(part(element, 'lift'), [lift], [0.004], (k) => ({ transform: `translateY(${px(-lift[k])}px)` }));
    draw(part(element, 'shadow'), [rise, lift], [0.004, 0.004], (k) => ({
      transform: `translateY(${px(rise[k])}px) scale(${round(1 - lift[k] * 1.4)})`, opacity: round(1 - lift[k] * 2.3),
    }));

    // 깨지거나 합쳐지는 것은 그 순간에, 뭉쳐서 생기는 눈사람은 뭉친 다음에: 판이 언제 바뀌어도 둘이 겹쳐 보이지 않는다.
    if (voice.gone) add(seat, [{ opacity: 0 }, { opacity: 0 }], { duration: 1, delay: (track.from + last * track.step) * TICK_MS, fill: 'forwards' });
    if (voice.part === 'built') add(seat, [{ opacity: 0 }, { opacity: 0 }], { duration: track.from * TICK_MS, fill: 'backwards' });

    if (voice.falls === null) return;
    // 구멍 가장자리를 넘어 기울며 떨어진다.
    const timing: KeyframeAnimationOptions = { duration: FALL * TICK_MS, delay: voice.falls * TICK_MS, fill: 'forwards' };
    if (seat) seat.style.transformOrigin = '50% 60%';
    const lean = x[last] - x[0];
    add(seat, [
      { transform: 'translateY(0) scale(1) rotate(0deg)', opacity: 1, filter: 'brightness(1)', easing: 'cubic-bezier(0.4, 0, 0.9, 0.7)' },
      { transform: `translateY(12%) scale(0.06) rotate(${Math.sign(lean) * 12 + rand(60, 130)}deg)`, opacity: 0.15, filter: 'brightness(0.2)' },
    ], timing);
    add(part(element, 'shadow'), [{ opacity: 1 }, { opacity: 0, offset: 0.2 }, { opacity: 0 }], timing);
  }

  /** Something changed its cell and no turn tells how (several turns were shown as one): it goes there straight. */
  private slide(id: string, from: MotionInfo, to: MotionInfo): void {
    const now = this.where(id, 0, from)?.is ?? { x: 0, y: 0 };
    const start = { x: from.col + now.x, y: from.row + now.y };
    this.end(id);
    const element = this.elements.get(id);
    if (!element || Math.hypot(to.col - start.x, to.row - start.y) > 1.6) return;
    const steps = Array.from({ length: 13 }, (_, k) => 1 - (1 - k / 12) ** 2);
    const flat = steps.map(() => 1);
    const zero = steps.map(() => 0);
    const track: Track = {
      id, type: to.type, from: 0, step: 1 / 12, half: to.half, sx: flat, sy: flat, rot: zero, lift: zero, heldX: zero, heldY: zero,
      x: steps.map((k) => start.x + (to.col - start.x) * k), y: steps.map((k) => start.y + (to.row - start.y) * k),
    };
    const turn: Turn = { start: this.now(), moments: [], next: 0 };
    this.turns.add(turn);
    const voice: Voice = {
      id, turn, track, element: null, animations: [], way: [cellOf(to)], shown: 0, lost: false, falls: null, end: 1, gone: false, part: 'whole',
      trail: { x: start.x, y: start.y },
    };
    this.voices.set(id, voice);
    this.play(voice, element);
    this.wake();
  }

  /** Its cell takes it back. */
  private end(id: string): void {
    const voice = this.voices.get(id);
    if (!voice) return;
    for (const animation of voice.animations) animation.cancel();
    if (voice.falls !== null && !this.elements.has(id)) voice.element?.remove();
    this.voices.delete(id);
    // 다음 턴이 뭉치던 눈사람을 데려간다: 두 반쪽도 거기서 끝난다.
    if (voice.part === 'built') for (const other of [...this.voices.values()]) if (other.part === 'ghost' && other.turn === voice.turn) this.end(other.id);
  }

  /** The sample it is at (in between two, a fraction). */
  private sampleOf({ track, turn }: Voice): number {
    return Math.min(track.x.length - 1, Math.max(0, (this.ticks(turn) - track.from) / track.step));
  }

  /** What a thing is doing now, or `later` ticks from now, seen from its cell. Null when it does nothing. */
  private where(id: string, later = 0, at = this.places.get(id)): Motion | null {
    const voice = this.voices.get(id);
    return voice && at ? motionAt(voice.track, this.ticks(voice.turn) + later, at) : null;
  }

  // ── 때에 맞춰 일어나는 일 ──

  private wake(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (): void => {
    this.raf = 0;
    const { scene } = this;
    if (!scene) return;
    const { layer, ground, particles, cellSize: cs, tickMs: d } = scene;
    const stage: Stage = { layer, ground, spray: new Spray(particles, cs, d), cs, d };

    for (const turn of this.turns) {
      const t = this.ticks(turn);
      for (; turn.next < turn.moments.length && turn.moments[turn.next].at <= t; turn.next += 1) {
        const moment = turn.moments[turn.next];
        // 다음 턴이 데려간 물체에게 남아 있던 일과, 화면이 오래 멎었던 동안 지나간 일은 건너뛴다.
        if (this.voices.get(moment.id)?.turn === turn && t - moment.at < 1.5) impact(stage, moment);
      }
    }
    this.leaveTrails(stage);
    this.moveBeams();

    for (const voice of [...this.voices.values()]) if (this.isDone(voice)) this.end(voice.id);
    const playing = new Set([...this.voices.values()].map(({ turn }) => turn));
    for (const turn of [...this.turns]) if (!playing.has(turn)) this.turns.delete(turn);
    if (this.turns.size > 0) this.wake();
  };

  private isDone({ id, turn, track, end, element, falls }: Voice): boolean {
    if (this.ticks(turn) < end) return false;
    const at = this.places.get(id);
    // 판에서 사라진 것: 구멍에 다 빠졌거나, 녹고 타는 연출(gridFx)이 잔상을 치웠다.
    if (!at) return falls !== null || !element?.isConnected;
    // 판이 아직 그 칸에 오지 않았으면 끝난 자리에서 기다린다. 끝내 오지 않으면 판이 맞다.
    const last = track.x.length - 1;
    const there = Math.abs(at.col - track.x[last]) < 0.01 && Math.abs(at.row - track.y[last]) < 0.01;
    return there || (this.ticks(turn) - end) * this.scene!.tickMs > PATIENCE;
  }

  /** Snow that a rolling ball leaves behind it, and that something heavy scrapes up. */
  private leaveTrails({ spray, cs }: Stage): void {
    for (const voice of this.voices.values()) {
      const { track, trail } = voice;
      if (track.type === 'player' || !voice.element?.isConnected) continue;
      const k = Math.floor(this.sampleOf(voice));
      if (k >= track.x.length - 1) continue;
      const dx = track.x[k] - trail.x;
      const dy = track.y[k] - trail.y;
      const speed = Math.hypot(track.x[k + 1] - track.x[k], track.y[k + 1] - track.y[k]) / track.step;
      const far = Math.hypot(dx, dy);
      if (far < 0.26) continue;
      voice.trail = { x: track.x[k], y: track.y[k] };
      if (speed < 0.6 || far > 1) continue;
      const way = { dr: dy / far, dc: dx / far };
      const x = track.x[k] + 0.5;
      const feet = track.y[k] + 0.5 + track.half * 0.86;
      if (track.type === 'snowball') spray.trail((x - way.dc * 0.24) * cs, (feet - way.dr * 0.24) * cs, way);
      else for (const side of [-1, 1]) spray.scuff((x + side * 0.38) * cs, feet * cs, { dr: 0, dc: side * 0.6 }, 1);
    }
  }

  /** A laser that is pushed takes its beam along; pushed along the beam, the beam is off until it stands. */
  private moveBeams(): void {
    const { scene } = this;
    if (!scene) return;
    for (const voice of this.voices.values()) {
      const at = this.places.get(voice.id);
      if (voice.track.type !== 'laser' || !at) continue;
      const beam = scene.board.querySelector<HTMLElement>(`.beam[data-at="${at.row},${at.col}"]`);
      if (!beam) continue;
      const k = Math.floor(this.sampleOf(voice));
      const x = voice.track.x[k] - at.col;
      const y = voice.track.y[k] - at.row;
      const lengthwise = beam.matches('.beam-left, .beam-right') ? x : y;
      shiftBeam(beam, x * scene.cellSize, y * scene.cellSize, Math.abs(lengthwise) > 0.08);
    }
  }
}

function drawnAt(track: Track, t: number): Drawn {
  return motionAt(track, t, { row: 0, col: 0 }).is;
}

function shiftBeam(beam: HTMLElement, x: number, y: number, off = false): void {
  beam.style.visibility = off ? 'hidden' : '';
  for (const piece of beam.children) (piece as HTMLElement).style.translate = x || y ? `${x}px ${y}px` : '';
}
