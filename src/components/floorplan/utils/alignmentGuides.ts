import type { HallTable } from "@/lib/types";
import { TABLE_H, TABLE_W } from "./constants";

// ── Types ──────────────────────────────────────────────────────────────────────

/** A rendered guide line spec. */
export interface GuideLineSpec {
  /** "x" = vertical line at x=value; "y" = horizontal line at y=value. */
  axis: "x" | "y";
  /** World-space coordinate where the line sits. */
  value: number;
  /** True when the dragged table is actively snapped to this guide. */
  snapped: boolean;
}

/** An internal candidate axis-aligned guide value. */
export interface GuideCandidate {
  axis: "x" | "y";
  value: number;
}

/** What computeAlignmentSnap returns. */
export interface SnapResult {
  x: number;
  y: number;
  guides: GuideLineSpec[];
}

// ── Snap point offsets ─────────────────────────────────────────────────────────
// For a table at (x, y), the guide points that can snap onto a guide line are:
//   X axis: left edge (offset 0), horizontal center (TABLE_W/2), right edge (TABLE_W)
//   Y axis: top edge (offset 0), vertical center   (TABLE_H/2), bottom edge (TABLE_H)
const X_OFFSETS = [0, TABLE_W / 2, TABLE_W] as const;
const Y_OFFSETS = [0, TABLE_H / 2, TABLE_H] as const;

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Build every candidate guide value from:
 *   - Scheme vertical + horizontal centre lines
 *   - Other tables' left/centre/right edges (X) and top/centre/bottom (Y)
 *
 * O(N) — safe to call once per drag-start for N ≤ 200 tables.
 */
export function buildGuideValues(
  draggingId: string,
  tables: HallTable[],
  scheme: { width: number; height: number },
): GuideCandidate[] {
  const candidates: GuideCandidate[] = [
    { axis: "x", value: scheme.width / 2 },
    { axis: "y", value: scheme.height / 2 },
  ];

  for (const t of tables) {
    if (t.id === draggingId) continue;

    const cx = t.x + TABLE_W / 2;
    const cy = t.y + TABLE_H / 2;

    // X-axis guides: left edge, centre, right edge
    candidates.push({ axis: "x", value: t.x });
    candidates.push({ axis: "x", value: cx });
    candidates.push({ axis: "x", value: t.x + TABLE_W });

    // Y-axis guides: top edge, centre, bottom edge
    candidates.push({ axis: "y", value: t.y });
    candidates.push({ axis: "y", value: cy });
    candidates.push({ axis: "y", value: t.y + TABLE_H });
  }

  return candidates;
}

/**
 * Given the current drag position (x, y — top-left of dragged table) and a set
 * of pre-built guide candidates, find the nearest alignment within `threshold`
 * world units on each axis independently.
 *
 * Returns:
 *   - The (possibly snapped) final position
 *   - The set of GuideLineSpec entries that are currently active (for rendering)
 *
 * Snap-point logic per axis:
 *   For each X-guide candidate, the dragged table's left / centre / right may align.
 *   The globally nearest match within threshold wins.  Same for Y.
 *
 * O(N·3) per call — negligible at drag-move frequency.
 */
export function computeAlignmentSnap(
  x: number,
  y: number,
  candidates: GuideCandidate[],
  threshold: number,
): SnapResult {
  let bestXDelta = Infinity;
  let bestXSnap = x;
  let bestXGuide: number | null = null;

  let bestYDelta = Infinity;
  let bestYSnap = y;
  let bestYGuide: number | null = null;

  for (const c of candidates) {
    if (c.axis === "x") {
      for (let i = 0; i < X_OFFSETS.length; i++) {
        const point = x + X_OFFSETS[i];
        const delta = Math.abs(point - c.value);
        if (delta < bestXDelta) {
          bestXDelta = delta;
          // Shift x so that this snap-point aligns exactly with the guide value.
          bestXSnap = c.value - X_OFFSETS[i];
          bestXGuide = c.value;
        }
      }
    } else {
      for (let i = 0; i < Y_OFFSETS.length; i++) {
        const point = y + Y_OFFSETS[i];
        const delta = Math.abs(point - c.value);
        if (delta < bestYDelta) {
          bestYDelta = delta;
          bestYSnap = c.value - Y_OFFSETS[i];
          bestYGuide = c.value;
        }
      }
    }
  }

  const guides: GuideLineSpec[] = [];
  const snappedX =
    bestXDelta <= threshold && bestXGuide !== null ? bestXSnap : x;
  const snappedY =
    bestYDelta <= threshold && bestYGuide !== null ? bestYSnap : y;

  if (bestXDelta <= threshold && bestXGuide !== null) {
    guides.push({ axis: "x", value: bestXGuide, snapped: true });
  }
  if (bestYDelta <= threshold && bestYGuide !== null) {
    guides.push({ axis: "y", value: bestYGuide, snapped: true });
  }

  return { x: snappedX, y: snappedY, guides };
}
