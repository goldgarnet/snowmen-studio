import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Level, SunDirection, Tile, GameObject } from '../../types';
import { createDefaultTile, createLevel, cloneLevel, deserializeLevel } from '../../utils/level';
import { encodeLevelCode, decodeLevelCode } from '../../utils/levelCode';
import { cycleBlock } from '../../utils/blockCycle';
import {
  countGroup, freeColor, listGroups, swapColor, swapGroupColors,
  type GroupColors, type GroupKind,
} from '../../utils/buttonGroups';
import { missingEssentials, paintCell, pickTool, type EditorTool, type PaintOptions } from '../../utils/editorPaint';
import { recalcShadows } from '../../engine/shadow';
import { isPlayerInLaserBeam } from '../../engine/turn';
import { cellConflicts } from '../../utils/tileRules';
import { continueResize, type ResizeSession } from '../../utils/resize';
import type { PlacementPreview } from './board/HoverLayer';
import { EditorHelp, EditorStatus, type EditorStatusApi } from './EditorStatus';
import Grid from './Grid';
import GroupPicker from './GroupPicker';
import { DRAG_TOOLS, EDGE_TOOLS, FILL_HOTKEYS, TOOLS, matchesHotkey, toolGroupKind } from './toolCatalog';
import { Stepper, ToolPalette, type ToolSettingsPatch } from './ToolPalette';
import { ToolPicture } from './ToolPicture';
import './Editor.css';

export type { EditorTool };

type TerrainFillMode = 'warm' | 'cool';

const PLAYER_LASER_MSG = '플레이어가 시작하자마자 레이저에 맞는 배치는 만들 수 없습니다';

// A map dimension may be 1..30 (1-wide/1-tall maps are allowed; the map code stores a
// dimension of 1 via a reserved 5-bit pattern — see levelCode).
const DIM_MIN = 1;
const DIM_MAX = 30;

const SUN_NAME: Record<SunDirection, string> = { left: '왼쪽', right: '오른쪽', up: '위', down: '아래' };

interface Pos { r: number; c: number; }

interface SnapshotCell { r: number; c: number; tile: Tile; obj: GameObject | null; }
interface EdgeArchSnapshot {
  row: number;
  col: number;
  field: 'edgeArchTop' | 'edgeArchLeft';
  value: number;
}

type DragState =
  | { kind: 'select'; anchor: Pos; current: Pos }
  | {
      kind: 'move'; anchor: Pos; current: Pos; snapshot: SnapshotCell[];
      edges: EdgeArchSnapshot[]; copy: boolean;
    };

const cellKey = (r: number, c: number) => `${r},${c}`;

function rectKeys(a: Pos, b: Pos): Set<string> {
  const r1 = Math.min(a.r, b.r), r2 = Math.max(a.r, b.r);
  const c1 = Math.min(a.c, b.c), c2 = Math.max(a.c, b.c);
  const s = new Set<string>();
  for (let r = r1; r <= r2; r++)
    for (let c = c1; c <= c2; c++)
      s.add(cellKey(r, c));
  return s;
}

const isInBounds = (row: number, col: number, width: number, height: number) => (
  row >= 0 && row < height && col >= 0 && col < width
);

const isInteriorEdge = (
  row: number,
  col: number,
  field: EdgeArchSnapshot['field'],
  width: number,
  height: number,
) => isInBounds(row, col, width, height) && (field === 'edgeArchTop' ? row > 0 : col > 0);

interface EditorProps {
  level: Level;
  setLevel: (level: Level) => void;
  onHistoryChange?: (history: EditorHistoryState) => void;
  // 테스트 플레이에 다녀오면 Editor 가 다시 마운트된다. 부모가 들고 있던 실행취소/다시실행
  // 스택과 고른 도구로 시작하고(initialSession), 바뀔 때마다 부모에 알린다(onSessionChange).
  initialSession?: EditorSessionState;
  onSessionChange?: (session: EditorSessionState) => void;
}

export interface EditorSessionState {
  undo: Level[];
  redo: Level[];
  tool: EditorTool;
  groups?: GroupState;
}

// `empty`: groups added but not painted yet. `active`: the group each rule's tools paint.
interface GroupState {
  empty: GroupColors;
  active: Record<GroupKind, number>;
}

export interface EditorHistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

export interface EditorToolbarApi {
  undo: () => void;
  redo: () => void;
  reset: () => void;
  exportCode: () => void;
  openImport: () => void;
}

const Editor = forwardRef<EditorToolbarApi, EditorProps>(function Editor({ level, setLevel, onHistoryChange, initialSession, onSessionChange }, ref) {
  const [selectedTool, setSelectedTool] = useState<EditorTool>(initialSession?.tool ?? 'select');
  const [terrainFillMode, setTerrainFillMode] = useState<TerrainFillMode | null>('cool');
  const [settings, setSettings] = useState<Required<ToolSettingsPatch>>({
    treeHeight: 2,
    laserDirection: 'right',
    // 목적지 · AND · OR 버튼을 놓을 때의 요구 질량(1~3). 2026-11-13 팀 결정: 질량 = 크기.
    mass: 1,
    corner: 'tl',
  });
  const changeSettings = useCallback((patch: ToolSettingsPatch) => setSettings((now) => ({ ...now, ...patch })), []);
  const [groupState, setGroupState] = useState<GroupState>(
    initialSession?.groups ?? { empty: { and: [], or: [] }, active: { and: 0, or: 1 } },
  );
  const groups = useMemo(() => listGroups(level, groupState.empty), [level, groupState.empty]);
  // An undo or import can remove the active group: fall back to the rule's first one.
  const activeColor = (kind: GroupKind) =>
    (groups[kind].includes(groupState.active[kind]) ? groupState.active[kind] : groups[kind][0]);
  const andColor = activeColor('and');
  const orColor = activeColor('or');
  const paintOptions = useMemo<PaintOptions>(() => ({
    ...settings, color: { and: andColor, or: orColor }, baseGround: terrainFillMode,
  }), [settings, andColor, orColor, terrainFillMode]);
  const [showHelp, setShowHelp] = useState(false);
  const [showImportExport, setShowImportExport] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [copyMsg, setCopyMsg] = useState(false);
  // Short notice shown when a placement is refused (e.g. an unsupported tile combination).
  const [placeMsg, setPlaceMsg] = useState<string | null>(null);
  const placeMsgTimerRef = useRef<number | null>(null);
  const showPlaceMsg = useCallback((msg: string) => {
    setPlaceMsg(msg);
    if (placeMsgTimerRef.current !== null) window.clearTimeout(placeMsgTimerRef.current);
    placeMsgTimerRef.current = window.setTimeout(() => setPlaceMsg(null), 2200);
  }, []);
  // The cell that refused the last click: it shakes.
  const [refusedCell, setRefusedCell] = useState<{ row: number; col: number; at: number } | null>(null);
  const refuseAt = (row: number, col: number, msg: string) => {
    showPlaceMsg(msg);
    setRefusedCell({ row, col, at: performance.now() });
  };
  // The board painted so far by the current press-and-drag; null until its first real edit.
  const dragLevelRef = useRef<Level | null>(null);

  // Cells that break the same-cell rules — they come from older maps or imported codes,
  // since the brushes refuse new ones — and red walls on a map without a red button. The
  // editor only points at them (banner + cell marks): nothing is rewritten and saving is
  // never blocked, so the map code and its registered solutions stay as they are.
  const conflicts = useMemo(() => cellConflicts(level), [level]);
  const conflictCells = useMemo(() => new Set(conflicts.map(({ row, col }) => cellKey(row, col))), [conflicts]);
  const conflictGroups = useMemo(() => {
    const groups = new Map<string, string[]>();
    for (const { row, col, message } of conflicts) {
      groups.set(message, [...(groups.get(message) ?? []), `${row + 1}행 ${col + 1}열`]);
    }
    return [...groups].map(([message, cells]) => ({ message, cells }));
  }, [conflicts]);
  // Closing the banner hides it until a new kind of problem appears — not on every new cell of a
  // kind already shown (painting red walls before their button kept bringing it back).
  const conflictSignature = [...new Set(conflicts.map(({ message }) => message))].sort().join('|');
  const [dismissedConflicts, setDismissedConflicts] = useState<string | null>(null);

  // Selected cells (used by the 'select' tool). Whatever changes the map size must drop the
  // cells that no longer exist.
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const clampSelectionToBounds = useCallback((width: number, height: number) => {
    setSelection((sel) => {
      let changed = false;
      const next = new Set<string>();
      for (const k of sel) {
        const [r, c] = k.split(',').map(Number);
        if (r < height && c < width) next.add(k);
        else changed = true;
      }
      return changed ? next : sel;
    });
  }, []);

  // === Undo / redo stacks ===
  const [undoStack, setUndoStack] = useState<Level[]>(initialSession?.undo ?? []);
  const [redoStack, setRedoStack] = useState<Level[]>(initialSession?.redo ?? []);
  // Snapshot the current level as one undo step. Call at the start of each discrete
  // edit gesture (e.g. mousedown), not on every drag frame.
  const pushUndo = useCallback(() => {
    setUndoStack((s) => [...s, cloneLevel(level)]);
    setRedoStack([]);
  }, [level]);
  const undo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, cloneLevel(level)]);
    clampSelectionToBounds(prev.width, prev.height);
    setLevel(prev);
  }, [clampSelectionToBounds, level, setLevel, undoStack]);
  const redo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, cloneLevel(level)]);
    clampSelectionToBounds(next.width, next.height);
    setLevel(next);
  }, [clampSelectionToBounds, level, redoStack, setLevel]);

  useEffect(() => {
    onHistoryChange?.({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });
  }, [onHistoryChange, redoStack.length, undoStack.length]);

  useEffect(() => {
    onSessionChange?.({ undo: undoStack, redo: redoStack, tool: selectedTool, groups: groupState });
  }, [groupState, onSessionChange, redoStack, selectedTool, undoStack]);

  // === Move state (used by the 'select' tool) ===
  const [drag, setDrag] = useState<DragState | null>(null);
  const pendingToggleRef = useRef<Pos | null>(null);

  const selectTool = useCallback((tool: EditorTool) => {
    // Selection/movement is the resting state. Choosing an already-active tool
    // therefore returns to it instead of leaving the grid without an interaction.
    const nextTool = tool === 'select' || selectedTool === tool ? 'select' : tool;
    setSelectedTool(nextTool);
    if (nextTool !== 'select') {
      setSelection(new Set());
    }
    setDrag(null);
  }, [selectedTool]);

  const clearSelection = useCallback(() => {
    pendingToggleRef.current = null;
    setSelection(new Set());
    setDrag(null);
  }, []);

  const previewSelection = drag?.kind === 'select'
    ? rectKeys(drag.anchor, drag.current)
    : null;

  const moveDelta = drag?.kind === 'move'
    ? { dr: drag.current.r - drag.anchor.r, dc: drag.current.c - drag.anchor.c }
    : null;

  const moveGhost = drag?.kind === 'move' && moveDelta
    ? {
        sourceCells: drag.snapshot
          .filter(({ r, c }) => isInBounds(r + moveDelta.dr, c + moveDelta.dc, level.width, level.height))
          .map(({ r, c }) => ({ row: r, col: c })),
        delta: moveDelta,
        copy: drag.copy,
        copyMarker: {
          row: drag.anchor.r + moveDelta.dr,
          col: drag.anchor.c + moveDelta.dc,
        },
      }
    : null;

  const handleSelectStart = (r: number, c: number, toggleCell = false) => {
    const key = cellKey(r, c);
    pendingToggleRef.current = null;
    if (selection.has(key)) {
      // Ctrl/Cmd-dragging an existing selection duplicates it. A modifier click
      // without movement still removes that cell from the multi-selection.
      const cells: SnapshotCell[] = [];
      for (const selectedKey of selection) {
        const [rs, cs] = selectedKey.split(',').map(Number);
        cells.push({
          r: rs, c: cs,
          // Edge arches are moved separately because an edge can be stored in
          // an adjacent, unselected cell (for example a selected cell's bottom
          // or right boundary).
          tile: { ...level.tiles[rs][cs], edgeArchTop: 0, edgeArchLeft: 0 },
          obj: level.objects[rs][cs] ? { ...level.objects[rs][cs]! } : null,
        });
      }
      const edgeMap = new Map<string, EdgeArchSnapshot>();
      const addEdge = (edgeRow: number, edgeCol: number, field: EdgeArchSnapshot['field']) => {
        const value = level.tiles[edgeRow][edgeCol][field] ?? 0;
        if (value > 0) edgeMap.set(`${edgeRow},${edgeCol},${field}`, { row: edgeRow, col: edgeCol, field, value });
      };
      for (const selectedKey of selection) {
        const [rs, cs] = selectedKey.split(',').map(Number);
        if (rs > 0) addEdge(rs, cs, 'edgeArchTop');
        if (cs > 0) addEdge(rs, cs, 'edgeArchLeft');
        if (rs + 1 < level.height) addEdge(rs + 1, cs, 'edgeArchTop');
        if (cs + 1 < level.width) addEdge(rs, cs + 1, 'edgeArchLeft');
      }
      const edges = [...edgeMap.values()];
      setDrag({
        kind: 'move',
        anchor: { r, c },
        current: { r, c },
        snapshot: cells,
        edges,
        copy: toggleCell,
      });
      return;
    }
    if (toggleCell) {
      // Defer Ctrl/Cmd individual selection until mouseup. This keeps a held
      // modifier available to begin a copy drag without changing selection on
      // mousedown first.
      pendingToggleRef.current = { r, c };
      setDrag(null);
      return;
    }
    // Start a fresh rubber-band selection. Clear the current selection so the
    // preview doesn't overlap stale highlights.
    setSelection(new Set());
    setDrag({ kind: 'select', anchor: { r, c }, current: { r, c } });
  };

  const handleSelectMove = (r: number, c: number) => {
    setDrag((d) => {
      if (!d) return d;
      if (d.current.r === r && d.current.c === c) return d;
      return { ...d, current: { r, c } } as DragState;
    });
  };

  // Once the pointer leaves the board while moving a selection, retain its
  // off-board coordinate. This lets the final move discard cells that leave
  // the map instead of pinning the selection to the last valid cell.
  const handleGridMouseLeave = useCallback((r: number, c: number) => {
    setDrag((d) => d?.kind === 'move' ? { ...d, current: { r, c } } : d);
  }, []);

  const finalizeDrag = useCallback(() => {
    if (!drag) {
      const pendingToggle = pendingToggleRef.current;
      if (pendingToggle) {
        const key = cellKey(pendingToggle.r, pendingToggle.c);
        setSelection((current) => {
          const next = new Set(current);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
        pendingToggleRef.current = null;
      }
      return;
    }
    pendingToggleRef.current = null;
    if (drag.kind === 'select') {
      setSelection(rectKeys(drag.anchor, drag.current));
    } else {
      const raw = { dr: drag.current.r - drag.anchor.r, dc: drag.current.c - drag.anchor.c };
      const delta = raw;
      if (delta.dr !== 0 || delta.dc !== 0) {
        setUndoStack((s) => [...s, cloneLevel(level)]);
        setRedoStack([]);
        const newLevel = cloneLevel(level);
        // A regular move clears sources first (including overlapping moves).
        // Copy-move deliberately keeps every source cell intact.
        if (!drag.copy) {
          for (const cell of drag.snapshot) {
            newLevel.tiles[cell.r][cell.c] = createDefaultTile();
            newLevel.objects[cell.r][cell.c] = null;
          }
          for (const edge of drag.edges) newLevel.tiles[edge.row][edge.col][edge.field] = 0;
        }
        // Apply moved cells at destination.
        const newSel = new Set<string>();
        for (const cell of drag.snapshot) {
          const nr = cell.r + delta.dr;
          const nc = cell.c + delta.dc;
          if (!isInBounds(nr, nc, level.width, level.height)) continue;
          newLevel.tiles[nr][nc] = cell.tile;
          newLevel.objects[nr][nc] = cell.obj;
          newSel.add(cellKey(nr, nc));
        }
        for (const edge of drag.edges) {
          const edgeRow = edge.row + delta.dr;
          const edgeCol = edge.col + delta.dc;
          if (!isInteriorEdge(edgeRow, edgeCol, edge.field, level.width, level.height)) continue;
          newLevel.tiles[edgeRow][edgeCol][edge.field] = edge.value;
        }
        setLevel(newLevel);
        setSelection(newSel);
      } else if (drag.copy) {
        // Preserve Ctrl/Cmd-click deselection when no drag movement occurred.
        setSelection((current) => {
          const next = new Set(current);
          next.delete(cellKey(drag.anchor.r, drag.anchor.c));
          return next;
        });
      }
    }
    setDrag(null);
  }, [drag, level, setLevel]);

  useEffect(() => {
    const onUp = () => finalizeDrag();
    window.addEventListener('mouseup', onUp);
    window.addEventListener('touchend', onUp);
    window.addEventListener('touchcancel', onUp);
    return () => {
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('touchend', onUp);
      window.removeEventListener('touchcancel', onUp);
    };
  }, [finalizeDrag]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ignore key events when typing in inputs/textareas.
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'Escape') {
        if (showHelp) { setShowHelp(false); return; }
        if (selectedTool !== 'select') setSelectedTool('select');
        else setSelection(new Set());
        setDrag(null);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selection.size > 0 && selectedTool === 'select') {
        setUndoStack((s) => [...s, cloneLevel(level)]);
        setRedoStack([]);
        const newLevel = cloneLevel(level);
        for (const k of selection) {
          const [r, c] = k.split(',').map(Number);
          newLevel.tiles[r][c] = createDefaultTile();
          newLevel.objects[r][c] = null;
        }
        setLevel(newLevel);
        setSelection(new Set());
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, level, selectedTool, setLevel, showHelp]);

  // Undo/redo keyboard shortcuts (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z or Ctrl+Y).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo(); else undo();
      } else if (k === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undoStack, redoStack, level]); // eslint-disable-line react-hooks/exhaustive-deps

  // One visit to the size controls is one undo step, and cells cut off on the way come back
  // when the map grows again (resize.ts).
  const resizeSessionRef = useRef<ResizeSession | null>(null);

  // Q-07: the player must not start inside a laser beam (it would die before the first
  // move). An edit that newly creates that situation is refused; a level that already
  // had it (e.g. an imported code) is not blocked edit by edit.
  const putsPlayerInBeam = (next: Level, prev: Level) => isPlayerInLaserBeam(next) && !isPlayerInLaserBeam(prev);

  // The cell whose block the current press advanced. Re-entering it during the same drag
  // must not paint the sidebar value back over the new one.
  const cycledCellRef = useRef<Pos | null>(null);

  const paintKind = toolGroupKind(selectedTool);
  const toolGroup = paintKind ? paintOptions.color[paintKind] : undefined;

  // What a click with `tool` does to this cell of `base`: advance the block already there, or
  // paint. The click, the drag and the ghost under the mouse all ask here.
  const attempt = (base: Level, row: number, col: number, tool: EditorTool, mayCycle: boolean):
  { next: Level | null; refused: string | null; cycled: boolean } => {
    const next = cloneLevel(base);
    if (mayCycle && cycleBlock(next, row, col, tool, toolGroup)) {
      // A value that would shoot the player at the start is skipped, so a laser next to the
      // player can still be turned to the directions after it.
      for (let step = 0; step < 2 && putsPlayerInBeam(next, base); step++) cycleBlock(next, row, col, tool, toolGroup);
      if (putsPlayerInBeam(next, base)) return { next: null, refused: PLAYER_LASER_MSG, cycled: true };
      return { next, refused: null, cycled: true };
    }
    const { changed, refused } = paintCell(next, row, col, tool, paintOptions);
    if (refused) return { next: null, refused, cycled: false };
    if (changed && putsPlayerInBeam(next, base)) return { next: null, refused: PLAYER_LASER_MSG, cycled: false };
    return { next: changed ? next : null, refused: null, cycled: false };
  };

  const handleCellClick = (row: number, col: number, toggleSelection = false) => {
    if (selectedTool === 'select') {
      handleSelectStart(row, col, toggleSelection);
      return;
    }
    cycledCellRef.current = null;
    // A refused click leaves no board of its own, so a drag that follows it must start from
    // the current one — not from what an earlier drag left here.
    dragLevelRef.current = null;
    const { next, refused, cycled } = attempt(level, row, col, selectedTool, true);
    if (refused) refuseAt(row, col, refused);
    if (cycled) cycledCellRef.current = { r: row, c: col };
    if (!next) return;
    pushUndo();
    if (cycled || DRAG_TOOLS.has(selectedTool)) dragLevelRef.current = next;
    setLevel(next);
  };

  const handleCellDrag = (row: number, col: number) => {
    if (selectedTool === 'select') {
      handleSelectMove(row, col);
      return;
    }
    if (!DRAG_TOOLS.has(selectedTool)) return;
    if (cycledCellRef.current?.r === row && cycledCellRef.current.c === col) return;
    const { next, refused } = attempt(dragLevelRef.current ?? level, row, col, selectedTool, false);
    if (refused) refuseAt(row, col, refused);
    if (!next) return;
    if (dragLevelRef.current === null) pushUndo(); // the click changed nothing: the drag is the undo step
    dragLevelRef.current = next;
    setLevel(next);
  };

  // The ghost under the mouse: the cell as a click would leave it.
  const placementPreview = (row: number, col: number): PlacementPreview | null => {
    if (EDGE_TOOLS.has(selectedTool)) return null;
    if (selectedTool === 'select') return { tone: 'select' };
    if (selectedTool === 'eraser') return { tone: 'erase' };
    const { next, refused, cycled } = attempt(level, row, col, selectedTool, true);
    if (refused) return { refused };
    if (cycled) return { tone: 'cycle' }; // turning the piece already there: a ghost over it would only blur it
    if (!next) return { tone: 'place' };
    return { tone: next.tiles[row][col].isVoid ? 'erase' : 'place', tile: next.tiles[row][col], obj: next.objects[row][col] };
  };

  // Eyedropper: take the tool that would paint this cell again.
  const pickCell = (row: number, col: number) => {
    const { tool, options } = pickTool(level.tiles[row][col], level.objects[row][col]);
    const { color, ...rest } = options;
    if (Object.keys(rest).length > 0) changeSettings(rest);
    const kind = toolGroupKind(tool);
    if (kind && color !== undefined) setGroupState((state) => ({ ...state, active: { ...state.active, [kind]: color } }));
    setSelectedTool(tool);
    setSelection(new Set());
    setDrag(null);
  };

  const hoverCellRef = useRef<{ row: number; col: number } | null>(null);
  const statusRef = useRef<EditorStatusApi>(null);
  const handleHoverCell = useCallback((cell: { row: number; col: number } | null) => {
    hoverCellRef.current = cell;
    statusRef.current?.hover(cell);
  }, []);

  // Right-click uses the eraser tool's exact rules for cells. Existing edge
  // arches have their own precise right-click hit area in Grid.
  const eraseDragRef = useRef<Level | null>(null);
  const eraseCell = (row: number, col: number) => {
    const { next, refused } = attempt(eraseDragRef.current ?? level, row, col, 'eraser', false);
    if (refused) refuseAt(row, col, refused);
    if (!next) return;
    if (eraseDragRef.current === null) pushUndo(); // one undo step per right-drag
    eraseDragRef.current = next;
    setLevel(next);
  };

  // Right-clicking an edge arch can continue across other edge strips. Keep the
  // in-progress level locally so that the whole gesture is one undo step.
  const eraseEdgeDragRef = useRef<Level | null>(null);
  const eraseEdge = (row: number, col: number, side: 'top' | 'left') => {
    const base = eraseEdgeDragRef.current ?? level;
    const field: 'edgeArchTop' | 'edgeArchLeft' = side === 'top' ? 'edgeArchTop' : 'edgeArchLeft';
    if (!base.tiles[row][col][field]) return;
    if (eraseEdgeDragRef.current === null) pushUndo();
    const newLevel = cloneLevel(base);
    const tile = newLevel.tiles[row][col];
    tile[field] = 0;
    eraseEdgeDragRef.current = newLevel;
    setLevel(newLevel);
  };

  // Keep an in-progress arch paint locally so a left-drag is one undo step.
  const edgePaintDragRef = useRef<Level | null>(null);

  // Reset drag accumulators whenever the global mouseup fires.
  useEffect(() => {
    const onUp = () => {
      eraseDragRef.current = null;
      eraseEdgeDragRef.current = null;
      edgePaintDragRef.current = null;
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  const handleEdgeClick = (row: number, col: number, side: 'top' | 'left') => {
    if (!EDGE_TOOLS.has(selectedTool)) return;
    const base = edgePaintDragRef.current ?? level;
    if (edgePaintDragRef.current === null) pushUndo();
    const newLevel = cloneLevel(base);
    const tile = newLevel.tiles[row][col];
    if (selectedTool === 'edgeArch1' || selectedTool === 'edgeArch2') {
      const targetLevel = selectedTool === 'edgeArch1' ? 1 : 2;
      const field: 'edgeArchTop' | 'edgeArchLeft' = side === 'top' ? 'edgeArchTop' : 'edgeArchLeft';
      // Toggle: if same level is already set, clear; otherwise set to targetLevel.
      tile[field] = (tile[field] ?? 0) === targetLevel ? 0 : targetLevel;
    }
    edgePaintDragRef.current = newLevel;
    setLevel(newLevel);
  };

  const paintEdge = (row: number, col: number, side: 'top' | 'left') => {
    if (!EDGE_TOOLS.has(selectedTool)) return;
    const base = edgePaintDragRef.current ?? level;
    if (edgePaintDragRef.current === null) pushUndo();
    const newLevel = cloneLevel(base);
    const field: 'edgeArchTop' | 'edgeArchLeft' = side === 'top' ? 'edgeArchTop' : 'edgeArchLeft';
    newLevel.tiles[row][col][field] = selectedTool === 'edgeArch1' ? 1 : 2;
    edgePaintDragRef.current = newLevel;
    setLevel(newLevel);
  };

  const resizeMap = (newWidth: number, newHeight: number) => {
    // Clamp to the valid map range: 1..30.
    const w = Math.max(1, Math.min(30, newWidth));
    const h = Math.max(1, Math.min(30, newHeight));
    if (w === level.width && h === level.height) return;
    const session = continueResize(resizeSessionRef.current, level, w, h);
    // One undo step for the whole visit to the size controls, not one per click or digit.
    if (session.base === level) pushUndo();
    resizeSessionRef.current = session;
    clampSelectionToBounds(w, h);
    setLevel(session.result);
  };

  const resetMap = useCallback(() => {
    pushUndo();
    setLevel(createLevel(level.width, level.height));
  }, [level.height, level.width, pushUndo, setLevel]);

  const fillAll = useCallback((warm: boolean) => {
    pushUndo();
    const newLevel = cloneLevel(level);
    for (let r = 0; r < newLevel.height; r++)
      for (let c = 0; c < newLevel.width; c++) {
        if (newLevel.tiles[r][c].isVoid) continue;
        newLevel.tiles[r][c].isWarm = warm;
        if (warm) newLevel.tiles[r][c].isFlake = false;
    }
    setLevel(newLevel);
  }, [level, pushUndo, setLevel]);

  const applyTerrainFill = useCallback((mode: TerrainFillMode) => {
    setTerrainFillMode(mode);
    fillAll(mode === 'warm');
  }, [fillAll]);

  // Tool selection shortcuts use name-based keys, with modifiers denoting a
  // related variant (for example Shift+1/2 for snowman size). `code` keeps the
  // mapping independent of the active IME.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;

      if (e.key === '?') {
        e.preventDefault();
        setShowHelp((open) => !open);
        return;
      }

      const fill = (['warm', 'cool'] as const).find((ground) => matchesHotkey(e, FILL_HOTKEYS[ground]));
      if (fill) {
        e.preventDefault();
        applyTerrainFill(fill);
        return;
      }

      const tool = (Object.keys(TOOLS) as EditorTool[]).find((id) => matchesHotkey(e, TOOLS[id].hotkey));
      if (!tool) return;

      e.preventDefault();
      selectTool(tool);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [applyTerrainFill, selectTool]);

  const toggleShadow = () => {
    pushUndo();
    const newLevel = cloneLevel(level);
    newLevel.hasShadow = !newLevel.hasShadow;
    setLevel(newLevel);
  };

  const toggleSoulSwap = () => {
    pushUndo();
    const newLevel = cloneLevel(level);
    newLevel.soulSwapEnabled = !newLevel.soulSwapEnabled;
    setLevel(newLevel);
  };

  const setSun = (dir: SunDirection) => {
    pushUndo();
    setLevel({ ...cloneLevel(level), sunDirection: dir });
  };

  const cycleSun = () => {
    const directions: SunDirection[] = ['left', 'up', 'right', 'down'];
    const current = directions.indexOf(level.sunDirection);
    setSun(directions[(current + 1) % directions.length]);
  };

  const handleExport = useCallback(() => {
    const code = encodeLevelCode(level);
    setJsonText(code);
    navigator.clipboard.writeText(code).then(() => {
      setCopyMsg(true);
      setTimeout(() => setCopyMsg(false), 2000);
    });
    setShowImportExport(true);
  }, [level]);

  const handleImport = () => {
    const text = jsonText.trim();
    const imported = text.startsWith('{')
      ? deserializeLevel(text)
      : decodeLevelCode(text);
    if (imported) {
      pushUndo();
      clampSelectionToBounds(imported.width, imported.height);
      setLevel(imported);
      setShowImportExport(false);
    } else {
      alert('잘못된 레벨 코드입니다');
    }
  };

  const openImport = useCallback(() => {
    setJsonText('');
    setShowImportExport(true);
  }, []);

  useImperativeHandle(ref, () => ({
    undo,
    redo,
    reset: resetMap,
    exportCode: handleExport,
    openImport,
  }), [undo, redo, resetMap, handleExport, openImport]);

  const addGroup = (kind: GroupKind) => {
    const color = freeColor([...groups.and, ...groups.or]);
    if (color === null) return;
    // Keep the groups shown now: a rule's first group may be there only as its default.
    setGroupState((state) => ({
      empty: { and: [...groups.and], or: [...groups.or], [kind]: [...groups[kind], color] },
      active: { ...state.active, [kind]: color },
    }));
    setSelectedTool(kind === 'and' ? 'yellowButton' : 'redButton');
    clearSelection();
  };

  const recolorGroup = (kind: GroupKind, color: number) => {
    const from = activeColor(kind);
    if (from === color) return;
    const isEmpty = (k: GroupKind, c: number) => {
      const { buttons, walls } = countGroup(level, k, c);
      return buttons + walls === 0;
    };
    const remap = (k: GroupKind) => groups[k].filter((c) => isEmpty(k, c)).map((c) => swapColor(c, from, color));
    const active = { and: swapColor(activeColor('and'), from, color), or: swapColor(activeColor('or'), from, color) };
    setGroupState({ empty: { and: remap('and'), or: remap('or') }, active });
    const newLevel = cloneLevel(level);
    if (swapGroupColors(newLevel, from, color)) {
      pushUndo();
      setLevel(newLevel);
    }
  };

  const removeEmptyGroup = (kind: GroupKind, color: number) => {
    setGroupState((state) => ({
      ...state,
      empty: { and: [...groups.and], or: [...groups.or], [kind]: groups[kind].filter((c) => c !== color) },
    }));
  };

  const renderGroupPicker = (kind: GroupKind) => {
    const active = activeColor(kind);
    return (
      <GroupPicker kind={kind} groups={groups} active={active} count={countGroup(level, kind, active)}
        onSelect={(color) => setGroupState((state) => ({ ...state, active: { ...state.active, [kind]: color } }))}
        onAdd={() => addGroup(kind)}
        onRecolor={(color) => recolorGroup(kind, color)}
        onRemove={() => removeEmptyGroup(kind, active)} />
    );
  };

  // I picks from the cell under the mouse, like Alt+click.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.code !== 'KeyI' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || !hoverCellRef.current) return;
      e.preventDefault();
      pickCell(hoverCellRef.current.row, hoverCellRef.current.col);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // pickCell reads the current board

  // With shadows on, the editor shows where the shade falls at the start of the map.
  const shownLevel = useMemo(() => {
    if (!level.hasShadow) return level;
    const shaded = cloneLevel(level);
    recalcShadows(shaded);
    return shaded;
  }, [level]);

  const missing = useMemo(() => missingEssentials(level), [level]);

  return (
    <div className="editor">
      <ToolPalette tool={selectedTool} options={paintOptions} onSelect={selectTool} onSettings={changeSettings}
        onFill={applyTerrainFill} renderGroups={renderGroupPicker} />

      <div className="editor-main">
        <div className="map-bar">
          <span className="map-bar-item" onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) resizeSessionRef.current = null;
          }}>
            <span className="map-bar-label">크기</span>
            <Stepper value={level.width} min={DIM_MIN} max={DIM_MAX} label="가로 칸 수" onChange={(width) => resizeMap(width, level.height)} />
            <span aria-hidden="true">×</span>
            <Stepper value={level.height} min={DIM_MIN} max={DIM_MAX} label="세로 칸 수" onChange={(height) => resizeMap(level.width, height)} />
          </span>
          <span className="map-bar-item">
            <button type="button" className="map-switch" role="switch" aria-checked={level.hasShadow} onClick={toggleShadow}
              title="켜면 물체가 그늘을 만들고, 그늘에서는 눈이 녹지 않습니다">
              <i />그림자
            </button>
            {level.hasShadow && (
              <button type="button" className="sun-button" onClick={cycleSun} aria-label={`해 방향: ${SUN_NAME[level.sunDirection]}`}
                title="해가 있는 쪽입니다. 클릭하면 바뀝니다. 그늘은 반대쪽에 생깁니다.">
                ☀ {SUN_NAME[level.sunDirection]}
              </button>
            )}
          </span>
          <span className="map-bar-item">
            <button type="button" className="map-switch" role="switch" aria-checked={!!level.soulSwapEnabled} onClick={toggleSoulSwap}
              title="켜면 플레이할 때 M 키로 영혼을 다음 눈사람에게 옮길 수 있습니다">
              <i />영혼 이동 (M)
            </button>
          </span>
          <span className="map-missing-list">
            {(['player', 'goal'] as const).map((id) => missing[id] && (
              <button key={id} type="button" className={`map-missing ${selectedTool === id ? 'active' : ''}`}
                onClick={() => { if (selectedTool !== id) selectTool(id); }}>
                <ToolPicture tool={id} options={paintOptions} size={20} />
                {selectedTool === id
                  ? `판을 클릭해 ${id === 'player' ? '플레이어를' : '목적지를'} 놓으세요`
                  : `${id === 'player' ? '플레이어가' : '목적지가'} 없습니다 · 놓기`}
              </button>
            ))}
          </span>
        </div>

        <div className="editor-grid-area">
          {conflicts.length > 0 && dismissedConflicts !== conflictSignature && (
            <div className="editor-rule-warning" role="status">
              <div className="editor-rule-warning-head">
                <strong>규칙에 맞지 않는 칸이 있습니다</strong>
                <span>점선으로 표시한 칸 · 저장은 됩니다</span>
                <button type="button" aria-label="경고 닫기" title="닫기 (칸 표시는 남습니다)"
                  onClick={() => setDismissedConflicts(conflictSignature)}>×</button>
              </div>
              <ul>
                {conflictGroups.map(({ message, cells }) => (
                  <li key={message}>
                    {message} — {cells.slice(0, 6).join(', ')}{cells.length > 6 ? ` 외 ${cells.length - 6}칸` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Grid level={shownLevel}
            onCellClick={handleCellClick}
            onCellPick={pickCell}
            placementPreview={placementPreview}
            onHoverCell={handleHoverCell}
            refusedCell={refusedCell}
            onCellDrag={handleCellDrag}
            onBackgroundClick={clearSelection}
            onEdgeClick={handleEdgeClick}
            onEdgePaint={paintEdge}
            onCellErase={eraseCell}
            onEdgeErase={eraseEdge}
            onGridMouseLeave={handleGridMouseLeave}
            edgeMode={EDGE_TOOLS.has(selectedTool)}
            selectedCells={selection}
            previewSelectionCells={previewSelection}
            warningCells={conflictCells}
            moveGhost={moveGhost} />
        </div>
        <EditorStatus ref={statusRef} level={shownLevel} tool={selectedTool} options={paintOptions} selected={selection.size}
          onHelp={() => setShowHelp(true)} />
      </div>

      {copyMsg && <div className="toast">클립보드에 복사되었습니다!</div>}
      {placeMsg && <div className="toast toast-refused" role="status">{placeMsg}</div>}
      {showHelp && <EditorHelp options={paintOptions} onClose={() => setShowHelp(false)} />}

      {showImportExport && (
        <div className="modal-overlay" onClick={() => setShowImportExport(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>레벨 코드 불러오기 / 내보내기</h3>
            <textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)}
              rows={4} placeholder="레벨 코드를 여기에 붙여넣으세요..." />
            <div className="modal-buttons">
              <button onClick={handleImport}>불러오기</button>
              <button onClick={() => setShowImportExport(false)}>닫기</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

export default Editor;
