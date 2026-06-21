/**
 * optimizeLayout — client-side helper for the /api/solve CP-SAT endpoint.
 *
 * Public API
 * ----------
 *   buildOptimizeRequest(canvasW, canvasH, grid, tables)
 *     → { payload, padById }          prepare solver request
 *
 *   applyOptimizedPositions(tables, solverResponse, padById)
 *     → HallTable[]                   map solver output back to table coords
 *
 *   optimizeLayout(tables, canvasW, canvasH, grid?)
 *     → Promise<HallTable[]>          fetch + apply in one call
 *
 * Coordinate model
 * ----------------
 * HallTable stores the top-left corner of the TABLE BODY rectangle.
 * Around each table we render seat-dot circles at a distance of
 *   SLOT_OFFSET = SEAT_DOT_R + 2   from each table edge (centre of dot).
 * The outer edge of the dot therefore extends
 *   TABLE_SEAT_PAD = SLOT_OFFSET + SEAT_DOT_R = 2·SEAT_DOT_R + 2  px
 * beyond the table rect.  The solver receives ENVELOPE rectangles that wrap
 * both the table and its seats so that the non-overlap constraint covers
 * the full visual footprint.
 *
 *   envelope.x = table.x - TABLE_SEAT_PAD
 *   envelope.y = table.y - TABLE_SEAT_PAD
 *   envelope.w = TABLE_W + 2·TABLE_SEAT_PAD
 *   envelope.h = TABLE_H + 2·TABLE_SEAT_PAD
 *
 * After solving, positions are converted back:
 *   table.x = envelope.x + TABLE_SEAT_PAD
 *   table.y = envelope.y + TABLE_SEAT_PAD
 */

import type { HallTable } from "@/lib/types";
import { GRID, SEAT_DOT_R, SEAT_GAP, TABLE_H, TABLE_W } from "./constants";

// ── Envelope padding ──────────────────────────────────────────────────────────
// The seat dot centre sits SEAT_DOT_R + SEAT_GAP px beyond the table edge.
// Its outer edge therefore extends SEAT_DOT_R + (SEAT_DOT_R + SEAT_GAP)
// = 2·SEAT_DOT_R + SEAT_GAP px — that is the per-side envelope padding.
const TABLE_SEAT_PAD = 2 * SEAT_DOT_R + SEAT_GAP; // 12 px per side

// ── Solver wire types (not exported — internal to this module) ─────────────────

interface SolverNode {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface SolveRequest {
  canvasW: number;
  canvasH: number;
  grid: number;
  timeLimitMs: number;
  nodes: SolverNode[];
}

interface SolveResponse {
  solved: boolean;
  /** CpSolverStatus: 0 UNKNOWN · 2 INFEASIBLE · 3 OPTIMAL · 4 FEASIBLE */
  status: number;
  grid: number;
  nodes: Array<{ id: string; x: number; y: number }>;
}

// ── buildOptimizeRequest ──────────────────────────────────────────────────────

/**
 * Converts HallTable[] into a /api/solve request payload.
 *
 * Each table is represented as an envelope rectangle that encompasses both
 * the table body and its surrounding seat circles.  `padById` records the
 * per-table padding so `applyOptimizedPositions` can invert the transform.
 *
 * canvasW / canvasH must be in the same world-coordinate space as table.x/y
 * (i.e. scheme.width / scheme.height, NOT screen-pixel canvas size).
 */
export function buildOptimizeRequest(
  canvasW: number,
  canvasH: number,
  grid: number,
  tables: HallTable[],
): { payload: SolveRequest; padById: Record<string, number> } {
  const padById: Record<string, number> = {};

  const nodes: SolverNode[] = tables.map((t) => {
    // Pad is uniform today (same SEAT_DOT_R / SEAT_GAP for every table),
    // but stored per-id so this API is forward-compatible with per-table sizes.
    padById[t.id] = TABLE_SEAT_PAD;

    return {
      id: t.id,
      x: t.x - TABLE_SEAT_PAD,
      y: t.y - TABLE_SEAT_PAD,
      w: TABLE_W + 2 * TABLE_SEAT_PAD,
      h: TABLE_H + 2 * TABLE_SEAT_PAD,
    };
  });

  const payload: SolveRequest = {
    canvasW,
    canvasH,
    grid,
    timeLimitMs: 300, // 300 ms gives CP-SAT enough budget for ~50 tables
    nodes,
  };

  return { payload, padById };
}

// ── applyOptimizedPositions ───────────────────────────────────────────────────

/**
 * Maps solver response nodes back to HallTable world coordinates.
 *
 * The solver worked in envelope space; subtracting pad recovers table-body
 * coordinates.  Tables absent from the response (e.g. dropped by the solver
 * on internal error) retain their original positions.
 */
export function applyOptimizedPositions(
  tables: HallTable[],
  response: SolveResponse,
  padById: Record<string, number>,
): HallTable[] {
  const solvedById = new Map(response.nodes.map((n) => [n.id, n]));

  return tables.map((t) => {
    const solved = solvedById.get(t.id);
    if (!solved) return t; // missing → keep original

    const pad = padById[t.id] ?? 0;
    return { ...t, x: solved.x + pad, y: solved.y + pad };
  });
}

// ── optimizeLayout ────────────────────────────────────────────────────────────

/**
 * Calls /api/solve and returns updated HallTable[].
 *
 * - Empty input: returns immediately (no network call).
 * - Network / HTTP error: throws with a human-readable message.
 * - Solver infeasible (solved=false): the solver already returns original
 *   positions as a fallback, so applyOptimizedPositions is effectively a no-op.
 *
 * The caller is responsible for persisting new positions to the DB.
 */
export async function optimizeLayout(
  tables: HallTable[],
  canvasW: number,
  canvasH: number,
  grid = GRID,
): Promise<HallTable[]> {
  if (tables.length === 0) return tables;

  const { payload, padById } = buildOptimizeRequest(
    canvasW,
    canvasH,
    grid,
    tables,
  );

  let res: Response;
  try {
    res = await fetch("/api/solve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      "Could not reach the solver. Check your network connection.",
    );
  }

  if (!res.ok) {
    let msg = `Solver returned HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { error?: string };
      if (err.error) msg = err.error;
    } catch {
      // response was not JSON — keep generic message
    }
    throw new Error(msg);
  }

  const data = (await res.json()) as SolveResponse;
  return applyOptimizedPositions(tables, data, padById);
}
