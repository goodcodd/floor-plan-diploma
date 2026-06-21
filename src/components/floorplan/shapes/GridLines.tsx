"use client";

import type Konva from "konva";
import { useCallback } from "react";
import { Shape } from "react-konva";
import { GRID, MAJOR_GRID_EVERY } from "../utils/constants";

/**
 * Renders a two-tier grid within scheme bounds using a single custom Shape.
 *
 * Old approach: (width/GRID) + (height/GRID) individual <Line> Konva nodes.
 * For a 1000×600 scheme with GRID=20 that is 80 nodes. Each node is traversed
 * by Konva's scene graph on every layer redraw, going through bounds-check,
 * transform, and stroke setup before the actual canvas call.
 *
 * New approach: 1 Shape node whose sceneFunc issues exactly 2 canvas stroke()
 * calls (minor-lines pass + major-lines pass), regardless of scheme size.
 * The canvas 2D API processes all path segments in a single native call —
 * no per-line Konva overhead.
 *
 * Because GridLines lives in the background layer (listening={false}),
 * it is never redrawn during table drags — only during pan/zoom — so the
 * cost is irrelevant there anyway. The main saving is from removing 80 Konva
 * nodes from the scene graph that would otherwise be traversed on every redraw.
 *
 * sceneFunc is stable (useCallback on scheme dimensions), so react-konva never
 * replaces the underlying Konva Shape node between renders.
 *
 * Line weights:
 *   minor  every GRID units               — hairline, very light (#e2e8f0)
 *   major  every MAJOR_GRID_EVERY × GRID  — slightly thicker, darker (#cbd5e1)
 */
export function GridLines({
  width,
  height,
}: {
  width: number;
  height: number;
}) {
  const drawGrid = useCallback(
    (ctx: Konva.Context, _shape: Konva.Shape) => {
      // Access the native CanvasRenderingContext2D for property assignment.
      // Konva's Context proxies canvas methods (moveTo, lineTo, stroke, …)
      // but property setters (strokeStyle, lineWidth) are safer through _context.
      const native = ctx._context;

      // ── Minor grid lines ─────────────────────────────────────────────────
      // Skip positions that will be drawn as major lines to avoid double-paint.
      native.beginPath();
      native.strokeStyle = "#e2e8f0";
      native.lineWidth = 0.4;

      for (let x = GRID; x < width; x += GRID) {
        if (x % (GRID * MAJOR_GRID_EVERY) !== 0) {
          native.moveTo(x, 0);
          native.lineTo(x, height);
        }
      }
      for (let y = GRID; y < height; y += GRID) {
        if (y % (GRID * MAJOR_GRID_EVERY) !== 0) {
          native.moveTo(0, y);
          native.lineTo(width, y);
        }
      }
      native.stroke(); // single GPU call for all minor lines

      // ── Major grid lines ─────────────────────────────────────────────────
      native.beginPath();
      native.strokeStyle = "#cbd5e1";
      native.lineWidth = 0.8;

      for (let x = GRID; x < width; x += GRID * MAJOR_GRID_EVERY) {
        native.moveTo(x, 0);
        native.lineTo(x, height);
      }
      for (let y = GRID; y < height; y += GRID * MAJOR_GRID_EVERY) {
        native.moveTo(0, y);
        native.lineTo(width, y);
      }
      native.stroke(); // single GPU call for all major lines
    },
    [width, height],
  );

  return (
    <Shape
      x={0}
      y={0}
      width={width}
      height={height}
      sceneFunc={drawGrid}
      listening={false}
    />
  );
}
