"use client";

import { Trash2Icon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Zone, ZoneKind } from "@/lib/types";
import { ZONE_KIND_LIST, ZONE_KINDS } from "./utils/zoneKinds";

interface ZoneEditorBarProps {
  zone: Zone;
  onPatch: (updates: Partial<Zone>) => void;
  onDelete: () => void;
  onDeselect: () => void;
}

export function ZoneEditorBar({
  zone,
  onPatch,
  onDelete,
  onDeselect,
}: ZoneEditorBarProps) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
      <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Зона
      </span>

      {/* Kind */}
      <select
        value={zone.kind}
        onChange={(e) => onPatch({ kind: e.target.value as ZoneKind })}
        className="h-8 rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
        aria-label="Тип зони"
      >
        {ZONE_KIND_LIST.map((k) => (
          <option key={k} value={k}>
            {ZONE_KINDS[k].label}
          </option>
        ))}
      </select>

      {/* Name */}
      <Input
        value={zone.name}
        placeholder="Назва"
        onChange={(e) => onPatch({ name: e.target.value })}
        className="h-8 w-32 text-xs"
      />

      {/* Size */}
      <div className="flex items-center gap-1 text-xs text-muted-foreground">
        <span>Ш</span>
        <Input
          type="number"
          min={20}
          value={zone.width}
          onChange={(e) => onPatch({ width: Number(e.target.value) })}
          className="h-8 w-16 text-xs"
        />
        <span>В</span>
        <Input
          type="number"
          min={20}
          value={zone.height}
          onChange={(e) => onPatch({ height: Number(e.target.value) })}
          className="h-8 w-16 text-xs"
        />
      </div>

      <Button
        size="sm"
        variant="ghost"
        className="ml-auto h-8 px-2 text-xs text-destructive hover:text-destructive"
        onClick={onDelete}
      >
        <Trash2Icon className="size-4" />
        <span className="ml-1.5 hidden sm:inline">Видалити</span>
      </Button>
      <Button
        size="sm"
        variant="ghost"
        className="h-8 px-2 text-xs"
        onClick={onDeselect}
      >
        <XIcon className="size-4" />
      </Button>
    </div>
  );
}
