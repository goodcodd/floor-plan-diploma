"use client";

import type { KonvaEventObject } from "konva/lib/Node";
import { Group, Rect, Text } from "react-konva";
import type { Zone } from "@/lib/types";
import { snap } from "../utils/editorUtils";
import { zoneColor, zoneLabel } from "../utils/zoneKinds";

interface ZoneShapeProps {
  zone: Zone;
  isSelected: boolean;
  /** Hide the text label at low zoom (level-of-detail). */
  showLabel: boolean;
  onSelect: () => void;
  onDragEnd: (x: number, y: number) => void;
}

export function ZoneShape({
  zone,
  isSelected,
  showLabel,
  onSelect,
  onDragEnd,
}: ZoneShapeProps) {
  const color = zoneColor(zone.kind, zone.color);

  return (
    <Group
      x={zone.x}
      y={zone.y}
      draggable
      onClick={(e: KonvaEventObject<MouseEvent>) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onTap={(e: KonvaEventObject<TouchEvent>) => {
        e.cancelBubble = true;
        onSelect();
      }}
      onDragEnd={(e: KonvaEventObject<DragEvent>) => {
        onDragEnd(snap(e.target.x()), snap(e.target.y()));
      }}
    >
      <Rect
        width={zone.width}
        height={zone.height}
        cornerRadius={6}
        fill={color}
        opacity={isSelected ? 0.28 : 0.16}
        stroke={color}
        strokeWidth={isSelected ? 2.5 : 1.5}
        dash={isSelected ? undefined : [8, 6]}
      />
      {showLabel && (
        <Text
          text={zoneLabel(zone.kind, zone.name).toUpperCase()}
          x={8}
          y={6}
          fontSize={13}
          fontStyle="bold"
          letterSpacing={1}
          fill={color}
          opacity={0.9}
          listening={false}
        />
      )}
    </Group>
  );
}
