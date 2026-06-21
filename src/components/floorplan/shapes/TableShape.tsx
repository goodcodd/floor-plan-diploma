"use client";

import type { KonvaEventObject } from "konva/lib/Node";
import { useState } from "react";
import { Circle, Ellipse, Group, Rect, Text } from "react-konva";
import type { HallTable } from "@/lib/types";
import { computeSeatsAroundTable } from "../utils/computeSeats";
import {
  SEAT_DOT_R,
  SEAT_GAP,
  TABLE_FREE_FILL,
  TABLE_FREE_STROKE,
  TABLE_RES_FILL,
  TABLE_RES_STROKE,
  TABLE_SEL_SHADOW,
  TABLE_SEL_STROKE,
} from "../utils/constants";
import {
  tableH,
  tableLabel,
  tableRotation,
  tableShape,
  tableW,
} from "../utils/editorUtils";

// ── Props ──────────────────────────────────────────────────────────────────────

interface TableShapeProps {
  table: HallTable;
  isSelected: boolean;
  /**
   * When true the editor is in a high-frequency update state (drag / pan).
   * Shadows are disabled so Konva skips the expensive offscreen compositing
   * pass, cutting per-frame GPU cost significantly with many tables.
   * Two React renders per drag (start → true, end → false) is the full cost.
   */
  perfMode: boolean;
  /**
   * When false (stage scale is below LOD_THRESHOLD) seat-dot Circle nodes and
   * label Text nodes are not rendered. At low zoom levels they are visually
   * imperceptible anyway; omitting them cuts ~60 % of Konva nodes per table.
   */
  showDetail: boolean;
  /** `additive` is true when Shift/Ctrl/Cmd was held (multi-select toggle). */
  onSelect: (additive: boolean) => void;
  onDragStart: (x: number, y: number) => void;
  onDragMove: (x: number, y: number) => void;
  onDragEnd: (x: number, y: number) => void;
  /** Notifies StageCanvas when hover state changes so it can drive the tooltip. */
  onHoverChange: (isHovered: boolean) => void;
  /**
   * Optional Konva dragBoundFunc for alignment snap.
   * Receives and returns absolute stage coordinates.
   * Built in StageCanvas using the stage transform so TableShape stays pure.
   */
  dragBoundFunc?: (pos: { x: number; y: number }) => { x: number; y: number };
}

// ── Component ─────────────────────────────────────────────────────────────────

export function TableShape({
  table,
  isSelected,
  perfMode,
  showDetail,
  onSelect,
  onDragStart,
  onDragMove,
  onDragEnd,
  onHoverChange,
  dragBoundFunc,
}: TableShapeProps) {
  const [isHovered, setIsHovered] = useState(false);

  const isFree = table.status === "free";

  // ── Geometry (per-table; falls back to editor defaults) ────────────────────
  const w = tableW(table);
  const h = tableH(table);
  const shape = tableShape(table);
  const rotation = tableRotation(table);

  // ── Visual state derivation ──────────────────────────────────────────────────
  const fill = isFree ? TABLE_FREE_FILL : TABLE_RES_FILL;
  const idleStroke = isFree ? TABLE_FREE_STROKE : TABLE_RES_STROKE;
  const hoverStroke = isFree ? "#4ade80" : "#f59e0b";
  const stroke = isSelected
    ? TABLE_SEL_STROKE
    : isHovered
      ? hoverStroke
      : idleStroke;
  const strokeWidth = isSelected ? 2.5 : isHovered ? 2 : 1.5;

  // Shadow escalates: default → hover → selected
  const shadowColor = isSelected ? TABLE_SEL_SHADOW : "rgba(0,0,0,0.3)";
  const shadowBlur = isSelected ? 14 : isHovered ? 8 : 3;
  const shadowOpacity = isSelected ? 0.45 : isHovered ? 0.22 : 0.1;

  const seatDotFill = isFree ? TABLE_FREE_STROKE : TABLE_RES_STROKE;

  // Seat-dot positions (group-local, relative to table top-left), per-table size.
  const seatPositions = showDetail
    ? computeSeatsAroundTable({
        tableW: w,
        tableH: h,
        seatCount: table.seats,
        seatRadius: SEAT_DOT_R,
        seatGap: SEAT_GAP,
      })
    : [];

  // Shared body styling.
  const bodyProps = {
    fill,
    stroke,
    strokeWidth,
    shadowEnabled: !perfMode,
    shadowBlur: perfMode ? 0 : shadowBlur,
    shadowColor,
    shadowOpacity,
    shadowOffsetY: isSelected ? 0 : 2,
  };

  return (
    <Group
      x={table.x}
      y={table.y}
      draggable
      dragBoundFunc={dragBoundFunc}
      onClick={(e: KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        onSelect(e.evt.shiftKey || e.evt.ctrlKey || e.evt.metaKey);
      }}
      onTap={(e: KonvaEventObject<TouchEvent>) => {
        e.cancelBubble = true;
        onSelect(false);
      }}
      onDragStart={(e: KonvaEventObject<DragEvent>) => {
        // Hide tooltip while dragging (cleaner UX).
        setIsHovered(false);
        onHoverChange(false);
        onDragStart(e.target.x(), e.target.y());
      }}
      onDragMove={(e: KonvaEventObject<DragEvent>) => {
        onDragMove(e.target.x(), e.target.y());
      }}
      onDragEnd={(e: KonvaEventObject<DragEvent>) => {
        onDragEnd(e.target.x(), e.target.y());
      }}
      onMouseEnter={() => {
        setIsHovered(true);
        onHoverChange(true);
      }}
      onMouseLeave={() => {
        setIsHovered(false);
        onHoverChange(false);
      }}
    >
      {/*
       * Inner group carries the rotation. It pivots about the table centre
       * (offset = half-size) while the OUTER group keeps x/y at the unrotated
       * top-left corner — so drag, grid-snap, alignment guides and viewport
       * culling all keep operating on the simple axis-aligned bounding box.
       */}
      <Group
        x={w / 2}
        y={h / 2}
        offsetX={w / 2}
        offsetY={h / 2}
        rotation={rotation}
      >
        {/* ── Chair dots — hidden below LOD threshold ── */}
        {seatPositions.map((seat, i) => (
          <Circle
            // biome-ignore lint/suspicious/noArrayIndexKey: stable positional slots
            key={i}
            x={seat.cx}
            y={seat.cy}
            radius={SEAT_DOT_R}
            fill={seatDotFill}
            opacity={isSelected ? 0.85 : 0.55}
            listening={false}
          />
        ))}

        {/* ── Table body (shape-dependent) ── */}
        {shape === "round" ? (
          <Ellipse
            x={w / 2}
            y={h / 2}
            radiusX={w / 2}
            radiusY={h / 2}
            {...bodyProps}
          />
        ) : (
          <Rect
            width={w}
            height={h}
            cornerRadius={shape === "square" ? 3 : 10}
            {...bodyProps}
          />
        )}
      </Group>

      {/* ── Label — kept upright (outside the rotated group) so it stays readable ── */}
      {showDetail && (
        <Text
          text={tableLabel(table)}
          width={w}
          y={h / 2 - 9}
          align="center"
          fontSize={16}
          fontStyle="bold"
          fill="#1f2937"
          listening={false}
        />
      )}
    </Group>
  );
}
