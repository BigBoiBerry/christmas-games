// Blindleia layout: the stone grid between the two shores and the hidden route through it.
// Pure data + maths (no Three/Rapier state) so it is easy to reason about and test.
//
// World: Y up, players start on the near (+Z) shore and cross toward -Z, away from the camera.

/** Stones across (x) and rows deep (-z). */
export const COLS = 5;
export const ROWS = 9;
/** Centre-to-centre spacing (m). Stone diameter ~2.2 m leaves ~0.6 m of open water: a hop, not a walk. */
export const SPACING = 2.8;
/** Stone top radius (m) and the radius used to decide "standing on it". */
// Eased after the Dec 22 playtest: bigger stones (were 1.0 / 1.08) make the hops a little shorter.
export const STONE_R = 1.1;
export const STAND_R = 1.18;
export const STONE_TOP = 0;
export const WATER_Y = -0.62;

/** Near shore edge (z) and far shore edge. Rows sit between them with the same water gap. */
export const START_EDGE_Z = 0;
export const EDGE_GAP = SPACING - 2 * STONE_R; // shore edge → first/last stone edge
export const rowZ = (r: number) => START_EDGE_Z - EDGE_GAP - STONE_R - r * SPACING;
export const colX = (c: number) => (c - (COLS - 1) / 2) * SPACING;
export const FINISH_EDGE_Z = rowZ(ROWS - 1) - STONE_R - EDGE_GAP;
/** Feet past this line (on the far shore) = across. */
export const FINISH_Z = FINISH_EDGE_Z - 0.45;
export const SHORE_HALF_W = 10.5;
export const START_SHORE_DEPTH = 5.6;
export const FINISH_SHORE_DEPTH = 9;

export type Cell = { r: number; c: number };
export const key = (r: number, c: number) => r * COLS + c;

/**
 * One connected hidden route from the near shore (any column of row 0) to the far shore (any
 * column of the last row). Moves: forward, forward-diagonal, and the odd sideways step within a
 * row. Only cells on the route are solid; everything else is a fake.
 * Returns the set of real cell keys and the route in walking order.
 */
export function makeRoute(rng: () => number): { real: Set<number>; path: Cell[] } {
  const path: Cell[] = [];
  let c = Math.floor(rng() * COLS);
  for (let r = 0; r < ROWS; r++) {
    path.push({ r, c });
    // A sideways step inside the row now and then (never two in a row, never on the last row
    // so the finish is not a freebie).
    if (r > 0 && r < ROWS - 1 && rng() < 0.3) {
      const dir = c === 0 ? 1 : c === COLS - 1 ? -1 : rng() < 0.5 ? -1 : 1;
      c += dir;
      path.push({ r, c });
    }
    if (r === ROWS - 1) break;
    // Next row: prefer a change of column (diagonals keep it from being a straight line).
    const options = [c - 1, c, c + 1].filter((x) => x >= 0 && x < COLS);
    const weights = options.map((x) => (x === c ? 0.7 : 1));
    let pick = rng() * weights.reduce((a, b) => a + b, 0);
    let next = options[0];
    for (let i = 0; i < options.length; i++) {
      pick -= weights[i];
      if (pick <= 0) {
        next = options[i];
        break;
      }
    }
    c = next;
  }
  return { real: new Set(path.map((p) => key(p.r, p.c))), path };
}

/** Grid cell under a world point (x, z), if it is within a stone's footprint. */
export function cellAt(x: number, z: number, reach = STAND_R): Cell | null {
  const c = Math.round(x / SPACING + (COLS - 1) / 2);
  const r = Math.round((START_EDGE_Z - EDGE_GAP - STONE_R - z) / SPACING);
  if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  const dx = x - colX(c);
  const dz = z - rowZ(r);
  return dx * dx + dz * dz <= reach * reach ? { r, c } : null;
}

/** Neighbours a player can hop to from (r, c): the row ahead (incl. diagonals) and sideways. */
export function neighbours(r: number, c: number): Cell[] {
  const out: Cell[] = [];
  for (const dc of [-1, 0, 1]) {
    const cc = c + dc;
    if (cc < 0 || cc >= COLS) continue;
    if (r + 1 < ROWS) out.push({ r: r + 1, c: cc });
    if (dc !== 0) out.push({ r, c: cc });
  }
  return out;
}
