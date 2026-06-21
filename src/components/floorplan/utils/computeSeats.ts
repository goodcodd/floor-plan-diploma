/**
 * computeSeatsAroundTable
 *
 * Distributes `seatCount` seat-dot centres evenly along the perimeter of a
 * "ring rectangle" — the table rect expanded outward by d = seatRadius + seatGap
 * on every side — and returns their positions in GROUP-LOCAL coordinates
 * (origin = table top-left corner, i.e. the Konva Group's local space).
 *
 * Algorithm: Proportional allocation with Largest Remainder
 * ---------------------------------------------------------
 * Uniform arc-length spacing works correctly for squares, but for a rectangle
 * (tableW ≠ tableH) it places seats near corners whenever the step size doesn't
 * divide evenly into each side length.  Instead we:
 *
 *   1. Allocate seats to each of the 4 sides proportionally to that side's
 *      fraction of the total perimeter, using the Largest Remainder Method to
 *      ensure the allocations sum exactly to seatCount without rounding drift.
 *   2. Distribute each side's allocation with "centred even spacing":
 *      seat i of m on a side of length L sits at arc (2i+1)/(2m) × L —
 *      guaranteeing seats are symmetric about the midpoint of every side.
 *
 * For n=8 on a standard 80×60 table with d=7:
 *   ring 94×74 → 2 seats per side → positions at ≈¼ and ¾ of each side ✓
 * For n=6:
 *   2 on the long sides (top/bottom), 1 centred on each short side ✓
 *
 * Coordinate note
 * ---------------
 * Returned { cx, cy } values are relative to the table's top-left corner
 * (the Konva Group origin), so they can be passed directly as <Circle x cy />
 * inside the Group.  tableX / tableY are accepted for API completeness but
 * are not used in the computation; add them to cx/cy for world coordinates.
 */

export interface SeatPosition {
  cx: number;
  cy: number;
}

export interface ComputeSeatsParams {
  /** World x of the table — accepted but unused; coords are group-local. */
  tableX?: number;
  /** World y of the table — accepted but unused; coords are group-local. */
  tableY?: number;
  tableW: number;
  tableH: number;
  seatCount: number;
  seatRadius: number;
  /** Gap between the table edge and the near edge of the seat circle. */
  seatGap: number;
}

export function computeSeatsAroundTable({
  tableW,
  tableH,
  seatCount,
  seatRadius,
  seatGap,
}: ComputeSeatsParams): SeatPosition[] {
  if (seatCount <= 0) return [];

  // ── Ring rectangle (group-local, origin = table top-left) ─────────────────
  const d = seatRadius + seatGap; // centre-to-edge offset
  const rx = -d;
  const ry = -d;
  const rw = tableW + 2 * d;
  const rh = tableH + 2 * d;
  const P = 2 * (rw + rh); // total perimeter

  // ── Step 1: allocate seats per side ───────────────────────────────────────
  // Sides in clockwise order: top, right, bottom, left.
  const sideLens = [rw, rh, rw, rh];
  const exact = sideLens.map((len) => (seatCount * len) / P);
  const alloc = exact.map(Math.floor);
  const rem = seatCount - alloc.reduce((a, b) => a + b, 0);

  // Give leftover seats to the sides with the largest fractional remainder;
  // break ties by side index (top first) for determinism.
  const order = [0, 1, 2, 3].sort((a, b) => {
    const diff = exact[b] - alloc[b] - (exact[a] - alloc[a]);
    return diff !== 0 ? diff : a - b;
  });
  for (let k = 0; k < rem; k++) alloc[order[k]]++;

  const [nTop, nRight, nBottom, nLeft] = alloc;

  // ── Step 2: place seats centred within each side ───────────────────────────
  // For m seats on a side of length L, seat i is at arc position (2i+1)/(2m)·L.
  // This centres the cluster symmetrically regardless of m.
  function spread(m: number, L: number): number[] {
    return Array.from({ length: m }, (_, i) => ((2 * i + 1) / (2 * m)) * L);
  }

  const seats: SeatPosition[] = [];

  // Top: left → right, y fixed at ry
  for (const t of spread(nTop, rw)) {
    seats.push({ cx: rx + t, cy: ry });
  }

  // Right: top → bottom, x fixed at rx + rw
  for (const t of spread(nRight, rh)) {
    seats.push({ cx: rx + rw, cy: ry + t });
  }

  // Bottom: right → left (mirror of top), y fixed at ry + rh
  for (const t of spread(nBottom, rw)) {
    seats.push({ cx: rx + rw - t, cy: ry + rh });
  }

  // Left: bottom → top (mirror of right), x fixed at rx
  for (const t of spread(nLeft, rh)) {
    seats.push({ cx: rx, cy: ry + rh - t });
  }

  return seats;
}
