"use client";

import type { KonvaEventObject } from "konva/lib/Node";
import {
  CopyIcon,
  DownloadIcon,
  LayoutGridIcon,
  Maximize2Icon,
  PanelRightIcon,
  SparklesIcon,
  Trash2Icon,
  ZapIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { applyAutoLayout } from "@/app/app/_actions/auto-layout";
import { updateHallTablePosition } from "@/app/app/_actions/hall-tables";
import { Button } from "@/components/ui/button";
import type { LayoutConstraints } from "@/lib/ai/types";
import type { Hall, HallTable, Scheme, ZoneKind } from "@/lib/types";
import { AutoLayoutDialog } from "./AutoLayoutDialog";
import { EditorSheet, type SheetTab } from "./EditorSheet";
import { FloatingTableToolbar } from "./FloatingTableToolbar";
import { useAlignmentGuides } from "./hooks/useAlignmentGuides";
import { useCursorBroadcast } from "./hooks/useCursorBroadcast";
import { useEditorHotkeys } from "./hooks/useEditorHotkeys";
import { useFloorPlanTables } from "./hooks/useFloorPlanTables";
import { useStageViewport } from "./hooks/useStageViewport";
import { useZones } from "./hooks/useZones";
import { SchemeSettingsDialog } from "./SchemeSettingsDialog";
import { StageCanvas } from "./StageCanvas";
import {
  excludeOverlapping,
  generateGridLayout,
  type LayoutPattern,
} from "./utils/autoLayout";
import {
  TABLE_FREE_FILL,
  TABLE_FREE_STROKE,
  TABLE_H,
  TABLE_RES_FILL,
  TABLE_RES_STROKE,
  TABLE_W,
} from "./utils/constants";
import { optimizeLayout } from "./utils/optimizeLayout";
import { ZONE_KIND_LIST, ZONE_KINDS } from "./utils/zoneKinds";
import { ZoneEditorBar } from "./ZoneEditorBar";

interface Props {
  hall: Hall;
  scheme: Scheme;
  initialTables: HallTable[];
}

export function FloorPlanEditor({
  hall,
  scheme: initialScheme,
  initialTables,
}: Props) {
  // Scheme dimensions are editable at runtime (resize), so keep them in state.
  const [scheme, setScheme] = useState<Scheme>(initialScheme);

  // ── Viewport ──────────────────────────────────────────────────────────────
  const {
    containerRef,
    stageRef,
    canvasSize,
    stageScale,
    stagePos,
    fitView,
    handleWheel,
    handleStageDragEnd,
  } = useStageViewport({
    schemeWidth: scheme.width,
    schemeHeight: scheme.height,
  });

  // ── Tables ────────────────────────────────────────────────────────────────
  const {
    tables,
    selectedId,
    selectedIds,
    selectOnly,
    toggleInSelection,
    setSelection,
    clearSelection,
    confirmDelete,
    setConfirmDelete,
    sideError,
    setSideError,
    seatsInput,
    setSeatsInput,
    addPending,
    deletePending,
    savePending,
    clearPending,
    draggingIdRef,
    handleAddTable,
    handleDragStart,
    handleDragMove,
    handleDragEnd,
    handleStatusToggle,
    handleSeatsSave,
    handleSeatsAdjust,
    handleSetShape,
    handleRotate,
    handleDelete,
    handleDuplicate,
    handleNudge,
    handleClearAll,
    handleRestore,
  } = useFloorPlanTables({
    schemeId: scheme.id,
    schemeWidth: scheme.width,
    schemeHeight: scheme.height,
    initialTables,
    stageRef,
    canvasSize,
  });

  // ── Zones ─────────────────────────────────────────────────────────────────
  const {
    zones,
    selectedZoneId,
    setSelectedZoneId,
    zonesError,
    addZone,
    moveZone,
    patchZone,
    removeZone,
  } = useZones({
    schemeId: scheme.id,
    schemeWidth: scheme.width,
    schemeHeight: scheme.height,
  });
  const [zoneKind, setZoneKind] = useState<ZoneKind>("stage");
  const selectedZone = zones.find((z) => z.id === selectedZoneId) ?? null;

  // ── Cursors ───────────────────────────────────────────────────────────────
  const { cursors, handleStageCursorMove, hideCursor } = useCursorBroadcast({
    schemeId: scheme.id,
    stageRef,
  });

  // ── Hotkeys ───────────────────────────────────────────────────────────────
  useEditorHotkeys({
    selectedId,
    onDeselect: () => {
      clearSelection();
      setSelectedZoneId(null);
      setConfirmDelete(false);
    },
    onDelete: handleDelete,
    onDuplicate: handleDuplicate,
    onNudge: handleNudge,
  });

  // ── Alignment guides ───────────────────────────────────────────────────────
  const [showGuides, setShowGuides] = useState(true);
  const [snapToGuides, setSnapToGuides] = useState(true);

  const {
    activeGuides,
    getSnapWorldPosition,
    onGuideDragStart,
    onGuideDragEnd,
    getLastSnapAxes,
  } = useAlignmentGuides({
    tables,
    scheme,
    stageScale,
    guidesEnabled: showGuides,
    snapEnabled: snapToGuides,
  });

  // Wrapped drag handlers that integrate alignment guide lifecycle + perfMode.
  function wrappedDragStart(id: string, x: number, y: number) {
    setPerfMode(true); // disable shadows for all tables during drag
    onGuideDragStart(id);
    handleDragStart(id, x, y);
  }
  function wrappedDragEnd(id: string, x: number, y: number) {
    setPerfMode(false); // re-enable shadows once drag is committed
    const snappedAxes = getLastSnapAxes();
    onGuideDragEnd();
    // Alignment snap takes priority: skip grid-snap on axes that were snapped.
    handleDragEnd(id, x, y, { x: !snappedAxes.x, y: !snappedAxes.y });
  }

  // ── Performance mode ─────────────────────────────────────────────────────
  // Set to true while a table is being dragged. Propagated to every TableShape
  // so Konva skips the expensive shadow compositing pass during drag — the
  // biggest GPU cost with many tables. Only 2 React renders per drag:
  // one when drag starts (shadows off) and one when it ends (shadows back on).
  const [perfMode, setPerfMode] = useState(false);

  // ── Optimize layout ───────────────────────────────────────────────────────
  // Calls /api/solve (CP-SAT) to resolve overlaps with minimum displacement.
  const [optimizePending, setOptimizePending] = useState(false);

  async function handleOptimize() {
    if (tables.length === 0 || optimizePending) return;
    setOptimizePending(true);
    setSideError(null);

    try {
      const optimized = await optimizeLayout(
        tables,
        scheme.width,
        scheme.height,
      );

      // 1. Optimistically replace local state and arm INSERT-suppression window.
      handleRestore(optimized);

      // 2. Persist only the tables that actually moved, in parallel.
      //    updateHallTablePosition is a server action — safe to call from a
      //    client component.  Best-effort: realtime UPDATE events reconcile
      //    any partial failures on the next sync.
      const origById = new Map<string, HallTable>(tables.map((t) => [t.id, t]));
      const moved = optimized.filter((t) => {
        const orig = origById.get(t.id);
        return orig !== undefined && (orig.x !== t.x || orig.y !== t.y);
      });

      if (moved.length > 0) {
        void Promise.all(
          moved.map((t) => updateHallTablePosition(t.id, t.x, t.y)),
        );
      }
    } catch (err) {
      setSideError(err instanceof Error ? err.message : "Optimize failed");
    } finally {
      setOptimizePending(false);
    }
  }

  // ── Auto Layout dialog state ──────────────────────────────────────────────
  const [autoLayoutOpen, setAutoLayoutOpen] = useState(false);
  // Live on-canvas ghost preview of the layout the dialog would apply.
  const [ghostPreview, setGhostPreview] = useState<{
    positions: Array<{ x: number; y: number }>;
    width: number;
    height: number;
  } | null>(null);

  // Remembers the last layout the user generated, so an AI-driven regeneration
  // preserves their chosen pattern and table size (the AI only supplies
  // spacing/padding/seats) instead of silently reverting to a plain grid.
  const [lastLayout, setLastLayout] = useState<{
    pattern: LayoutPattern;
    tableWidth: number;
    tableHeight: number;
  }>({ pattern: "grid", tableWidth: TABLE_W, tableHeight: TABLE_H });

  // ── Scheme resize ──────────────────────────────────────────────────────────
  const [schemeOpen, setSchemeOpen] = useState(false);

  function handleSchemeResize(dims: { width: number; height: number }) {
    setScheme((prev) => ({ ...prev, ...dims }));
  }

  // Re-fit the viewport whenever the scheme dimensions change (skip first mount).
  const firstSchemeRef = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refit only on dimension change; fitView identity is unstable by design
  useEffect(() => {
    if (firstSchemeRef.current) {
      firstSchemeRef.current = false;
      return;
    }
    fitView();
  }, [scheme.width, scheme.height]);

  // ── Clear-all confirmation (two-click, self-resetting) ─────────────────────
  const [confirmClear, setConfirmClear] = useState(false);
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleClearClick() {
    if (confirmClear) {
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
      setConfirmClear(false);
      handleClearAll();
      return;
    }
    setConfirmClear(true);
    clearTimerRef.current = setTimeout(() => setConfirmClear(false), 3000);
  }

  // ── AI module: apply suggested constraints by regenerating the layout ──────
  // The ШІ-модуль (thesis §3.4) returns a constraints JSON; applying it re-runs
  // the deterministic generator with the tighter spacing/padding the analysis
  // recommended. Human-in-the-loop: only fires on an explicit user click.
  const [applyPending, setApplyPending] = useState(false);

  async function handleApplyConstraints(constraints: LayoutConstraints) {
    if (applyPending) return;
    setApplyPending(true);
    setSideError(null);

    try {
      // Preserve the user's last-chosen pattern and table size — the AI only
      // adjusts spacing / padding / seats, never the overall arrangement.
      const { pattern, tableWidth, tableHeight } = lastLayout;
      let positions = generateGridLayout({
        schemeWidth: scheme.width,
        schemeHeight: scheme.height,
        tableWidth,
        tableHeight,
        minSpacing: Math.max(0, constraints.minSpacing),
        padding: Math.max(0, constraints.padding),
        pattern,
      });

      // Keep generated tables off the zones (entrance/stage/…).
      if (zones.length > 0) {
        positions = excludeOverlapping(
          positions,
          tableWidth,
          tableHeight,
          zones.map((z) => ({ x: z.x, y: z.y, w: z.width, h: z.height })),
          Math.max(0, constraints.minSpacing),
        );
      }

      if (positions.length === 0) {
        setSideError(
          "За цими обмеженнями жоден стіл не вміщується — спробуйте меншу відстань або відступ.",
        );
        return;
      }

      const result = await applyAutoLayout(scheme.id, {
        positions,
        seats: Math.max(1, Math.min(99, constraints.seats)),
        replaceExisting: constraints.replaceExisting,
        tableWidth,
        tableHeight,
        minSpacing: constraints.minSpacing,
        padding: constraints.padding,
      });

      if ("error" in result) {
        setSideError(result.error);
        return;
      }

      handleRestore(result.data);
    } finally {
      setApplyPending(false);
    }
  }

  // ── Sheet (side panel) state ──────────────────────────────────────────────
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState<SheetTab>("properties");
  const [showGrid, setShowGrid] = useState(true);

  // Auto-open on table selection → jump to Properties tab.
  // Auto-close is intentionally NOT done on deselection (spec requirement).
  useEffect(() => {
    if (selectedId) {
      setSheetOpen(true);
      setSheetTab("properties");
    }
  }, [selectedId]);

  const selectedTable = tables.find((t) => t.id === selectedId) ?? null;

  // ── Capacity stats (live) ──────────────────────────────────────────────────
  const stats = useMemo(() => {
    let seatsTotal = 0;
    let reserved = 0;
    for (const t of tables) {
      seatsTotal += t.seats;
      if (t.status === "reserved") reserved++;
    }
    return {
      count: tables.length,
      seatsTotal,
      reserved,
      free: tables.length - reserved,
    };
  }, [tables]);

  // ── Export the scheme as a PNG ─────────────────────────────────────────────
  // Fits the whole scheme into view first so nothing is clipped, then exports
  // just the scheme rectangle at ~2× its native resolution.
  function handleExportPng() {
    const stage = stageRef.current;
    if (!stage) return;
    fitView(); // updates the stage transform imperatively (synchronous)
    requestAnimationFrame(() => {
      const scale = stage.scaleX() || 1;
      try {
        const uri = stage.toDataURL({
          x: stage.x(),
          y: stage.y(),
          width: scheme.width * scale,
          height: scheme.height * scale,
          pixelRatio: Math.min(4, Math.max(1, 2 / scale)),
        });
        const link = document.createElement("a");
        link.download = `${(scheme.name || "scheme").replace(/\s+/g, "-")}.png`;
        link.href = uri;
        link.click();
      } catch {
        setSideError("Не вдалося експортувати PNG.");
      }
    });
  }

  return (
    <div className="flex h-full flex-col gap-2">
      {/* ── Toolbar ── */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2">
        <Button
          size="sm"
          onClick={() => {
            setSideError(null);
            handleAddTable();
          }}
          disabled={addPending}
        >
          {addPending ? "Adding…" : "+ Add table"}
        </Button>

        {/* Duplicate selected table(s) (Ctrl/Cmd+D) */}
        <Button
          size="sm"
          variant="outline"
          onClick={handleDuplicate}
          disabled={selectedIds.length === 0 || addPending}
          title="Duplicate selected (⌘/Ctrl+D)"
        >
          <CopyIcon className="size-4" />
          <span className="ml-1.5 hidden sm:inline">
            {selectedIds.length > 1
              ? `Duplicate ${selectedIds.length}`
              : "Duplicate"}
          </span>
        </Button>

        <Button
          size="sm"
          variant="outline"
          onClick={() => setAutoLayoutOpen(true)}
        >
          <LayoutGridIcon className="size-4" />
          <span className="ml-1.5">Auto Layout</span>
        </Button>

        {/* CP-SAT solver — resolves overlaps with minimum total displacement */}
        <Button
          size="sm"
          variant="outline"
          onClick={handleOptimize}
          disabled={optimizePending || tables.length === 0}
        >
          <ZapIcon className="size-4" />
          <span className="ml-1.5">
            {optimizePending ? "Optimizing…" : "Optimize layout"}
          </span>
        </Button>

        {/* AI assistant — opens the ШІ-модуль analysis tab (thesis §3.4) */}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setSheetOpen(true);
            setSheetTab("assistant");
          }}
        >
          <SparklesIcon className="size-4" />
          <span className="ml-1.5">AI</span>
        </Button>

        <Button size="sm" variant="outline" onClick={fitView}>
          Fit view
        </Button>

        {/* Scheme size (resize the working area) */}
        <Button
          size="sm"
          variant="outline"
          onClick={() => setSchemeOpen(true)}
          title="Change scheme size"
        >
          <Maximize2Icon className="size-4" />
          <span className="ml-1.5 hidden sm:inline">Size</span>
        </Button>

        {/* Export scheme to PNG */}
        <Button
          size="sm"
          variant="outline"
          onClick={handleExportPng}
          disabled={tables.length === 0}
          title="Export scheme as PNG"
        >
          <DownloadIcon className="size-4" />
          <span className="ml-1.5 hidden sm:inline">PNG</span>
        </Button>

        {/* Clear all tables (two-click confirm) */}
        <Button
          size="sm"
          variant={confirmClear ? "destructive" : "outline"}
          onClick={handleClearClick}
          disabled={tables.length === 0 || clearPending}
          title="Remove all tables"
        >
          <Trash2Icon className="size-4" />
          <span className="ml-1.5 hidden sm:inline">
            {clearPending ? "Clearing…" : confirmClear ? "Clear all?" : "Clear"}
          </span>
        </Button>

        {/* Add zone: pick a kind, then add it centred in the scheme */}
        <div className="flex items-center gap-1">
          <select
            value={zoneKind}
            onChange={(e) => setZoneKind(e.target.value as ZoneKind)}
            className="h-8 rounded-md border border-input bg-transparent px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            aria-label="Тип зони"
          >
            {ZONE_KIND_LIST.map((k) => (
              <option key={k} value={k}>
                {ZONE_KINDS[k].label}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            onClick={() => addZone(zoneKind)}
            title="Add zone"
          >
            + Зона
          </Button>
        </div>

        {/* Grid toggle */}
        <Button
          size="sm"
          variant={showGrid ? "secondary" : "outline"}
          onClick={() => setShowGrid((v) => !v)}
          aria-pressed={showGrid}
        >
          Grid
        </Button>

        {/* Guides toggle */}
        <Button
          size="sm"
          variant={showGuides ? "secondary" : "outline"}
          onClick={() => setShowGuides((v) => !v)}
          aria-pressed={showGuides}
        >
          Guides
        </Button>

        {/* Snap toggle */}
        <Button
          size="sm"
          variant={snapToGuides ? "secondary" : "outline"}
          onClick={() => setSnapToGuides((v) => !v)}
          aria-pressed={snapToGuides}
        >
          Snap
        </Button>

        {/* ── Group-selection actions (2+ selected) ── */}
        {selectedIds.length > 1 && (
          <div className="flex items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2 py-1 text-xs">
            <span className="font-semibold">{selectedIds.length} вибрано</span>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={handleDuplicate}
              disabled={addPending}
            >
              Дублювати
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs text-destructive hover:text-destructive"
              onClick={handleDelete}
              disabled={deletePending}
            >
              Видалити
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={clearSelection}
            >
              Зняти
            </Button>
          </div>
        )}

        {sideError && <p className="text-xs text-destructive">{sideError}</p>}

        {/* ── Status legend ── */}
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-sm"
              style={{
                background: TABLE_FREE_FILL,
                border: `1.5px solid ${TABLE_FREE_STROKE}`,
              }}
            />
            Free
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-sm"
              style={{
                background: TABLE_RES_FILL,
                border: `1.5px solid ${TABLE_RES_STROKE}`,
              }}
            />
            Reserved
          </span>
        </div>

        {/* ── Capacity readout ── */}
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-2 py-1 text-xs text-muted-foreground">
          <span>
            <span className="font-semibold text-foreground">{stats.count}</span>{" "}
            столів
          </span>
          <span className="text-border">·</span>
          <span>
            <span className="font-semibold text-foreground">
              {stats.seatsTotal}
            </span>{" "}
            місць
          </span>
          <span className="text-border">·</span>
          <span className="text-green-600 dark:text-green-400">
            {stats.free} вільн.
          </span>
          <span className="text-amber-600 dark:text-amber-400">
            {stats.reserved} зайн.
          </span>
        </div>

        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={() => setSheetOpen((prev) => !prev)}
          aria-label="Toggle panel"
        >
          <PanelRightIcon className="size-4" />
          <span className="ml-1.5 hidden sm:inline">Panel</span>
        </Button>
      </div>

      {/* ── Zone editor bar (when a zone is selected) ── */}
      {selectedZone && (
        <ZoneEditorBar
          zone={selectedZone}
          onPatch={(updates) => patchZone(selectedZone.id, updates)}
          onDelete={() => removeZone(selectedZone.id)}
          onDeselect={() => setSelectedZoneId(null)}
        />
      )}

      {zonesError && (
        <p className="shrink-0 px-1 text-xs text-destructive">{zonesError}</p>
      )}

      {/* ── Canvas ── */}
      <div className="min-h-0 flex-1">
        <StageCanvas
          scheme={scheme}
          tables={tables}
          selectedIds={selectedIds}
          zones={zones}
          selectedZoneId={selectedZoneId}
          onZoneSelect={(id) => {
            // Selecting a zone clears any table selection (and vice versa).
            clearSelection();
            setConfirmDelete(false);
            setSelectedZoneId(id);
          }}
          onZoneDragEnd={moveZone}
          canvasSize={canvasSize}
          stageScale={stageScale}
          stagePos={stagePos}
          stageRef={stageRef}
          containerRef={containerRef}
          cursors={cursors}
          showGrid={showGrid}
          perfMode={perfMode}
          draggedIdRef={draggingIdRef}
          onWheel={handleWheel}
          onStageDragEnd={handleStageDragEnd}
          onMouseMove={handleStageCursorMove}
          onPointerLeave={hideCursor}
          onStageClick={(e: KonvaEventObject<MouseEvent>) => {
            if (e.target === stageRef.current) {
              clearSelection();
              setSelectedZoneId(null);
              setConfirmDelete(false);
            }
          }}
          onTableSelect={(id, additive) => {
            if (additive) toggleInSelection(id);
            else selectOnly(id);
            setSelectedZoneId(null);
            setConfirmDelete(false);
            setSideError(null);
          }}
          onMarqueeSelect={(ids) => {
            setSelection(ids);
            setSelectedZoneId(null);
            setConfirmDelete(false);
            setSideError(null);
          }}
          onDragStart={wrappedDragStart}
          onDragMove={handleDragMove}
          onDragEnd={wrappedDragEnd}
          guides={activeGuides}
          snapDragPosition={showGuides ? getSnapWorldPosition : undefined}
          ghost={ghostPreview}
          floatingToolbar={
            selectedTable ? (
              <FloatingTableToolbar
                key={selectedTable.id}
                table={selectedTable}
                stageRef={stageRef}
                containerRef={containerRef}
                savePending={savePending}
                deletePending={deletePending}
                onStatusToggle={handleStatusToggle}
                onSeatsAdjust={handleSeatsAdjust}
                onDelete={handleDelete}
                onOpenDetails={() => {
                  setSheetOpen(true);
                  setSheetTab("properties");
                }}
              />
            ) : null
          }
        />
      </div>

      {/* ── Side panel (Sheet) ── */}
      <EditorSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        activeTab={sheetTab}
        onTabChange={setSheetTab}
        schemeId={scheme.id}
        establishmentId={hall.establishment_id}
        selectedTable={selectedTable}
        sideError={sideError}
        seatsInput={seatsInput}
        savePending={savePending}
        deletePending={deletePending}
        confirmDelete={confirmDelete}
        onStatusToggle={handleStatusToggle}
        onSeatsSave={handleSeatsSave}
        onSeatsChange={setSeatsInput}
        onSetShape={handleSetShape}
        onRotate={handleRotate}
        onDelete={handleDelete}
        onConfirmDeleteChange={setConfirmDelete}
        onRestore={handleRestore}
        onApplyConstraints={handleApplyConstraints}
        applyPending={applyPending}
      />

      {/* ── Auto Layout dialog ── */}
      <AutoLayoutDialog
        open={autoLayoutOpen}
        onOpenChange={setAutoLayoutOpen}
        scheme={scheme}
        onApply={handleRestore}
        onGenerated={setLastLayout}
        existingTables={tables}
        zones={zones}
        onPreviewChange={setGhostPreview}
      />

      {/* ── Scheme size dialog ── */}
      <SchemeSettingsDialog
        open={schemeOpen}
        onOpenChange={setSchemeOpen}
        scheme={scheme}
        tableCount={tables.length}
        onApply={handleSchemeResize}
      />
    </div>
  );
}
