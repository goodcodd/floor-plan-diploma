"use client";

import { Group, Line, Rect, Text } from "react-konva";

interface RemoteCursorProps {
  x: number;
  y: number;
  name: string;
  color: string;
  /** Current stage scale — used to keep the cursor visually constant-sized. */
  stageScale: number;
}

export function RemoteCursor({
  x,
  y,
  name,
  color,
  stageScale,
}: RemoteCursorProps) {
  // Counter-scale so the cursor icon is always ~the same pixel size on screen.
  const s = 1 / Math.max(0.1, stageScale);
  const labelW = Math.max(36, name.length * 7 + 12);
  return (
    <Group x={x} y={y} scaleX={s} scaleY={s} listening={false}>
      {/* Arrow polygon — tip at (0,0) */}
      <Line
        points={[0, 0, 0, 14, 4, 10, 7, 17, 9, 16, 6, 10, 12, 10]}
        closed
        fill={color}
        stroke="rgba(0,0,0,0.35)"
        strokeWidth={1.2}
        lineJoin="round"
      />
      {/* Name badge */}
      <Rect
        x={4}
        y={16}
        width={labelW}
        height={16}
        fill={color}
        cornerRadius={3}
      />
      <Text
        x={8}
        y={20}
        text={name}
        fontSize={10}
        fontStyle="bold"
        fill="white"
      />
    </Group>
  );
}
