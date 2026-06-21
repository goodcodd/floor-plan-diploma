import type { ZoneKind } from "@/lib/types";

/** Display metadata + default size for each zone kind. */
export const ZONE_KINDS: Record<
  ZoneKind,
  { label: string; color: string; w: number; h: number }
> = {
  generic: { label: "Зона", color: "#94a3b8", w: 200, h: 150 },
  entrance: { label: "Вхід", color: "#22c55e", w: 160, h: 100 },
  stage: { label: "Сцена", color: "#a855f7", w: 320, h: 140 },
  dancefloor: { label: "Танцпол", color: "#f59e0b", w: 260, h: 200 },
  bar: { label: "Бар", color: "#0ea5e9", w: 200, h: 90 },
  kitchen: { label: "Кухня", color: "#ef4444", w: 200, h: 140 },
  blocked: { label: "Недоступно", color: "#64748b", w: 160, h: 120 },
};

export const ZONE_KIND_LIST = Object.keys(ZONE_KINDS) as ZoneKind[];

/** Resolved display colour for a zone (explicit override or kind default). */
export function zoneColor(kind: ZoneKind, override?: string | null): string {
  return override ?? ZONE_KINDS[kind].color;
}

/** Default label shown when a zone has no custom name. */
export function zoneLabel(kind: ZoneKind, name?: string | null): string {
  return name && name.trim() !== "" ? name : ZONE_KINDS[kind].label;
}
