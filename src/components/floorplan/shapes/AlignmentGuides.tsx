"use client";

import { Line } from "react-konva";
import type { GuideLineSpec } from "../utils/alignmentGuides";
import {
  GUIDE_COLOR,
  GUIDE_DASH,
  GUIDE_OPACITY_SNAPPED,
} from "../utils/constants";

// ── Props ──────────────────────────────────────────────────────────────────────

interface AlignmentGuidesProps {
  guides: GuideLineSpec[];
  schemeWidth: number;
  schemeHeight: number;
  /** Current stage scale — used to counter-scale line thickness and dash pattern. */
  stageScale: number;
}

// ── Component ─────────────────────────────────────────────────────────────────

/**
 * Renders active alignment guide lines in world-space coordinates.
 *
 * Placed inside a `<Layer listening={false}>` above the main table layer so
 * guides always appear on top during drag.
 *
 * Counter-scaling keeps guide lines at a constant visual thickness regardless
 * of zoom level (same technique used by RemoteCursor and TableTooltip).
 */
export function AlignmentGuides({
  guides,
  schemeWidth,
  schemeHeight,
  stageScale,
}: AlignmentGuidesProps) {
  if (guides.length === 0) return null;

  // Counter-scale so that 1-screen-pixel lines stay visually thin at all zoom levels.
  const s = Math.max(0.1, stageScale);
  const strokeWidth = 1 / s;
  const dash = GUIDE_DASH.map((d) => d / s);

  return (
    <>
      {guides.map((guide) => {
        const points =
          guide.axis === "x"
            ? // Vertical line spanning the full scheme height
              [guide.value, 0, guide.value, schemeHeight]
            : // Horizontal line spanning the full scheme width
              [0, guide.value, schemeWidth, guide.value];

        return (
          <Line
            key={`${guide.axis}-${guide.value}`}
            points={points}
            stroke={GUIDE_COLOR}
            strokeWidth={strokeWidth}
            dash={dash}
            opacity={GUIDE_OPACITY_SNAPPED}
            listening={false}
          />
        );
      })}
    </>
  );
}
