"use client";

import { useCallback, useRef, useState } from "react";
import type { HallTable } from "@/lib/types";
import {
  buildGuideValues,
  computeAlignmentSnap,
  type GuideCandidate,
  type GuideLineSpec,
  type SnapResult,
} from "../utils/alignmentGuides";
import { SNAP_THRESHOLD_SCREEN } from "../utils/constants";

// ── Types ──────────────────────────────────────────────────────────────────────

interface UseAlignmentGuidesOptions {
  tables: HallTable[];
  scheme: { width: number; height: number };
  /** Current stage scale — used to convert screen-px threshold → world units. */
  stageScale: number;
  /** When false, neither guides nor snap are active. */
  guidesEnabled: boolean;
  /** When true, the dragged table snaps to guide positions; otherwise guides are decorative. */
  snapEnabled: boolean;
}

// ── Hook ───────────────────────────────────────────────────────────────────────

/**
 * Manages alignment guide state for the Konva floor-plan editor.
 *
 * Designed for zero-re-render overhead during drag — all hot-path data lives in
 * refs. Only `setActiveGuides` (a tiny array of ≤2 items) triggers re-renders,
 * and only when the set of active guides actually changes.
 */
export function useAlignmentGuides({
  tables,
  scheme,
  stageScale,
  guidesEnabled,
  snapEnabled,
}: UseAlignmentGuidesOptions) {
  const [activeGuides, setActiveGuides] = useState<GuideLineSpec[]>([]);

  // ── Mutable drag state (no re-renders) ────────────────────────────────────
  const draggingIdRef = useRef<string | null>(null);
  const candidatesRef = useRef<GuideCandidate[]>([]);
  const lastResultRef = useRef<SnapResult | null>(null);

  // ── Lifecycle callbacks ───────────────────────────────────────────────────

  /**
   * Must be called before the drag starts (from FloorPlanEditor's wrapped
   * onDragStart).  Builds the candidate guide list excluding the dragging table.
   */
  const onGuideDragStart = useCallback(
    (id: string) => {
      draggingIdRef.current = id;
      candidatesRef.current = buildGuideValues(id, tables, scheme);
      lastResultRef.current = null;
      setActiveGuides([]);
    },
    [tables, scheme],
  );

  /** Must be called when drag ends — clears all guide rendering state. */
  const onGuideDragEnd = useCallback(() => {
    draggingIdRef.current = null;
    candidatesRef.current = [];
    lastResultRef.current = null;
    setActiveGuides([]);
  }, []);

  // ── Hot-path: called from dragBoundFunc (60 fps) ──────────────────────────

  /**
   * Compute the (possibly snapped) world position for the given raw drag coords.
   * Also updates `activeGuides` state as a batched side-effect.
   *
   * Safe to use as the computation inside a Konva `dragBoundFunc` wrapper —
   * the `setState` call is batched by React 18's automatic batching.
   */
  const getSnapWorldPosition = useCallback(
    (x: number, y: number): { x: number; y: number } => {
      if (!guidesEnabled || draggingIdRef.current === null) {
        return { x, y };
      }

      // Convert screen-px threshold to world units for zoom-invariant feel.
      const threshold = SNAP_THRESHOLD_SCREEN / Math.max(0.01, stageScale);
      const result = computeAlignmentSnap(
        x,
        y,
        candidatesRef.current,
        threshold,
      );

      lastResultRef.current = result;
      // Batched with any other state updates in the same event (React 18).
      setActiveGuides(result.guides);

      return snapEnabled ? { x: result.x, y: result.y } : { x, y };
    },
    [guidesEnabled, snapEnabled, stageScale],
  );

  /**
   * Returns which axes had active alignment snaps on the *last* drag event.
   * Called at drag-end by FloorPlanEditor to decide whether to skip grid-snap
   * per axis (alignment snap takes priority over grid snap).
   */
  const getLastSnapAxes = useCallback((): { x: boolean; y: boolean } => {
    if (!snapEnabled || lastResultRef.current === null) {
      return { x: false, y: false };
    }
    const { guides } = lastResultRef.current;
    return {
      x: guides.some((g) => g.axis === "x"),
      y: guides.some((g) => g.axis === "y"),
    };
  }, [snapEnabled]);

  return {
    activeGuides,
    getSnapWorldPosition,
    onGuideDragStart,
    onGuideDragEnd,
    getLastSnapAxes,
  };
}
