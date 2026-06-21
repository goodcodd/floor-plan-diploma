"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { applyAutoLayout } from "@/app/app/_actions/auto-layout";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { HallTable, Scheme, Zone } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  excludeOverlapping,
  generateGridLayout,
  type LayoutPattern,
  maxTablesFor,
} from "./utils/autoLayout";
import { GRID, SCHEME_PAD, TABLE_H, TABLE_W } from "./utils/constants";
import { tableH, tableW } from "./utils/editorUtils";

interface AutoLayoutDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scheme: Scheme;
  /**
   * Called with the freshly-inserted tables once the server action succeeds.
   * The editor replaces its local table state with this array so it reflects
   * the new layout before the realtime events arrive.
   */
  onApply: (newTables: HallTable[]) => void;
  /**
   * Reports the layout parameters that were just applied so the editor can
   * remember them — e.g. so an AI-driven regeneration preserves the chosen
   * pattern and table size instead of falling back to a plain grid.
   */
  onGenerated?: (info: {
    pattern: LayoutPattern;
    tableWidth: number;
    tableHeight: number;
  }) => void;
  /** Existing tables — used for the "place around" mode and ghost overlap. */
  existingTables: HallTable[];
  /** Zones to keep clear (entrance/stage/…) — always avoided by generation. */
  zones: Zone[];
  /** Reports the live preview positions so the editor can draw a canvas ghost. */
  onPreviewChange?: (
    preview: {
      positions: Array<{ x: number; y: number }>;
      width: number;
      height: number;
    } | null,
  ) => void;
}

const PATTERNS: { value: LayoutPattern; label: string; hint: string }[] = [
  { value: "grid", label: "Сітка", hint: "Щільна центрована сітка" },
  { value: "rows", label: "Ряди", hint: "Ряди з проходами між парами" },
  {
    value: "perimeter",
    label: "Периметр",
    hint: "Столи по стінах, центр вільний",
  },
];

export function AutoLayoutDialog({
  open,
  onOpenChange,
  scheme,
  onApply,
  onGenerated,
  existingTables,
  zones,
  onPreviewChange,
}: AutoLayoutDialogProps) {
  // ── Form state ──────────────────────────────────────────────────────────────
  const [pattern, setPattern] = useState<LayoutPattern>("grid");
  const [tableWidth, setTableWidth] = useState(TABLE_W);
  const [tableHeight, setTableHeight] = useState(TABLE_H);
  const [seats, setSeats] = useState(2);
  const [minSpacing, setMinSpacing] = useState(GRID);
  const [padding, setPadding] = useState(SCHEME_PAD);
  const [replaceExisting, setReplaceExisting] = useState(true);
  // When on: keep existing tables and only fill the free space around them.
  const [placeAround, setPlaceAround] = useState(false);
  // Empty string → "auto" (fill the maximum the pattern allows).
  const [countInput, setCountInput] = useState("");
  // Optional capacity target: seat N guests → derive the table count.
  const [guestsInput, setGuestsInput] = useState("");

  const [serverError, setServerError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Shared params for both the max-hint and the live preview.
  const baseParams = useMemo(
    () => ({
      schemeWidth: scheme.width,
      schemeHeight: scheme.height,
      tableWidth: Math.max(1, tableWidth),
      tableHeight: Math.max(1, tableHeight),
      minSpacing: Math.max(0, minSpacing),
      padding: Math.max(0, padding),
      pattern,
    }),
    [
      scheme.width,
      scheme.height,
      tableWidth,
      tableHeight,
      minSpacing,
      padding,
      pattern,
    ],
  );

  const maxCount = useMemo(() => maxTablesFor(baseParams), [baseParams]);

  const safeSeats = Math.max(1, seats);

  // Effective table-count cap: a guest target (ceil(guests/seats)) wins over the
  // explicit count; otherwise the explicit count; otherwise unbounded (auto).
  const parsedCount = useMemo(() => {
    const guests = parseInt(guestsInput, 10);
    if (Number.isFinite(guests) && guests > 0) {
      return Math.ceil(guests / safeSeats);
    }
    const n = parseInt(countInput, 10);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  }, [countInput, guestsInput, safeSeats]);

  // Obstacles for the "place around" mode: existing tables' rects.
  const obstacles = useMemo(
    () =>
      existingTables.map((t) => ({
        x: t.x,
        y: t.y,
        w: tableW(t),
        h: tableH(t),
      })),
    [existingTables],
  );

  // Zone rects are ALWAYS avoided (don't place tables on the stage/entrance).
  const zoneObstacles = useMemo(
    () => zones.map((z) => ({ x: z.x, y: z.y, w: z.width, h: z.height })),
    [zones],
  );

  // ── Live preview (pure, allocation-only) ────────────────────────────────────
  const previewPositions = useMemo(() => {
    let pos = generateGridLayout({ ...baseParams, maxTables: parsedCount });
    const spacing = Math.max(0, minSpacing);
    if (zoneObstacles.length > 0) {
      pos = excludeOverlapping(
        pos,
        baseParams.tableWidth,
        baseParams.tableHeight,
        zoneObstacles,
        spacing,
      );
    }
    if (placeAround) {
      pos = excludeOverlapping(
        pos,
        baseParams.tableWidth,
        baseParams.tableHeight,
        obstacles,
        spacing,
      );
    }
    return pos;
  }, [
    baseParams,
    parsedCount,
    placeAround,
    obstacles,
    zoneObstacles,
    minSpacing,
  ]);

  // Report the preview upward so the editor can draw the on-canvas ghost.
  // Cleared when the dialog closes or unmounts.
  useEffect(() => {
    if (!open) {
      onPreviewChange?.(null);
      return;
    }
    onPreviewChange?.({
      positions: previewPositions,
      width: baseParams.tableWidth,
      height: baseParams.tableHeight,
    });
    return () => onPreviewChange?.(null);
  }, [
    open,
    previewPositions,
    baseParams.tableWidth,
    baseParams.tableHeight,
    onPreviewChange,
  ]);

  // ── Handlers ───────────────────────────────────────────────────────────────

  function handleOpenChange(next: boolean) {
    if (pending) return;
    setServerError(null);
    onOpenChange(next);
  }

  function handleGenerate() {
    if (previewPositions.length === 0) return;
    setServerError(null);
    startTransition(async () => {
      const result = await applyAutoLayout(scheme.id, {
        positions: previewPositions,
        seats: Math.max(1, Math.min(99, seats)),
        // "Place around" keeps the existing tables and appends into free space.
        replaceExisting: placeAround ? false : replaceExisting,
        tableWidth,
        tableHeight,
        minSpacing,
        padding,
      });
      if ("error" in result) {
        setServerError(result.error);
        return;
      }
      onGenerated?.({ pattern, tableWidth, tableHeight });
      onApply(result.data);
      onOpenChange(false);
    });
  }

  const canGenerate = previewPositions.length > 0 && !pending;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Auto Layout</DialogTitle>
          <DialogDescription>
            Автоматично розставити столи. Схема: {scheme.width} ×{" "}
            {scheme.height} px.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 py-1">
          {/* ── Pattern picker ── */}
          <div className="space-y-1.5">
            <Label>Схема розміщення</Label>
            <div className="grid grid-cols-3 gap-1.5">
              {PATTERNS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setPattern(p.value)}
                  disabled={pending}
                  title={p.hint}
                  className={cn(
                    "rounded-md border px-2 py-1.5 text-xs font-medium transition-colors disabled:opacity-50",
                    pattern === p.value
                      ? "border-primary bg-primary/10 text-foreground"
                      : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {PATTERNS.find((p) => p.value === pattern)?.hint}
            </p>
          </div>

          {/* ── Table dimensions ── */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="al-width">Ширина столу (px)</Label>
              <Input
                id="al-width"
                type="number"
                min={1}
                value={tableWidth}
                onChange={(e) => setTableWidth(Number(e.target.value))}
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="al-height">Висота столу (px)</Label>
              <Input
                id="al-height"
                type="number"
                min={1}
                value={tableHeight}
                onChange={(e) => setTableHeight(Number(e.target.value))}
                disabled={pending}
              />
            </div>
          </div>

          {/* ── Seats + count ── */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="al-seats">Місць за столом</Label>
              <Input
                id="al-seats"
                type="number"
                min={1}
                max={99}
                value={seats}
                onChange={(e) => setSeats(Number(e.target.value))}
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="al-count">Кількість столів</Label>
              <Input
                id="al-count"
                type="number"
                min={1}
                max={maxCount}
                placeholder={`Авто (max ${maxCount})`}
                value={countInput}
                onChange={(e) => setCountInput(e.target.value)}
                disabled={pending || guestsInput.trim() !== ""}
              />
            </div>
          </div>

          {/* ── Capacity target (guests) ── */}
          <div className="space-y-1.5">
            <Label htmlFor="al-guests">Розсадити гостей (необов'язково)</Label>
            <Input
              id="al-guests"
              type="number"
              min={1}
              placeholder="напр. 120 — підбере кількість столів"
              value={guestsInput}
              onChange={(e) => setGuestsInput(e.target.value)}
              disabled={pending}
            />
            {guestsInput.trim() !== "" && parsedCount != null && (
              <p className="text-[11px] text-muted-foreground">
                ≈ {parsedCount} стіл(ів) × {safeSeats} місць.
              </p>
            )}
          </div>

          {/* ── Spacing + padding ── */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="al-spacing">Відстань (px)</Label>
              <Input
                id="al-spacing"
                type="number"
                min={0}
                value={minSpacing}
                onChange={(e) => setMinSpacing(Number(e.target.value))}
                disabled={pending}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="al-padding">Відступ від країв (px)</Label>
              <Input
                id="al-padding"
                type="number"
                min={0}
                value={padding}
                onChange={(e) => setPadding(Number(e.target.value))}
                disabled={pending}
              />
            </div>
          </div>

          {/* ── Place-around toggle ── */}
          <label className="flex cursor-pointer items-center gap-2 text-sm select-none">
            <input
              type="checkbox"
              checked={placeAround}
              onChange={(e) => setPlaceAround(e.target.checked)}
              disabled={pending || existingTables.length === 0}
              className="size-4 rounded border border-input accent-primary"
            />
            Додати у вільні місця (не чіпати наявні)
          </label>

          {/* ── Replace toggle (disabled when placing around) ── */}
          <label
            className={cn(
              "flex items-center gap-2 text-sm select-none",
              placeAround ? "cursor-not-allowed opacity-50" : "cursor-pointer",
            )}
          >
            <input
              type="checkbox"
              checked={replaceExisting && !placeAround}
              onChange={(e) => setReplaceExisting(e.target.checked)}
              disabled={pending || placeAround}
              className="size-4 rounded border border-input accent-primary"
            />
            Замінити наявні столи
          </label>

          {/* ── Live preview ── */}
          <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
            {previewPositions.length === 0 ? (
              <span className="text-destructive">
                Жоден стіл не вміщується — зменшіть відстань або відступ.
              </span>
            ) : (
              <span className="text-muted-foreground">
                Буде розміщено{" "}
                <span className="font-semibold text-foreground">
                  {previewPositions.length}
                </span>{" "}
                {parsedCount != null && parsedCount > maxCount
                  ? `(макс. ${maxCount} за цих налаштувань)`
                  : "стіл(ів)"}
                .
              </span>
            )}
          </div>

          {serverError && (
            <p className="text-sm text-destructive">{serverError}</p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={pending}
          >
            Скасувати
          </Button>
          <Button onClick={handleGenerate} disabled={!canGenerate}>
            {pending ? "Генерація…" : "Згенерувати"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
