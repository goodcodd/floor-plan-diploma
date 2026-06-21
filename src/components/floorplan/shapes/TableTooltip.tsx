"use client";

import { Group, Rect, Text } from "react-konva";
import type { HallTable } from "@/lib/types";
import { TABLE_H, TABLE_W } from "../utils/constants";
import { tableLabel } from "../utils/editorUtils";

/**
 * A Konva tooltip that floats to the right of a table.
 *
 * Like RemoteCursor, the Group is counter-scaled (scaleX/Y = 1/stageScale) so
 * the tooltip appears at a consistent pixel size regardless of zoom level.
 * The anchor point is positioned in world coordinates just right of the table.
 */

const TOOLTIP_W = 122;
const LINE_H = 15;
const PAD_X = 9;
const PAD_Y = 8;
const CORNER = 5;
const TOOLTIP_H = PAD_Y * 2 + LINE_H * 3;

interface TableTooltipProps {
  table: HallTable;
  stageScale: number;
}

export function TableTooltip({ table, stageScale }: TableTooltipProps) {
  // Counter-scale: same pattern as RemoteCursor so tooltip stays constant pixel size.
  const s = 1 / Math.max(0.1, stageScale);

  // Anchor: 8 screen-pixels to the right of the table's right edge, middle height.
  // Dividing by stageScale converts screen-pixel offset to world units.
  const ax = table.x + TABLE_W + 8 / stageScale;
  const ay = table.y + TABLE_H / 2;

  const statusColor = table.status === "free" ? "#4ade80" : "#fbbf24";

  return (
    <Group x={ax} y={ay} scaleX={s} scaleY={s} listening={false}>
      {/* Tooltip box — shifted up by half height so it's centred on the anchor */}
      <Rect
        x={0}
        y={-TOOLTIP_H / 2}
        width={TOOLTIP_W}
        height={TOOLTIP_H}
        fill="rgba(15, 23, 42, 0.92)"
        cornerRadius={CORNER}
        shadowEnabled={false}
      />

      {/* Table: N */}
      <Text
        x={PAD_X}
        y={-TOOLTIP_H / 2 + PAD_Y}
        text={`Table: ${tableLabel(table)}`}
        fontSize={11}
        fontStyle="bold"
        fill="#f8fafc"
        listening={false}
      />

      {/* Seats: N */}
      <Text
        x={PAD_X}
        y={-TOOLTIP_H / 2 + PAD_Y + LINE_H}
        text={`Seats: ${table.seats}`}
        fontSize={11}
        fill="#94a3b8"
        listening={false}
      />

      {/* Status: free / reserved */}
      <Text
        x={PAD_X}
        y={-TOOLTIP_H / 2 + PAD_Y + LINE_H * 2}
        text={`Status: ${table.status}`}
        fontSize={11}
        fill={statusColor}
        listening={false}
      />
    </Group>
  );
}
