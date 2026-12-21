import { memo, useState, useCallback, useRef, useEffect, useId, useLayoutEffect, type CSSProperties, type TouchEvent as ReactTouchEvent } from 'react';
import { BodySkin, Direction, GameObject, Level, Tile } from '../../types';
import { buttonMass, isButtonPressed, isPressedBy, isTriangleLegEdge, closedWallJudge } from '../../engine/helpers';
import { buttonColor, buttonKind, wallColor, wallKind } from '../../utils/buttonGroups';
import { GROUP_PALETTES, type GroupPalette } from './groupPalette';
import { runGridFx, type CachedObject, type GridFxCue, type MotionInfo, type RecentMove, type WarmCell } from './gridFx';
import './Grid.css';

interface GridProps {
  level: Level;
  onCellClick?: (row: number, col: number, toggleSelection?: boolean) => void;
  onCellDrag?: (row: number, col: number) => void;
  onBackgroundClick?: () => void;
  onCellErase?: (row: number, col: number) => void;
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
  moveGhost?: {
    sourceCells: { row: number; col: number }[];
    delta: { dr: number; dc: number };
    copy: boolean;
    copyMarker: { row: number; col: number };
  } | null;
  // Used by Simulator playback. The engine supplies stable motionId values in its
  // snapshots, letting the grid interpolate an object instead of jumping cell-to-cell.
  animateObjects?: boolean;
  animationDurationMs?: number;
  // 사건 연출(충돌·부서짐·크기 변화 …, gridFx.ts). 재생 화면이 프레임마다 새 신호를 넘긴다.
  fxCue?: GridFxCue | null;
  // 사건 연출을 쓰는 화면이면 true — 물체 잔상을 미리 기억해 둔다.
  fxEnabled?: boolean;
}

interface GridCellProps {
  row: number;
  col: number;
  tile: Tile;
  obj: GameObject | null;
  cellSize: number;
  goalActive: boolean;
  wallClosed: boolean;
  highlightPlayer?: boolean;
  thumbnail?: boolean;
  editorInteractive: boolean;
  isSelected: boolean;
  isWarned: boolean;
  snowmanFilterId: string;
  goalGradientId: string;
  onMouseDown: (row: number, col: number, button: number, toggleSelection: boolean) => void;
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
      if (!object) continue;
      // Maps loaded before the first engine turn do not yet have a runtime ID. This
      // deterministic fallback matches the ID assigned by turn.ts for that first move.
      const motionId = object.motionId ?? `${object.type}:${row}:${col}`;
      positions.set(motionId, { row, col, type: object.type, size: object.size });
    }
  }
  return positions;
}

// A turn clones the level for engine safety, so unchanged cells receive new object
// references. Compare their primitive fields and retain the existing DOM/SVG subtree
// unless that particular cell actually changed.
const GridCell = memo(function GridCell({
  row, col, tile, obj, cellSize, goalActive, wallClosed,
  highlightPlayer, thumbnail, editorInteractive, isSelected, isWarned, snowmanFilterId, goalGradientId,
  onMouseDown, onMouseEnter,
  onTouchStart,
}: GridCellProps) {
  const tileClasses = [
    'grid-cell',
    tile.isVoid ? 'void' : '',
    tile.isWarm ? 'warm' : 'cool',
    tile.isShade ? 'shaded' : '',
    tile.isFlake ? 'flake' : '',
    tile.isGoal ? 'goal' : '',
    tile.isGoal && !goalActive ? 'goal-locked' : '',
    tile.isRowArch ? 'row-arch' : '',
    tile.isColumnArch ? 'col-arch' : '',
    tile.isSoulSwap ? 'soul' : '',
    tile.isKeyTile ? 'key' : '',
    tile.isYellowButton ? 'ybutton' : '',
    tile.isYellowWall ? (wallClosed ? 'ywall ywall-solid' : 'ywall ywall-open') : '',
    tile.isRedButton ? 'rbutton' : '',
    tile.isRedWall ? (wallClosed ? 'rwall rwall-solid' : 'rwall rwall-open') : '',
    tile.isHole ? 'hole' : '',
  ].filter(Boolean).join(' ');
  const button = buttonKind(tile);
  const wall = wallKind(tile);
  const buttonPalette = button && GROUP_PALETTES[buttonColor(tile, button)];
  const wallPalette = wall && GROUP_PALETTES[wallColor(tile, wall)];

  return (
    <div
      className={tileClasses}
      onMouseDown={thumbnail ? undefined : (event) => {
        if (event.button === 2) event.preventDefault();
        onMouseDown(row, col, event.button, event.ctrlKey || event.metaKey);
      }}
      onMouseEnter={thumbnail ? undefined : () => onMouseEnter(row, col)}
      onTouchStart={thumbnail || !editorInteractive ? undefined : (event) => onTouchStart(row, col, event)}
      onContextMenu={(event) => event.preventDefault()}
      style={{ width: cellSize, height: cellSize, position: 'relative', '--group-ring': buttonPalette?.ring } as CSSProperties}
    >
      {!tile.isVoid && tile.isGoal && <GoalOverlay size={cellSize} locked={!goalActive} gradientId={goalGradientId} />}
      {(tile.isRowArch || tile.isColumnArch) && (
        <TunnelOverlay size={cellSize} isRow={tile.isRowArch} />
      )}
      {tile.isSoulSwap && <SoulSwapOverlay size={cellSize} />}
      {tile.isKeyTile && <GreenButtonOverlay size={cellSize} mass={obj || tile.isYellowButton ? null : buttonMass(tile)} />}
      {tile.isYellowButton && buttonPalette && <AndButtonOverlay size={cellSize} mass={obj ? null : buttonMass(tile)} palette={buttonPalette} />}
      {tile.isRedButton && buttonPalette && <OrButtonOverlay size={cellSize} mass={obj ? null : buttonMass(tile)} palette={buttonPalette} />}
      {/* 눈꽃은 버튼 위 레이어 — 버튼 그림에 가려지지 않게 (2026-11-30) */}
      {tile.isFlake && !obj && (
        <FlakeOverlay size={cellSize} onButton={!!(tile.isKeyTile || tile.isYellowButton || tile.isRedButton)} />
      )}
      {wallPalette && <ColorWallOverlay size={cellSize} solid={wallClosed} palette={wallPalette.wall} />}
      {tile.isHole && <HoleOverlay size={cellSize} />}
      {tile.isCrack && <CrackOverlay size={cellSize} warm={!!tile.isWarm} armed={!!tile.crackArmed} />}
      {tile.triangle && <TriangleOverlay corner={tile.triangle} size={cellSize} />}
      {!tile.isVoid && obj && (
        <div
          className={`object obj-${obj.type} size-${obj.size} ${highlightPlayer && obj.type === 'player' ? 'player-highlight' : ''} ${obj.isMelting ? 'melting' : ''}`}
          data-motion-id={obj.motionId ?? `${obj.type}:${row}:${col}`}
        >
          {renderObject(obj, cellSize, snowmanFilterId)}
        </div>
      )}
      {/* 버튼 위에 무언가 있으면 요구 질량을 모서리에 — 눌렸으면 칠한다 (2026-11-13). */}
      {!tile.isVoid && obj
        && (tile.isKeyTile || tile.isYellowButton || tile.isRedButton) && cellSize >= 18 && (
        <ButtonMassBadge
          size={cellSize}
          mass={buttonMass(tile)}
          kind={tile.isRedButton ? 'or' : tile.isKeyTile ? 'goal' : 'and'}
          palette={buttonPalette}
          pressed={isPressedBy(tile, obj)}
        />
      )}
      {/* 물체(상자·레이저·나무·벽 등) 밑에 깔린 눈꽃 — 칸 왼쪽 아래 작은 표식 (2026-11-30) */}
      {!tile.isVoid && obj && tile.isFlake && cellSize >= 14 && <FlakeUnderBadge size={cellSize} />}
      {isWarned && <div className="cell-warning-overlay" />}
      {isSelected && <div className="cell-selection-overlay" />}
    </div>
  );
}, (prev, next) => (
  prev.row === next.row &&
  prev.col === next.col &&
  prev.cellSize === next.cellSize &&
  prev.goalActive === next.goalActive &&
  prev.wallClosed === next.wallClosed &&
  prev.highlightPlayer === next.highlightPlayer &&
  prev.thumbnail === next.thumbnail &&
  prev.editorInteractive === next.editorInteractive &&
  prev.isSelected === next.isSelected &&
  prev.isWarned === next.isWarned &&
  prev.snowmanFilterId === next.snowmanFilterId &&
  prev.goalGradientId === next.goalGradientId &&
  prev.onMouseDown === next.onMouseDown &&
  prev.onMouseEnter === next.onMouseEnter &&
  prev.onTouchStart === next.onTouchStart &&
  shallowEqualRecord(prev.tile, next.tile) &&
  shallowEqualRecord(prev.obj, next.obj)
));

export default function Grid({
  level, onCellClick, onCellDrag, onCellErase, onEdgeClick, onEdgePaint, onEdgeErase, onBackgroundClick, edgeMode, highlightPlayer,
  thumbnail, selectedCells, previewSelectionCells, warningCells, moveGhost, onGridMouseLeave, animateObjects = false, animationDurationMs = 150,
  fxCue = null, fxEnabled = false,
}: GridProps) {
  const interactionRef = useRef({ onCellClick, onCellDrag, onCellErase, onEdgePaint, onEdgeErase });
  useEffect(() => {
    interactionRef.current = { onCellClick, onCellDrag, onCellErase, onEdgePaint, onEdgeErase };
  }, [onCellClick, onCellDrag, onCellErase, onEdgePaint, onEdgeErase]);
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
  const previousMotionPositionsRef = useRef(collectMotionPositions(level));
  const animationFrameRef = useRef<number | null>(null);
  const fxLayerRef = useRef<HTMLDivElement>(null);
  const fxCacheRef = useRef(new Map<string, CachedObject>());
  const fxWarmRef = useRef(new Map<string, WarmCell>());
  const recentMovesRef = useRef(new Map<string, RecentMove>());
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

  // Cap max cell size to 72 so small maps don't dominate the screen.
  // Also reserve a comfortable outer margin (~8% of the smaller box dimension).
  // Thumbnail mode fills the frame (no margin) and allows very small cells so any
  // map fits its card faithfully.
  const cellSize = (level.width > 0 && level.height > 0 && box.w > 0 && box.h > 0)
    ? Math.max(thumbnail ? 3 : 16, Math.min(thumbnail ? 300 : 72, Math.floor(Math.min(
        (box.w * (thumbnail ? 1 : 0.92)) / level.width,
        (box.h * (thumbnail ? 1 : 0.92)) / level.height
      ))))
    : (thumbnail ? 10 : 40);

  const handleMouseDown = useCallback((row: number, col: number, button: number, toggleSelection: boolean) => {
    if (button === 2) {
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
    const bounds = stackRef.current.getBoundingClientRect();
    const row = Math.floor((touch.clientY - bounds.top) / cellSize);
    const col = Math.floor((touch.clientX - bounds.left) / cellSize);
    if (row < 0 || row >= level.height || col < 0 || col >= level.width) return;
    const last = lastTouchCellRef.current;
    if (last?.row === row && last.col === col) return;
    lastTouchCellRef.current = { row, col };
    (interactionRef.current.onCellDrag ?? interactionRef.current.onCellClick)?.(row, col);
  }, [cellSize, level.height, level.width]);

  const handleMouseUp = useCallback(() => {
    dragButtonRef.current = null;
  }, []);

  const sharedDefsId = useId().replace(/:/g, '');
  const snowmanFilterId = `${sharedDefsId}-snowman-glow`;
  const goalGradientId = `${sharedDefsId}-goal-glow`;

  // FLIP transition: React renders the object at its next cell first, then this
  // layout effect offsets that DOM node back to its prior cell and releases it over
  // the movement-frame duration. Only a single-cell delta is interpolated; jumps such
  // as triangle-block exits stay instantaneous instead of sliding across the board
  // through terrain they never occupied.
  useLayoutEffect(() => {
    if (animationFrameRef.current !== null) {
      window.cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    const nextPositions = collectMotionPositions(level);
    const previousPositions = previousMotionPositionsRef.current;
    previousMotionPositionsRef.current = nextPositions;

    const stack = stackRef.current;
    if (!stack) return;
    const cue = fxEnabled && fxCue && fxCue.seq !== lastCueSeqRef.current ? fxCue : null;
    if (cue) lastCueSeqRef.current = cue.seq;
    if (!cue) recentMovesRef.current.clear();

    const movedNow = new Map<string, { dr: number; dc: number }>();
    if (!animateObjects) {
      // A playback toggle can turn off while a transform is in flight. Clear the
      // inline FLIP styles so the final logical state is shown at its actual cell.
      stack.querySelectorAll<HTMLElement>('[data-motion-id]').forEach((element) => {
        element.style.transition = 'none';
        element.style.transform = '';
      });
    } else {
      const movingElements: { element: HTMLElement; x: number; y: number }[] = [];
      for (const [motionId, next] of nextPositions) {
        const previous = previousPositions.get(motionId);
        if (!previous) continue;
        const deltaRow = previous.row - next.row;
        const deltaCol = previous.col - next.col;
        if (Math.abs(deltaRow) + Math.abs(deltaCol) !== 1) continue;
        movedNow.set(motionId, { dr: -deltaRow, dc: -deltaCol });

        const element = Array.from(stack.querySelectorAll<HTMLElement>('[data-motion-id]'))
          .find(candidate => candidate.dataset.motionId === motionId);
        if (!element) continue;
        movingElements.push({ element, x: deltaCol * cellSize, y: deltaRow * cellSize });
      }

      if (movingElements.length > 0) {
        for (const { element, x, y } of movingElements) {
          element.style.transition = 'none';
          element.style.transform = `translate(${x}px, ${y}px)`;
        }

        // This layout effect runs before the browser paints. Force one layout read so
        // the offset position is committed as the transition's starting point; without
        // it, the next transform can be coalesced into the same paint and the object
        // appears to jump one tick at a time.
        void stack.offsetWidth;

        animationFrameRef.current = window.requestAnimationFrame(() => {
          for (const { element } of movingElements) {
            element.style.transition = `transform ${animationDurationMs}ms linear`;
            element.style.transform = 'translate(0, 0)';
          }
          animationFrameRef.current = null;
        });
      }
    }

    if (cue && fxLayerRef.current) {
      runGridFx({
        stack, layer: fxLayerRef.current, level, cellSize, durationMs: animationDurationMs, cue,
        previous: previousPositions, next: nextPositions, movedNow,
        recentMoves: recentMovesRef.current, cache: fxCacheRef.current, warmCells: fxWarmRef.current,
      });
    }

    // 사라질 물체의 잔상을 그리려고, 연출을 쓰는 화면에서는 물체 요소와 칸 위치를 기억해 둔다.
    // 위치는 판의 자기 좌표(px)로 — 화면에서 판이 확대·축소돼 있으면 화면 좌표와 다르다.
    const cache = fxCacheRef.current;
    const warmCells = fxWarmRef.current;
    cache.clear();
    warmCells.clear();
    if (fxEnabled) {
      const stackRect = stack.getBoundingClientRect();
      const zoom = stack.offsetWidth > 0 ? stackRect.width / stack.offsetWidth : 1;
      const local = (rect: DOMRect) => ({ left: (rect.left - stackRect.left) / zoom, top: (rect.top - stackRect.top) / zoom });
      stack.querySelectorAll<HTMLElement>('[data-motion-id]').forEach((element) => {
        const cell = element.parentElement;
        const id = element.dataset.motionId;
        if (!cell || !id) return;
        // 복제본으로 둔다 — React 는 같은 칸의 요소를 다음 물체에 다시 쓰기도 한다.
        const spot = nextPositions.get(id);
        if (!spot) return;
        cache.set(id, {
          element: element.cloneNode(true) as HTMLElement, row: spot.row, col: spot.col, cellSize,
          ...local(cell.getBoundingClientRect()),
        });
      });
      const cells = stack.querySelectorAll<HTMLElement>('.grid > .grid-cell');
      for (let row = 0; row < level.height; row++) {
        for (let col = 0; col < level.width; col++) {
          if (!level.tiles[row][col].isWarm) continue;
          const cell = cells[row * level.width + col];
          if (!cell) continue;
          warmCells.set(`${row},${col}`, { row, col, ...local(cell.getBoundingClientRect()), background: getComputedStyle(cell).background });
        }
      }
    }
  }, [animateObjects, animationDurationMs, cellSize, level, fxCue, fxEnabled]);

  useEffect(() => () => {
    if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
  }, []);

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
  const archThick = Math.max(5, Math.round(cellSize * 0.16));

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
  const moveGhostDestinationKeys = new Set(
    moveGhost?.sourceCells.map(({ row, col }) => (
      `${row + moveGhost.delta.dr},${col + moveGhost.delta.dc}`
    )) ?? []
  );

  return (
    <div ref={wrapperRef} className="grid-wrapper" onMouseDown={(event) => {
      if (event.button === 0 && event.target === event.currentTarget) onBackgroundClick?.();
    }}>
      <div ref={stackRef} className="grid-stack"
        style={{ position: 'relative', width: gridW, height: gridH }}
        onTouchMove={handleTouchMove}
        onMouseLeave={(event) => {
          handleMouseUp();
          if (!onGridMouseLeave) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          onGridMouseLeave(
            Math.floor((event.clientY - bounds.top) / cellSize),
            Math.floor((event.clientX - bounds.left) / cellSize),
          );
        }}
        onContextMenu={(e) => e.preventDefault()}>
        {/* Shared paint servers avoid duplicating random-ID SVG filters for every
            snowman/goal and keep their attributes stable between turns. */}
        <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
          <defs>
            <filter id={snowmanFilterId}>
              <feGaussianBlur stdDeviation="1.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <radialGradient id={goalGradientId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#50e880" stopOpacity="0.4" />
              <stop offset="60%" stopColor="#30c060" stopOpacity="0.15" />
              <stop offset="100%" stopColor="#20a050" stopOpacity="0" />
            </radialGradient>
          </defs>
        </svg>
        <div
          className={`grid ${edgeMode ? 'edge-mode' : ''} ${thumbnail ? 'thumb' : ''} ${onCellClick ? 'editable' : ''} ${moveGhost ? 'move-dragging' : ''} ${level.tiles.some(row => row.some(tile => tile.isVoid)) ? 'non-rect' : ''}`}
          style={{
            gridTemplateColumns: `repeat(${level.width}, ${cellSize}px)`,
            gridTemplateRows: `repeat(${level.height}, ${cellSize}px)`,
          }}
          onMouseUp={handleMouseUp}
        >
          {Array.from({ length: level.height }, (_, row) =>
            Array.from({ length: level.width }, (_, col) => {
              const tile = level.tiles[row][col];
              const obj = level.objects[row][col];
              const key = `${row},${col}`;
              const isSelected = !!(previewSelectionCells ?? selectedCells)?.has(key);
              return (
                <GridCell
                  key={`${row}-${col}`}
                  row={row}
                  col={col}
                  tile={tile}
                  obj={obj}
                  cellSize={cellSize}
                  goalActive={goalActive}
                  wallClosed={wallClosed(tile)}
                  highlightPlayer={highlightPlayer}
                  thumbnail={thumbnail}
                  editorInteractive={!!onCellClick}
                  isSelected={isSelected}
                  isWarned={!!warningCells?.has(key)}
                  snowmanFilterId={snowmanFilterId}
                  goalGradientId={goalGradientId}
                  onMouseDown={handleMouseDown}
                  onMouseEnter={handleMouseEnter}
                  onTouchStart={handleTouchStart}
                />
              );
            })
          )}
        </div>

        {/* Move ghost: adjacent selected destination cells share one outline. */}
        {moveGhost?.sourceCells.map(({ row, col }) => {
          const targetRow = row + moveGhost.delta.dr;
          const targetCol = col + moveGhost.delta.dc;
          const hasNeighbor = (r: number, c: number) => moveGhostDestinationKeys.has(`${r},${c}`);
          return (
            <div key={`move-ghost-${row}-${col}`} className="move-ghost" style={{
              position: 'absolute',
              left: targetCol * cellSize,
              top: targetRow * cellSize,
              width: cellSize,
              height: cellSize,
              borderTopColor: hasNeighbor(targetRow - 1, targetCol) ? 'transparent' : undefined,
              borderRightColor: hasNeighbor(targetRow, targetCol + 1) ? 'transparent' : undefined,
              borderBottomColor: hasNeighbor(targetRow + 1, targetCol) ? 'transparent' : undefined,
              borderLeftColor: hasNeighbor(targetRow, targetCol - 1) ? 'transparent' : undefined,
              pointerEvents: 'none',
              zIndex: 7,
            }} />
          );
        })}
        {moveGhost?.copy && (
          <div className="copy-move-badge" aria-label="복사 이동" style={{
            left: (moveGhost.copyMarker.col + 1) * cellSize - 12,
            top: moveGhost.copyMarker.row * cellSize - 4,
          }}>+</div>
        )}

        {/* Laser beam overlay */}
        <LaserBeamOverlay level={level} cellSize={cellSize} wallClosed={wallClosed} />

        {/* Arch visuals overlay (absolute pixel positioning over the grid) */}
        <div className="edge-overlay" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 3 }}>
          {horzEdges.filter(e => e.level > 0).map(e => (
            <ArchSegment key={`ah-${e.row}-${e.col}`}
              left={e.col * cellSize}
              top={e.row * cellSize - archThick / 2}
              width={cellSize}
              height={archThick}
              level={e.level}
              orientation="horizontal" />
          ))}
          {vertEdges.filter(e => e.level > 0).map(e => (
            <ArchSegment key={`av-${e.row}-${e.col}`}
              left={e.col * cellSize - archThick / 2}
              top={e.row * cellSize}
              width={archThick}
              height={cellSize}
              level={e.level}
              orientation="vertical" />
          ))}
        </div>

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
      </div>
    </div>
  );
}

function ArchSegment({ left, top, width, height, level, orientation }: {
  left: number; top: number; width: number; height: number; level: number; orientation: 'horizontal' | 'vertical';
}) {
  // Height-1 arch: gold single bar. Height-2 arch: deeper copper double bar so
  // it reads as taller / more permissive at a glance.
  const isH = orientation === 'horizontal';
  const barColor = level === 2 ? '#d96b3e' : '#c9a44a';
  const capColor = level === 2 ? '#7a3a1c' : '#8a6a26';
  return (
    <div style={{ position: 'absolute', left, top, width, height, pointerEvents: 'none' }}>
      <div style={{
        position: 'absolute',
        left: isH ? '4%' : '50%',
        top: isH ? '50%' : '4%',
        transform: isH ? 'translateY(-50%)' : 'translateX(-50%)',
        width: isH ? '92%' : '40%',
        height: isH ? '40%' : '92%',
        background: barColor,
        borderRadius: 2,
      }} />
      {level === 2 && (
        <div style={{
          position: 'absolute',
          left: isH ? '4%' : '50%',
          top: isH ? '50%' : '4%',
          transform: isH
            ? 'translate(0, calc(-50% - 4px))'
            : 'translate(calc(-50% + 4px), 0)',
          width: isH ? '92%' : '24%',
          height: isH ? '24%' : '92%',
          background: barColor,
          opacity: 0.65,
          borderRadius: 2,
        }} />
      )}
      <div style={{
        position: 'absolute',
        left: isH ? 0 : '50%',
        top: isH ? '50%' : 0,
        transform: isH ? 'translateY(-50%)' : 'translateX(-50%)',
        width: isH ? '5%' : '60%',
        height: isH ? '60%' : '5%',
        background: capColor,
        borderRadius: 1,
      }} />
      <div style={{
        position: 'absolute',
        left: isH ? '95%' : '50%',
        top: isH ? '50%' : '95%',
        transform: isH ? 'translateY(-50%)' : 'translateX(-50%)',
        width: isH ? '5%' : '60%',
        height: isH ? '60%' : '5%',
        background: capColor,
        borderRadius: 1,
      }} />
    </div>
  );
}

function GoalOverlay({ size, locked, gradientId }: { size: number; locked?: boolean; gradientId: string }) {
  if (locked) {
    // Goal disabled by uncovered key footplates: muted grey star with a padlock.
    return (
      <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40">
        <polygon points="20,6 23.5,15 33,15 25.5,21 28,30 20,25 12,30 14.5,21 7,15 16.5,15"
          fill="none" stroke="#8a94a2" strokeWidth="1.3" opacity="0.45" />
        <rect x="15" y="20" width="10" height="8" rx="1.5" fill="#5a6470" opacity="0.9" />
        <path d="M17,20 v-2.2 a3,3 0 0 1 6,0 V20" fill="none" stroke="#5a6470"
          strokeWidth="1.7" opacity="0.9" />
        <circle cx="20" cy="23.5" r="1.2" fill="#cdd4dc" />
      </svg>
    );
  }
  return (
    <svg className="tile-overlay goal-overlay" width={size} height={size} viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="18" fill={`url(#${gradientId})`} />
      <polygon points="20,6 23.5,15 33,15 25.5,21 28,30 20,25 12,30 14.5,21 7,15 16.5,15"
        fill="none" stroke="#3cb868" strokeWidth="1.3" opacity="0.55" />
      <polygon points="20,10 22.5,16 29,16 24,20.5 26,27 20,23 14,27 16,20.5 11,16 17.5,16"
        fill="#40d870" opacity="0.3" />
    </svg>
  );
}

function FlakeOverlay({ size, onButton = false }: { size: number; onButton?: boolean }) {
  if (onButton) {
    // 버튼 위 눈꽃 (2026-11-30 "버튼 위 눈꽃이 잘 안 보여"): 버튼 그림보다 크게(팔 끝이 버튼 밖 바닥까지),
    // 흰 테두리를 깐 진한 파랑으로 그리고, 가운데는 비워 요구 질량 숫자를 가리지 않는다.
    const arms = (
      <>
        {[0, 60, 120, 180, 240, 300].map(angle => (
          <g key={angle} transform={`rotate(${angle})`}>
            <line x1="0" y1="-8" x2="0" y2="-17" />
            <line x1="0" y1="-13" x2="-3.6" y2="-16.6" />
            <line x1="0" y1="-13" x2="3.6" y2="-16.6" />
          </g>
        ))}
      </>
    );
    return (
      <svg className="tile-overlay flake-overlay flake-on-button" width={size} height={size} viewBox="0 0 40 40">
        <title>눈꽃</title>
        <g transform="translate(20,20)" strokeLinecap="round" fill="none">
          <g stroke="#ffffff" strokeWidth="4">{arms}</g>
          <g stroke="#1f63b8" strokeWidth="2">{arms}</g>
        </g>
      </svg>
    );
  }
  return (
    <svg className="tile-overlay flake-overlay" width={size} height={size} viewBox="0 0 40 40">
      <g transform="translate(20,20)" stroke="#4a90d9" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.7">
        {[0, 60, 120].map(angle => (
          <g key={angle} transform={`rotate(${angle})`}>
            <line x1="0" y1="-10" x2="0" y2="10" />
            <line x1="0" y1="-7" x2="-3" y2="-10" />
            <line x1="0" y1="-7" x2="3" y2="-10" />
            <line x1="0" y1="7" x2="-3" y2="10" />
            <line x1="0" y1="7" x2="3" y2="10" />
          </g>
        ))}
        <circle cx="0" cy="0" r="1.5" fill="#4a90d9" stroke="none" />
      </g>
    </svg>
  );
}

// 물체가 눈꽃 칸 위에 서 있을 때: 눈꽃 그림은 물체에 가려지므로 모서리 배지로 알린다.
function FlakeUnderBadge({ size }: { size: number }) {
  const d = Math.max(12, Math.round(size * 0.32));
  return (
    <svg className="flake-under-badge" width={d} height={d} viewBox="0 0 40 40">
      <title>이 물체 밑에 눈꽃이 있음</title>
      <circle cx="20" cy="20" r="18" fill="rgba(255,255,255,0.92)" stroke="#4a90d9" strokeWidth="2.5" />
      <g transform="translate(20,20)" stroke="#2f74c0" strokeWidth="2.6" strokeLinecap="round" fill="none">
        {[0, 60, 120].map(angle => (
          <g key={angle} transform={`rotate(${angle})`}>
            <line x1="0" y1="-11" x2="0" y2="11" />
            <line x1="0" y1="-7" x2="-3.5" y2="-10.5" />
            <line x1="0" y1="-7" x2="3.5" y2="-10.5" />
            <line x1="0" y1="7" x2="-3.5" y2="10.5" />
            <line x1="0" y1="7" x2="3.5" y2="10.5" />
          </g>
        ))}
      </g>
    </svg>
  );
}

function TunnelOverlay({ size, isRow }: { size: number; isRow: boolean }) {
  return (
    <svg className="tile-overlay arch-overlay" width={size} height={size} viewBox="0 0 40 40">
      {isRow ? (
        <g>
          <rect x="3" y="0" width="4" height="40" fill="#6a6a80" rx="1.5" opacity="0.7" />
          <rect x="33" y="0" width="4" height="40" fill="#6a6a80" rx="1.5" opacity="0.7" />
          <path d="M3,4 Q20,-4 37,4" fill="none" stroke="#6a6a80" strokeWidth="2.5" opacity="0.7" />
          <line x1="18" y1="16" x2="22" y2="16" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
          <line x1="20" y1="14" x2="20" y2="18" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
          <line x1="18" y1="24" x2="22" y2="24" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
          <line x1="20" y1="22" x2="20" y2="26" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
        </g>
      ) : (
        <g>
          <rect x="0" y="3" width="40" height="4" fill="#6a6a80" rx="1.5" opacity="0.7" />
          <rect x="0" y="33" width="40" height="4" fill="#6a6a80" rx="1.5" opacity="0.7" />
          <path d="M4,3 Q-4,20 4,37" fill="none" stroke="#6a6a80" strokeWidth="2.5" opacity="0.7" />
          <line x1="16" y1="18" x2="16" y2="22" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
          <line x1="14" y1="20" x2="18" y2="20" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
          <line x1="24" y1="18" x2="24" y2="22" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
          <line x1="22" y1="20" x2="26" y2="20" stroke="#8888aa" strokeWidth="1" opacity="0.5" />
        </g>
      )}
    </svg>
  );
}

function SoulSwapOverlay({ size }: { size: number }) {
  return (
    <svg className="tile-overlay soul-overlay" width={size} height={size} viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="14" fill="none" stroke="#a86cff" strokeWidth="1" opacity="0.35" />
      <path d="M20,8 A12,12 0 1 1 8,20" fill="none" stroke="#b98cff" strokeWidth="2.4"
        strokeLinecap="round" opacity="0.85" />
      <path d="M20,32 A12,12 0 1 1 32,20" fill="none" stroke="#b98cff" strokeWidth="2.4"
        strokeLinecap="round" opacity="0.85" />
      <circle cx="20" cy="20" r="3" fill="#d9b8ff" opacity="0.9" />
    </svg>
  );
}

// Green button (formerly the key footplate): gates the goal.
// 버튼 가운데의 숫자 = 요구 질량. 물체가 올라가 있으면 숫자는 모서리 표시(ButtonMassBadge)로 옮긴다.
function ButtonMassText({ mass, color, size }: { mass: number; color: string; size: number }) {
  if (size < 16) return null;   // 썸네일처럼 작은 칸에는 숫자를 그리지 않는다
  return (
    <text x="20" y="24.3" textAnchor="middle" fontSize="12.5" fontWeight="800" fill={color}
      fontFamily="Pretendard, -apple-system, 'Malgun Gothic', sans-serif">{mass}</text>
  );
}

// A square with the goal's star: its shape says which thing it switches on. The star is
// plump so that the required mass fits inside it. An old green+yellow cell passes no mass:
// the yellow button drawn on top shows it.
function GreenButtonFace() {
  return (
    <>
      <rect x="8.5" y="8.5" width="23" height="23" rx="3.5" fill="#3fbf6a" stroke="#268a48" strokeWidth="1.8" opacity="0.95" />
      <polygon points="20.0,10.1 23.9,15.3 30.1,17.4 26.4,22.8 26.2,29.3 20.0,27.4 13.8,29.3 13.6,22.8 9.9,17.4 16.1,15.3"
        fill="#eafff0" stroke="#eafff0" strokeWidth="1" strokeLinejoin="round" />
    </>
  );
}

function GreenButtonOverlay({ size, mass }: { size: number; mass: number | null }) {
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40">
      <rect x="6" y="6" width="28" height="28" rx="4.5" fill="none" stroke="#2f9e57" strokeWidth="1.2" strokeDasharray="2.5 2.5" opacity="0.7" />
      <GreenButtonFace />
      {mass != null && <ButtonMassText mass={mass} color="#14532b" size={size} />}
    </svg>
  );
}

/** The green button without its cell, for the editor's toolbar. */
export function GreenButtonIcon({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="7 7 26 26" aria-hidden="true"><GreenButtonFace /></svg>;
}

// AND button (round): pressing all of one color removes every AND wall of that color.
function AndButtonOverlay({ size, mass, palette }: { size: number; mass: number | null; palette: GroupPalette }) {
  const { dash, body, edge, core, text } = palette.button;
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40">
      <circle cx="20" cy="20" r="12" fill="none" stroke={dash} strokeWidth="1.2" strokeDasharray="2.5 2.5" opacity="0.7" />
      <circle cx="20" cy="20" r="9" fill={body} stroke={edge} strokeWidth="1.8" opacity="0.95" />
      <circle cx="20" cy="20" r={mass == null ? 4.5 : 6.4} fill={core} opacity="0.95" />
      {mass != null && <ButtonMassText mass={mass} color={text} size={size} />}
    </svg>
  );
}

// OR button (2026-11-28): pressing any one of a color removes every OR wall of that color.
// The shape tells the rule (AND is round, the goal's button is a square with a star); the
// color only tells the group.
function hexPoints(r: number, cx = 20, cy = 20): string {
  return [0, 60, 120, 180, 240, 300]
    .map((deg) => {
      const a = (deg * Math.PI) / 180;
      return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
    })
    .join(' ');
}

function OrButtonOverlay({ size, mass, palette }: { size: number; mass: number | null; palette: GroupPalette }) {
  const { dash, body, edge, core, text } = palette.button;
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40">
      <polygon points={hexPoints(13)} fill="none" stroke={dash} strokeWidth="1.2" strokeDasharray="2.5 2.5" opacity="0.7" />
      <polygon points={hexPoints(10)} fill={body} stroke={edge} strokeWidth="1.8" strokeLinejoin="round" opacity="0.95" />
      <polygon points={hexPoints(mass == null ? 5 : 7)} fill={core} opacity="0.95" />
      {mass != null && <ButtonMassText mass={mass} color={text} size={size} />}
    </svg>
  );
}

// 물체가 올라간 버튼의 요구 질량 — 물체에 가리지 않게 칸 오른쪽 아래에. 눌렸으면(질량이 넉넉하면) 칠한다.
// OR 버튼의 배지는 버튼처럼 육각형이다(색만으로 구분하지 않는다).
function ButtonMassBadge({ size, mass, kind, palette, pressed }: {
  size: number; mass: number; kind: 'goal' | 'and' | 'or'; palette: GroupPalette | null; pressed: boolean;
}) {
  const d = Math.max(13, Math.round(size * 0.34));
  const title = pressed ? `요구 질량 ${mass} · 눌림` : `요구 질량 ${mass} · 아직 안 눌림`;
  const badge = palette?.badge;
  if (kind === 'or' && badge) {
    return (
      <svg className="button-mass-badge or" width={d} height={d} viewBox="0 0 40 40">
        <title>{title}</title>
        <polygon points={hexPoints(18.5)} strokeWidth="3" strokeLinejoin="round"
          fill={pressed ? badge.on : 'rgba(255, 255, 255, 0.92)'} stroke={badge.line} />
        <text x="20" y="27.5" textAnchor="middle" fontSize="23" fontWeight="800" fill={pressed ? badge.onText : badge.text}
          fontFamily="Pretendard, -apple-system, 'Malgun Gothic', sans-serif">{mass}</text>
      </svg>
    );
  }
  return (
    <div
      className={`button-mass-badge ${kind}${pressed ? ' pressed' : ''}`}
      style={{
        width: d, height: d, fontSize: Math.round(d * 0.66),
        ...(kind === 'and' && badge && {
          borderColor: badge.line, color: pressed ? badge.onText : badge.text, ...(pressed && { background: badge.on }),
        }),
      }}
      title={title}
    >{mass}</div>
  );
}

// AND/OR wall: solid unless the buttons of its color open it (AND: all pressed, OR: any one
// pressed); when "open" it shows a faint dashed outline of where it will reappear.
function ColorWallOverlay({ size, solid, palette }: { size: number; solid: boolean; palette: GroupPalette['wall'] }) {
  if (solid) {
    // Keep the wall above objects, while the central block-sized cutout lets the
    // underlying tile show through.
    return (
      <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40" style={{ zIndex: 3 }}>
        <path d="M1,1 H39 V39 H1 Z M8,8 H32 V32 H8 Z" fill={palette.fill} fillRule="evenodd" />
        <g stroke={palette.line} strokeWidth="1">
          <line x1="1" y1="20" x2="8" y2="20" />
          <line x1="32" y1="20" x2="39" y2="20" />
          <line x1="20" y1="1" x2="20" y2="8" />
          <line x1="10" y1="32" x2="10" y2="39" />
          <line x1="30" y1="32" x2="30" y2="39" />
        </g>
        <rect x="1" y="1" width="38" height="38" fill="none" stroke={palette.edge} strokeWidth="2" />
        <rect x="8" y="8" width="24" height="24" fill="none" stroke={palette.line} strokeWidth="1.5" />
      </svg>
    );
  }
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40">
      <path d="M1,1 H39 V39 H1 Z M8,8 H32 V32 H8 Z" fill={palette.open} fillRule="evenodd" />
      <rect x="1" y="1" width="38" height="38" fill="none" stroke={palette.fill} strokeWidth="1.4" strokeDasharray="3 3" opacity="0.65" />
      <rect x="8" y="8" width="24" height="24" fill="none" stroke={palette.fill} strokeWidth="1.4" strokeDasharray="3 3" opacity="0.65" />
    </svg>
  );
}

// Hole: a dark pit that swallows objects that move onto it.
function HoleOverlay({ size }: { size: number }) {
  // A hole is a MISSING tile — render the whole cell as a dark void, not a round pit.
  // Full-bleed dark fill (the cell also gets the `.hole` class for background/borders),
  // with a slightly lighter rim and darker center to suggest depth. No <defs>/gradient
  // so many holes on one map don't share an SVG id.
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40"
      preserveAspectRatio="none" style={{ zIndex: 1 }}>
      <rect x="0" y="0" width="40" height="40" fill="#07070c" />
      <rect x="4" y="4" width="32" height="32" fill="#000000" opacity="0.6" />
    </svg>
  );
}

// Cracked tile: turns into a hole one turn after something steps on it. Warm/cold tints
// the cracks; `armed` (about to crumble) reddens and thickens them.
function CrackOverlay({ size, warm, armed }: { size: number; warm: boolean; armed: boolean }) {
  const stroke = armed ? '#d8382b' : warm ? '#96552c' : '#59636f';
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40" style={{ zIndex: 1 }}>
      <g stroke={stroke} strokeWidth={armed ? 2.1 : 1.5} fill="none" opacity="0.85" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20,2 L17,12 L23,20 L18,30 L21,38" />
        <path d="M17,12 L7,15" />
        <path d="M23,20 L34,17" />
        <path d="M18,30 L9,34" />
        <path d="M23,20 L31,31" />
      </g>
    </svg>
  );
}

function TriangleOverlay({ corner, size }: { corner: string; size: number }) {
  // Small corner wedge (~quarter cell) with the hypotenuse drawn as a mirror line.
  // The two leg edges (at the right-angle corner) are the solid sides.
  const wedge: Record<string, string> = {
    tl: '0,0 24,0 0,24',
    tr: '40,0 16,0 40,24',
    bl: '0,40 24,40 0,16',
    br: '40,40 16,40 40,16',
  };
  const mirror: Record<string, [number, number, number, number]> = {
    tl: [24, 0, 0, 24],
    tr: [16, 0, 40, 24],
    bl: [24, 40, 0, 16],
    br: [16, 40, 40, 16],
  };
  const m = mirror[corner] ?? mirror.tl;
  return (
    <svg className="tile-overlay" width={size} height={size} viewBox="0 0 40 40" style={{ zIndex: 3 }}>
      <polygon points={wedge[corner] ?? wedge.tl} fill="#6b7a8c" stroke="#3c4654"
        strokeWidth="1.2" strokeLinejoin="round" />
      <line x1={m[0]} y1={m[1]} x2={m[2]} y2={m[3]} stroke="#bcd0e6" strokeWidth="1.6" opacity="0.9" />
    </svg>
  );
}

const LASER_BLOCKERS = new Set(['wall', 'block', 'tree', 'laser']);
const BEAM_DIRS: Record<string, [number, number]> = {
  right: [1, 0], left: [-1, 0], up: [0, -1], down: [0, 1],
};

function LaserBeamOverlay({ level, cellSize, wallClosed }: {
  level: Level;
  cellSize: number;
  wallClosed: (tile: Tile) => boolean;
}) {
  const closed = (tile: Tile | undefined) => !!tile && wallClosed(tile);
  const beams: React.ReactElement[] = [];
  const gw = level.width;
  const gh = level.height;
  for (let row = 0; row < gh; row++) {
    for (let col = 0; col < gw; col++) {
      const obj = level.objects[row]?.[col];
      if (!obj || obj.type !== 'laser') continue;
      // A laser trapped inside a closed partition cannot fire out of it (engine rule).
      if (closed(level.tiles[row]?.[col])) continue;

      const dir = (obj as { laserDirection?: string }).laserDirection ?? 'right';
      const [dx, dy] = BEAM_DIRS[dir] ?? [1, 0];
      let cx = col + dx;
      let cy = row + dy;
      let endCol = col;
      let endRow = row;

      while (cx >= 0 && cy >= 0 && cx < gw && cy < gh) {
        // A solid triangle leg stops the beam like a wall (engine rule): before the cell when
        // it is met on a leg, at the far edge when the beam came in through an open edge.
        if (isTriangleLegEdge(level, { row: cy - dy, col: cx - dx }, dir as Direction)) break;
        // The beam flies over removed ground (engine rule). Don't move the end onto a void
        // cell, so a gap is bridged but a beam running out over trailing void stops at the
        // last real cell instead of being drawn across empty space.
        if (level.tiles[cy]?.[cx]?.isVoid) { cx += dx; cy += dy; continue; }
        const hit = level.objects[cy]?.[cx];
        if (hit && LASER_BLOCKERS.has(hit.type)) break;
        // A closed yellow/red wall stops the beam BEFORE its cell, like a real wall.
        if (closed(level.tiles[cy]?.[cx])) break;
        endCol = cx; endRow = cy;
        cx += dx; cy += dy;
      }

      if (endCol === col && endRow === row) continue; // beam immediately blocked

      const startX = (col + 0.5 + dx * 0.5) * cellSize;
      const startY = (row + 0.5 + dy * 0.5) * cellSize;
      const stopX  = (endCol + 0.5 + dx * 0.5) * cellSize;
      const stopY  = (endRow  + 0.5 + dy * 0.5) * cellSize;

      const beamW = dx !== 0 ? Math.abs(stopX - startX) : cellSize * 0.22;
      const beamH = dy !== 0 ? Math.abs(stopY - startY) : cellSize * 0.22;
      const bx = Math.min(startX, stopX) - (dx !== 0 ? 0 : beamW / 2);
      const by = Math.min(startY, stopY) - (dy !== 0 ? 0 : beamH / 2);

      beams.push(
        <g key={`beam-${row}-${col}`}>
          <rect x={bx} y={by} width={beamW} height={beamH}
            fill="rgba(255,40,10,0.22)" rx={3} />
          {dx !== 0
            ? <line x1={bx} y1={(row + 0.5) * cellSize} x2={bx + beamW} y2={(row + 0.5) * cellSize}
                stroke="rgba(255,90,30,0.7)" strokeWidth={2} />
            : <line x1={(col + 0.5) * cellSize} y1={by} x2={(col + 0.5) * cellSize} y2={by + beamH}
                stroke="rgba(255,90,30,0.7)" strokeWidth={2} />}
        </g>
      );
    }
  }

  if (beams.length === 0) return null;
  return (
    <svg style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 4 }}
      width={gw * cellSize} height={gh * cellSize}>
      {beams}
    </svg>
  );
}

// Sweat drops on a melting player (also drawn over a character skin).
function MeltingSweat() {
  return (
    <g className="melting-sweat">
      <ellipse cx="7" cy="20" rx="2.5" ry="4" fill="#3cc8ff" opacity="0.9" />
      <circle cx="7" cy="16.5" r="2" fill="#3cc8ff" opacity="0.9" />
      <ellipse cx="33" cy="22" rx="2.5" ry="4" fill="#3cc8ff" opacity="0.8" />
      <circle cx="33" cy="18.5" r="2" fill="#3cc8ff" opacity="0.8" />
      <ellipse cx="15" cy="33" rx="2" ry="3" fill="#3cc8ff" opacity="0.7" />
      <circle cx="15" cy="30.5" r="1.6" fill="#3cc8ff" opacity="0.7" />
    </g>
  );
}

const SKIN_LINE = '#5b4a42';
const SKIN_BASE: Record<BodySkin, string> = { chiikawa: '#ffffff', hachiware: '#ffffff', usagi: '#fff1b3' };
const HACHIWARE_BLUE = '#8cb2e0';

// A map's character skin (lib/mapSkins.ts) drawn in place of the player or a snowman, at the
// same size scale. The body holding the soul has open eyes; an empty body (a snowman) has
// closed eyes and the snowman glow.
function SkinnedBody({ skin, size, isPlayer, isMelting, snowmanFilterId, px }: {
  skin: BodySkin; size: number; isPlayer: boolean; isMelting: boolean; snowmanFilterId: string; px: number;
}) {
  const scale = size === 1 ? 0.65 : size === 2 ? 0.85 : 1;
  const base = SKIN_BASE[skin];
  const line = { stroke: SKIN_LINE, strokeWidth: 1.1, strokeLinejoin: 'round' as const };
  const ears = skin === 'chiikawa' ? (
    <>
      <circle cx="12.6" cy="10.4" r="3.2" fill={base} {...line} />
      <circle cx="27.4" cy="10.4" r="3.2" fill={base} {...line} />
    </>
  ) : skin === 'hachiware' ? (
    <>
      <polygon points="10.6,13.6 12.2,4.6 18.4,9.4" fill={HACHIWARE_BLUE} {...line} />
      <polygon points="29.4,13.6 27.8,4.6 21.6,9.4" fill={HACHIWARE_BLUE} {...line} />
    </>
  ) : (
    <>
      <ellipse cx="15.4" cy="4.6" rx="2.7" ry="7" transform="rotate(-8 15.4 4.6)" fill={base} {...line} />
      <ellipse cx="24.6" cy="4.6" rx="2.7" ry="7" transform="rotate(8 24.6 4.6)" fill={base} {...line} />
    </>
  );
  const eyes = isPlayer ? (
    <>
      <circle cx="16" cy="18.6" r="1.5" fill="#2b2522" />
      <circle cx="24" cy="18.6" r="1.5" fill="#2b2522" />
      <circle cx="16.5" cy="18.1" r="0.5" fill="#fff" />
      <circle cx="24.5" cy="18.1" r="0.5" fill="#fff" />
    </>
  ) : (
    <>
      <path d="M14.4 18.4 q1.6 1.3 3.2 0" fill="none" stroke="#2b2522" strokeWidth="1" strokeLinecap="round" />
      <path d="M22.4 18.4 q1.6 1.3 3.2 0" fill="none" stroke="#2b2522" strokeWidth="1" strokeLinecap="round" />
    </>
  );
  const mouth = skin === 'usagi'
    ? <path d="M18.8 21.7 h2.4 q0 2.5 -1.2 2.5 q-1.2 0 -1.2 -2.5 z" fill="#7a3434" />
    : <path d="M18.6 22 q0.7 0.9 1.4 0 q0.7 0.9 1.4 0" fill="none" stroke="#2b2522" strokeWidth="0.8" strokeLinecap="round" />;
  return (
    <svg width={px} height={px} viewBox="0 0 40 40" overflow="visible">
      <g transform={`translate(20,22) scale(${scale}) translate(-20,-22)`}
        filter={isPlayer ? undefined : `url(#${snowmanFilterId})`}>
        <ellipse cx="12.6" cy="30.4" rx="2.3" ry="1.7" fill={base} {...line} />
        <ellipse cx="27.4" cy="30.4" rx="2.3" ry="1.7" fill={base} {...line} />
        <ellipse cx="20" cy="31.6" rx="7.6" ry="6" fill={base} {...line} />
        {ears}
        <circle cx="20" cy="18" r="10.5" fill={base} {...line} />
        {skin === 'hachiware' && (
          <>
            {/* Blue top of the head, parted by a white ∧ above the eyes. */}
            <path d="M9.55 16.5 A10.5 10.5 0 0 1 30.45 16.5 Z" fill={HACHIWARE_BLUE} />
            <polygon points="20,11.2 13.6,16.6 26.4,16.6" fill={base} />
            <circle cx="20" cy="18" r="10.5" fill="none" {...line} />
          </>
        )}
        <ellipse cx="13.2" cy="21.4" rx="2" ry="1.2" fill="#ffadc0" opacity="0.9" />
        <ellipse cx="26.8" cy="21.4" rx="2" ry="1.2" fill="#ffadc0" opacity="0.9" />
        {eyes}
        {mouth}
      </g>
      {isPlayer && isMelting && <MeltingSweat />}
      <text x="34" y="10" textAnchor="middle" fontSize="9" fontWeight="bold"
        fill={isPlayer ? '#345' : '#46a'} opacity="0.8">{size}</text>
    </svg>
  );
}

function renderObject(
  obj: { type: string; size: number; isMelting: boolean; treeHeight?: number; triangleCorner?: string; skin?: BodySkin },
  cellSize: number,
  snowmanFilterId: string,
) {
  const s = cellSize * 0.85;
  if (obj.skin && (obj.type === 'player' || obj.type === 'snowman')) {
    return (
      <SkinnedBody skin={obj.skin} size={obj.size} isPlayer={obj.type === 'player'}
        isMelting={obj.isMelting} snowmanFilterId={snowmanFilterId} px={s} />
    );
  }
  switch (obj.type) {
    case 'player': {
      const scale = obj.size === 1 ? 0.65 : obj.size === 2 ? 0.85 : 1;
      return (
        <svg width={s} height={s} viewBox="0 0 40 40">
          <g transform={`translate(20,22) scale(${scale}) translate(-20,-22)`}>
            <circle cx="20" cy="27" r="9" fill="#fff" stroke="#456" strokeWidth="1.5" />
            <circle cx="20" cy="15" r="6.5" fill="#fff" stroke="#456" strokeWidth="1.5" />
            <circle cx="17.5" cy="14" r="1.3" fill="#111" />
            <circle cx="22.5" cy="14" r="1.3" fill="#111" />
            <line x1="14" y1="20" x2="8" y2="16" stroke="#654" strokeWidth="1.5" strokeLinecap="round" />
            <line x1="26" y1="20" x2="32" y2="16" stroke="#654" strokeWidth="1.5" strokeLinecap="round" />
          </g>
          {obj.isMelting && <MeltingSweat />}
          <text x="34" y="10" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#345" opacity="0.8">{obj.size}</text>
        </svg>
      );
    }
    case 'snowball': {
      const r = obj.size === 1 ? 10 : 14;
      return (
        <svg width={s} height={s} viewBox="0 0 40 40">
          <circle cx="20" cy="20" r={r} fill="#e8f0ff" stroke="#99b" strokeWidth="1.2" />
        </svg>
      );
    }
    case 'snowman': {
      const scale = obj.size === 1 ? 0.65 : obj.size === 2 ? 0.85 : 1;
      return (
        <svg width={s} height={s} viewBox="0 0 40 40">
          <g transform={`translate(20,22) scale(${scale}) translate(-20,-22)`}>
            <circle cx="20" cy="27" r="9" fill="#e0eaff" stroke="#6af" strokeWidth="1.8" filter={`url(#${snowmanFilterId})`} />
            <circle cx="20" cy="15" r="6.5" fill="#e0eaff" stroke="#6af" strokeWidth="1.8" filter={`url(#${snowmanFilterId})`} />
          </g>
          <text x="34" y="10" textAnchor="middle" fontSize="9" fontWeight="bold" fill="#46a" opacity="0.8">{obj.size}</text>
        </svg>
      );
    }
    case 'block': {
      if (obj.triangleCorner) {
        // Triangle block: an actual half-cell triangle (block-colored) sitting in the
        // corner, with the hypotenuse drawn as the reflecting mirror face. The solid
        // legs are the two cell edges at the right-angle corner.
        const tri: Record<string, string> = {
          tl: '3,3 37,3 3,37', tr: '37,3 3,3 37,37', bl: '3,37 3,3 37,37', br: '37,37 37,3 3,37',
        };
        const mirror: Record<string, [number, number, number, number]> = {
          tl: [37, 3, 3, 37], br: [37, 3, 3, 37], tr: [3, 3, 37, 37], bl: [3, 3, 37, 37],
        };
        const ml = mirror[obj.triangleCorner] ?? mirror.tl;
        return (
          <svg width={cellSize} height={cellSize} viewBox="0 0 40 40">
            <polygon points={tri[obj.triangleCorner] ?? tri.tl} fill="#8b6914" stroke="#5a4510"
              strokeWidth="1.5" strokeLinejoin="round" />
            <line x1={ml[0]} y1={ml[1]} x2={ml[2]} y2={ml[3]} stroke="#e8dcc0" strokeWidth="1.6"
              strokeLinecap="round" opacity="0.9" />
          </svg>
        );
      }
      return (
        <svg width={s} height={s} viewBox="0 0 40 40">
          <rect x="6" y="6" width="28" height="28" fill="#8b6914" stroke="#5a4510" strokeWidth="1.5" rx="2" />
        </svg>
      );
    }
    case 'wall':
      return (
        <svg width={cellSize} height={cellSize} viewBox="0 0 40 40">
          <rect x="0" y="0" width="40" height="40" fill="#666" />
          <line x1="0" y1="20" x2="40" y2="20" stroke="#555" strokeWidth="1" />
          <line x1="20" y1="0" x2="20" y2="20" stroke="#555" strokeWidth="1" />
          <line x1="10" y1="20" x2="10" y2="40" stroke="#555" strokeWidth="1" />
          <line x1="30" y1="20" x2="30" y2="40" stroke="#555" strokeWidth="1" />
          <rect x="0" y="0" width="40" height="40" fill="none" stroke="#444" strokeWidth="1" />
        </svg>
      );
    case 'tree': {
      const h = obj.treeHeight ?? 1;
      const hLabel = h % 1 === 0 ? h.toString() : h.toFixed(1);
      return (
        <svg width={s} height={s} viewBox="0 0 40 40">
          <polygon points="20,4 32,32 8,32" fill="#2d7a2d" stroke="#1a5a1a" strokeWidth="1" />
          <rect x="17" y="32" width="6" height="6" fill="#5a3a1a" />
          <text x="20" y="22" textAnchor="middle" fontSize="8" fill="#fff">{hLabel}</text>
        </svg>
      );
    }
    case 'laser': {
      const dir = (obj as { laserDirection?: string }).laserDirection ?? 'right';
      const arrowPts: Record<string, string> = {
        right: '26,20 14,13 14,27', left: '14,20 26,13 26,27',
        up:    '20,13 13,26 27,26', down:  '20,27 13,14 27,14',
      };
      return (
        <svg width={s} height={s} viewBox="0 0 40 40">
          <rect x="4" y="4" width="32" height="32" fill="#3a2845" stroke="#5a3060" strokeWidth="1.5" rx="3" />
          <polygon points={arrowPts[dir] ?? arrowPts.right} fill="#ff4422" opacity="0.9" />
        </svg>
      );
    }
    default:
      return null;
  }
}
