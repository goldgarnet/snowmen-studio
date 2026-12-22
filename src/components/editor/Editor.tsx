import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Level, SunDirection, Tile, GameObject, TriangleCorner } from '../../types';
import { createDefaultTile, createLevel, cloneLevel, deserializeLevel } from '../../utils/level';
import { encodeLevelCode, decodeLevelCode } from '../../utils/levelCode';
import { cycleBlock } from '../../utils/blockCycle';
import {
  buttonColor, countGroup, freeColor, listGroups, storedColor, swapColor, swapGroupColors,
  type GroupColors, type GroupKind,
} from '../../utils/buttonGroups';
import GroupPicker from './GroupPicker';
import { GROUP_PALETTES } from './groupPalette';
import { isPlayerInLaserBeam } from '../../engine/turn';
import { brushRefusal, cellConflicts } from '../../utils/tileRules';
import { continueResize, type ResizeSession } from '../../utils/resize';
import Grid, { GreenButtonIcon } from './Grid';
import './Editor.css';

export type EditorTool =
  | 'select'
  | 'warm'
  | 'cool'
  | 'removeGround'
  | 'restoreGround'
  | 'flake'
  | 'goal'
  | 'rowTunnel'
  | 'columnTunnel'
  | 'soulSwap'
  | 'keyTile'
  | 'yellowButton'
  | 'yellowWall'
  | 'redButton'
  | 'redWall'
  | 'hole'
  | 'crackWarm'
  | 'crackCool'
  | 'edgeArch1'
  | 'edgeArch2'
  | 'player'
  | 'snowballLarge'
  | 'snowballSmall'
  | 'snowman1'
  | 'snowman2'
  | 'snowman3'
  | 'wall'
  | 'block'
  | 'tree'
  | 'laser'
  | 'triangle'
  | 'eraser';

type TerrainFillMode = 'warm' | 'cool';
type Hotkey = { code: string; label: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean };

const DRAG_TOOLS: EditorTool[] = ['warm', 'cool', 'removeGround', 'restoreGround', 'flake', 'soulSwap', 'keyTile', 'yellowButton', 'yellowWall', 'redButton', 'redWall', 'hole', 'crackWarm', 'crackCool', 'wall', 'eraser'];

// Object tools place an object in the cell; they clear any hole there first (an object
// can't sit on a hole), matching the "no objects on holes" rule.
const OBJECT_TOOLS: EditorTool[] = ['player', 'snowballLarge', 'snowballSmall', 'snowman1', 'snowman2', 'snowman3', 'wall', 'block', 'tree', 'laser'];
// The eraser is intentionally not an edge tool: edge-mode exposes every grid
// edge and would intercept ordinary tile editing near cell borders. Existing
// edge arches remain right-clickable in Grid regardless of the selected tool.
const EDGE_TOOLS: EditorTool[] = ['edgeArch1', 'edgeArch2'];

// Tools with their own settings (direction, height, required mass).
const OPTION_TOOLS: EditorTool[] = ['triangle', 'laser', 'tree', 'keyTile', 'yellowButton', 'redButton'];

// Tool shortcuts follow the editor's top-to-bottom, left-to-right layout. Use
// KeyboardEvent.code below so they work even while a Korean IME is active.
const TOOL_HOTKEYS: Partial<Record<EditorTool, Hotkey>> = {
  select: { code: 'Backquote', label: '`' },
  removeGround: { code: 'KeyX', label: 'X' },
  restoreGround: { code: 'KeyX', label: 'X', shiftKey: true },
  warm: { code: 'KeyH', label: 'H' },
  cool: { code: 'KeyC', label: 'C' },
  crackWarm: { code: 'KeyD', label: 'D' },
  crackCool: { code: 'KeyD', label: 'D', shiftKey: true },
  edgeArch1: { code: 'BracketLeft', label: '[' },
  edgeArch2: { code: 'BracketRight', label: ']' },
  hole: { code: 'Digit0', label: '0' },
  goal: { code: 'KeyG', label: 'G' },
  player: { code: 'KeyP', label: 'P' },
  wall: { code: 'KeyW', label: 'W' },
  tree: { code: 'KeyT', label: 'T' },
  snowballLarge: { code: 'Digit2', label: '2' },
  snowballSmall: { code: 'Digit1', label: '1' },
  block: { code: 'KeyB', label: 'B' },
  flake: { code: 'KeyF', label: 'F' },
  columnTunnel: { code: 'KeyG', label: 'G', shiftKey: true },
  rowTunnel: { code: 'KeyV', label: 'V', shiftKey: true },
  snowman1: { code: 'Digit1', label: '1', shiftKey: true },
  snowman2: { code: 'Digit2', label: '2', shiftKey: true },
  snowman3: { code: 'Digit3', label: '3', shiftKey: true },
  triangle: { code: 'KeyV', label: 'V' },
  keyTile: { code: 'KeyK', label: 'K' },
  yellowWall: { code: 'KeyY', label: 'Y' },
  yellowButton: { code: 'KeyY', label: 'Y', shiftKey: true },
  redWall: { code: 'KeyR', label: 'R' },
  redButton: { code: 'KeyR', label: 'R', shiftKey: true },
  laser: { code: 'KeyL', label: 'L' },
  soulSwap: { code: 'KeyS', label: 'S' },
  eraser: { code: 'KeyE', label: 'E' },
};

const TERRAIN_FILL_HOTKEYS: Record<TerrainFillMode, Hotkey> = {
  warm: { code: 'KeyH', label: 'H', shiftKey: true },
  cool: { code: 'KeyC', label: 'C', shiftKey: true },
};

function matchesHotkey(event: KeyboardEvent, hotkey: Hotkey) {
  const hasControl = event.ctrlKey || event.metaKey;
  return hotkey.code === event.code
    && Boolean(hotkey.shiftKey) === event.shiftKey
    && Boolean(hotkey.ctrlKey) === hasControl
    && Boolean(hotkey.altKey) === event.altKey;
}

function hotkeyLabel(hotkey: Hotkey) {
  const prefix = hotkey.ctrlKey ? 'C' : hotkey.altKey ? 'A' : hotkey.shiftKey ? '⬆' : '';
  return `${prefix}${hotkey.label}`;
}

function hotkeyTitle(hotkey: Hotkey) {
  const prefix = hotkey.ctrlKey ? 'Ctrl+' : hotkey.altKey ? 'Option+' : hotkey.shiftKey ? 'Shift+' : '';
  return `${prefix}${hotkey.label}`;
}

const TRI_LABEL: Record<TriangleCorner, string> = { tl: '◤', tr: '◥', bl: '◣', br: '◢' };
const PLAYER_LASER_MSG = '플레이어가 시작하자마자 레이저에 맞는 배치는 만들 수 없습니다';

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
  const [treeHeight, setTreeHeight] = useState<number>(2);
  const [laserDir, setLaserDir] = useState<'right'|'left'|'up'|'down'>('right');
  // 초록 · 노랑 · 빨강 버튼을 놓을 때의 요구 질량(1~3). 2026-11-13 팀 결정: 질량 = 크기.
  const [buttonMassChoice, setButtonMassChoice] = useState<1 | 2 | 3>(1);
  const [triCorner, setTriCorner] = useState<TriangleCorner>('tl');
  const [groupState, setGroupState] = useState<GroupState>(
    initialSession?.groups ?? { empty: { and: [], or: [] }, active: { and: 0, or: 1 } },
  );
  const groups = useMemo(() => listGroups(level, groupState.empty), [level, groupState.empty]);
  // An undo or import can remove the active group: fall back to the rule's first one.
  const activeColor = (kind: GroupKind) =>
    (groups[kind].includes(groupState.active[kind]) ? groupState.active[kind] : groups[kind][0]);
  const [showImportExport, setShowImportExport] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [copyMsg, setCopyMsg] = useState(false);
  // Short notice shown when a placement is refused (e.g. an unsupported tile combination).
  const [placeMsg, setPlaceMsg] = useState<string | null>(null);
  const placeMsgTimerRef = useRef<number | null>(null);
  const showPlaceMsg = (msg: string) => {
    setPlaceMsg(msg);
    if (placeMsgTimerRef.current !== null) window.clearTimeout(placeMsgTimerRef.current);
    placeMsgTimerRef.current = window.setTimeout(() => setPlaceMsg(null), 2200);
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
  }, [selection, level, selectedTool, setLevel]);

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

  // Local string state for width/height inputs so users can clear them.
  const [widthInput, setWidthInput] = useState<string>(level.width.toString());
  const [heightInput, setHeightInput] = useState<string>(level.height.toString());
  // 실행취소·다시 실행 등으로 맵 크기가 바뀌면 입력칸 숫자도 따라간다(크기가 그대로면 입력 중인 빈칸은 둔다).
  const [shownSize, setShownSize] = useState({ width: level.width, height: level.height });
  if (shownSize.width !== level.width || shownSize.height !== level.height) {
    setShownSize({ width: level.width, height: level.height });
    if (shownSize.width !== level.width) setWidthInput(level.width.toString());
    if (shownSize.height !== level.height) setHeightInput(level.height.toString());
  }

  // A map dimension may be 1..30 (1-wide/1-tall maps are allowed; the map code stores a
  // dimension of 1 via a reserved 5-bit pattern — see levelCode). Keep the raw text in
  // local state so the field can be cleared/partially typed, but only actually resize on
  // a valid dimension, and snap the field back on blur.
  const DIM_MIN = 1, DIM_MAX = 30;
  const resizeSessionRef = useRef<ResizeSession | null>(null);
  const handleWidthChange = (raw: string) => {
    setWidthInput(raw);
    const n = parseInt(raw, 10);
    if (!isNaN(n) && n >= DIM_MIN && n <= DIM_MAX) resizeMap(n, level.height);
  };
  const handleHeightChange = (raw: string) => {
    setHeightInput(raw);
    const n = parseInt(raw, 10);
    if (!isNaN(n) && n >= DIM_MIN && n <= DIM_MAX) resizeMap(level.width, n);
  };
  const handleWidthBlur = () => {
    resizeSessionRef.current = null;
    const n = parseInt(widthInput, 10);
    if (isNaN(n) || n < DIM_MIN || n > DIM_MAX) setWidthInput(level.width.toString());
  };
  const handleHeightBlur = () => {
    resizeSessionRef.current = null;
    const n = parseInt(heightInput, 10);
    if (isNaN(n) || n < DIM_MIN || n > DIM_MAX) setHeightInput(level.height.toString());
  };

  // Q-07: the player must not start inside a laser beam (it would die before the first
  // move). An edit that newly creates that situation is refused; a level that already
  // had it (e.g. an imported code) is not blocked edit by edit.
  const refusesPlayerInBeam = (next: Level, prev: Level) => {
    if (!isPlayerInLaserBeam(next) || isPlayerInLaserBeam(prev)) return false;
    showPlaceMsg(PLAYER_LASER_MSG);
    return true;
  };

  // The cell whose block the current press advanced. Re-entering it during the same drag
  // must not paint the sidebar value back over the new one.
  const cycledCellRef = useRef<Pos | null>(null);

  const toolGroup = selectedTool === 'yellowButton' ? activeColor('and') : selectedTool === 'redButton' ? activeColor('or') : undefined;

  // Returns true when the click landed on a block that the selected tool can advance.
  const cycleCell = (row: number, col: number): boolean => {
    const newLevel = cloneLevel(level);
    if (!cycleBlock(newLevel, row, col, selectedTool, toolGroup)) return false;
    // A value that would shoot the player at the start is skipped, so a laser next to the
    // player can still be turned to the directions after it.
    for (let step = 0; step < 2 && refusesPlayerInBeam(newLevel, level); step++) {
      cycleBlock(newLevel, row, col, selectedTool, toolGroup);
    }
    if (refusesPlayerInBeam(newLevel, level)) return true;
    pushUndo();
    cycledCellRef.current = { r: row, c: col };
    dragLevelRef.current = newLevel;
    setLevel(newLevel);
    return true;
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
    if (cycleCell(row, col)) return;
    const newLevel = cloneLevel(level);
    if (!applyTool(newLevel, row, col, selectedTool)) return;
    if (refusesPlayerInBeam(newLevel, level)) return;
    pushUndo();
    if (DRAG_TOOLS.includes(selectedTool)) {
      dragLevelRef.current = newLevel;
    }
    setLevel(newLevel);
  };

  const handleCellDrag = (row: number, col: number) => {
    if (selectedTool === 'select') {
      handleSelectMove(row, col);
      return;
    }
    if (!DRAG_TOOLS.includes(selectedTool)) return;
    if (cycledCellRef.current?.r === row && cycledCellRef.current.c === col) return;
    const base = dragLevelRef.current ?? level;
    const newLevel = cloneLevel(base);
    if (!applyTool(newLevel, row, col, selectedTool)) return;
    if (refusesPlayerInBeam(newLevel, base)) return;
    if (dragLevelRef.current === null) pushUndo(); // the click was refused: the drag is the undo step
    dragLevelRef.current = newLevel;
    setLevel(newLevel);
  };

  // Right-click uses the eraser tool's exact rules for cells. Existing edge
  // arches have their own precise right-click hit area in Grid.
  const eraseDragRef = useRef<Level | null>(null);
  const eraseCell = (row: number, col: number) => {
    const base = eraseDragRef.current ?? level;
    const newLevel = cloneLevel(base);
    if (!applyTool(newLevel, row, col, 'eraser')) return;
    if (refusesPlayerInBeam(newLevel, base)) return;
    if (eraseDragRef.current === null) pushUndo(); // one undo step per right-drag
    eraseDragRef.current = newLevel;
    setLevel(newLevel);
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
    if (!EDGE_TOOLS.includes(selectedTool)) return;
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
    if (!EDGE_TOOLS.includes(selectedTool)) return;
    const base = edgePaintDragRef.current ?? level;
    if (edgePaintDragRef.current === null) pushUndo();
    const newLevel = cloneLevel(base);
    const field: 'edgeArchTop' | 'edgeArchLeft' = side === 'top' ? 'edgeArchTop' : 'edgeArchLeft';
    newLevel.tiles[row][col][field] = selectedTool === 'edgeArch1' ? 1 : 2;
    edgePaintDragRef.current = newLevel;
    setLevel(newLevel);
  };

  const removeGround = (lv: Level, row: number, col: number) => {
    lv.tiles[row][col] = { ...createDefaultTile(), isVoid: true };
    lv.objects[row][col] = null;
    // Edge arches belong to their lower/right cell. Clear every edge touching
    // the removed cell so restoring ground cannot reveal a dangling arch.
    if (row + 1 < lv.height) lv.tiles[row + 1][col].edgeArchTop = 0;
    if (col + 1 < lv.width) lv.tiles[row][col + 1].edgeArchLeft = 0;
  };

  const paintGroupButton = (tile: Tile, kind: GroupKind) => {
    const flag = kind === 'and' ? 'isYellowButton' : 'isRedButton';
    const color = activeColor(kind);
    // Moving a placed button to another group keeps its required mass.
    const moved = !!tile[flag] && buttonColor(tile, kind) !== color;
    tile[flag] = true;
    tile.buttonColor = storedColor(color, kind);
    if (!moved) tile.buttonMass = buttonMassChoice > 1 ? buttonMassChoice : undefined;
  };

  // Mutates `lv`. Returns false when the tool may not touch this cell (nothing changed), so
  // the caller records no undo step and keeps the redo history.
  const applyTool = (lv: Level, row: number, col: number, tool: EditorTool): boolean => {
    const tile = lv.tiles[row][col];

    // Removed ground is deliberately inert. Restore it (or right-click it) before
    // painting terrain or placing an object, so invisible authored data cannot hide
    // inside the board mask.
    if (tile.isVoid && tool !== 'removeGround' && tool !== 'restoreGround') return false;

    // Same-cell rules (tileRules.ts): a brush that would make a forbidden pair — a button
    // with a crack or hole, a triangle with a yellow/red button or wall, red with red or
    // with another button/wall color — leaves the cell as it is and says why.
    const refusal = brushRefusal(tile, tool);
    if (refusal) {
      showPlaceMsg(refusal);
      return false;
    }

    // Placing an object clears a hole in that cell (no objects on holes).
    if (OBJECT_TOOLS.includes(tool)) tile.isHole = false;

    switch (tool) {
      case 'removeGround': {
        removeGround(lv, row, col);
        break;
      }
      case 'restoreGround':
        lv.tiles[row][col] = createDefaultTile();
        lv.objects[row][col] = null;
        break;
      case 'warm':
        tile.isWarm = true;
        tile.isFlake = false;
        break;
      case 'cool':
        tile.isWarm = false;
        break;
      case 'flake':
        tile.isFlake = true;
        tile.isWarm = false;
        break;
      case 'goal':
        for (let r = 0; r < lv.height; r++)
          for (let c = 0; c < lv.width; c++)
            lv.tiles[r][c].isGoal = false;
        tile.isGoal = true;
        break;
      case 'rowTunnel':
        tile.isRowArch = true;
        tile.isColumnArch = false;
        tile.isShade = true;
        tile.isWarm = false;
        break;
      case 'columnTunnel':
        tile.isColumnArch = true;
        tile.isRowArch = false;
        tile.isShade = true;
        tile.isWarm = false;
        break;
      case 'soulSwap':
        tile.isSoulSwap = true;
        break;
      case 'keyTile':
        tile.isKeyTile = true;
        tile.buttonMass = buttonMassChoice > 1 ? buttonMassChoice : undefined;
        break;
      // A triangle wall and a yellow/red button or wall never share a cell (brushRefusal
      // above; the map code stores triangle and yellow in the same slot, B-12).
      case 'yellowButton':
        paintGroupButton(tile, 'and');
        break;
      case 'yellowWall':
        tile.isYellowWall = true;
        tile.wallColor = storedColor(activeColor('and'), 'and');
        break;
      case 'redButton':
        paintGroupButton(tile, 'or');
        break;
      case 'redWall':
        tile.isRedWall = true;
        tile.wallColor = storedColor(activeColor('or'), 'or');
        break;
      case 'hole':
        // A hole can't hold an object or a crack.
        tile.isHole = true;
        tile.isCrack = false;
        tile.crackArmed = false;
        lv.objects[row][col] = null;
        break;
      case 'crackWarm':
        tile.isCrack = true;
        tile.isWarm = true;
        tile.isFlake = false;
        tile.isHole = false;
        break;
      case 'crackCool':
        tile.isCrack = true;
        tile.isWarm = false;
        tile.isHole = false;
        break;
      case 'edgeArch1':
      case 'edgeArch2':
        // Edge arches are placed via handleEdgeClick, not cell click. No-op here.
        break;
      case 'player':
        for (let r = 0; r < lv.height; r++)
          for (let c = 0; c < lv.width; c++)
            if (lv.objects[r][c]?.type === 'player') lv.objects[r][c] = null;
        lv.objects[row][col] = { type: 'player', size: 2, isMelting: false, createdAt: 0 };
        break;
      case 'snowballLarge':
        lv.objects[row][col] = { type: 'snowball', size: 2, isMelting: false, createdAt: 0 };
        break;
      case 'snowballSmall':
        lv.objects[row][col] = { type: 'snowball', size: 1, isMelting: false, createdAt: 0 };
        break;
      case 'snowman1':
        lv.objects[row][col] = { type: 'snowman', size: 1, isMelting: false, createdAt: 0 };
        break;
      case 'snowman2':
        lv.objects[row][col] = { type: 'snowman', size: 2, isMelting: false, createdAt: 0 };
        break;
      case 'snowman3':
        lv.objects[row][col] = { type: 'snowman', size: 3, isMelting: false, createdAt: 0 };
        break;
      case 'wall':
        lv.objects[row][col] = { type: 'wall', size: 100, isMelting: false, createdAt: 0 };
        break;
      case 'block':
        lv.objects[row][col] = { type: 'block', size: 1, isMelting: false, createdAt: 0 };
        break;
      case 'tree':
        lv.objects[row][col] = { type: 'tree', size: 100, isMelting: false, treeHeight, createdAt: 0 };
        break;
      case 'laser':
        lv.objects[row][col] = { type: 'laser', size: 1, isMelting: false, laserDirection: laserDir, createdAt: 0 };
        break;
      case 'triangle':
        tile.triangle = triCorner;
        break;
      case 'eraser':
        // Remove exactly one visible layer at a time, in reverse render order.
        // This keeps stacked editor elements inspectable and lets terrain-fill
        // erasing happen only after every overlay has been cleared.
        if (lv.objects[row][col]) {
          lv.objects[row][col] = null;
          break;
        }
        if (tile.triangle) {
          tile.triangle = undefined;
          break;
        }
        if (tile.isCrack) {
          tile.isCrack = false;
          tile.crackArmed = false;
          break;
        }
        if (tile.isHole) {
          tile.isHole = false;
          break;
        }
        if (tile.isRedWall) {
          tile.isRedWall = false;
          if (!tile.isYellowWall) delete tile.wallColor;
          break;
        }
        if (tile.isYellowWall) {
          tile.isYellowWall = false;
          delete tile.wallColor;
          break;
        }
        // The buttons of one cell share its required mass: drop it with the last button.
        if (tile.isRedButton) {
          tile.isRedButton = false;
          if (!tile.isYellowButton) delete tile.buttonColor;
          if (!tile.isKeyTile && !tile.isYellowButton) delete tile.buttonMass;
          break;
        }
        if (tile.isYellowButton) {
          tile.isYellowButton = false;
          delete tile.buttonColor;
          if (!tile.isKeyTile && !tile.isRedButton) delete tile.buttonMass;
          break;
        }
        if (tile.isKeyTile) {
          tile.isKeyTile = false;
          delete tile.buttonMass;
          break;
        }
        if (tile.isSoulSwap) {
          tile.isSoulSwap = false;
          break;
        }
        if (tile.isRowArch || tile.isColumnArch) {
          tile.isRowArch = false;
          tile.isColumnArch = false;
          tile.isShade = false;
          break;
        }
        if (tile.isFlake) {
          tile.isFlake = false;
          break;
        }
        if (tile.isGoal) {
          tile.isGoal = false;
          break;
        }
        if (tile.isShade) {
          tile.isShade = false;
          break;
        }
        if (terrainFillMode && tile.isWarm !== (terrainFillMode === 'warm')) {
          // A terrain-fill mode treats the opposite temperature as erasable
          // paint, not as removable ground.
          tile.isWarm = terrainFillMode === 'warm';
          if (tile.isWarm) tile.isFlake = false;
          break;
        }
        // Note: edge arches are erased via handleEdgeClick when clicking edges.
        break;
    }
    return true;
  };

  const resizeMap = (newWidth: number, newHeight: number) => {
    // Clamp to the valid map range: 1..30.
    const w = Math.max(1, Math.min(30, newWidth));
    const h = Math.max(1, Math.min(30, newHeight));
    if (w === level.width && h === level.height) return;
    const session = continueResize(resizeSessionRef.current, level, w, h);
    // One undo step for the whole visit to the field, not one per digit.
    if (session.base === level) pushUndo();
    resizeSessionRef.current = session;
    setWidthInput(w.toString());
    setHeightInput(h.toString());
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

      const terrainEntry = (Object.entries(TERRAIN_FILL_HOTKEYS) as [TerrainFillMode, Hotkey][])
        .find(([, hotkey]) => matchesHotkey(e, hotkey));
      if (terrainEntry) {
        e.preventDefault();
        applyTerrainFill(terrainEntry[0]);
        return;
      }

      const entry = (Object.entries(TOOL_HOTKEYS) as [EditorTool, Hotkey][])
        .find(([, hotkey]) => matchesHotkey(e, hotkey));
      if (!entry) return;

      e.preventDefault();
      selectTool(entry[0]);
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
      setWidthInput(imported.width.toString());
      setHeightInput(imported.height.toString());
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

  // Tool metadata (label + emoji). The tile/object *grouping* below is purely a
  // visual arrangement in the editor — the underlying tools/logic are unchanged
  // (e.g. tunnels/buttons/soul-plate/triangle still set tile flags internally).
  const TOOL_META: Record<string, { label: string; emoji: string }> = {
    warm: { label: '따뜻함', emoji: '🟧' },
    cool: { label: '차가움', emoji: '🟦' },
    goal: { label: '골', emoji: '⭐' },
    player: { label: '플레이어', emoji: '⛄' },
    wall: { label: '벽', emoji: '🧱' },
    tree: { label: '나무', emoji: '🌲' },
    snowballLarge: { label: '크기 2', emoji: '⚪' },
    snowballSmall: { label: '크기 1', emoji: '🔵' },
    block: { label: '블록', emoji: '📦' },
    flake: { label: '눈꽃', emoji: '❄️' },
    columnTunnel: { label: '가로', emoji: '🚇' },
    rowTunnel: { label: '세로', emoji: '🚇' },
    snowman1: { label: '크기 1', emoji: '⛄' },
    snowman2: { label: '크기 2', emoji: '⛄' },
    snowman3: { label: '크기 3', emoji: '⛄' },
    triangle: { label: '삼각 벽', emoji: '◢' },
    yellowWall: { label: '벽', emoji: '🟨' },
    keyTile: { label: '초록 버튼', emoji: '🟢' },
    yellowButton: { label: '버튼', emoji: '🟡' },
    redWall: { label: '벽', emoji: '🟥' },
    redButton: { label: '버튼', emoji: '🛑' },
    laser: { label: '레이저', emoji: '🔴' },
    soulSwap: { label: '영혼 발판', emoji: '🌀' },
    hole: { label: '구멍', emoji: '🕳️' },
    crackWarm: { label: '따뜻함', emoji: '♨️' },
    crackCool: { label: '차가움', emoji: '🧊' },
    removeGround: { label: '땅 제거', emoji: '×' },
    restoreGround: { label: '땅 복원', emoji: '⬜' },
  };

  // "타일" section: per-cell terrain features, grouped like the object tools.
  // Ground removal/restoration instead live beside the map-wide terrain fills.
  const tileGroups: { label: string; tools: EditorTool[] }[] = [
    { label: '기본', tools: ['warm', 'cool'] },
    { label: '균열', tools: ['crackWarm', 'crackCool'] },
    { label: '아치', tools: ['edgeArch1', 'edgeArch2'] },
    { label: '기타', tools: ['hole', 'goal'] },
  ];

  // "오브젝트" section: related tools are shown as clearly-labelled button groups.
  const objectGroups: {
    label?: string;
    tools?: EditorTool[];
    columns?: number;
    subgroups?: { label: string; tools: EditorTool[] }[];
    kind?: GroupKind;
  }[] = [
    { label: '기본', tools: ['player'] },
    { label: '눈사람', tools: ['snowman1', 'snowman2', 'snowman3'] },
    {
      subgroups: [
        { label: '눈덩이', tools: ['snowballSmall', 'snowballLarge'] },
        { label: '눈꽃', tools: ['flake'] },
      ],
    },
    { label: '장애물', tools: ['wall', 'tree', 'triangle', 'block'], columns: 2 },
    { label: '터널', tools: ['columnTunnel', 'rowTunnel'] },
    { label: 'AND', tools: ['yellowWall', 'yellowButton'], kind: 'and' },
    { label: 'OR', tools: ['redWall', 'redButton'], kind: 'or' },
    { label: '특수', tools: ['keyTile', 'laser', 'soulSwap'], columns: 2 },
  ];

  // The selected tool's own settings, shown right under the row that holds the tool.
  const renderToolOptions = () => (
    <div className="tool-options" key="options">
      {selectedTool === 'triangle' && renderTriangleDirectionControl()}
      {selectedTool === 'tree' && (
        <div className="tree-height-input">
          <label>
            높이:
            <input type="number" min={1} max={31} step={1} value={treeHeight}
              onChange={(e) => {
                const nextHeight = Number(e.target.value);
                if (Number.isFinite(nextHeight)) setTreeHeight(Math.min(31, Math.max(1, Math.round(nextHeight))));
              }} />
          </label>
        </div>
      )}
      {(selectedTool === 'keyTile' || selectedTool === 'yellowButton' || selectedTool === 'redButton') && (
        <div className="tree-height-input">
          <span style={{fontSize:12,color:'var(--text-dim)',marginBottom:4,display:'block'}}>요구 질량</span>
          <div style={{display:'flex',gap:4}} role="group" aria-label="버튼 요구 질량">
            {([1, 2, 3] as const).map((m) => (
              <button key={m}
                aria-pressed={buttonMassChoice === m}
                title={m === 1 ? '무엇이든 올라가면 눌림' : `크기 ${m} 이상이 올라가야 눌림`}
                style={{flex:1,padding:'3px 0',fontSize:13,fontWeight:700,background:buttonMassChoice===m?(toolGroup===undefined?'#2f9e57':GROUP_PALETTES[toolGroup].badge.on):'var(--surface)',color:buttonMassChoice===m?(toolGroup===undefined?'#fff':GROUP_PALETTES[toolGroup].badge.onText):'var(--text)',border:`1px solid ${buttonMassChoice===m?'transparent':'var(--border-strong)'}`,borderRadius:4,cursor:'pointer'}}
                onClick={() => setButtonMassChoice(m)}>
                {m}
              </button>
            ))}
          </div>
        </div>
      )}
      {selectedTool === 'laser' && (
        <div className="tree-height-input">
          <span style={{fontSize:12,color:'var(--text-dim)',marginBottom:4,display:'block'}}>발사 방향</span>
          <div style={{display:'flex',gap:4}}>
            {(['left','right','up','down'] as const).map(d => (
              <button key={d}
                style={{flex:1,padding:'3px 0',fontSize:13,background:laserDir===d?'#c03020':'var(--surface)',color:laserDir===d?'#fff':'var(--text)',border:`1px solid ${laserDir===d?'transparent':'var(--border-strong)'}`,borderRadius:4,cursor:'pointer'}}
                onClick={() => setLaserDir(d)}>
                {d==='left'?'←':d==='right'?'→':d==='up'?'↑':'↓'}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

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

  // The button and AND/OR wall tools show the shape and color they will paint.
  const paintedToolIcon = (id: EditorTool) => {
    if (id === 'keyTile') return <GreenButtonIcon size={19} />;
    const kind: GroupKind | null = id === 'yellowWall' || id === 'yellowButton' ? 'and'
      : id === 'redWall' || id === 'redButton' ? 'or' : null;
    if (!kind) return null;
    const part = id === 'yellowWall' || id === 'redWall' ? 'wall' : kind;
    return <span className={`group-icon ${part}`} aria-hidden="true"
      style={{ background: GROUP_PALETTES[activeColor(kind)].wall.fill }} />;
  };

  const hotkeyBadge = (id: EditorTool) => {
    const hotkey = TOOL_HOTKEYS[id];
    return hotkey && (
      <kbd className="tool-hotkey" aria-label={`${hotkeyTitle(hotkey)} 키`}>
        {hotkeyLabel(hotkey)}
      </kbd>
    );
  };

  const renderToolButton = (id: EditorTool) => {
    if (id === 'edgeArch1' || id === 'edgeArch2') {
      return (
        <button key={id}
          className={`tool-btn ${selectedTool === id ? 'active' : ''}`}
          onClick={() => selectTool(id)}
          title={`단축키: ${hotkeyTitle(TOOL_HOTKEYS[id]!)}`}>
          <span className={`tool-emoji arch-tool-icon ${id === 'edgeArch2' ? 'arch-tool-icon-tall' : ''}`}>
            🏛️{id === 'edgeArch2' && <span>🏛️</span>}
          </span>
          {id === 'edgeArch1' ? '높이 1' : '높이 2'}{hotkeyBadge(id)}
        </button>
      );
    }
    const m = TOOL_META[id];
    return (
      <button key={id}
        className={`tool-btn ${selectedTool === id ? 'active' : ''}`}
        onClick={() => selectTool(id)}
        title={`단축키: ${hotkeyTitle(TOOL_HOTKEYS[id]!)}`}>
        {paintedToolIcon(id) ?? <span className={`tool-emoji ${id === 'removeGround' ? 'ground-remove-icon' : ''}`}>{m.emoji}</span>}{m.label}{hotkeyBadge(id)}
      </button>
    );
  };

  const renderToolRow = (ids: EditorTool[], columns = ids.length) => {
    const selected = OPTION_TOOLS.includes(selectedTool) ? ids.indexOf(selectedTool) : -1;
    const rowEnd = selected < 0 ? -1 : Math.min(ids.length, (Math.floor(selected / columns) + 1) * columns);
    const buttons = ids.map(renderToolButton);
    return (
      <div className="tool-row" style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, 1fr)`, gap: 6 }}>
        {rowEnd < 0 ? buttons : [...buttons.slice(0, rowEnd), renderToolOptions(), ...buttons.slice(rowEnd)]}
      </div>
    );
  };

  const renderTriangleDirectionControl = () => (
    <div className="triangle-direction-control">
      <span>삼각 방향</span>
      <div>
        {(['tl', 'tr', 'bl', 'br'] as TriangleCorner[]).map((corner) => (
          <button key={corner}
            className={triCorner === corner ? 'active' : ''}
            onClick={() => setTriCorner(corner)}>
            {TRI_LABEL[corner]}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="editor">
      <div className="editor-sidebar">
        <section className="editor-section">
          <h3>맵</h3>
          <div className="size-controls">
            <label>
              가로:
              <input type="number" min={1} max={30} value={widthInput}
                onChange={(e) => handleWidthChange(e.target.value)}
                onBlur={handleWidthBlur} />
            </label>
            <label>
              세로:
              <input type="number" min={1} max={30} value={heightInput}
                onChange={(e) => handleHeightChange(e.target.value)}
                onBlur={handleHeightBlur} />
            </label>
          </div>
          <div className="shadow-control">
            <button className={`shadow-toggle ${level.hasShadow ? 'on' : 'off'}`} onClick={toggleShadow}>
              그림자: {level.hasShadow ? 'ON' : 'OFF'}
            </button>
            {level.hasShadow && (
              <button className="shadow-direction-cycle" onClick={cycleSun}
                title="클릭해 해 방향 변경"
                aria-label="해 방향 변경">
                {level.sunDirection === 'left' ? '←' : level.sunDirection === 'right' ? '→' : level.sunDirection === 'up' ? '↑' : '↓'}
              </button>
            )}
          </div>
          <button className={`shadow-toggle ${level.soulSwapEnabled ? 'on' : 'off'}`}
            onClick={toggleSoulSwap}
            title="켜면 시뮬레이터에서 M키로 눈사람 큐를 순회하며 영혼을 옮길 수 있습니다.">
            영혼 이동(M): {level.soulSwapEnabled ? 'ON' : 'OFF'}
          </button>
        </section>

        <section className="editor-section">
          <h3>지형</h3>
          <div className="tool-row" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
            <button
              className={`tool-btn terrain-fill-button ${terrainFillMode === 'warm' ? 'active' : ''}`}
              onClick={() => applyTerrainFill('warm')}
              aria-pressed={terrainFillMode === 'warm'}
              title={`단축키: ${hotkeyTitle(TERRAIN_FILL_HOTKEYS.warm)}`}>
              <span className="tool-emoji">🟧</span>따뜻한 지형
              <kbd className="tool-hotkey" aria-label="Shift+H 키">{hotkeyLabel(TERRAIN_FILL_HOTKEYS.warm)}</kbd>
            </button>
            <button
              className={`tool-btn terrain-fill-button ${terrainFillMode === 'cool' ? 'active' : ''}`}
              onClick={() => applyTerrainFill('cool')}
              aria-pressed={terrainFillMode === 'cool'}
              title={`단축키: ${hotkeyTitle(TERRAIN_FILL_HOTKEYS.cool)}`}>
              <span className="tool-emoji">🟦</span>차가운 지형
              <kbd className="tool-hotkey" aria-label="Shift+C 키">{hotkeyLabel(TERRAIN_FILL_HOTKEYS.cool)}</kbd>
            </button>
          </div>
          <div className="tool-rows" style={{ marginTop: 6 }}>
            {renderToolRow(['removeGround', 'restoreGround'])}
          </div>
        </section>

        <section className="editor-section">
          <h3>타일</h3>
          <div className="tool-groups">
            {tileGroups.map((group) => (
              <div className="tool-group" key={group.label}>
                <div className="tool-group-label">{group.label}</div>
                {renderToolRow(group.tools)}
              </div>
            ))}
          </div>
        </section>

        <section className="editor-section">
          <h3>오브젝트</h3>
          <div className="tool-groups">
            {objectGroups.map((group) => (
              <div className="tool-group" key={group.label ?? 'snow-tools'}>
                {group.label && <div className="tool-group-label">{group.label}</div>}
                {group.kind && renderGroupPicker(group.kind)}
                {group.subgroups ? (
                  <div className="tool-subgroups">
                    {group.subgroups.map((subgroup) => (
                      <div className="tool-subgroup" key={subgroup.label}>
                        <div className="tool-group-label">{subgroup.label}</div>
                        {renderToolRow(subgroup.tools)}
                      </div>
                    ))}
                  </div>
                ) : renderToolRow(group.tools!, group.columns)}
              </div>
            ))}
          </div>
        </section>

        <section className="editor-section">
          <button className={`tool-btn eraser-btn-full ${selectedTool === 'eraser' ? 'active' : ''}`}
            onClick={() => selectTool('eraser')}
            title={`단축키: ${hotkeyTitle(TOOL_HOTKEYS.eraser!)}`}>
            <span className="tool-emoji">🧹</span>지우개{hotkeyBadge('eraser')}
          </button>
        </section>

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
        <Grid level={level}
          onCellClick={handleCellClick}
          onCellDrag={handleCellDrag}
          onBackgroundClick={clearSelection}
          onEdgeClick={handleEdgeClick}
          onEdgePaint={paintEdge}
          onCellErase={eraseCell}
          onEdgeErase={eraseEdge}
          onGridMouseLeave={handleGridMouseLeave}
          edgeMode={EDGE_TOOLS.includes(selectedTool)}
          selectedCells={selection}
          previewSelectionCells={previewSelection}
          warningCells={conflictCells}
          moveGhost={moveGhost} />
      </div>

      {copyMsg && <div className="toast">클립보드에 복사되었습니다!</div>}
      {placeMsg && <div className="toast">{placeMsg}</div>}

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
