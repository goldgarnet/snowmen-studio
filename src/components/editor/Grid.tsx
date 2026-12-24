import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent as ReactTouchEvent } from 'react';
import { GameObject, Level, Tile, type TriangleCorner } from '../../types';
import { closedWallJudge, isButtonPressed } from '../../engine/helpers';
import { TICK_MS } from '../../utils/animation';
import { footLine } from './board/assets';
import { BeamLayer } from './board/BeamLayer';
import { ArchArt } from './board/CellArt';
import { CellContents } from './board/CellContents';
import { HoverLayer, type PlacementPreview } from './board/HoverLayer';
import { ObjectArt } from './board/ObjectArt';
import { ParticleField } from './board/particles';
import { halfWidth } from './board/collisions';
import { Conductor } from './board/conductor';
import { motionIdOf, type MotionInfo } from './board/motion';
import { frameRoom, packSurroundings, rowZ, slabRuns, unpackSurroundings } from './board/terrain';
import { createFxMemory, runGridFx, type FxMemory, type GridFxCue } from './gridFx';
import './Grid.css';

interface GridProps {
  level: Level;
  onCellClick?: (row: number, col: number, toggleSelection?: boolean) => void;
  onCellDrag?: (row: number, col: number) => void;
  onBackgroundClick?: () => void;
  onCellErase?: (row: number, col: number) => void;
  // Editor: middle click or Alt+click — take the tool that would paint this cell.
  onCellPick?: (row: number, col: number) => void;
  onEdgeClick?: (row: number, col: number, side: 'top' | 'left') => void;
  onEdgePaint?: (row: number, col: number, side: 'top' | 'left') => void;
  onEdgeErase?: (row: number, col: number, side: 'top' | 'left') => void;
  onGridMouseLeave?: (row: number, col: number) => void;
  edgeMode?: boolean;
  highlightPlayer?: boolean;
  // Read-only, cropped miniature render (used for map thumbnails). Disables all
  // interaction, fills the frame (no reserved margin), and allows tiny cells.
  thumbnail?: boolean;
  selectedCells?: Set<string>;
  previewSelectionCells?: Set<string> | null;
  // Editor: cells that break a same-cell rule (tileRules.ts), outlined as a warning.
  warningCells?: Set<string>;
  // Editor: what a click on this cell would do — drawn under the mouse as a ghost.
  placementPreview?: (row: number, col: number) => PlacementPreview | null;
  onHoverCell?: (cell: { row: number; col: number } | null) => void;
  // Editor: the cell that just refused a placement; a new `at` shakes it again.
  refusedCell?: { row: number; col: number; at: number } | null;
  moveGhost?: {
    sourceCells: { row: number; col: number }[];
    delta: { dr: number; dc: number };
    copy: boolean;
    copyMarker: { row: number; col: number };
  } | null;
  // 연출(움직임 · 충돌 · 녹기 …). 재생 화면이 판을 보일 때마다 새 신호를 넘긴다(useTurnPlayback.ts).
  // 신호 없이 판이 바뀌면(되돌리기 · 초기화 · 다른 맵) 바로 그 판을 보인다.
  fxCue?: GridFxCue | null;
  // 연출을 쓰는 화면이면 true.
  fxEnabled?: boolean;
  // 턴 연출의 한 틱(ms).
  tickMs?: number;
}

interface GridCellProps {
  row: number;
  col: number;
  tile: Tile;
  obj: GameObject | null;
  cellSize: number;
  around: number;
  goalActive: boolean;
  wallClosed: boolean;
  soulArmed: boolean;
  thumbnail?: boolean;
  editorInteractive: boolean;
  isWarned: boolean;
  onMouseDown: (row: number, col: number, button: number, toggleSelection: boolean, pick: boolean) => void;
  onMouseEnter: (row: number, col: number) => void;
  onTouchStart: (row: number, col: number, event: ReactTouchEvent<HTMLDivElement>) => void;
}

function shallowEqualRecord(a: object | null, b: object | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  if (aKeys.length !== Object.keys(bRecord).length) return false;
  return aKeys.every((key) => aRecord[key] === bRecord[key]);
}

function collectMotionPositions(level: Level): Map<string, MotionInfo> {
  const positions = new Map<string, MotionInfo>();
  for (let row = 0; row < level.height; row++) {
    for (let col = 0; col < level.width; col++) {
      const object = level.objects[row][col];
      if (object) positions.set(motionIdOf(object, row, col), {
        row, col, type: object.type, size: object.size, foot: footLine(object), half: halfWidth(object),
      });
    }
  }
  return positions;
}

/**
 * Everything that stands on the board, except walls (they are part of the ground art). In the order of the names, not of
 * the cells: whatever moves, no element is made anew or taken out and put back, so nothing that it is doing starts over.
 */
function standingOn(level: Level) {
  return level.objects.flatMap((line, row) => line.flatMap((obj, col) => (
    obj && obj.type !== 'wall' && !level.tiles[row][col].isVoid ? [{ id: motionIdOf(obj, row, col), obj, row, col }] : []
  ))).sort((a, b) => (a.id < b.id ? -1 : 1));
}

// Sides that face the outside of the board (or removed ground) get the edge of the slab.
const OUTER_SIDE = ['o-t', 'o-r', 'o-b', 'o-l'];

// A turn clones the level for engine safety, so unchanged cells receive new object
// references. Compare their primitive fields and retain the existing DOM subtree
// unless that particular cell actually changed.
const GridCell = memo(function GridCell({
  row, col, tile, obj, cellSize, around, goalActive, wallClosed, soulArmed,
  thumbnail, editorInteractive, isWarned,
  onMouseDown, onMouseEnter,
  onTouchStart,
}: GridCellProps) {
  const classes = ['grid-cell'];
  if (tile.isVoid) classes.push('void');
  else {
    if ((row + col) % 2) classes.push('alt');
    if (tile.isWarm) classes.push('warm');
    OUTER_SIDE.forEach((name, side) => { if (around & (1 << side)) classes.push(name); });
  }
  const interactive = editorInteractive && !thumbnail;
  return (
    <div
      className={classes.join(' ')}
      onMouseDown={!interactive ? undefined : (event) => {
        if (event.button !== 0) event.preventDefault();
        onMouseDown(row, col, event.button, event.ctrlKey || event.metaKey, event.altKey);
      }}
      onMouseEnter={!interactive ? undefined : () => onMouseEnter(row, col)}
      onTouchStart={!interactive ? undefined : (event) => onTouchStart(row, col, event)}
      style={{ '--tx': col % 4, '--ty': row % 4 } as CSSProperties}
    >
      <CellContents tile={tile} obj={obj} size={cellSize} row={row} col={col} around={around}
        goalActive={goalActive} wallClosed={wallClosed} soulArmed={soulArmed} />
      {isWarned && <div className="cell-warning-overlay" />}
    </div>
  );
}, (prev, next) => (
  prev.row === next.row &&
  prev.col === next.col &&
  prev.cellSize === next.cellSize &&
  prev.around === next.around &&
  prev.goalActive === next.goalActive &&
  prev.wallClosed === next.wallClosed &&
  prev.soulArmed === next.soulArmed &&
  prev.thumbnail === next.thumbnail &&
  prev.editorInteractive === next.editorInteractive &&
  prev.isWarned === next.isWarned &&
  prev.onMouseDown === next.onMouseDown &&
  prev.onMouseEnter === next.onMouseEnter &&
  prev.onTouchStart === next.onTouchStart &&
  shallowEqualRecord(prev.tile, next.tile) &&
  shallowEqualRecord(prev.obj, next.obj)
));

// One element per object for as long as the object lives (its motionId is the React key), so
// a melt carries on while the object changes cells. While it moves, an animation of the whole
// turn holds its transform (board/conductor.ts); this one is where it rests.
const BoardObject = memo(function BoardObject({ id, obj, row, col, cellSize, ring, melting, wedge, tunnel, framed, arch }: {
  id: string; obj: GameObject; row: number; col: number; cellSize: number; ring: boolean; melting: boolean;
  /** Corner wall in the same cell: the body stands a little aside, so its number stays readable. */
  wedge?: TriangleCorner;
  /** Behind the front wall of a sideways tunnel. */
  tunnel: boolean;
  /** Inside a closed color wall. */
  framed: boolean;
  /** The sides of that wall with an arch. */
  arch: number;
}) {
  return (
    <div className={`object obj-${obj.type} size-${obj.size} ${melting ? 'melting' : ''}`} data-motion-id={id}
      style={{ '--col': col, '--row': row, transform: `translate(${col * cellSize}px, ${row * cellSize}px)`, zIndex: rowZ(row, 2) } as CSSProperties}>
      <ObjectArt obj={obj} size={cellSize} ring={ring} melting={melting}
        seat={`${wedge ? `by-wedge-${wedge}` : tunnel ? 'in-tunnel' : ''} ${framed ? 'is-framed' : ''}`} room={frameRoom(arch)} />
    </div>
  );
}, (prev, next) => (
  prev.id === next.id && prev.row === next.row && prev.col === next.col && prev.cellSize === next.cellSize &&
  prev.ring === next.ring && prev.melting === next.melting && prev.wedge === next.wedge && prev.tunnel === next.tunnel && prev.framed === next.framed &&
  prev.arch === next.arch && shallowEqualRecord(prev.obj, next.obj)
));

/** The body melts one size smaller at the end of this turn if it stays (turn.ts processMelting). */
function losesSize(obj: GameObject, tile: Tile): boolean {
  if (obj.type === 'player') return obj.isMelting;
  return (obj.type === 'snowball' || obj.type === 'snowman') && tile.isWarm && !tile.isShade;
}

/** Outlines a set of cells as one region: only the borders that face outside it are drawn. */
function Region({ keys, size, className }: { keys: Set<string>; size: number; className: string }) {
  return (
    <>
      {[...keys].map((key) => {
        const [row, col] = key.split(',').map(Number);
        const side = (r: number, c: number) => (keys.has(`${r},${c}`) ? 'transparent' : undefined);
        return (
          <div key={key} className={className} style={{
            left: col * size, top: row * size, width: size, height: size,
            borderTopColor: side(row - 1, col), borderRightColor: side(row, col + 1),
            borderBottomColor: side(row + 1, col), borderLeftColor: side(row, col - 1),
          }} />
        );
      })}
    </>
  );
}

export default function Grid({
  level, onCellClick, onCellDrag, onCellErase, onCellPick, onEdgeClick, onEdgePaint, onEdgeErase, onBackgroundClick, edgeMode, highlightPlayer,
  thumbnail, selectedCells, previewSelectionCells, warningCells, placementPreview, onHoverCell, refusedCell, moveGhost, onGridMouseLeave,
  fxCue = null, fxEnabled = false, tickMs = TICK_MS,
}: GridProps) {
  const interactionRef = useRef({ onCellClick, onCellDrag, onCellErase, onCellPick, onEdgePaint, onEdgeErase });
  useEffect(() => {
    interactionRef.current = { onCellClick, onCellDrag, onCellErase, onCellPick, onEdgePaint, onEdgeErase };
  }, [onCellClick, onCellDrag, onCellErase, onCellPick, onEdgePaint, onEdgeErase]);
  const dragButtonRef = useRef<'left-cell' | 'left-edge' | 'right-cell' | 'right-edge' | null>(null);
  const touchDragRef = useRef(false);
  const lastTouchCellRef = useRef<{ row: number; col: number } | null>(null);
  const lastTouchEndRef = useRef(-Infinity);

  // Reset drag flags if the mouse is released anywhere (even outside the grid).
  useEffect(() => {
    const onUp = () => { dragButtonRef.current = null; };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  useEffect(() => {
    const endTouchDrag = () => {
      if (touchDragRef.current) lastTouchEndRef.current = performance.now();
      touchDragRef.current = false;
      lastTouchCellRef.current = null;
    };
    window.addEventListener('touchend', endTouchDrag);
    window.addEventListener('touchcancel', endTouchDrag);
    return () => {
      window.removeEventListener('touchend', endTouchDrag);
      window.removeEventListener('touchcancel', endTouchDrag);
    };
  }, []);

  // Responsive cell sizing: measure the wrapper and fill available space.
  const wrapperRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const objectsRef = useRef<HTMLDivElement>(null);
  const fxGroundRef = useRef<HTMLDivElement>(null);
  const fxLayerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<ParticleField | null>(null);
  // What the last committed frame showed — the effects compare it with this one.
  const shownRef = useRef<{ level: Level; positions: Map<string, MotionInfo>; elements: Map<string, HTMLElement>; cellSize: number } | null>(null);
  const conductorRef = useRef<Conductor | null>(null);
  const fxMemoryRef = useRef<FxMemory | null>(null);
  const lastCueSeqRef = useRef(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!wrapperRef.current) return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0].contentRect;
      setBox({ w: cr.width, h: cr.height });
    });
    ro.observe(wrapperRef.current);
    return () => ro.disconnect();
  }, []);

  // Cap max cell size so small maps don't dominate the screen, and reserve a comfortable
  // outer margin (~8% of the smaller box dimension). Thumbnail mode fills the frame (no
  // margin but the slab's front edge) and allows very small cells so any map fits its card
  // faithfully.
  const cellSize = (level.width > 0 && level.height > 0 && box.w > 0 && box.h > 0)
    ? Math.max(thumbnail ? 3 : 16, Math.min(thumbnail ? 300 : 84, Math.floor(Math.min(
        (box.w * (thumbnail ? 1 : 0.92)) / level.width,
        (box.h * (thumbnail ? 1 : 0.92)) / (level.height + (thumbnail ? 0.3 : 0))
      ))))
    : (thumbnail ? 10 : 40);

  const handleMouseDown = useCallback((row: number, col: number, button: number, toggleSelection: boolean, pick: boolean) => {
    if (button === 1 || (button === 0 && pick)) {
      interactionRef.current.onCellPick?.(row, col);
    } else if (button === 2) {
      dragButtonRef.current = 'right-cell';
      interactionRef.current.onCellErase?.(row, col);
    } else if (button === 0) {
      // Browsers replay a tap as mouse events. The touch already did the edit; running it
      // again would advance a clicked block twice.
      if (performance.now() - lastTouchEndRef.current < 500) return;
      dragButtonRef.current = 'left-cell';
      interactionRef.current.onCellClick?.(row, col, toggleSelection);
    }
  }, []);

  const handleMouseEnter = useCallback((row: number, col: number) => {
    if (dragButtonRef.current === 'right-cell') {
      interactionRef.current.onCellErase?.(row, col);
    } else if (dragButtonRef.current === 'left-cell') {
      (interactionRef.current.onCellDrag ?? interactionRef.current.onCellClick)?.(row, col);
    }
  }, []);

  // Touch does not emit mouse-enter events consistently, so drive editor drags
  // from the active touch point. `.grid.editable` uses `touch-action: none` to
  // block browser gestures, avoiding preventDefault() in React's passive touch
  // listeners. This preserves desktop mouse behavior while making selection,
  // movement, and paint drags work on phones and tablets.
  const handleTouchStart = useCallback((row: number, col: number) => {
    touchDragRef.current = true;
    lastTouchCellRef.current = { row, col };
    interactionRef.current.onCellClick?.(row, col, false);
  }, []);

  const handleTouchMove = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    if (!touchDragRef.current || !stackRef.current) return;
    const touch = event.touches[0];
    if (!touch) return;
    // Measured from the board on screen: the page is zoomed (index.css), so cellSize is not in screen pixels.
    const bounds = stackRef.current.getBoundingClientRect();
    const row = Math.floor(((touch.clientY - bounds.top) / bounds.height) * level.height);
    const col = Math.floor(((touch.clientX - bounds.left) / bounds.width) * level.width);
    if (row < 0 || row >= level.height || col < 0 || col >= level.width) return;
    const last = lastTouchCellRef.current;
    if (last?.row === row && last.col === col) return;
    lastTouchCellRef.current = { row, col };
    (interactionRef.current.onCellDrag ?? interactionRef.current.onCellClick)?.(row, col);
  }, [level.height, level.width]);

  const handleMouseUp = useCallback(() => {
    dragButtonRef.current = null;
  }, []);

  // Movement and events. The movement of a turn is set in motion as a whole when the turn starts; the boards
  // that follow only change the state, and runGridFx compares each with the one before for what happened.
  // 연출은 플레이 화면의 '이동 애니메이션' 스위치로만 켜고 끈다. 운영체제의 '동작 줄이기'(prefers-reduced-motion)는 보지
  // 않는다: Windows 의 '애니메이션 효과'를 꺼 둔 사람에게는 스위치가 켜져 있는데도 반동과 눈이 보이지 않았다(2026-12-24).
  useLayoutEffect(() => {
    if (!fxEnabled || !stackRef.current || !fxLayerRef.current || !fxGroundRef.current) {
      conductorRef.current?.stop();
      shownRef.current = null;
      return;
    }
    const shown = shownRef.current;
    const memory = (fxMemoryRef.current ??= createFxMemory());
    const conductor = (conductorRef.current ??= new Conductor());
    const positions = shown?.level === level ? shown.positions : collectMotionPositions(level);
    const elements = new Map<string, HTMLElement>();
    for (const child of objectsRef.current?.children ?? []) {
      const id = (child as HTMLElement).dataset.motionId;
      if (id) elements.set(id, child as HTMLElement);
    }
    shownRef.current = { level, positions, elements, cellSize };

    const cue = fxCue && fxCue.seq !== lastCueSeqRef.current ? fxCue : null;
    if (cue) lastCueSeqRef.current = cue.seq;
    const changed = shown?.level !== level;
    // Undo, reset, another map: show the board as it is. What was still moving, melting or flying
    // belongs to a board that is gone. (An undo at the very start of a turn shows the same board again.)
    const replaced = !shown || !fxCue || (changed && !cue);
    if (replaced) {
      memory.endFlight?.();
      for (const animation of stackRef.current.getAnimations({ subtree: true })) {
        if (!(animation instanceof CSSAnimation) && !(animation instanceof CSSTransition)) animation.cancel();
      }
      fxLayerRef.current.replaceChildren();
      fxGroundRef.current.replaceChildren();
      particlesRef.current?.clear();
      const soul = [...positions].find(([, info]) => info.type === 'player');
      memory.soulAt = soul ? { id: soul[0], row: soul[1].row, col: soul[1].col } : null;
    } else if (shown.cellSize !== cellSize) {
      memory.endFlight?.();
    }

    if (canvasRef.current) {
      particlesRef.current ??= new ParticleField(canvasRef.current);
      particlesRef.current.resize(level.width * cellSize, level.height * cellSize, cellSize);
    }
    const layer = fxLayerRef.current;
    const particles = particlesRef.current;
    const ground = fxGroundRef.current;
    conductor.commit({ board: stackRef.current, layer, ground, particles, cellSize, tickMs }, elements, positions, replaced);
    if (cue?.plan) conductor.begin(cue.plan, cue.since);
    if (!shown || !cue || !changed) return;
    runGridFx({
      elements, oldElements: shown.elements, cells: (gridRef.current?.children ?? []) as ArrayLike<HTMLElement>, layer,
      ground, particles, conductor, level, oldLevel: shown.level, cellSize, tickMs, phase: cue.phase,
      previous: shown.positions, next: positions, memory,
    });
  }, [cellSize, level, fxCue, fxEnabled, tickMs]);

  // The canvas goes away with the effects.
  useEffect(() => () => {
    conductorRef.current?.stop();
    particlesRef.current?.dispose();
    particlesRef.current = null;
  }, [fxEnabled]);

  const surroundings = useMemo(() => packSurroundings(level), [level]);
  const standing = useMemo(() => standingOn(level), [level]);
  const slabs = useMemo(() => slabRuns(surroundings, level), [surroundings, level]);

  if (level.width === 0 || level.height === 0) {
    return <div ref={wrapperRef} className="grid-wrapper" />;
  }

  const gridW = cellSize * level.width;
  const gridH = cellSize * level.height;

  // Edge hit dimensions. Strip is thick perpendicular to the edge for easy
  // clicking, but trimmed at both ends so it never enters the corner squares
  // shared with perpendicular edges — preventing the "selecting corners" feel.
  const hitThick = Math.max(14, Math.min(22, Math.round(cellSize * 0.3)));
  const cornerTrim = hitThick / 2 + 2;

  // Enumerate interior edges.
  const horzEdges: { row: number; col: number; level: number }[] = [];
  for (let r = 1; r < level.height; r++) {
    for (let c = 0; c < level.width; c++) {
      if (level.tiles[r][c].isVoid || level.tiles[r - 1][c].isVoid) continue;
      const archLevel = level.tiles[r][c].edgeArchTop ?? 0;
      if (edgeMode || archLevel > 0) horzEdges.push({ row: r, col: c, level: archLevel });
    }
  }
  const vertEdges: { row: number; col: number; level: number }[] = [];
  for (let r = 0; r < level.height; r++) {
    for (let c = 1; c < level.width; c++) {
      if (level.tiles[r][c].isVoid || level.tiles[r][c - 1].isVoid) continue;
      const archLevel = level.tiles[r][c].edgeArchLeft ?? 0;
      if (edgeMode || archLevel > 0) vertEdges.push({ row: r, col: c, level: archLevel });
    }
  }

  // Goal is "locked" (shown muted) when key footplates exist and any is uncovered
  // by an object (the player counts too) — mirrors the engine's isGoalActive rule.
  let goalActive = true;
  for (let r = 0; r < level.height && goalActive; r++) {
    for (let c = 0; c < level.width; c++) {
      if (level.tiles[r][c].isKeyTile && !isButtonPressed(level, r, c)) { goalActive = false; break; }
    }
  }

  // AND walls are solid (visible/blocking) unless all buttons of their color are pressed;
  // OR walls unless at least one is.
  const wallClosed = closedWallJudge(level);
  const armedAt = level.soulSwapArmedAt;
  const selected = previewSelectionCells ?? selectedCells;
  const moveTargets = moveGhost && new Set(moveGhost.sourceCells.map(({ row, col }) => (
    `${row + moveGhost.delta.dr},${col + moveGhost.delta.dc}`
  )));
  const editable = !!onCellClick && !thumbnail;
  const stackClasses = ['grid-stack'];
  if (thumbnail) stackClasses.push('thumb');
  if (cellSize < 16) stackClasses.push('tiny');
  if (editable) stackClasses.push('editable');
  if (fxEnabled) stackClasses.push('lively');

  return (
    <div ref={wrapperRef} className="grid-wrapper" onMouseDown={(event) => {
      if (event.button === 0 && event.target === event.currentTarget) onBackgroundClick?.();
    }}>
      <div ref={stackRef} className={stackClasses.join(' ')}
        style={{ width: gridW, height: gridH, '--cs': `${cellSize}px` } as CSSProperties}
        onTouchMove={handleTouchMove}
        onMouseLeave={(event) => {
          handleMouseUp();
          if (!onGridMouseLeave) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          onGridMouseLeave(
            Math.floor(((event.clientY - bounds.top) / bounds.height) * level.height),
            Math.floor(((event.clientX - bounds.left) / bounds.width) * level.width),
          );
        }}
        onContextMenu={(e) => e.preventDefault()}>
        <div
          ref={gridRef}
          className="grid"
          style={{
            gridTemplateColumns: `repeat(${level.width}, ${cellSize}px)`,
            gridTemplateRows: `repeat(${level.height}, ${cellSize}px)`,
          }}
          onMouseUp={handleMouseUp}
        >
          {level.tiles.map((line, row) => line.map((tile, col) => (
            <GridCell
              key={`${row}-${col}`}
              row={row}
              col={col}
              tile={tile}
              obj={level.objects[row][col]}
              cellSize={cellSize}
              around={surroundings[row][col]}
              goalActive={goalActive}
              wallClosed={wallClosed(tile)}
              soulArmed={!!armedAt && armedAt.row === row && armedAt.col === col}
              thumbnail={thumbnail}
              editorInteractive={!!onCellClick}
              isWarned={!!warningCells?.has(`${row},${col}`)}
              onMouseDown={handleMouseDown}
              onMouseEnter={handleMouseEnter}
              onTouchStart={handleTouchStart}
            />
          )))}
        </div>

        {slabs.map(({ row, from, to, left, right }) => (
          <div key={`${row}-${from}`} className="slab" style={{
            left: from * cellSize, width: (to - from + 1) * cellSize, top: (row + 0.5) * cellSize, height: cellSize * 0.67,
            borderRadius: `0 0 ${right ? cellSize * 0.16 : 2}px ${left ? cellSize * 0.16 : 2}px`,
          }} />
        ))}
        <div ref={fxGroundRef} className="grid-fx-ground" aria-hidden="true" />

        <div ref={objectsRef} className="object-layer">
          {standing.map(({ id, obj, row, col }) => {
            const tile = level.tiles[row][col];
            const framed = wallClosed(tile);
            return (
              <BoardObject key={id} id={id} obj={obj} row={row} col={col} cellSize={cellSize}
                ring={!!highlightPlayer && obj.type === 'player'} melting={!thumbnail && losesSize(obj, tile)} wedge={tile.triangle}
                tunnel={tile.isColumnArch} framed={framed} arch={framed ? unpackSurroundings(surroundings[row][col]).arch : 0} />
            );
          })}
        </div>

        <BeamLayer level={level} size={cellSize} closed={wallClosed} />

        {[...horzEdges.map((e) => ({ ...e, vertical: false })), ...vertEdges.map((e) => ({ ...e, vertical: true }))].filter((e) => e.level > 0).map((e) => {
          // A cell square around the middle of the border. The beam stands behind the row in front of it; the sign is never covered.
          const box = {
            left: (e.vertical ? e.col - 0.5 : e.col) * cellSize, top: (e.vertical ? e.row : e.row - 0.5) * cellSize, width: cellSize, height: cellSize,
          };
          return (
            <Fragment key={`${e.vertical ? 'v' : 'h'}-${e.row}-${e.col}`}>
              <div className="arch" style={{ ...box, zIndex: rowZ(e.row, 1) }}><ArchArt level={e.level} vertical={e.vertical} part="beam" /></div>
              <div className="arch" style={{ ...box, zIndex: rowZ(e.row, 5) }}><ArchArt level={e.level} vertical={e.vertical} part="sign" /></div>
            </Fragment>
          );
        })}

        {selected && selected.size > 0 && <Region keys={selected} size={cellSize} className="cell-selection-overlay" />}
        {moveTargets && <Region keys={moveTargets} size={cellSize} className="move-ghost" />}
        {moveGhost?.copy && (
          <div className="copy-move-badge" aria-label="복사 이동" style={{
            left: (moveGhost.copyMarker.col + 1) * cellSize - 12,
            top: moveGhost.copyMarker.row * cellSize - 4,
          }}>+</div>
        )}
        {refusedCell && (
          <div key={refusedCell.at} className="refused-cell" style={{
            left: refusedCell.col * cellSize, top: refusedCell.row * cellSize, width: cellSize, height: cellSize,
          }} />
        )}
        {editable && (
          <HoverLayer stackRef={stackRef} rows={level.height} cols={level.width} size={cellSize}
            preview={moveGhost ? undefined : placementPreview} onHover={onHoverCell} />
        )}

        {/* Edge hit strips — strictly on edges, never on corners. In ordinary
            tile-editing mode, only existing arches get a strip so right-click
            can erase them without exposing every grid edge. */}
        {(edgeMode || horzEdges.length > 0 || vertEdges.length > 0) && (
          <div className="edge-hits" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
            {horzEdges.map(e => (
              <div key={`hh-${e.row}-${e.col}`} className="edge-hit edge-hit-h"
                style={{
                  position: 'absolute',
                  left: e.col * cellSize + cornerTrim,
                  top: e.row * cellSize - hitThick / 2,
                  width: Math.max(0, cellSize - 2 * cornerTrim),
                  height: hitThick,
                }}
                onMouseDown={(ev) => {
                  ev.stopPropagation();
                  if (ev.button === 0) {
                    if (edgeMode) {
                      dragButtonRef.current = 'left-edge';
                      onEdgeClick?.(e.row, e.col, 'top');
                    }
                    else {
                      const bounds = ev.currentTarget.getBoundingClientRect();
                      const row = ev.clientY < bounds.top + bounds.height / 2 ? e.row - 1 : e.row;
                      interactionRef.current.onCellClick?.(row, e.col, ev.ctrlKey || ev.metaKey);
                    }
                  }
                  else if (ev.button === 2) {
                    ev.preventDefault();
                    dragButtonRef.current = 'right-edge';
                    interactionRef.current.onEdgeErase?.(e.row, e.col, 'top');
                  }
                }}
                onMouseEnter={() => {
                  if (dragButtonRef.current === 'left-edge') interactionRef.current.onEdgePaint?.(e.row, e.col, 'top');
                  else if (dragButtonRef.current === 'right-edge') interactionRef.current.onEdgeErase?.(e.row, e.col, 'top');
                }}
                onContextMenu={(ev) => { ev.preventDefault(); ev.stopPropagation(); }} />
            ))}
            {vertEdges.map(e => (
              <div key={`vh-${e.row}-${e.col}`} className="edge-hit edge-hit-v"
                style={{
                  position: 'absolute',
                  left: e.col * cellSize - hitThick / 2,
                  top: e.row * cellSize + cornerTrim,
                  width: hitThick,
                  height: Math.max(0, cellSize - 2 * cornerTrim),
                }}
                onMouseDown={(ev) => {
                  ev.stopPropagation();
                  if (ev.button === 0) {
                    if (edgeMode) {
                      dragButtonRef.current = 'left-edge';
                      onEdgeClick?.(e.row, e.col, 'left');
                    }
                    else {
                      const bounds = ev.currentTarget.getBoundingClientRect();
                      const col = ev.clientX < bounds.left + bounds.width / 2 ? e.col - 1 : e.col;
                      interactionRef.current.onCellClick?.(e.row, col, ev.ctrlKey || ev.metaKey);
                    }
                  }
                  else if (ev.button === 2) {
                    ev.preventDefault();
                    dragButtonRef.current = 'right-edge';
                    interactionRef.current.onEdgeErase?.(e.row, e.col, 'left');
                  }
                }}
                onMouseEnter={() => {
                  if (dragButtonRef.current === 'left-edge') interactionRef.current.onEdgePaint?.(e.row, e.col, 'left');
                  else if (dragButtonRef.current === 'right-edge') interactionRef.current.onEdgeErase?.(e.row, e.col, 'left');
                }}
                onContextMenu={(ev) => { ev.preventDefault(); ev.stopPropagation(); }} />
            ))}
          </div>
        )}
        <div ref={fxLayerRef} className="grid-fx-layer" aria-hidden="true" />
        {fxEnabled && <canvas ref={canvasRef} className="grid-fx-canvas" aria-hidden="true" />}
      </div>
    </div>
  );
}
