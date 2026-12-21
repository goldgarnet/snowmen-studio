import { Level, Tile, GameObject, SunDirection, TriangleCorner } from '../types';
import { buttonMass } from '../engine/helpers';
import { buttonColor, buttonKind, storedColor, wallColor, wallKind } from './buttonGroups';

const BASE62 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const SUN_DIRS: SunDirection[] = ['left', 'right', 'up', 'down'];

// Version marker: 3 bits immediately after sentinel.
// In v1 codes the bits immediately after the sentinel are width-2's high bits
// (width is 2..20 → width-2 is 0..18 → high 3 bits ∈ 0b000..0b100), so none of
// 0b111 / 0b110 / 0b101 ever appear in v1 codes and can be used as version flags.
//   0b111 = v2 (boolean edge arches)
//   0b110 = v3 (2-bit edge arch levels: 0/1/2)
//   0b101 = v4 (soulSwapEnabled header bit + soul/key footplate bits; object code 14
//               = triangle wall, decoded into the tile's `triangle` field)
const V2_MARKER = 0b111;
const V3_MARKER = 0b110;
const V4_MARKER = 0b101;

// v5 features (hole, cracked tile — and the removed orange button/wall and portal) are
// stored in an OPTIONAL extension section appended AFTER the complete v4 body. The 3-bit
// version marker space (0b101/0b110/0b111) is exhausted, so instead of a new marker we
// rely on the fact that a plain v4 code decodes to exactly its pushed bits — after reading
// the v4 body, `pos` equals the bit length. A v5 code appends `EXT_MAGIC` + a sparse
// list of the tiles carrying any v5 flag, which old decoders simply never read (they
// stop after the tile grid) and which we only emit when at least one such tile exists.
// Result: maps that use none of the new features encode byte-for-byte like before.
//
// Orange buttons/walls and portals were removed from the game on 2026-11-03 (team
// decision). The layout stays as it was so every old code still decodes, sections after
// the flag list included: the decoder reads their three bits and drops them (that cell
// is plain ground, keeping its other tile data), and the encoder always writes 0 there.
// Studio levelCode.ts, adventure editor/src/utils/levelCode.js and game/rules/level_io.gd
// keep this same layout (red section included).
const EXT_MAGIC = 0b10100101; // 0xA5, 8 bits
const EXT_INDEX_BITS = 11;    // tile index r*width+c (max 33*33-1 = 1088 < 2048)
const EXT_COUNT_BITS = 11;
// Flag bits 4..0: orange button (removed), orange wall (removed), hole, crack, portal (removed).
const EXT_FLAG_BITS = 5;
const EXT_FLAG_HOLE = 1 << 2;
const EXT_FLAG_CRACK = 1 << 1;
// Optional sub-sections (after the tile-flag list) carrying triangle-block corners,
// objects resting on triangle-wall tiles, and void cells:
// [TRIBLOCK_MAGIC(4)] [count(11)] [index(11) + corner(2)]*count. Gated by its own magic
// so v5 codes written before triangle blocks existed (which have no such section) still
// decode: after the tile-flag list `pos === bits.length`, so the magic check is skipped.
const TRIBLOCK_MAGIC = 0b1011; // 4 bits
const TRIANGLE_OBJECT_MAGIC = 0b0101; // 4 bits
// Optional board-mask sub-section. Kept separate from the original five v5 flags
// so every previously generated code keeps the same layout.
const VOID_MAGIC = 0b0110; // 4 bits
// Optional button-mass sub-section (2026-11-13): green/yellow buttons that need more
// than mass 1. [MASS_MAGIC(4)] [count(11)] [index(11) + mass(2)]*count, after the void
// list. A button with no entry needs mass 1, so every older code keeps its meaning and a
// map whose buttons all need 1 encodes byte-for-byte like before. Older decoders (game
// level_io.gd, adventure levelCode.js) stop after the void list and read such a map with
// every button at mass 1 until they are ported.
const BUTTON_MASS_MAGIC = 0b1001; // 4 bits
// Optional red sub-section (2026-11-28): red walls and red buttons, right after the mass
// list (the last section). [RED_MAGIC(4)] [count(11)] [index(11) + code(2)]*count, cells
// in row-major order; code 0 = red wall, 1..3 = red button needing that mass. A red
// button's mass lives only in its entry (the mass list stays green/yellow only, so its
// decoding order does not matter). The two flags cannot share one cell here — the editor
// refuses that pair; given both, the button is kept. Void cells are never written, and
// entries out of range or on a void cell are skipped when reading. A map without red
// has no such section and encodes byte-for-byte like before; older decoders stop before
// it and read a red cell as plain ground. The magic differs from the four magics before
// it, since with none of those sections present it sits where they are looked for.
const RED_MAGIC = 0b1100; // 4 bits
const RED_WALL_CODE = 0;
// Optional group-color sub-section (2026-12-21), right after the red list (the last
// section): the AND/OR buttons and walls that are not in their rule's first color (yellow /
// red). [GROUP_MAGIC(4)] [count(11)] [index(11) + part(1) + color(3)]*count, cells in
// row-major order, a cell's button (part 0) before its wall (part 1). Entries out of range,
// on a void cell, or for a part the cell does not have are skipped when reading. A map with
// only yellow AND and red OR has no such section and encodes byte-for-byte like before.
// Decoders from before 2026-12-21 (including a published game not yet rebuilt) stop before it and read every AND
// group as one yellow group and every OR group as one red group.
const GROUP_MAGIC = 0b0011; // 4 bits

const TRI_CORNERS: TriangleCorner[] = ['tl', 'tr', 'bl', 'br'];

function pushBits(bits: number[], value: number, count: number): void {
  for (let i = count - 1; i >= 0; i--) {
    bits.push((value >> i) & 1);
  }
}

function readBits(bits: number[], offset: number, count: number): number {
  let val = 0;
  for (let i = 0; i < count; i++) {
    val = (val << 1) | (bits[offset + i] ?? 0);
  }
  return val;
}

// A map dimension (width/height) is stored as a 5-bit field. Historically the field
// held `dimension - 2`, so it could only represent 2..33 — a size of 1 underflowed and
// decoded back as 33. The editor never allowed sizes above 30, so the top field values
// (31/32/33) were never used by any real map; we reclaim the pattern for 33 (raw 31) to
// mean a dimension of 1. This keeps every existing code byte-identical (their dims are
// 2..30 → raw 0..28) while letting new maps be as thin as 1 cell.
const DIM_ONE_RAW = 31;
function encodeDim(dimension: number): number {
  return dimension === 1 ? DIM_ONE_RAW : dimension - 2;
}
function decodeDim(raw: number): number {
  return raw === DIM_ONE_RAW ? 1 : raw + 2;
}

function encodeTileV4(bits: number[], tile: Tile): void {
  pushBits(bits, tile.isWarm ? 1 : 0, 1);
  pushBits(bits, tile.isFlake ? 1 : 0, 1);
  pushBits(bits, tile.isGoal ? 1 : 0, 1);
  pushBits(bits, tile.isRowArch ? 1 : 0, 1);
  pushBits(bits, tile.isColumnArch ? 1 : 0, 1);
  // 2 bits per edge field: 0 = none, 1 = height-1 arch, 2 = height-2 arch.
  pushBits(bits, Math.min(3, Math.max(0, tile.edgeArchTop ?? 0)), 2);
  pushBits(bits, Math.min(3, Math.max(0, tile.edgeArchLeft ?? 0)), 2);
  // v4 footplates
  pushBits(bits, tile.isSoulSwap ? 1 : 0, 1);
  pushBits(bits, tile.isKeyTile ? 1 : 0, 1);
}

function encodeObject(bits: number[], obj: GameObject | null): void {
  if (!obj) {
    pushBits(bits, 0, 4);
    return;
  }
  switch (obj.type) {
    case 'player': pushBits(bits, 1, 4); break;
    case 'snowball': pushBits(bits, obj.size === 1 ? 2 : 3, 4); break;
    case 'snowman':
      pushBits(bits, obj.size === 1 ? 7 : obj.size === 2 ? 8 : 9, 4);
      break;
    case 'wall': pushBits(bits, 4, 4); break;
    case 'block': pushBits(bits, 5, 4); break;
    case 'tree': {
      pushBits(bits, 6, 4);
      const h = obj.treeHeight ?? 1;
      const hVal = Math.min(Math.max(Math.round(h * 2), 1), 63);
      pushBits(bits, hVal, 6);
      break;
    }
    case 'laser': {
      const dirCode = { right: 10, left: 11, up: 12, down: 13 }[obj.laserDirection ?? 'right'] ?? 10;
      pushBits(bits, dirCode, 4);
      break;
    }
  }
}

function bitsToBase62(bits: number[]): string {
  let n = 0n;
  for (const b of bits) {
    n = (n << 1n) | BigInt(b);
  }
  if (n === 0n) return BASE62[0];
  let result = '';
  while (n > 0n) {
    result = BASE62[Number(n % 62n)] + result;
    n = n / 62n;
  }
  return result;
}

function base62ToBits(str: string): number[] {
  let n = 0n;
  for (const ch of str) {
    const idx = BASE62.indexOf(ch);
    if (idx < 0) return [];
    n = n * 62n + BigInt(idx);
  }
  const bits: number[] = [];
  if (n === 0n) return [0];
  while (n > 0n) {
    bits.unshift(Number(n & 1n));
    n = n >> 1n;
  }
  return bits;
}

export function encodeLevelCode(level: Level): string {
  const bits: number[] = [];

  // Sentinel
  bits.push(1);
  // v4 marker
  pushBits(bits, V4_MARKER, 3);

  pushBits(bits, encodeDim(level.width), 5);
  pushBits(bits, encodeDim(level.height), 5);
  pushBits(bits, SUN_DIRS.indexOf(level.sunDirection), 2);
  pushBits(bits, level.hasShadow ? 1 : 0, 1);
  pushBits(bits, level.soulSwapEnabled ? 1 : 0, 1);

  for (let r = 0; r < level.height; r++) {
    for (let c = 0; c < level.width; c++) {
      const tile = level.tiles[r][c];
      encodeTileV4(bits, tile);
      // Object-slot codes 14/15 are repurposed as tile markers (backward compatible
      // — pre-existing codes never emit them):
      //   14 = triangle wall (+ 2-bit corner); a co-located object is stored in the
      //        optional triangle-object extension below.
      //   15 = yellow button/wall (+ 2 flag bits + the nested real resting object).
      if (tile.triangle) {
        pushBits(bits, 14, 4);
        pushBits(bits, Math.max(0, TRI_CORNERS.indexOf(tile.triangle)), 2);
      } else if (tile.isYellowButton || tile.isYellowWall) {
        pushBits(bits, 15, 4);
        pushBits(bits, tile.isYellowButton ? 1 : 0, 1);
        pushBits(bits, tile.isYellowWall ? 1 : 0, 1);
        encodeObject(bits, level.objects[r][c]);
      } else {
        encodeObject(bits, level.objects[r][c]);
      }
    }
  }

  // v5 extension: sparse list of tiles carrying any new flag. Only appended when at
  // least one exists, so feature-free maps stay byte-identical to their v4 codes. The
  // removed orange-button, orange-wall and portal bits are always written as 0.
  const special: { idx: number; flags: number }[] = [];
  for (let r = 0; r < level.height; r++) {
    for (let c = 0; c < level.width; c++) {
      const t = level.tiles[r][c];
      const flags = (t.isHole ? EXT_FLAG_HOLE : 0) | (t.isCrack ? EXT_FLAG_CRACK : 0);
      if (flags !== 0) special.push({ idx: r * level.width + c, flags });
    }
  }
  // Triangle blocks: blocks that carry a mirror corner (stored separately since the
  // base object pass encodes them as ordinary blocks).
  const triBlocks: { idx: number; corner: number }[] = [];
  const triangleObjects: { idx: number; obj: GameObject }[] = [];
  const voidTiles: number[] = [];
  const massButtons: { idx: number; mass: number }[] = [];
  const redCells: { idx: number; code: number }[] = [];
  const groupColors: { idx: number; part: number; color: number }[] = [];
  for (let r = 0; r < level.height; r++) {
    for (let c = 0; c < level.width; c++) {
      if (level.tiles[r][c].isVoid) voidTiles.push(r * level.width + c);
      const tile = level.tiles[r][c];
      if (!tile.isVoid && (tile.isKeyTile || tile.isYellowButton) && buttonMass(tile) > 1) {
        massButtons.push({ idx: r * level.width + c, mass: buttonMass(tile) });
      }
      if (!tile.isVoid && (tile.isRedButton || tile.isRedWall)) {
        redCells.push({ idx: r * level.width + c, code: tile.isRedButton ? buttonMass(tile) : RED_WALL_CODE });
      }
      if (!tile.isVoid) {
        const button = buttonKind(tile);
        const buttonStored = button && storedColor(buttonColor(tile, button), button);
        if (buttonStored != null) groupColors.push({ idx: r * level.width + c, part: 0, color: buttonStored });
        // A red button drops a red wall of the same cell (RED_MAGIC), so its color goes too.
        const wall = tile.isRedButton && !tile.isYellowWall ? null : wallKind(tile);
        const wallStored = wall && storedColor(wallColor(tile, wall), wall);
        if (wallStored != null) groupColors.push({ idx: r * level.width + c, part: 1, color: wallStored });
      }
      const obj = level.objects[r][c];
      if (obj && obj.type === 'block' && obj.triangleCorner) {
        triBlocks.push({ idx: r * level.width + c, corner: Math.max(0, TRI_CORNERS.indexOf(obj.triangleCorner)) });
      }
      if (obj && level.tiles[r][c].triangle) {
        triangleObjects.push({ idx: r * level.width + c, obj });
      }
    }
  }

  if (special.length > 0 || triBlocks.length > 0 || triangleObjects.length > 0 || voidTiles.length > 0
    || massButtons.length > 0 || redCells.length > 0 || groupColors.length > 0) {
    pushBits(bits, EXT_MAGIC, 8);
    pushBits(bits, special.length, EXT_COUNT_BITS);
    for (const s of special) {
      pushBits(bits, s.idx, EXT_INDEX_BITS);
      pushBits(bits, s.flags, EXT_FLAG_BITS);
    }
    if (triBlocks.length > 0) {
      pushBits(bits, TRIBLOCK_MAGIC, 4);
      pushBits(bits, triBlocks.length, EXT_COUNT_BITS);
      for (const t of triBlocks) {
        pushBits(bits, t.idx, EXT_INDEX_BITS);
        pushBits(bits, t.corner, 2);
      }
    }
    if (triangleObjects.length > 0) {
      pushBits(bits, TRIANGLE_OBJECT_MAGIC, 4);
      pushBits(bits, triangleObjects.length, EXT_COUNT_BITS);
      for (const triangleObject of triangleObjects) {
        pushBits(bits, triangleObject.idx, EXT_INDEX_BITS);
        encodeObject(bits, triangleObject.obj);
      }
    }
    if (voidTiles.length > 0) {
      pushBits(bits, VOID_MAGIC, 4);
      pushBits(bits, voidTiles.length, EXT_COUNT_BITS);
      for (const idx of voidTiles) pushBits(bits, idx, EXT_INDEX_BITS);
    }
    if (massButtons.length > 0) {
      pushBits(bits, BUTTON_MASS_MAGIC, 4);
      pushBits(bits, massButtons.length, EXT_COUNT_BITS);
      for (const b of massButtons) {
        pushBits(bits, b.idx, EXT_INDEX_BITS);
        pushBits(bits, b.mass, 2);
      }
    }
    if (redCells.length > 0) {
      pushBits(bits, RED_MAGIC, 4);
      pushBits(bits, redCells.length, EXT_COUNT_BITS);
      for (const cell of redCells) {
        pushBits(bits, cell.idx, EXT_INDEX_BITS);
        pushBits(bits, cell.code, 2);
      }
    }
    if (groupColors.length > 0) {
      pushBits(bits, GROUP_MAGIC, 4);
      pushBits(bits, groupColors.length, EXT_COUNT_BITS);
      for (const entry of groupColors) {
        pushBits(bits, entry.idx, EXT_INDEX_BITS);
        pushBits(bits, entry.part, 1);
        pushBits(bits, entry.color, 3);
      }
    }
  }

  return bitsToBase62(bits);
}

// Decode a real resting object from its 4-bit code (0–13) plus any payload,
// advancing `pos`. Used both at the top level and nested under the yellow marker.
function decodeRealObject(objType: number, bits: number[], pos: number): { obj: GameObject | null; pos: number } {
  let obj: GameObject | null = null;
  switch (objType) {
    case 0: break;
    case 1: obj = { type: 'player', size: 2, isMelting: false, createdAt: 0 }; break;
    case 2: obj = { type: 'snowball', size: 1, isMelting: false, createdAt: 0 }; break;
    case 3: obj = { type: 'snowball', size: 2, isMelting: false, createdAt: 0 }; break;
    case 4: obj = { type: 'wall', size: 100, isMelting: false, createdAt: 0 }; break;
    case 5: obj = { type: 'block', size: 1, isMelting: false, createdAt: 0 }; break;
    case 6: {
      const hVal = readBits(bits, pos, 6); pos += 6;
      const treeHeight = Math.max(hVal, 1) / 2;
      obj = { type: 'tree', size: 100, isMelting: false, treeHeight, createdAt: 0 };
      break;
    }
    case 7: obj = { type: 'snowman', size: 1, isMelting: false, createdAt: 0 }; break;
    case 8: obj = { type: 'snowman', size: 2, isMelting: false, createdAt: 0 }; break;
    case 9: obj = { type: 'snowman', size: 3, isMelting: false, createdAt: 0 }; break;
    case 10: obj = { type: 'laser', size: 1, isMelting: false, laserDirection: 'right', createdAt: 0 }; break;
    case 11: obj = { type: 'laser', size: 1, isMelting: false, laserDirection: 'left',  createdAt: 0 }; break;
    case 12: obj = { type: 'laser', size: 1, isMelting: false, laserDirection: 'up',    createdAt: 0 }; break;
    case 13: obj = { type: 'laser', size: 1, isMelting: false, laserDirection: 'down',  createdAt: 0 }; break;
    default: break;
  }
  return { obj, pos };
}

export function decodeLevelCode(code: string): Level | null {
  return decodeLevelCodeWith(code);
}

/**
 * The raw v5 tile-flag list of a map code in code order — each entry is a cell index
 * (r * width + c) and its five flag bits, including the bits the decoder drops (the
 * removed orange button/wall and portal). Empty when the code has no extension; null when
 * it does not decode. For tests and tools that check old codes.
 */
export function readLevelCodeTileFlags(code: string): { index: number; flags: number }[] | null {
  const entries: { index: number; flags: number }[] = [];
  const level = decodeLevelCodeWith(code, (index, flags) => entries.push({ index, flags }));
  return level ? entries : null;
}

function decodeLevelCodeWith(code: string, onTileFlags?: (index: number, flags: number) => void): Level | null {
  try {
    const bits = base62ToBits(code.trim());
    if (bits.length < 13) return null;

    const sentinel = bits.indexOf(1);
    if (sentinel < 0) return null;
    let pos = sentinel + 1;

    // Detect version by checking 3-bit marker
    const marker = readBits(bits, pos, 3);
    const isV4 = marker === V4_MARKER;
    const isV3 = marker === V3_MARKER;
    const isV2 = marker === V2_MARKER;
    const isV2OrLater = isV2 || isV3 || isV4;
    const edge2bit = isV3 || isV4;
    if (isV2OrLater) pos += 3;

    const width = decodeDim(readBits(bits, pos, 5)); pos += 5;
    const height = decodeDim(readBits(bits, pos, 5)); pos += 5;
    const sunIdx = readBits(bits, pos, 2); pos += 2;
    const sunDirection = SUN_DIRS[sunIdx] ?? 'left';

    if (width < 1 || width > 33 || height < 1 || height > 33) return null;

    let hasShadow = true;
    if (isV2OrLater) {
      hasShadow = readBits(bits, pos, 1) === 1; pos += 1;
    }
    let soulSwapEnabled = false;
    if (isV4) {
      soulSwapEnabled = readBits(bits, pos, 1) === 1; pos += 1;
    }

    const tiles: Tile[][] = [];
    const objects: (GameObject | null)[][] = [];

    for (let r = 0; r < height; r++) {
      tiles.push([]);
      objects.push([]);
      for (let c = 0; c < width; c++) {
        const isWarm = readBits(bits, pos, 1) === 1; pos += 1;
        const isFlake = readBits(bits, pos, 1) === 1; pos += 1;
        const isGoal = readBits(bits, pos, 1) === 1; pos += 1;
        const isRowArch = readBits(bits, pos, 1) === 1; pos += 1;
        const isColumnArch = readBits(bits, pos, 1) === 1; pos += 1;

        let edgeArchTop = 0;
        let edgeArchLeft = 0;
        if (edge2bit) {
          edgeArchTop = readBits(bits, pos, 2); pos += 2;
          edgeArchLeft = readBits(bits, pos, 2); pos += 2;
        } else if (isV2) {
          // v2: 1 bit per edge — interpret as height-1 arch
          edgeArchTop = readBits(bits, pos, 1) === 1 ? 1 : 0; pos += 1;
          edgeArchLeft = readBits(bits, pos, 1) === 1 ? 1 : 0; pos += 1;
        }

        let isSoulSwap = false;
        let isKeyTile = false;
        if (isV4) {
          isSoulSwap = readBits(bits, pos, 1) === 1; pos += 1;
          isKeyTile = readBits(bits, pos, 1) === 1; pos += 1;
        }

        const tile: Tile = {
          // A flake cell is always cold (B-015, team decision 2026-11-05). The editor
          // cannot paint both, but a map code carries the two bits separately.
          isWarm: isWarm && !isFlake,
          isShade: isRowArch || isColumnArch,
          isFlake,
          isGoal,
          isRowArch,
          isColumnArch,
          edgeArchTop,
          edgeArchLeft,
          isSoulSwap,
          isKeyTile,
        };
        tiles[r].push(tile);

        const marker = readBits(bits, pos, 4); pos += 4;
        let obj: GameObject | null = null;

        if (marker === 14) {
          // Triangle wall — object-slot marker applied to the tile.
          const cornerIdx = readBits(bits, pos, 2); pos += 2;
          tile.triangle = TRI_CORNERS[cornerIdx] ?? 'tl';
        } else if (marker === 15) {
          // Yellow button/wall marker (+ flags + the nested real object).
          tile.isYellowButton = readBits(bits, pos, 1) === 1; pos += 1;
          tile.isYellowWall = readBits(bits, pos, 1) === 1; pos += 1;
          const nType = readBits(bits, pos, 4); pos += 4;
          const res = decodeRealObject(nType, bits, pos);
          obj = res.obj; pos = res.pos;
        } else {
          const res = decodeRealObject(marker, bits, pos);
          obj = res.obj; pos = res.pos;
        }

        objects[r].push(obj);
      }
    }

    // v5 extension (see EXT_MAGIC): present only if there are leftover bits beginning
    // with the magic. A plain v4 code has `pos === bits.length` here, so this is skipped.
    if (pos + 8 <= bits.length && readBits(bits, pos, 8) === EXT_MAGIC) {
      pos += 8;
      const count = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
      for (let i = 0; i < count; i++) {
        const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
        const flags = readBits(bits, pos, EXT_FLAG_BITS); pos += EXT_FLAG_BITS;
        onTileFlags?.(idx, flags);
        const r = Math.floor(idx / width);
        const c = idx % width;
        if (r < 0 || r >= height || c < 0 || c >= width) continue;
        // The orange-button, orange-wall and portal bits (4, 3, 0) are read and dropped:
        // those features were removed (2026-11-03), so such a cell is plain ground.
        const t = tiles[r][c];
        t.isHole = (flags & EXT_FLAG_HOLE) !== 0;
        t.isCrack = (flags & EXT_FLAG_CRACK) !== 0;
      }

      // Optional triangle-block sub-section (gated by its own magic).
      if (pos + 4 <= bits.length && readBits(bits, pos, 4) === TRIBLOCK_MAGIC) {
        pos += 4;
        const tbCount = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
        for (let i = 0; i < tbCount; i++) {
          const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
          const cornerIdx = readBits(bits, pos, 2); pos += 2;
          const r = Math.floor(idx / width);
          const c = idx % width;
          if (r < 0 || r >= height || c < 0 || c >= width) continue;
          const obj = objects[r][c];
          if (obj && obj.type === 'block') obj.triangleCorner = TRI_CORNERS[cornerIdx] ?? 'tl';
        }
      }

      // Objects that share a cell with a triangle wall cannot be represented in the
      // base object slot because its marker stores the triangle corner. Restore them
      // from the optional extension instead.
      if (pos + 4 <= bits.length && readBits(bits, pos, 4) === TRIANGLE_OBJECT_MAGIC) {
        pos += 4;
        const triangleObjectCount = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
        for (let i = 0; i < triangleObjectCount; i++) {
          const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
          const objType = readBits(bits, pos, 4); pos += 4;
          const res = decodeRealObject(objType, bits, pos);
          pos = res.pos;
          const r = Math.floor(idx / width);
          const c = idx % width;
          if (r < 0 || r >= height || c < 0 || c >= width) continue;
          objects[r][c] = res.obj;
        }
      }

      if (pos + 4 <= bits.length && readBits(bits, pos, 4) === VOID_MAGIC) {
        pos += 4;
        const voidCount = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
        for (let i = 0; i < voidCount; i++) {
          const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
          const r = Math.floor(idx / width);
          const c = idx % width;
          if (r < 0 || r >= height || c < 0 || c >= width) continue;
          tiles[r][c] = { ...createVoidDecodeTile() };
          objects[r][c] = null;
        }
      }

      if (pos + 4 <= bits.length && readBits(bits, pos, 4) === BUTTON_MASS_MAGIC) {
        pos += 4;
        const massCount = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
        for (let i = 0; i < massCount; i++) {
          const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
          const mass = readBits(bits, pos, 2); pos += 2;
          const r = Math.floor(idx / width);
          const c = idx % width;
          if (r < 0 || r >= height || c < 0 || c >= width) continue;
          const t = tiles[r][c];
          if ((t.isKeyTile || t.isYellowButton) && mass >= 2) t.buttonMass = mass;
        }
      }

      // Red walls and buttons (see RED_MAGIC): read after every other section, so a void
      // cell is already known here and its entry is dropped.
      if (pos + 4 <= bits.length && readBits(bits, pos, 4) === RED_MAGIC) {
        pos += 4;
        const redCount = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
        for (let i = 0; i < redCount; i++) {
          const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
          const code = readBits(bits, pos, 2); pos += 2;
          const r = Math.floor(idx / width);
          const c = idx % width;
          if (r < 0 || r >= height || c < 0 || c >= width) continue;
          const t = tiles[r][c];
          if (t.isVoid) continue;
          if (code === RED_WALL_CODE) {
            t.isRedWall = true;
          } else {
            t.isRedButton = true;
            if (code >= 2) t.buttonMass = code;
          }
        }
      }

      // Group colors (see GROUP_MAGIC): read last, when every button and wall is known.
      if (pos + 4 <= bits.length && readBits(bits, pos, 4) === GROUP_MAGIC) {
        pos += 4;
        const groupCount = readBits(bits, pos, EXT_COUNT_BITS); pos += EXT_COUNT_BITS;
        for (let i = 0; i < groupCount; i++) {
          const idx = readBits(bits, pos, EXT_INDEX_BITS); pos += EXT_INDEX_BITS;
          const part = readBits(bits, pos, 1); pos += 1;
          const color = readBits(bits, pos, 3); pos += 3;
          const r = Math.floor(idx / width);
          const c = idx % width;
          if (r < 0 || r >= height || c < 0 || c >= width) continue;
          const t = tiles[r][c];
          const kind = part === 0 ? buttonKind(t) : wallKind(t);
          if (t.isVoid || !kind) continue;
          t[part === 0 ? 'buttonColor' : 'wallColor'] = storedColor(color, kind);
        }
      }
    }

    return { width, height, sunDirection, hasShadow, soulSwapEnabled, tiles, objects };
  } catch {
    return null;
  }
}

function createVoidDecodeTile(): Tile {
  return {
    isVoid: true,
    isWarm: false,
    isShade: false,
    isFlake: false,
    isRowArch: false,
    isColumnArch: false,
    isGoal: false,
    edgeArchTop: 0,
    edgeArchLeft: 0,
  };
}
