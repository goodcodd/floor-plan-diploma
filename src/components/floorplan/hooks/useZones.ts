"use client";

import { useEffect, useState } from "react";
import {
  createZone,
  deleteZone,
  listZones,
  updateZone,
} from "@/app/app/_actions/zones";
import type { Zone, ZoneKind } from "@/lib/types";
import { ZONE_KINDS } from "../utils/zoneKinds";

interface UseZonesOptions {
  schemeId: string;
  schemeWidth: number;
  schemeHeight: number;
}

export function useZones({
  schemeId,
  schemeWidth,
  schemeHeight,
}: UseZonesOptions) {
  const [zones, setZones] = useState<Zone[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [zonesError, setZonesError] = useState<string | null>(null);

  // Initial load.
  useEffect(() => {
    let active = true;
    listZones(schemeId).then((r) => {
      if (!active) return;
      if ("error" in r) setZonesError(r.error);
      else setZones(r.data);
    });
    return () => {
      active = false;
    };
  }, [schemeId]);

  /** Adds a zone of the given kind, centred in the scheme. */
  function addZone(kind: ZoneKind) {
    const def = ZONE_KINDS[kind];
    const x = Math.max(0, Math.round(schemeWidth / 2 - def.w / 2));
    const y = Math.max(0, Math.round(schemeHeight / 2 - def.h / 2));
    setZonesError(null);
    void createZone(schemeId, { kind, x, y, width: def.w, height: def.h }).then(
      (r) => {
        if ("error" in r) {
          setZonesError("Не вдалося створити зону.");
        } else {
          setZones((prev) => [...prev, r.data]);
          setSelectedZoneId(r.data.id);
        }
      },
    );
  }

  /** Commits a moved zone (drag end). */
  function moveZone(id: string, x: number, y: number) {
    setZones((prev) => prev.map((z) => (z.id === id ? { ...z, x, y } : z)));
    void updateZone(id, { x, y });
  }

  /** Patches zone fields from the properties panel. */
  function patchZone(id: string, updates: Partial<Zone>) {
    setZones((prev) =>
      prev.map((z) => (z.id === id ? { ...z, ...updates } : z)),
    );
    void updateZone(id, updates);
  }

  /** Deletes a zone (optimistic + rollback). */
  function removeZone(id: string) {
    const snapshot = zones;
    setZones((prev) => prev.filter((z) => z.id !== id));
    setSelectedZoneId((s) => (s === id ? null : s));
    void deleteZone(id).then((r) => {
      if (r && "error" in r) {
        setZones(snapshot);
        setZonesError("Не вдалося видалити зону.");
      }
    });
  }

  return {
    zones,
    selectedZoneId,
    setSelectedZoneId,
    zonesError,
    setZonesError,
    addZone,
    moveZone,
    patchZone,
    removeZone,
  };
}
