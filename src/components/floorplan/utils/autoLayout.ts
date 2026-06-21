/**
 * Auto-layout algorithms for the FloorPlanEditor "Auto Layout" feature.
 *
 * Three placement patterns, all centred within the scheme (even margins):
 *   • "grid"      — dense centred grid that fills the padded area.
 *   • "rows"      — banquet-style rows with a wider walking aisle after every
 *                   pair of rows.
 *   • "perimeter" — tables hug the walls, leaving the centre of the hall open
 *                   (common for events / dance-floor layouts).
 *
 * Every pattern accepts an optional `maxTables` cap; when set, exactly that many
 * tables are produced and the block (and any partial last row) stays centred so
 * the result never looks lopsided.
 *
 * Coordinate system
 * ─────────────────
 * Positions are top-left world coordinates, consistent with HallTable.x/y and
 * how TableShape renders. Non-overlap is guaranteed by construction: the stride
 * (tableSize + minSpacing) keeps neighbours at least `minSpacing` apart.
 */

export type LayoutPattern = "grid" | "rows" | "perimeter";

export interface AutoLayoutParams {
  schemeWidth: number;
  schemeHeight: number;
  tableWidth: number;
  tableHeight: number;
  /** Minimum gap between adjacent tables (world units). */
  minSpacing: number;
  /** Minimum distance from each scheme edge to the nearest table edge. */
  padding: number;
  /** Placement pattern. Defaults to "grid". */
  pattern?: LayoutPattern;
  /**
   * Optional cap on the number of tables. When omitted, the pattern fills the
   * available area as densely as it can.
   */
  maxTables?: number;
}

export interface TablePosition {
  x: number;
  y: number;
}

// ── Internal geometry ─────────────────────────────────────────────────────────

interface Geometry {
  tw: number;
  th: number;
  sp: number;
  pad: number;
  availW: number;
  availH: number;
  stepX: number;
  stepY: number;
  cols: number;
}

/** Clamps inputs and derives the shared grid geometry. Cols is 0 when nothing fits. */
function geometry(p: AutoLayoutParams): Geometry {
  const tw = Math.max(1, p.tableWidth);
  const th = Math.max(1, p.tableHeight);
  const sp = Math.max(0, p.minSpacing);
  const pad = Math.max(0, p.padding);
  const availW = p.schemeWidth - 2 * pad;
  const availH = p.schemeHeight - 2 * pad;
  const stepX = tw + sp;
  const stepY = th + sp;
  // How many columns fit: cols*tw + (cols-1)*sp <= availW  ⇒  cols = ⌊(availW+sp)/stepX⌋
  const cols = availW >= tw ? Math.floor((availW + sp) / stepX) : 0;
  return { tw, th, sp, pad, availW, availH, stepX, stepY, cols };
}

/** Horizontal origin that centres `count` tables across the available width. */
function centreX(g: Geometry, count: number): number {
  const blockW = count * g.tw + (count - 1) * g.sp;
  return g.pad + Math.max(0, (g.availW - blockW) / 2);
}

/**
 * Y position of each row top-left, centred vertically. For the "rows" pattern an
 * extra aisle is inserted after every pair of rows. Returns at most enough rows
 * to hold `maxTables` tables (so we don't compute more rows than needed).
 */
function rowYs(
  g: Geometry,
  pattern: LayoutPattern,
  neededRows: number,
): number[] {
  if (g.cols === 0 || g.availH < g.th) return [];
  const aisle = pattern === "rows" ? g.th + g.sp : 0;

  // First pass: how many rows fit, tracking each row's y (relative to pad).
  const ys: number[] = [];
  let y = 0;
  let idx = 0;
  while (y + g.th <= g.availH && ys.length < neededRows) {
    ys.push(y);
    idx++;
    let next = y + g.stepY;
    if (aisle > 0 && idx % 2 === 0) next += aisle; // aisle after each pair
    y = next;
  }
  if (ys.length === 0) return [];

  // Centre the whole block vertically by the actual used height.
  const usedH = ys[ys.length - 1] + g.th;
  const offset = g.pad + Math.max(0, (g.availH - usedH) / 2);
  return ys.map((v) => v + offset);
}

// ── Pattern: grid / rows ────────────────────────────────────────────────────────

function fillRows(p: AutoLayoutParams, g: Geometry): TablePosition[] {
  const pattern = p.pattern ?? "grid";
  const cap =
    p.maxTables != null
      ? Math.max(0, Math.floor(p.maxTables))
      : Number.POSITIVE_INFINITY;
  if (cap === 0) return [];

  const neededRows =
    cap === Number.POSITIVE_INFINITY
      ? Number.POSITIVE_INFINITY
      : Math.ceil(cap / g.cols);
  const ys = rowYs(g, pattern, neededRows);
  if (ys.length === 0) return [];

  const positions: TablePosition[] = [];
  let remaining = cap;

  for (const y of ys) {
    if (remaining <= 0) break;
    const inRow = Math.min(g.cols, remaining);
    const ox = centreX(g, inRow); // centre each row (handles partial last row)
    for (let c = 0; c < inRow; c++) {
      positions.push({ x: Math.round(ox + c * g.stepX), y: Math.round(y) });
    }
    remaining -= inRow;
  }
  return positions;
}

// ── Pattern: perimeter ──────────────────────────────────────────────────────────

function fillPerimeter(p: AutoLayoutParams, g: Geometry): TablePosition[] {
  // Use a centred full grid as the coordinate lattice, then walk its outer ring.
  const ys = rowYs(g, "grid", Number.POSITIVE_INFINITY);
  const rows = ys.length;
  if (g.cols === 0 || rows === 0) return [];

  // Fewer than 2 rows/cols → a ring degenerates; fall back to a dense fill.
  if (g.cols < 2 || rows < 2) return fillRows({ ...p, pattern: "grid" }, g);

  const ox = centreX(g, g.cols);
  const xAt = (c: number) => Math.round(ox + c * g.stepX);
  const yAt = (r: number) => Math.round(ys[r]);

  // Walk clockwise: top edge → right edge → bottom edge → left edge (no corner dupes).
  const ring: TablePosition[] = [];
  for (let c = 0; c < g.cols; c++) ring.push({ x: xAt(c), y: yAt(0) });
  for (let r = 1; r < rows; r++) ring.push({ x: xAt(g.cols - 1), y: yAt(r) });
  for (let c = g.cols - 2; c >= 0; c--)
    ring.push({ x: xAt(c), y: yAt(rows - 1) });
  for (let r = rows - 2; r >= 1; r--) ring.push({ x: xAt(0), y: yAt(r) });

  if (p.maxTables == null) return ring;

  const cap = Math.max(0, Math.min(ring.length, Math.floor(p.maxTables)));
  if (cap === 0) return [];
  if (cap >= ring.length) return ring;

  // Sample `cap` positions evenly around the ring so they stay balanced.
  const sampled: TablePosition[] = [];
  for (let i = 0; i < cap; i++) {
    sampled.push(ring[Math.round((i * ring.length) / cap) % ring.length]);
  }
  return sampled;
}

// ── Public API ──────────────────────────────────────────────────────────────────

/**
 * Returns top-left table positions for the chosen pattern, centred within the
 * scheme. Returns an empty array when no table fits the given constraints.
 */
export function generateGridLayout(params: AutoLayoutParams): TablePosition[] {
  const g = geometry(params);
  if (g.cols === 0) return [];
  if ((params.pattern ?? "grid") === "perimeter")
    return fillPerimeter(params, g);
  return fillRows(params, g);
}

/**
 * Maximum number of tables a pattern can place with the given constraints.
 * Used by the dialog to show the "Auto (max N)" hint without duplicating logic.
 */
export function maxTablesFor(
  params: Omit<AutoLayoutParams, "maxTables">,
): number {
  return generateGridLayout({ ...params, maxTables: undefined }).length;
}

/** An occupied rectangle (top-left + size) used by `excludeOverlapping`. */
export interface Obstacle {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Drops candidate positions whose table rect (top-left + tw×th) would overlap
 * any obstacle, expanded by `spacing` on every side. Used by the "place around
 * existing tables" mode so generated tables slot into free space only.
 */
export function excludeOverlapping(
  positions: TablePosition[],
  tw: number,
  th: number,
  obstacles: Obstacle[],
  spacing: number,
): TablePosition[] {
  if (obstacles.length === 0) return positions;
  return positions.filter((p) => {
    for (const o of obstacles) {
      const ox = o.x - spacing;
      const oy = o.y - spacing;
      const ow = o.w + 2 * spacing;
      const oh = o.h + 2 * spacing;
      const intersects =
        p.x < ox + ow && p.x + tw > ox && p.y < oy + oh && p.y + th > oy;
      if (intersects) return false;
    }
    return true;
  });
}
