import type Konva from "konva";
import type { HallTable, TableShapeKind } from "@/lib/types";
import { GRID, TABLE_H, TABLE_W } from "./constants";

export function snap(v: number): number {
  return Math.round(v / GRID) * GRID;
}

export function tableLabel(t: HallTable): string {
  return t.table_number != null ? String(t.table_number) : t.id.slice(-4);
}

// ── Per-table geometry helpers ──────────────────────────────────────────────
// shape / rotation / width / height were added in migration 007 and are
// optional on HallTable, so every reader goes through these helpers to fall
// back to the editor defaults for rows created before the migration.

/** Effective body width (px). Falls back to the editor default. */
export function tableW(t: Pick<HallTable, "width">): number {
  return t.width != null && t.width > 0 ? t.width : TABLE_W;
}

/** Effective body height (px). Falls back to the editor default. */
export function tableH(t: Pick<HallTable, "height">): number {
  return t.height != null && t.height > 0 ? t.height : TABLE_H;
}

/** Effective shape. Falls back to "rect". */
export function tableShape(t: Pick<HallTable, "shape">): TableShapeKind {
  return t.shape ?? "rect";
}

/** Effective rotation in degrees [0, 360). Falls back to 0. */
export function tableRotation(t: Pick<HallTable, "rotation">): number {
  return t.rotation ?? 0;
}

/** Default body size for a given shape (used when switching shapes). */
export function defaultSizeForShape(shape: TableShapeKind): {
  width: number;
  height: number;
} {
  switch (shape) {
    case "round":
      return { width: 72, height: 72 };
    case "square":
      return { width: 70, height: 70 };
    default:
      return { width: TABLE_W, height: TABLE_H };
  }
}

export function normalizeRow(raw: Record<string, unknown>): HallTable {
  return {
    ...(raw as HallTable),
    x: Number(raw.x),
    y: Number(raw.y),
    status: raw.status as "free" | "reserved",
    rotation: raw.rotation != null ? Number(raw.rotation) : 0,
    width: raw.width != null ? Number(raw.width) : null,
    height: raw.height != null ? Number(raw.height) : null,
  };
}

/**
 * Convert a stage-container pixel position to world/scheme coordinates.
 * Uses Konva's own absolute transform so pan + zoom are both accounted for.
 */
export function screenToWorld(
  stage: Konva.Stage,
  pointer: { x: number; y: number },
): { x: number; y: number } {
  return stage.getAbsoluteTransform().copy().invert().point(pointer);
}

/**
 * Convert world/scheme coordinates to stage-container pixel coordinates.
 * Inverse of screenToWorld — used to position DOM overlays over Konva objects.
 */
export function worldToScreen(
  stage: Konva.Stage,
  point: { x: number; y: number },
): { x: number; y: number } {
  return stage.getAbsoluteTransform().point(point);
}
