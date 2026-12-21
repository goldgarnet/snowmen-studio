export type SunDirection = 'left' | 'right' | 'up' | 'down';
export type ObjectType = 'player' | 'snowball' | 'snowman' | 'block' | 'wall' | 'tree' | 'laser';
export type Direction = 'left' | 'right' | 'up' | 'down';

// Triangle wall orientation: which corner holds the right angle (the two solid legs
// meet there). The opposite diagonal (hypotenuse) is the reflective mirror face.
// The triangle occupies ~half the cell as a corner wedge; objects/players may share
// the cell. A rolling snowball that enters across an open edge reflects 90°; the two
// solid leg edges block crossing.
//   tl = ◤ (solid top+left)   tr = ◥ (solid top+right)
//   bl = ◣ (solid bottom+left) br = ◢ (solid bottom+right)
export type TriangleCorner = 'tl' | 'tr' | 'bl' | 'br';

export interface Tile {
  // Authored board mask. A void cell is outside the playable ground even though it
  // remains in the rectangular storage grid. It behaves exactly like the map edge.
  isVoid?: boolean;
  isWarm: boolean;
  isShade: boolean;
  isFlake: boolean;
  isRowArch: boolean;        // legacy: now called "row tunnel" (가로 터널)
  isColumnArch: boolean;     // legacy: now called "column tunnel" (세로 터널)
  isGoal: boolean;
  // Edge arches: stored only on top/left edges of a tile to avoid duplication.
  // Value is the maximum object size that can pass: 1 = height-1 arch, 2 = height-2 arch.
  // Undefined / 0 = no arch.
  // - edgeArchTop: arch on the edge between this tile and the tile above (blocks vertical movement)
  // - edgeArchLeft: arch on the edge between this tile and the tile to the left (blocks horizontal movement)
  edgeArchTop?: number;
  edgeArchLeft?: number;
  // Soul-swap footplate: when the player steps onto it, the soul moves to another
  // snowman (nearest rule); the old body is left behind as a snowman.
  isSoulSwap?: boolean;
  // Green button (formerly "key footplate"): while any green button exists on the
  // map, the goal is only active when every green button is covered by an object.
  isKeyTile?: boolean;
  // AND button (yellow unless buttonColor says otherwise): while ALL AND buttons of one
  // color are pressed, every AND wall of that color disappears (toggles back when any of
  // them stops being pressed). Each color is its own group — see utils/buttonGroups.ts.
  isYellowButton?: boolean;
  // Required mass of the green/yellow/red button on this tile (2026-11-13 team decision):
  // the button counts as pressed only while the object on it has mass (= size) of at
  // least this much. 1..3; undefined = 1, which is how every pre-existing button reads.
  buttonMass?: number;
  // Group color (0..7) of this tile's AND/OR button and AND/OR wall. Undefined = the
  // rule's first color: yellow for AND, red for OR, which is how every older map reads.
  buttonColor?: number;
  wallColor?: number;
  // AND wall: acts like a solid wall unless all AND buttons of its color are pressed.
  isYellowWall?: boolean;
  // OR button (2026-11-28 user request; red unless buttonColor says otherwise): while ANY
  // OR button of a color is pressed, every OR wall of that color disappears. Same required mass (buttonMass) as the other buttons.
  isRedButton?: boolean;
  // OR wall: acts like a solid wall unless at least one OR button of its color is pressed;
  // with no such button on the map it never opens (like AND).
  isRedWall?: boolean;
  // (Orange buttons/walls and portals were removed from the game on 2026-11-03 by team
  // decision. Old map codes still carry their bits; the decoder reads and drops them, so
  // such a cell is plain ground — see levelCode.ts and dropRemovedFeatures in level.ts.)
  // Hole: any object that moves onto this tile falls in and disappears — the player
  // too (it may walk in; the soul then moves to the nearest snowman, game over if
  // none). The hole stays. No object can be placed on a hole in the editor.
  isHole?: boolean;
  // Cracked tile: when an object or player steps onto it, the tile turns into a hole
  // one turn later (whether or not the stepper is still there). Warm/cold variants use
  // the existing isWarm flag. Runtime-only crackArmed marks it as "will become a hole
  // next turn"; not saved in the map code.
  isCrack?: boolean;
  crackArmed?: boolean;
  // Runtime-only: a snowball rolled across this crack during the current turn. It arms
  // the crack at the end of the turn exactly as if something were standing on it (Q-16 c).
  crackRolled?: boolean;
  // Triangle wall (half-cell corner mirror). Undefined = none.
  triangle?: TriangleCorner;
}

export type BodySkin = 'hachiware' | 'chiikawa' | 'usagi';

export interface GameObject {
  type: ObjectType;
  size: number;
  isMelting: boolean;
  treeHeight?: number;
  laserDirection?: SunDirection;
  createdAt: number;
  // Triangle block: a normal block (same size / shadow / push / backing / laser rules)
  // that additionally deflects a rolling snowball like a triangle wall of this corner.
  // Undefined = an ordinary block.
  triangleCorner?: TriangleCorner;
  // Runtime-only stable identity for matching an object across tick snapshots during
  // editor-play animation. It is ignored by the level-code serializer.
  motionId?: string;
  // Presentation only: a character drawn for this body on one map (lib/mapSkins.ts). The
  // engine never reads it; soul moves copy it to the rebuilt body. Not serialized.
  skin?: BodySkin;
}

export interface Position {
  row: number;
  col: number;
}

export interface Level {
  width: number;
  height: number;
  sunDirection: SunDirection;
  hasShadow: boolean;
  // When true, the player may press M to cycle the soul through the snowman queue.
  soulSwapEnabled: boolean;
  // Transient (not saved in the map code): the soul-swap footplate the player is
  // "armed" on. The swap fires one turn after stepping on, if still on that plate.
  soulSwapArmedAt?: Position | null;
  // Transient, within one turn only: where the player died. The soul moves last in the
  // turn, after melting and the death re-check (judgment order, user 2026-11-25).
  soulDiedAt?: Position | null;
  tiles: Tile[][];
  objects: (GameObject | null)[][];
}

export type GameStatus = 'playing' | 'cleared' | 'gameover';

export interface GameState {
  level: Level;
  status: GameStatus;
  turnCount: number;
  history: Level[];
}
