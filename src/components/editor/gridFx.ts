import type { Direction, Level } from '../../types';
import { isLevelCleared, type TurnFramePhase } from '../../engine/turn';
import { closedWallJudge, getNextPos, isButtonPressed, isClosedWallTile } from '../../engine/helpers';
import { buttonColor, buttonKind, wallKind } from '../../utils/buttonGroups';
import { ART, bodyScale, bodyTall, bodyWidth, flakePlace, flakeSrc, puddleSize } from './board/assets';
import { laserBeams } from './board/beams';
import type { Conductor } from './board/conductor';
import { DIRECTIONS, cellOf, part, play, rand, type MotionInfo } from './board/motion';
import type { ParticleField } from './board/particles';
import type { TurnPlan } from './board/score';
import { Spray, ring } from './board/spray';
import { GROWTH } from './board/track';
import { LAMPS } from './board/lamps';
import { middleOf, plateFace } from './board/plateShape';
import { archSides } from './board/terrain';

// 판에서 일어난 "사건"(녹기 · 자라기 · 사라짐 · 눈사람 만들기 · 영혼 이동 · 땅과 버튼 …) 연출
// (2026-11-30, 2026-12-23 새 그림에 맞춰 다시 씀, 2026-12-24 움직임과 충돌은 board/conductor.ts 로 옮김).
//
// 몸이 커지고 작아지는 것은 transform 이 아니라 scale·translate 로 움직인다: transform 은 conductor 의 것이라(눌림 · 기울기)
// 같이 쓰면 다음 턴이 시작할 때 덮여 크기가 튄다.
//
// 엔진에 이벤트 훅을 넣지 않는다 — 앞 프레임과 이번 프레임의 판을 비교해 무슨 일이 있었는지
// 알아낸다(adventure 게임 Main.gd 와 같은 원칙). 그래서 연출은 룰을 막지 않고, 판이 다음
// 프레임으로 넘어가도 이미 시작한 연출은 끝까지 돈다.

/** 재생 화면이 판을 보일 때마다 새로 만들어 Grid 에 넘기는 신호. */
export interface GridFxCue {
  seq: number;
  /** 이 판이 턴의 어느 프레임인가. 턴이 시작할 때(판은 아직 그대로)는 null. */
  phase: TurnFramePhase | null;
  /** 이제 시작하는 턴의 움직임. */
  plan?: TurnPlan;
  /** 그 턴이 시작한 것으로 칠 때(performance.now). 없으면 화면에 오르는 때. */
  since?: number;
  /** 도형 판: 방향 입력에 플레이어가 제자리에 남았다 — 그 방향으로 툭 나갔다 돌아온다. */
  bump?: Direction | null;
}

let cueSeq = 0;
export function makeFxCue(phase: TurnFramePhase | null, plan?: TurnPlan): GridFxCue {
  cueSeq += 1;
  return { seq: cueSeq, phase, plan };
}

/** 프레임 사이에 이어지는 것들 — Grid 가 하나 만들어 계속 넘긴다. */
export interface FxMemory {
  /** 영혼이 마지막으로 있던 칸(몸이 죽은 뒤 옮겨 갈 때의 출발점). */
  soulAt: { row: number; col: number; id: string } | null;
  /** 날고 있는 영혼을 바로 끝낸다. */
  endFlight: (() => void) | null;
}

export function createFxMemory(): FxMemory {
  return { soulAt: null, endFlight: null };
}

export interface FxContext {
  /** 지금 화면의 물체 요소(motionId → 요소). */
  elements: ReadonlyMap<string, HTMLElement>;
  /** 앞 프레임의 물체 요소 — 사라진 물체는 판에서 떨어져 나왔지만 여기 남아 있어 잔상으로 쓴다. */
  oldElements: ReadonlyMap<string, HTMLElement>;
  cells: ArrayLike<HTMLElement>;
  /** 물체 위 층 — 잔상·요정. */
  layer: HTMLElement;
  /** 물체 아래, 땅 위 층 — 식는 땅·퍼지는 고리. */
  ground: HTMLElement;
  particles: ParticleField | null;
  /** 물체의 움직임. 부딪히는 중이면 그것이 끝난 다음에 녹는다. */
  conductor: Conductor;
  level: Level;
  oldLevel: Level;
  cellSize: number;
  tickMs: number;
  phase: TurnFramePhase | null;
  previous: ReadonlyMap<string, MotionInfo>;
  next: ReadonlyMap<string, MotionInfo>;
  memory: FxMemory;
}

const SNOW_TYPES = new Set(['snowball', 'snowman', 'player']);
const SPRING = 'cubic-bezier(0.2, 0.9, 0.3, 1.25)';

/** 사라진 물체의 잔상. 판에서 빠진 요소를 그대로 옮겨 쓴다 — 하던 움직임도 이어진다. */
function makeGhost(ctx: FxContext, id: string): HTMLElement | null {
  const old = ctx.oldElements.get(id);
  if (!old) return null;
  const ghost = old.isConnected ? old.cloneNode(true) as HTMLElement : old;
  ghost.removeAttribute('data-motion-id');
  ghost.classList.add('is-ghost');
  ctx.layer.appendChild(ghost);
  return ghost;
}

/** 숨겨 두었다가 그때 보인다. */
function hideUntil(element: Element | null | undefined, ms: number): void {
  if (ms > 0) play(element, [{ opacity: 0 }, { opacity: 0 }], { duration: ms });
}

/** 몸의 숫자는 몸이 바뀔 때 바뀐다: 그때(ms)까지는 옛 크기를 말한다. */
function renumber(element: HTMLElement | undefined, was: number, ms: number): void {
  const number = element?.querySelector<HTMLElement>('.obj-num');
  if (!number || ms <= 0) return;
  const old = number.cloneNode(true) as HTMLElement;
  old.textContent = String(was);
  number.after(old);
  hideUntil(number, ms);
  play(old, [{ opacity: 1 }, { opacity: 1 }], { duration: ms })!.onfinish = () => old.remove();
}

function goalOpen(level: Level): boolean {
  for (let r = 0; r < level.height; r++) {
    for (let c = 0; c < level.width; c++) if (level.tiles[r][c].isKeyTile && !isButtonPressed(level, r, c)) return false;
  }
  return true;
}

// ───────────────────────── 사건 ─────────────────────────

/** 두 판 사이에 일어난 사건을 찾아 연출을 건다. */
export function runGridFx(ctx: FxContext): void {
  const { elements, layer, ground, particles, conductor, level, oldLevel, cellSize: cs, phase, previous, next, memory } = ctx;
  const d = Math.max(60, ctx.tickMs);
  const spray = new Spray(particles, cs, d);
  const mid = (at: { row: number; col: number }) => ({ x: (at.col + 0.5) * cs, y: (at.row + 0.5) * cs });
  /** 부딪혀 멈춘 턴에 녹으면, 부딪히는 것이 끝난 다음에 녹는다. */
  const restsIn = (id: string) => Math.min(d * 2.4, conductor.left(id));

  memory.endFlight?.();

  // 이번 프레임에 생긴 물체(새 id)를 칸으로 찾는다.
  const appearedAt = new Map<string, string>();
  for (const [id, info] of next) if (!previous.has(id)) appearedAt.set(cellOf(info), id);
  const vanished = [...previous].filter(([id]) => !next.has(id));
  /** 연출이 끝나야 드러나는 칸 → 기다리는 시간(ms). */
  const late = new Map<string, number>();

  // ── 1. 영혼 이동: 몸이 바뀌었다 → 겨울 요정이 옛 자리에서 새 몸으로 날아간다.
  const soulNow = [...next].find(([, info]) => info.type === 'player');
  const soulWas = memory.soulAt;
  const swapped = new Set<string>(); // 영혼이 드나든 두 칸 — 눈사람이 새로 생긴 것이 아니다.
  if (soulNow && soulWas && soulNow[0] !== soulWas.id) {
    const [id, to] = soulNow;
    const was = previous.get(id);
    if ((!was || cellOf(was) === cellOf(to)) && cellOf(to) !== cellOf(soulWas)) {
      swapped.add(cellOf(to));
      swapped.add(cellOf(soulWas));
      const sleeping = vanished.find(([, info]) => info.type === 'snowman' && info.row === to.row && info.col === to.col);
      flySoul(ctx, spray, soulWas, to, elements.get(id), sleeping ? makeGhost(ctx, sleeping[0]) : null, d);
    }
  }
  if (soulNow) memory.soulAt = { row: soulNow[1].row, col: soulNow[1].col, id: soulNow[0] };

  // ── 2. 크기 변화(녹기·눈꽃 먹기)와 눈덩이 → 눈사람: 같은 몸이 커지거나 줄거나 바뀐다.
  for (const [id, info] of next) {
    const before = previous.get(id);
    if (!before) continue;
    const element = elements.get(id);
    const body = part(element, 'body');
    const at = mid(info);
    if (before.type === 'snowball' && info.type === 'snowman') {
      build(body, spray, ground, at, cs, d);
      continue;
    }
    if (before.size === info.size || before.type !== info.type) continue;
    const from = bodyScale(before.type, before.size) / bodyScale(info.type, info.size);
    if (Math.abs(from - 1) < 0.01) continue;
    // 발밑 높이도 달라졌다(물체는 칸 가운데 선다) — 옛 자리에서 시작한다.
    const drop = (info.foot - before.foot) * cs;
    if (from < 1) {
      eat(ctx, spray, id, info, before.size, d);
      // 자라는 때는 물리(perform.ts halfAt)와 같다.
      const timing: KeyframeAnimationOptions = {
        duration: GROWTH.takes * d, delay: GROWTH.after * d, easing: 'cubic-bezier(0.333, 0, 0.667, 1)', fill: 'backwards',
      };
      play(body, [{ scale: from, translate: `0 ${drop}px` }, { scale: 1, translate: '0 0' }], timing);
      play(part(element, 'shadow'), [{ scale: from }, { scale: 1 }], timing);
    } else if (element) {
      meltDown(ctx, spray, element, info, from, drop, d, restsIn(id));
    }
  }

  // ── 3. 사라진 물체: 구멍에 빠짐 · 녹아 사라짐 · 레이저 · 부서짐 · 쪼개짐.
  const newSnowmanCells = new Set<string>();
  for (const [id, info] of next) {
    if (info.type !== 'snowman' || swapped.has(cellOf(info))) continue;
    const before = previous.get(id);
    if (!before || before.type !== 'snowman' || before.size !== info.size) newSnowmanCells.add(cellOf(info));
  }
  const burning = new Set(laserBeams(level, closedWallJudge(level)).flatMap((beam) => beam.cells.map(cellOf)));

  for (const [id, info] of vanished) {
    const cell = cellOf(info);
    if (swapped.has(cell) || conductor.takesAway(id)) continue;
    const at = mid(info);
    // 같은 칸에 새 물체가 섰다(눈사람 생성 · 쪼개기 가운데 조각) — 새 물체의 연출이 말해 준다.
    if (appearedAt.has(cell)) {
      if (info.type === 'snowball' && next.get(appearedAt.get(cell)!)?.type === 'snowball') {
        spray.burst('chunk', at.x, at.y, 8, { speed: 0.85 });
        spray.puffs(at.x, at.y + cs * 0.1, 6, 0.8);
      }
      continue;
    }

    // 발밑이 무너졌다: 하던 움직임을 마치고 그 자리에서 빠진다.
    if (level.tiles[info.row]?.[info.col]?.isHole) {
      const ghost = makeGhost(ctx, id);
      if (!ghost) continue;
      const seat = ghost.querySelector<HTMLElement>('.obj-seat');
      const wait = restsIn(id);
      if (seat) seat.style.transformOrigin = '50% 60%';
      part(ghost, 'shadow')?.remove();
      play(seat, [
        { transform: 'translateY(0) scale(1) rotate(0deg)', opacity: 1, filter: 'brightness(1)', easing: 'linear' },
        { transform: 'translateY(2%) scale(0.92) rotate(0deg)', opacity: 1, filter: 'brightness(0.9)', offset: 0.14, easing: 'cubic-bezier(0.4, 0, 0.9, 0.7)' },
        { transform: `translateY(12%) scale(0.06) rotate(${rand(60, 140)}deg)`, opacity: 0.15, filter: 'brightness(0.2)' },
      ], { duration: d * 2.2, delay: wait, fill: 'forwards' })!.onfinish = () => ghost.remove();
      spray.rim(at.x, at.y, 9, wait + d * 1.1);
      continue;
    }

    // 눈사람 만들기에 쓰인 공(옆 칸에 새 눈사람): 잔상 없이 사라진다(2026-11-30 사용자 결정).
    if (info.type === 'snowball'
      && DIRECTIONS.some((dir) => newSnowmanCells.has(cellOf(getNextPos(info, dir))))) continue;

    const ghost = makeGhost(ctx, id);
    if (!ghost) continue;
    const seat = ghost.querySelector<HTMLElement>('.obj-seat') ?? ghost;
    const finish = () => ghost.remove();

    // 레이저에 맞음: 하얗게 달아올랐다가 불티와 김만 남는다.
    if (burning.has(cell)) {
      play(seat, [
        { filter: 'brightness(1) saturate(1)', opacity: 1, transform: 'scale(1)' },
        { filter: 'brightness(1.6) sepia(1) saturate(5) hue-rotate(-28deg)', opacity: 1, transform: 'scale(1.06)', offset: 0.35 },
        { filter: 'brightness(2.4) sepia(1) saturate(4) hue-rotate(-20deg)', opacity: 0, transform: 'scale(0.86, 0.5) translateY(30%)' },
      ], { duration: d * 2, easing: 'ease-in' })!.onfinish = finish;
      spray.sparks(at.x, at.y, 16);
      spray.steam(at.x, at.y, 6);
      if (SNOW_TYPES.has(info.type)) spray.burst('drop', at.x, at.y, 6, { speed: 0.7, delay: d * 0.6 });
      ring(layer, at.x, at.y, cs * 1.5, 'rgba(255, 130, 50, 0.9)', d * 2.4, false);
      continue;
    }

    if (phase === 'turn-end' && SNOW_TYPES.has(info.type)) {
      // 녹아 사라짐: 물이 되어 주저앉고, 고인 물이 잠깐 남았다가 땅과 함께 언다(cooling).
      // 부딪혀 멈춘 턴이면 잔상이 그 움직임을 마저 한 다음에 녹는다.
      const wait = restsIn(id);
      const ms = meltTime(d);
      late.set(cell, wait + ms * 0.65);
      const soak = () => ghost.classList.add('is-meltwater');
      if (wait > 0) play(ghost, [{ opacity: 1 }, { opacity: 1 }], { duration: wait })!.onfinish = soak;
      else soak();
      play(part(ghost, 'body') ?? ghost, [
        { scale: '1 1', opacity: 1 },
        { scale: '1.1 0.8', opacity: 1, offset: 0.3 },
        { scale: '1.35 0.34', opacity: 0.95, offset: 0.7 },
        { scale: '1.6 0.04', opacity: 0.5 },
      ], { duration: ms, delay: wait, easing: 'ease-in' })!.onfinish = finish;
      pool(ground, info, 2, cs, ms * 1.8, wait);
      runOff(spray, info, cs, 1.3, wait);
      continue;
    }

    // 부서짐: 톡 부풀었다 터지며 눈덩이 조각과 눈송이가 사방으로 튄다.
    play(seat, [
      { transform: 'scale(1)', opacity: 1, filter: 'brightness(1)' },
      { transform: 'scale(1.16, 0.9)', opacity: 1, filter: 'brightness(1.15)', offset: 0.35 },
      { transform: 'scale(1.3)', opacity: 0, filter: 'brightness(1.4)' },
    ], { duration: d * 1.2, easing: 'ease-out' })!.onfinish = finish;
    if (SNOW_TYPES.has(info.type)) {
      spray.burst('chunk', at.x, at.y, 15, { speed: 1.1, size: 1.15 });
      spray.puffs(at.x, at.y + cs * 0.12, 9, 1.05);
      ring(ground, at.x, at.y + cs * 0.1, cs * 1.5, 'rgba(255, 255, 255, 0.95)', d * 2.4);
    } else {
      spray.puffs(at.x, at.y + cs * 0.12, 8, 1);
    }
  }

  // ── 4. 새로 생긴 물체: 새 눈사람은 위에서 내려앉는다. 쪼개진 반쪽은 악보가 튀어나오게 한다(conductor).
  for (const [id, info] of next) {
    if (previous.has(id) || swapped.has(cellOf(info))) continue;
    if (conductor.bringsIn(id)) {
      // 눈꽃 위에 내려앉는 반쪽: 자라는 것은 악보(poses.ts)가 한다.
      if (info.size > 1 && oldLevel.tiles[info.row][info.col].isFlake) eat(ctx, spray, id, info, 1, d);
      continue;
    }
    const body = part(elements.get(id), 'body');
    if (info.type === 'snowman') {
      build(body, spray, ground, mid(info), cs, d);
      continue;
    }
    play(body, [
      { scale: 0, opacity: 0 },
      { scale: 1.14, opacity: 1, offset: 0.65 },
      { scale: 1, opacity: 1 },
    ], { duration: d * 2, easing: 'ease-out' });
  }

  // ── 5. 땅에서 일어난 일: 식음 · 새 눈꽃 · 균열 · 무너짐 · 버튼 · 목적지.
  if (oldLevel.width === level.width && oldLevel.height === level.height) {
    groundEvents(ctx, spray, d, late);
    wallEvents(ctx, spray);
  }

  if (phase === 'turn-end' && soulNow && isLevelCleared(level)) celebrate(ctx, spray, soulNow[1], d);
}

/** 눈꽃이 몸에 들어갈 때까지(틱). */
const PULL = 0.62;
const ICE = ['#3aa7ee', '#ffffff', '#8ed4ff'];

/**
 * 눈꽃을 먹는다: 다가오는 몸이 눈꽃을 빨아들이고, 서리빛으로 빛나며 반짝임이 위로 솟는다. 그동안에도 몸은 계속 가므로
 * 모두 움직이는 몸을 따라간다. 자라는 것은 부른 쪽의 몫이다.
 */
function eat(ctx: FxContext, spray: Spray, id: string, info: MotionInfo, size: number, d: number): void {
  const { conductor, elements, layer, ground, level, cellSize: cs } = ctx;
  const cell = { x: info.col + 0.5, y: info.row + 0.5 };
  // 눈사람과 플레이어는 입으로, 공은 한가운데로.
  const width = info.type === 'snowball' ? info.half * 2 : bodyWidth(size);
  const tall = bodyTall(size);
  const up = info.type === 'snowball' ? 0 : (1 - tall) / 2 + tall * 0.68 - 0.5;
  const mouth = (ms: number) => { const at = conductor.middle(id, ms) ?? cell; return { x: at.x, y: at.y - up }; };
  /** 아직 멀리 있으면(날아오는 반쪽) 가까이 올 때까지 기다린다. */
  let wait = 0;
  while (wait < d * 3 && Math.hypot(mouth(wait).x - cell.x, mouth(wait).y + up - cell.y) > 0.56) wait += d / 16;

  const tile = level.tiles[info.row][info.col];
  const place = flakePlace(tile);
  const flake = document.createElement('div');
  flake.className = 'fx-flake';
  const lies = `<div class="art-flake on-${place}"><img src="${flakeSrc(place)}" alt=""></div>`;
  if (place === 'button') {
    const { left, top, width, height } = middleOf(plateFace(tile, archSides(level, info.row, info.col)), 0.68);
    flake.innerHTML = `<div class="in-plate is-flake" style="left:${left};top:${top};width:${width};height:${height}">${lies}</div>`;
  } else flake.innerHTML = wallKind(tile) ? `<div class="frame-things">${lies}</div>` : lies;
  layer.appendChild(flake);
  const steps = 10;
  play(flake, Array.from({ length: steps + 1 }, (_, k) => {
    const u = k / steps;
    const to = mouth(wait + u * PULL * d);
    const pull = u ** 2;
    const at = { x: cell.x + (to.x - cell.x) * pull, y: cell.y + (to.y - cell.y) * pull };
    return {
      transform: `translate(${(at.x - 0.5) * cs}px, ${(at.y - 0.5) * cs}px) rotate(${170 * pull}deg) scale(${1 - 0.86 * u ** 1.7})`,
      opacity: u > 0.9 ? 0.7 : 1,
    };
  }), { duration: PULL * d, delay: wait, fill: 'backwards' })!.onfinish = () => flake.remove();

  const swallowed = wait + PULL * d * 0.85;
  const element = elements.get(id);
  play(part(element, 'lift'), [
    { filter: 'brightness(1) drop-shadow(0 0 0 rgba(96, 190, 255, 0))' },
    { filter: `brightness(1.12) drop-shadow(0 0 ${cs * 0.09}px rgba(70, 176, 250, 0.95))`, offset: 0.28 },
    { filter: 'brightness(1) drop-shadow(0 0 0 rgba(96, 190, 255, 0))' },
  ], { duration: d * 2.6, delay: swallowed });
  renumber(element, size, swallowed);
  play(element?.querySelector('.obj-num'), [
    { transform: 'scale(1)' }, { transform: 'scale(1.7)', offset: 0.4 }, { transform: 'scale(1)' },
  ], { duration: d * 2.6, delay: swallowed, easing: 'ease-out' });
  ring(ground, cell.x * cs, (cell.y + 0.16) * cs, cs * 1.3, 'rgba(96, 188, 250, 0.95)', d * 3, true, swallowed);
  for (let i = 0; i < 11; i++) {
    const at = swallowed + d * i * 0.08;
    const from = mouth(at);
    const then = mouth(at + 30);
    spray.twinkle((from.x + rand(-0.55, 0.55) * width) * cs, (from.y + rand(-0.3, 0.5) * width) * cs, ICE[i % ICE.length], at, {
      x: (then.x - from.x) / 0.03, y: (then.y - from.y) / 0.03,
    });
  }
}

const meltTime = (d: number) => Math.min(560, Math.max(380, d * 3.6));

/** 녹아 작아짐: 겉에 있던 눈이 물이 되어 흘러내리고, 그 안에서 한 치수 작은 몸이 남는다. */
function meltDown(
  ctx: FxContext, spray: Spray, element: HTMLElement, info: MotionInfo, from: number, drop: number, d: number, wait: number,
): void {
  const { ground, layer, cellSize: cs } = ctx;
  const ms = meltTime(d);
  const old = `translateY(${drop}px) scale(${from})`;
  play(part(element, 'body'), [
    { translate: `0 ${drop}px`, scale: `${from} ${from}` },
    { translate: `0 ${drop * 0.5}px`, scale: `${(from + 1) / 2 * 1.04} ${(from + 1) / 2 * 0.88}`, offset: 0.4 },
    { translate: '0 0', scale: '0.95 1.05', offset: 0.75 },
    { translate: '0 0', scale: '1 1' },
  ], { duration: ms, delay: wait, easing: 'ease-out', fill: 'backwards' });
  renumber(element, info.size + 1, wait + ms * 0.7);
  play(element.querySelector('.obj-num'), [
    { transform: 'scale(1)' }, { transform: 'scale(1)', offset: 0.42 }, { transform: 'scale(1.9)', offset: 0.62 }, { transform: 'scale(1.7)', offset: 0.78 }, { transform: 'scale(1)' },
  ], { duration: ms * 1.6, delay: wait, easing: 'ease-out' });

  const shell = element.cloneNode(true) as HTMLElement;
  shell.removeAttribute('data-motion-id');
  shell.classList.add('is-ghost', 'is-meltwater');
  layer.appendChild(shell);
  hideUntil(shell, wait);
  play(part(shell, 'body') ?? shell, [
    { transform: old, opacity: 0.9 },
    { transform: `translateY(${drop}px) scale(${from * 1.12}, ${from * 0.72})`, opacity: 0.85, offset: 0.35 },
    { transform: `translateY(${drop}px) scale(${from * 1.3}, ${from * 0.26})`, opacity: 0.85, offset: 0.75 },
    { transform: `translateY(${drop}px) scale(${from * 1.45}, ${from * 0.04})`, opacity: 0 },
  ], { duration: ms, delay: wait, easing: 'ease-in' })!.onfinish = () => shell.remove();
  pool(ground, info, info.size + 1, cs, ms * 1.7, wait);
  runOff(spray, info, cs, 1, wait);
}

/** 녹은 물이 발밑에 넓게 퍼졌다가 스며든다. */
function pool(ground: HTMLElement, at: MotionInfo, size: number, cs: number, ms: number, wait: number): void {
  const water = document.createElement('img');
  water.src = ART.puddle;
  water.alt = '';
  water.className = 'fx-pool';
  const { width, height } = puddleSize(size);
  const w = width * 1.12 * cs;
  const h = height * 1.25 * cs;
  water.style.width = `${w}px`;
  water.style.height = `${h}px`;
  water.style.left = `${(at.col + 0.5) * cs - w / 2}px`;
  water.style.top = `${(at.row + 1 - at.foot) * cs - h * 0.52}px`;
  ground.appendChild(water);
  hideUntil(water, wait);
  play(water, [
    { transform: 'scale(0.2)', opacity: 0.9, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)' },
    { transform: 'scale(1)', opacity: 1, offset: 0.35 },
    { transform: 'scale(1.03)', opacity: 1, offset: 0.7 },
    { transform: 'scale(0.9)', opacity: 0 },
  ], { duration: ms, delay: wait })!.onfinish = () => water.remove();
}

/** 튀는 물방울과 피어오르는 김. */
function runOff(spray: Spray, at: MotionInfo, cs: number, amount: number, wait: number): void {
  const x = (at.col + 0.5) * cs;
  const y = (at.row + 0.5) * cs;
  spray.burst('drop', x, y, Math.round(11 * amount), { speed: 0.72, up: 1.25, size: 1.5, last: 1.5, delay: wait });
  spray.steam(x, y - cs * 0.2, Math.round(8 * amount), wait);
}

function build(body: HTMLElement | null, spray: Spray, ground: HTMLElement, at: { x: number; y: number }, cs: number, d: number): void {
  play(body, [
    { translate: '0 -34%', scale: '0.9 1.12' },
    { translate: '0 0', scale: '1.16 0.82', offset: 0.36 },
    { translate: '0 0', scale: '0.95 1.06', offset: 0.66 },
    { translate: '0 0', scale: '1 1' },
  ], { duration: d * 2.8, easing: 'ease-out' });
  spray.puffs(at.x, at.y + cs * 0.3, 9, 0.95, d * 0.6);
  spray.stars(at.x, at.y - cs * 0.1, 6, ['#ffffff', '#bfe3ff'], 0.7);
  ring(ground, at.x, at.y + cs * 0.28, cs * 1.35, 'rgba(255, 255, 255, 0.95)', d * 3);
}

/** 겨울 요정이 옛 몸(또는 죽은 자리)에서 떠올라 새 몸으로 들어간다. 도착할 때까지 새 몸은 자고 있다. */
function flySoul(
  ctx: FxContext, spray: Spray, from: { row: number; col: number }, to: { row: number; col: number },
  target: HTMLElement | undefined, sleeping: HTMLElement | null, d: number,
): void {
  const { layer, ground, cellSize: cs, particles, memory } = ctx;
  const distance = Math.hypot(to.row - from.row, to.col - from.col);
  const ms = Math.min(760, d * (2.4 + Math.min(4, distance) * 0.45));
  const a = { x: (from.col + 0.5) * cs, y: (from.row + 0.42) * cs };
  const b = { x: (to.col + 0.5) * cs, y: (to.row + 0.42) * cs };
  const lift = cs * (0.85 + distance * 0.12);
  const control = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - lift };
  const width = cs * 0.62;
  const height = width / (190 / 260);

  const fairy = document.createElement('img');
  fairy.src = ART.fairy;
  fairy.alt = '';
  fairy.className = 'fx-fairy';
  fairy.style.width = `${width}px`;
  fairy.style.height = `${height}px`;
  layer.appendChild(fairy);
  const flip = b.x < a.x - 1 ? -1 : 1;
  const frames: Keyframe[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * control.x + t ** 2 * b.x;
    const y = (1 - t) ** 2 * a.y + 2 * (1 - t) * t * control.y + t ** 2 * b.y;
    const scale = 0.45 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.12 + 0.04));
    frames.push({
      transform: `translate(${x - width / 2}px, ${y - height / 2}px) scale(${scale * flip}, ${scale}) rotate(${(0.5 - t) * -16}deg)`,
      opacity: t < 0.06 ? 0.4 : t > 0.96 ? 0.35 : 1,
    });
  }
  const flight = fairy.animate(frames, { duration: ms, easing: 'cubic-bezier(0.45, 0.1, 0.5, 0.95)', fill: 'forwards' });
  spray.motes(a.x, a.y, 9, '#b79bff');
  ring(ground, a.x, a.y + cs * 0.34, cs * 1.2, 'rgba(176, 140, 255, 0.9)', d * 2.4);
  particles?.follow(fairy, ms, 16, (x, y) => {
    particles.emit({
      kind: 'mote', color: Math.random() < 0.5 ? '#7fe3e6' : '#c4abff', x: x + rand(-0.12, 0.12) * cs, y: y + rand(0, 0.2) * cs,
      vx: rand(-0.2, 0.2) * cs, vy: rand(0, 0.4) * cs, size: rand(0.1, 0.2) * cs, grow: 0.2, life: rand(300, 520),
    });
  });

  const body = part(target, 'body');
  const hidden = target?.animate([{ opacity: 0 }, { opacity: 0 }], { duration: ms + 400, fill: 'forwards' });
  let over = false;
  const land = (arrived: boolean) => {
    if (over) return;
    over = true;
    memory.endFlight = null;
    flight.cancel();
    fairy.remove();
    sleeping?.remove();
    hidden?.cancel();
    if (!arrived) return;
    play(body, [
      { scale: '1 1' }, { scale: '0.9 1.14', offset: 0.3 }, { scale: '1.08 0.93', offset: 0.62 }, { scale: '1 1' },
    ], { duration: d * 2.6, easing: 'ease-out' });
    spray.motes(b.x, b.y, 12, '#7fe3e6', 1.1);
    spray.stars(b.x, b.y, 5, ['#ffffff', '#c9b6ff'], 0.7);
    // 솟은 색 벽 안이면 구멍 안에서만 번진다.
    ring(ground, b.x, b.y + cs * 0.34, cs * (isClosedWallTile(ctx.level, ctx.level.tiles[to.row][to.col]) ? 0.72 : 1.4), 'rgba(110, 220, 224, 0.95)', d * 3);
  };
  flight.onfinish = () => land(true);
  memory.endFlight = () => land(false);
}

function groundEvents(ctx: FxContext, spray: Spray, d: number, late: ReadonlyMap<string, number>): void {
  const { ground, cells, level, oldLevel, cellSize: cs, phase } = ctx;
  for (let row = 0; row < level.height; row++) {
    for (let col = 0; col < level.width; col++) {
      const was = oldLevel.tiles[row][col];
      const is = level.tiles[row][col];
      if (was === is) continue;
      const cell = cells[row * level.width + col];
      const x = (col + 0.5) * cs;
      const y = (row + 0.5) * cs;
      const wait = late.get(`${row},${col}`) ?? 0;

      // 다 녹은 몸이 남긴 물이 보인 다음에, 눌려 깨진 공은 깨진 다음에 언다.
      if (was.isWarm && !is.isWarm) cooling(ground, row, col, cs, phase === 'turn-end' ? meltTime(d) * 0.8 : d * 2.4, wait);

      if (!was.isFlake && is.isFlake) {
        play(cell?.querySelector('.art-flake > img') ?? null, [
          { transform: 'scale(0.2) rotate(-60deg)', opacity: 0 },
          { transform: 'scale(1.14) rotate(6deg)', opacity: 1, offset: 0.6 },
          { transform: 'scale(1) rotate(0deg)', opacity: 1 },
        ], { duration: d * 2.4, delay: wait, fill: 'backwards', easing: SPRING });
      }

      if (is.isCrack && is.crackArmed && !was.crackArmed) {
        play(cell?.querySelector('.art-crack') ?? null, [
          { transform: 'translate(0, 0)' }, { transform: `translate(${cs * 0.03}px, 0)` }, { transform: `translate(${-cs * 0.03}px, ${cs * 0.02}px)` },
          { transform: `translate(${cs * 0.02}px, ${-cs * 0.02}px)` }, { transform: 'translate(0, 0)' },
        ], { duration: d * 2 });
        spray.burst('shard', x, y + cs * 0.1, 5, { speed: 0.5, size: 0.7, up: 0.9 });
      }

      if (is.isHole && !was.isHole) {
        play(cell?.querySelector('.art-hole') ?? null, [
          { transform: 'scale(0.55)', opacity: 0 }, { transform: 'scale(1.04)', opacity: 1, offset: 0.55 }, { transform: 'scale(1)', opacity: 1 },
        ], { duration: d * 2.6, easing: 'ease-out' });
        spray.burst('shard', x, y, 12, { speed: 0.75, size: 1.25, up: 1.3 });
        spray.rim(x, y, 10);
      }

      const button = buttonKind(is);
      if (is.isKeyTile || button) {
        const pressed = isButtonPressed(level, row, col);
        if (pressed !== isButtonPressed(oldLevel, row, col)) {
          const { glow } = button ? LAMPS.groups[buttonColor(is, button)] : LAMPS.goal;
          if (pressed) ring(ground, x, y, cs * 1.5, glow, d * 3, false);
        }
      }

      if (is.isGoal && goalOpen(level) && !goalOpen(oldLevel)) {
        spray.stars(x, y, 16, ['#49e58b', '#ffffff', '#ffe27a'], 1.15);
        ring(ground, x, y, cs * 2.1, 'rgba(80, 232, 140, 0.95)', d * 4.5, false);
        play(cell?.querySelector('.goal-on') ?? null, [
          { transform: 'scale(0.6) rotate(-40deg)' }, { transform: 'scale(1.22) rotate(8deg)', offset: 0.55 }, { transform: 'scale(1) rotate(0deg)' },
        ], { duration: d * 4, easing: 'ease-out' });
      }
    }
  }
}

/** 벽이 홈에 내려앉는 데 걸리는 시간(ms) — Grid.css .rises. */
const WALL_DOWN = 260;

/** 색 벽이 솟거나 내려앉는 칸마다 네 변에서 눈가루가 인다. 벽 자체는 CSS 가 움직인다. */
function wallEvents({ level, oldLevel, cellSize: cs }: FxContext, spray: Spray): void {
  const isUp = closedWallJudge(level);
  const wasUp = closedWallJudge(oldLevel);
  level.tiles.forEach((line, row) => line.forEach((tile, col) => {
    if (!wallKind(tile)) return;
    const up = isUp(tile);
    if (up !== wasUp(oldLevel.tiles[row][col])) spray.heave((col + 0.5) * cs, (row + 0.5) * cs, up, up ? 0 : WALL_DOWN * 0.8);
  }));
}

// 따뜻한 땅이 식는다: 옛 땅을 덮어 두고, 그 위로 언 땅이 가운데서 퍼진다.
function cooling(ground: HTMLElement, row: number, col: number, cs: number, ms: number, delay: number): void {
  const place = (element: HTMLElement) => {
    element.style.left = `${col * cs}px`;
    element.style.top = `${row * cs}px`;
    element.style.setProperty('--tx', String(col % 4));
    element.style.setProperty('--ty', String(row % 4));
    ground.appendChild(element);
  };
  const warm = document.createElement('div');
  warm.className = 'fx-ground is-warm';
  place(warm);
  const frost = document.createElement('div');
  frost.className = 'fx-ground is-cold';
  place(frost);
  const grow = frost.animate([
    { clipPath: 'circle(0% at 50% 56%)' },
    { clipPath: 'circle(76% at 50% 56%)' },
  ], { duration: ms, delay, easing: 'cubic-bezier(0.35, 0, 0.5, 1)', fill: 'both' });
  grow.onfinish = () => {
    warm.remove();
    frost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' }).onfinish = () => frost.remove();
  };
}

function celebrate(ctx: FxContext, spray: Spray, at: MotionInfo, d: number): void {
  const { layer, ground, elements, level, cellSize: cs, particles } = ctx;
  const x = (at.col + 0.5) * cs;
  const y = (at.row + 0.5) * cs;
  const id = level.objects[at.row][at.col]?.motionId;
  const element = id ? elements.get(id) : null;
  const beat = Math.max(d * 2.2, 280);
  play(part(element, 'lift'), [
    { translate: '0 0', easing: 'ease-out' },
    { translate: `0 ${-cs * 0.42}px`, offset: 0.28, easing: 'ease-in' },
    { translate: '0 0', offset: 0.54, easing: 'ease-out' },
    { translate: `0 ${-cs * 0.2}px`, offset: 0.76, easing: 'ease-in' },
    { translate: '0 0' },
  ], { duration: beat * 2.2, delay: d * 0.6 });
  play(part(element, 'body'), [
    { scale: '1 1', rotate: '0deg' }, { scale: '1.1 0.86', rotate: '0deg', offset: 0.08 }, { scale: '0.93 1.12', rotate: '-6deg', offset: 0.28 },
    { scale: '1.12 0.86', rotate: '0deg', offset: 0.55 }, { scale: '0.96 1.07', rotate: '5deg', offset: 0.76 }, { scale: '1 1', rotate: '0deg' },
  ], { duration: beat * 2.2, delay: d * 0.6, easing: 'ease-out' });
  ring(layer, x, y, cs * 2.6, 'rgba(88, 232, 146, 0.95)', beat * 2, false);
  const rays = document.createElement('div');
  rays.className = 'fx-rays';
  rays.style.left = `${x - cs * 1.9}px`;
  rays.style.top = `${y - cs * 1.9}px`;
  ground.appendChild(rays);
  rays.animate([
    { transform: 'scale(0.2) rotate(0deg)', opacity: 0 },
    { transform: 'scale(1) rotate(24deg)', opacity: 1, offset: 0.22 },
    { transform: 'scale(1.04) rotate(60deg)', opacity: 0.85, offset: 0.65 },
    { transform: 'scale(1.1) rotate(84deg)', opacity: 0 },
  ], { duration: Math.max(1500, beat * 5), easing: 'ease-out' }).onfinish = () => rays.remove();
  spray.stars(x, y, 20, ['#49e58b', '#ffe27a', '#ffffff', '#8ad4ff'], 1.5);
  for (let i = 0; i < 26; i++) {
    const angle = rand(-Math.PI * 0.92, -Math.PI * 0.08);
    const speed = rand(2.4, 5.4) * cs;
    particles?.emit({
      kind: i % 3 === 0 ? 'star' : 'flake', color: ['#ffe27a', '#49e58b', '#8ad4ff'][i % 3],
      x: x + Math.cos(angle) * 0.5 * cs, y: y + Math.sin(angle) * 0.62 * cs,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, gravity: 4.4 * cs, drag: 0.16, delay: rand(0, 160),
      size: rand(0.15, 0.3) * cs, grow: 0.7, rotation: rand(0, 3), spin: rand(-5, 5), life: rand(900, 1500),
    });
  }
}
