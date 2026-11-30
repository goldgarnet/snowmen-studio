import type { Direction, Level } from '../../types';
import type { TurnFramePhase } from '../../engine/turn';
import { redWallsSolid, yellowWallsSolid } from '../../engine/helpers';

// 충돌·부서짐·크기 변화 같은 "사건" 연출 (2026-11-30 사용자 요청).
//
// 엔진에 이벤트 훅을 넣지 않는다 — 앞 프레임과 이번 프레임의 판을 비교해 무슨 일이
// 있었는지 알아낸다(adventure 게임 Main.gd 와 같은 원칙). 그래서 연출은 룰을 막지 않고,
// 판이 다음 프레임으로 넘어가도 이미 시작한 연출은 끝까지 돈다.
//
// 연출은 모두 Web Animations API 로 한다. 물체 칸 이동(FLIP)은 바깥 요소의 style.transform
// 으로 하므로, 크기·찌그러짐은 안쪽 그림(첫 자식)에, 툭 튕기기는 composite:'add' 로 바깥에 건다.

/** 재생 화면이 한 프레임을 보일 때마다 새로 만들어 Grid 에 넘기는 신호. */
export interface GridFxCue {
  seq: number;
  phase: TurnFramePhase;
  /** 방향 입력에 플레이어가 제자리에 남았다 — 그 방향으로 툭 나갔다 돌아온다. */
  bump?: Direction | null;
}

let cueSeq = 0;
export function makeFxCue(phase: TurnFramePhase, bump: Direction | null = null): GridFxCue {
  cueSeq += 1;
  return { seq: cueSeq, phase, bump };
}

/** 방향 입력 뒤에도 같은 몸이 같은 칸에 있으면 그 방향(막힘·부수기), 아니면 null. */
export function blockedMoveDirection(before: Level, after: Level, move: string): Direction | null {
  if (move !== 'up' && move !== 'down' && move !== 'left' && move !== 'right') return null;
  const a = findPlayerCell(before);
  const b = findPlayerCell(after);
  if (!a || !b || a.row !== b.row || a.col !== b.col) return null;
  const objA = before.objects[a.row][a.col];
  const objB = after.objects[b.row][b.col];
  if (objA?.motionId && objB?.motionId && objA.motionId !== objB.motionId) return null;
  return move;
}

function findPlayerCell(level: Level): { row: number; col: number } | null {
  for (let row = 0; row < level.height; row++) {
    for (let col = 0; col < level.width; col++) {
      if (level.objects[row][col]?.type === 'player') return { row, col };
    }
  }
  return null;
}

export interface MotionInfo {
  row: number;
  col: number;
  type: string;
  size: number;
}

export interface CachedObject {
  row: number;
  col: number;
  /** 기억할 때의 칸 크기 — 그 사이 판이 커지거나 줄었으면 잔상 그림을 맞춘다. */
  cellSize: number;
  element: HTMLElement;
  left: number;
  top: number;
}

/** 앞 프레임의 따뜻한 칸 — 식으면 그 배경을 덮었다가 걷어 낸다. */
export interface WarmCell {
  row: number;
  col: number;
  left: number;
  top: number;
  background: string;
}

export interface RecentMove {
  dr: number;
  dc: number;
  at: number;
}

interface FxContext {
  stack: HTMLElement;
  layer: HTMLElement;
  level: Level;
  cellSize: number;
  durationMs: number;
  cue: GridFxCue;
  previous: Map<string, MotionInfo>;
  next: Map<string, MotionInfo>;
  /** 이번 프레임에 한 칸 움직인 물체(id → 방향). */
  movedNow: Map<string, { dr: number; dc: number }>;
  /** 직전 프레임들에서 움직인 물체 — 이번에 멈췄으면 부딪힌 것. */
  recentMoves: Map<string, RecentMove>;
  cache: Map<string, CachedObject>;
  warmCells: Map<string, WarmCell>;
}

const DIR_DELTA: Record<Direction, { dr: number; dc: number }> = {
  up: { dr: -1, dc: 0 }, down: { dr: 1, dc: 0 }, left: { dr: 0, dc: -1 }, right: { dr: 0, dc: 1 },
};

const SNOW_TYPES = new Set(['snowball', 'snowman', 'player']);

// 그림 안의 몸 크기 비율(Grid.renderObject 와 같은 값) — 크기 변화를 이 비율로 보간한다.
function bodyScale(type: string, size: number): number {
  if (type === 'snowball') return size <= 1 ? 10 / 14 : 1;
  if (type === 'player' || type === 'snowman') return size <= 1 ? 0.65 : size === 2 ? 0.85 : 1;
  return 1;
}

function findElement(stack: HTMLElement, motionId: string): HTMLElement | null {
  for (const element of stack.querySelectorAll<HTMLElement>('[data-motion-id]')) {
    if (element.dataset.motionId === motionId) return element;
  }
  return null;
}

function inner(element: HTMLElement): HTMLElement | SVGElement {
  return (element.firstElementChild as HTMLElement | SVGElement | null) ?? element;
}

function key(row: number, col: number): string {
  return `${row},${col}`;
}

function cellBlocked(level: Level, row: number, col: number, yellowSolid: boolean, redSolid: boolean): boolean {
  if (row < 0 || col < 0 || row >= level.height || col >= level.width) return true;
  const tile = level.tiles[row][col];
  if (tile.isVoid || tile.triangle) return true;
  if (tile.isYellowWall && yellowSolid) return true;
  if (tile.isRedWall && redSolid) return true;
  return !!level.objects[row][col];
}

/** 한 프레임의 사건을 찾아 연출을 건다. */
export function runGridFx(ctx: FxContext): void {
  const { stack, layer, level, cellSize, durationMs, cue, previous, next, movedNow, recentMoves, cache, warmCells } = ctx;

  // 잔상 자리는 지금 판에서 다시 잰다. 기억한 뒤 화면 배치가 바뀌어(안내 문구 줄 수가 달라지는 등)
  // 칸 크기가 바뀌면, 기억해 둔 px 자리가 어긋난다(2026-11-30 점검 — 폰 너비 풀이 보기 마지막 스텝).
  const stackRect = stack.getBoundingClientRect();
  const zoom = stack.offsetWidth > 0 ? stackRect.width / stack.offsetWidth : 1;
  const cellEls = stack.querySelectorAll<HTMLElement>('.grid > .grid-cell');
  const place = (spot: { row: number; col: number; left: number; top: number }) => {
    const cell = cellEls[spot.row * level.width + spot.col];
    if (!cell) return;
    const rect = cell.getBoundingClientRect();
    spot.left = (rect.left - stackRect.left) / zoom;
    spot.top = (rect.top - stackRect.top) / zoom;
  };
  cache.forEach(place);
  warmCells.forEach(place);
  const d = Math.max(60, durationMs);
  const now = performance.now();

  // ── 1. 막힘: 방향 입력에 제자리 — 플레이어가 반 칸 못 미치게 툭 나갔다 돌아온다.
  if (cue.bump) {
    const player = findPlayerCell(level);
    const id = player ? level.objects[player.row][player.col]?.motionId : undefined;
    const element = id ? findElement(stack, id) : null;
    if (element) {
      const { dr, dc } = DIR_DELTA[cue.bump];
      const reach = cellSize * 0.2;
      element.animate([
        { transform: 'translate(0, 0)' },
        { transform: `translate(${dc * reach}px, ${dr * reach}px)`, offset: 0.35, easing: 'ease-in' },
        { transform: `translate(${-dc * reach * 0.12}px, ${-dr * reach * 0.12}px)`, offset: 0.7 },
        { transform: 'translate(0, 0)' },
      ], { duration: d * 1.6, easing: 'ease-out', composite: 'add' });
      inner(element).animate([
        { transform: 'scale(1, 1)' },
        { transform: dc !== 0 ? 'scale(0.9, 1.08)' : 'scale(1.08, 0.9)', offset: 0.35 },
        { transform: 'scale(1, 1)' },
      ], { duration: d * 1.6 });
    }
  }

  // 이번 프레임에 생긴 물체(새 id)를 칸으로 찾는다.
  const appearedAt = new Map<string, string>(); // cell → id
  for (const [id, info] of next) if (!previous.has(id)) appearedAt.set(key(info.row, info.col), id);
  const vanished: [string, MotionInfo][] = [];
  for (const [id, info] of previous) if (!next.has(id)) vanished.push([id, info]);

  // ── 2. 굴림 충돌: 방금까지 움직이던 눈이 이번 프레임에 멈췄고 앞이 막혔다 →
  //       멈춘 공은 부딪힌 쪽으로 찌그러졌다 펴지고, 맞은 물체는 작게 흔들린다.
  const yellowSolid = yellowWallsSolid(level);
  const redSolid = redWallsSolid(level);
  for (const [id, info] of next) {
    const recent = recentMoves.get(id);
    if (!recent || movedNow.has(id)) continue;
    recentMoves.delete(id);
    if (now - recent.at > d * 3 + 120) continue;
    const before = previous.get(id);
    if (!before || before.row !== info.row || before.col !== info.col) continue;
    if (info.type !== 'snowball') continue;
    const aheadRow = info.row + recent.dr;
    const aheadCol = info.col + recent.dc;
    if (!cellBlocked(level, aheadRow, aheadCol, yellowSolid, redSolid)) continue;
    const element = findElement(stack, id);
    if (element) {
      const body = inner(element);
      const origin = `${50 + recent.dc * 50}% ${50 + recent.dr * 50}%`;
      body.animate([
        { transform: 'scale(1, 1)', transformOrigin: origin },
        { transform: recent.dc !== 0 ? 'scale(0.78, 1.14)' : 'scale(1.14, 0.78)', transformOrigin: origin, offset: 0.3 },
        { transform: recent.dc !== 0 ? 'scale(1.05, 0.97)' : 'scale(0.97, 1.05)', transformOrigin: origin, offset: 0.65 },
        { transform: 'scale(1, 1)', transformOrigin: origin },
      ], { duration: d * 2, easing: 'ease-out' });
    }
    const hitId = (aheadRow >= 0 && aheadCol >= 0 && aheadRow < level.height && aheadCol < level.width)
      ? level.objects[aheadRow][aheadCol]?.motionId : undefined;
    const hitType = hitId ? level.objects[aheadRow][aheadCol]?.type : undefined;
    // 맞은 눈덩이만 작게 밀린다 — 벽·나무·상자·눈사람은 흔들지 않는다(2026-11-30 사용자 피드백).
    const hit = hitId && hitType === 'snowball' ? findElement(stack, hitId) : null;
    if (hit) {
      const push = Math.max(2, cellSize * 0.06);
      hit.animate([
        { transform: 'translate(0, 0)' },
        { transform: `translate(${recent.dc * push}px, ${recent.dr * push}px)`, offset: 0.25 },
        { transform: `translate(${-recent.dc * push * 0.4}px, ${-recent.dr * push * 0.4}px)`, offset: 0.6 },
        { transform: 'translate(0, 0)' },
      ], { duration: d * 2, easing: 'ease-out', composite: 'add' });
    }
  }
  for (const [id, move] of movedNow) recentMoves.set(id, { ...move, at: now });

  // ── 4. 크기 변화(녹기·눈꽃 먹기)와 눈덩이 → 눈사람: 같은 몸이 커지거나 줄거나 바뀐다.
  for (const [id, info] of next) {
    const before = previous.get(id);
    if (!before) continue;
    const element = findElement(stack, id);
    if (!element) continue;
    if (before.type === 'snowball' && info.type === 'snowman') {
      inner(element).animate([
        { transform: 'translateY(-18%) scale(0.9, 1.1)', transformOrigin: '50% 100%' },
        { transform: 'translateY(0) scale(1.1, 0.86)', transformOrigin: '50% 100%', offset: 0.45 },
        { transform: 'translateY(0) scale(1, 1)', transformOrigin: '50% 100%' },
      ], { duration: d * 2.4, easing: 'ease-out' });
      continue;
    }
    if (before.size === info.size || before.type !== info.type) continue;
    const from = bodyScale(before.type, before.size) / bodyScale(info.type, info.size);
    if (Math.abs(from - 1) < 0.01) continue;
    const overshoot = from < 1 ? 1.08 : 0.94;
    inner(element).animate([
      { transform: `scale(${from})`, transformOrigin: '50% 70%' },
      { transform: `scale(${overshoot})`, transformOrigin: '50% 70%', offset: 0.7 },
      { transform: 'scale(1)', transformOrigin: '50% 70%' },
    ], { duration: d * 2.4, easing: 'ease-out' });
  }

  // ── 따뜻한 칸이 식음: 녹거나 부서지는 것과 같은 시간 동안 칸 가운데서 찬 칸이 원형으로 퍼진다.
  const gridCells = stack.querySelectorAll<HTMLElement>('.grid > .grid-cell');
  for (const [cellKey, warm] of warmCells) {
    const [row, col] = cellKey.split(',').map(Number);
    const tile = level.tiles[row]?.[col];
    if (!tile || tile.isWarm) continue;
    const cover = document.createElement('div');
    cover.className = 'grid-fx-cooling';
    cover.style.left = `${warm.left}px`;
    cover.style.top = `${warm.top}px`;
    cover.style.width = `${cellSize}px`;
    cover.style.height = `${cellSize}px`;
    cover.style.background = warm.background;
    const cold = document.createElement('div');
    cold.className = 'grid-fx-cooling-ring';
    const cell = gridCells[row * level.width + col];
    cold.style.background = cell ? getComputedStyle(cell).backgroundColor : '#d0e8f8';
    cover.appendChild(cold);
    layer.appendChild(cover);
    const coolMs = d * (cue.phase === 'turn-end' ? 3.2 : 2.2);
    // 원의 지름 = 칸 대각선 — 다 퍼지면 네 귀퉁이까지 덮는다.
    cold.animate([
      { transform: 'translate(-50%, -50%) scale(0)' },
      { transform: 'translate(-50%, -50%) scale(1)' },
    ], { duration: coolMs, easing: 'cubic-bezier(0.35, 0, 0.6, 1)', fill: 'forwards' })
      .onfinish = () => cover.remove();
  }

  // ── 3·5. 사라진 물체: 구멍에 빠짐 · 녹아 사라짐 · 부서짐 · 쪼개짐.
  //         (눈사람 만들기에 쓰인 공은 잔상 없이 사라지고 새 눈사람의 생성 연출만 보인다.)
  const newSnowmanCells = new Set<string>();
  for (const [id, info] of next) {
    if (info.type !== 'snowman') continue;
    const before = previous.get(id);
    if (!before || before.type !== 'snowman' || before.size !== info.size) newSnowmanCells.add(key(info.row, info.col));
  }

  for (const [id, info] of vanished) {
    const cached = cache.get(id);
    const tile = level.tiles[info.row]?.[info.col];
    const replacedBy = appearedAt.get(key(info.row, info.col));
    // 같은 칸에 새 물체가 섰다(눈사람 생성·쪼개기 가운데 조각) — 새 물체의 연출이 말해 준다.
    if (replacedBy) continue;
    if (!cached) continue;

    // 구멍: 제자리가 구멍이면 거기서, 아니면 그 틱에 굴러 들어간 옆 구멍으로 가며 빠진다
    // (굴림은 한 틱 안에서 들어가고 빠지므로 프레임에는 구멍 앞 칸까지만 남는다).
    const fallInto = tile?.isHole ? { dr: 0, dc: 0 } : holeAhead(level, info, recentMoves.get(id));
    if (fallInto) {
      recentMoves.delete(id);
      const dx = fallInto.dc * cellSize;
      const dy = fallInto.dr * cellSize;
      const ghost = makeGhost(layer, cached, cellSize);
      ghost.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1, filter: 'brightness(1)' },
        { transform: `translate(${dx}px, ${dy + cellSize * 0.06}px) scale(0.75)`, opacity: 0.95, filter: 'brightness(0.75)', offset: 0.4 },
        { transform: `translate(${dx}px, ${dy + cellSize * 0.14}px) scale(0.1)`, opacity: 0, filter: 'brightness(0.3)' },
      ], { duration: d * 3, easing: 'ease-in' }).onfinish = () => ghost.remove();
      continue;
    }

    // 눈사람 만들기에 쓰인 공(옆 칸에 새 눈사람): 잔상 없이 사라진다(2026-11-30 사용자 결정).
    if (info.type === 'snowball' && (['up', 'down', 'left', 'right'] as Direction[])
      .some((dir) => newSnowmanCells.has(key(info.row + DIR_DELTA[dir].dr, info.col + DIR_DELTA[dir].dc)))) continue;

    // 쪼개짐: 크기 2 공이 가운데서 오므라들고, 반쪽이 거기서 양옆으로 나온다.
    if (info.type === 'snowball' && info.size >= 2) {
      const ghost = makeGhost(layer, cached, cellSize);
      ghost.animate([
        { transform: 'scale(1)', opacity: 1 },
        { transform: 'scale(0.55)', opacity: 0 },
      ], { duration: d * 1.4, easing: 'ease-in' }).onfinish = () => ghost.remove();
      continue;
    }

    if (cue.phase === 'turn-end' && SNOW_TYPES.has(info.type)) {
      // 녹아 사라짐: 아래로 주저앉으며 투명해진다.
      const ghost = makeGhost(layer, cached, cellSize);
      ghost.animate([
        { transform: 'scale(1, 1)', opacity: 1, transformOrigin: '50% 85%' },
        { transform: 'scale(1.12, 0.55)', opacity: 0.75, transformOrigin: '50% 85%', offset: 0.5 },
        { transform: 'scale(1.3, 0.08)', opacity: 0, transformOrigin: '50% 85%' },
      ], { duration: d * 3.2, easing: 'ease-in' }).onfinish = () => ghost.remove();
      continue;
    }

    // 부서짐(벽에 눌림·레이저 등): 눈이 톡 부풀었다 터지며 눈송이가 사방으로 튄다.
    const ghost = makeGhost(layer, cached, cellSize);
    ghost.animate([
      { transform: 'scale(1)', opacity: 1 },
      { transform: 'scale(1.15)', opacity: 1, offset: 0.35 },
      { transform: 'scale(1.35)', opacity: 0 },
    ], { duration: d * 1.3, easing: 'ease-out' }).onfinish = () => ghost.remove();
    burstFlakes(layer, cached, cellSize, d);
  }

  // ── 3·5. 새로 생긴 물체: 쪼개진 반쪽은 가운데 칸에서 미끄러져 나오고, 새 눈사람은
  //         위에서 내려앉고, 그 밖의 것은 톡 솟아난다.
  const sourceCells = new Set<string>();
  for (const [, info] of vanished) sourceCells.add(key(info.row, info.col));
  for (const [id, info] of next) {
    const before = previous.get(id);
    if (before && before.size > info.size) sourceCells.add(key(info.row, info.col));
  }
  for (const [id, info] of next) {
    if (previous.has(id)) continue;
    const element = findElement(stack, id);
    if (!element) continue;
    if (info.type === 'snowman') {
      inner(element).animate([
        { transform: 'translateY(-30%) scale(0.92, 1.08)', opacity: 0.3, transformOrigin: '50% 100%' },
        { transform: 'translateY(0) scale(1.12, 0.85)', opacity: 1, transformOrigin: '50% 100%', offset: 0.5 },
        { transform: 'translateY(0) scale(1, 1)', opacity: 1, transformOrigin: '50% 100%' },
      ], { duration: d * 2.4, easing: 'ease-out' });
      continue;
    }
    const source = (['up', 'down', 'left', 'right'] as Direction[])
      .map((dir) => ({ row: info.row + DIR_DELTA[dir].dr, col: info.col + DIR_DELTA[dir].dc }))
      .find(({ row, col }) => sourceCells.has(key(row, col)));
    if (source) {
      const dx = (source.col - info.col) * cellSize;
      const dy = (source.row - info.row) * cellSize;
      element.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(0.6)` },
        { transform: 'translate(0, 0) scale(1)' },
      ], { duration: d * 1.8, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1.1)', composite: 'add' });
      continue;
    }
    inner(element).animate([
      { transform: 'scale(0)', opacity: 0 },
      { transform: 'scale(1.12)', opacity: 1, offset: 0.7 },
      { transform: 'scale(1)', opacity: 1 },
    ], { duration: d * 2, easing: 'ease-out' });
  }
}

function holeAhead(level: Level, at: MotionInfo, recent: RecentMove | undefined): { dr: number; dc: number } | null {
  const isHole = (dr: number, dc: number) => !!level.tiles[at.row + dr]?.[at.col + dc]?.isHole;
  if (recent) return isHole(recent.dr, recent.dc) ? { dr: recent.dr, dc: recent.dc } : null;
  const around = Object.values(DIR_DELTA).filter(({ dr, dc }) => isHole(dr, dc));
  return around.length === 1 ? around[0] : null;
}

function makeGhost(layer: HTMLElement, cached: CachedObject, cellSize: number): HTMLElement {
  const ghost = cached.element.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-motion-id');
  ghost.style.position = 'absolute';
  if (cached.cellSize !== cellSize && ghost.firstElementChild) {
    (ghost.firstElementChild as HTMLElement).style.transform = `scale(${cellSize / cached.cellSize})`;
  }
  ghost.style.left = `${cached.left}px`;
  ghost.style.top = `${cached.top}px`;
  ghost.style.width = `${cellSize}px`;
  ghost.style.height = `${cellSize}px`;
  ghost.style.transform = '';
  ghost.style.transition = 'none';
  ghost.style.pointerEvents = 'none';
  layer.appendChild(ghost);
  return ghost;
}

// 터지는 눈에서 튀는 눈송이 — 육각 결정(Grid 의 눈꽃 표식과 같은 결) 여섯 개.
function burstFlakes(layer: HTMLElement, cached: CachedObject, cellSize: number, d: number): void {
  const cx = cached.left + cellSize / 2;
  const cy = cached.top + cellSize / 2;
  const count = 6;
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2 + (i % 2 ? 0.25 : -0.15);
    const dist = cellSize * (i % 2 ? 0.62 : 0.5);
    const size = Math.max(8, cellSize * (i % 2 ? 0.24 : 0.3));
    const flake = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    flake.setAttribute('viewBox', '-10 -10 20 20');
    flake.setAttribute('width', String(size));
    flake.setAttribute('height', String(size));
    flake.setAttribute('class', 'grid-fx-flake');
    flake.style.left = `${cx - size / 2}px`;
    flake.style.top = `${cy - size / 2}px`;
    flake.innerHTML = '<g stroke="#6fa6dc" stroke-width="1.6" stroke-linecap="round" fill="none">'
      + [0, 60, 120].map((r) => `<g transform="rotate(${r})"><line x1="0" y1="-8" x2="0" y2="8"/>`
        + '<polyline points="-2.6,-6.2 0,-4 2.6,-6.2"/><polyline points="-2.6,6.2 0,4 2.6,6.2"/></g>').join('')
      + '</g>';
    layer.appendChild(flake);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist;
    const spin = (i % 2 ? 1 : -1) * 120;
    flake.animate([
      { transform: 'translate(0, 0) scale(0.3) rotate(0deg)', opacity: 0 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45}px) scale(1) rotate(${spin * 0.4}deg)`, opacity: 1, offset: 0.25 },
      { transform: `translate(${dx}px, ${dy + cellSize * 0.12}px) scale(0.85) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: d * 3, easing: 'cubic-bezier(0.15, 0.7, 0.35, 1)' }).onfinish = () => flake.remove();
  }
}
