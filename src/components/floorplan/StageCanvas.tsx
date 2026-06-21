"use client";

import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import {
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Layer, Rect, Stage } from "react-konva";
import { RealtimeAvatarStack } from "@/components/realtime-avatar-stack";
import type { CursorEventPayload } from "@/components/realtime-cursors/use-realtime-cursors";
import type { HallTable, Scheme, Zone } from "@/lib/types";
import { AlignmentGuides } from "./shapes/AlignmentGuides";
import { GridLines } from "./shapes/GridLines";
import { RemoteCursor } from "./shapes/RemoteCursor";
import { TableShape } from "./shapes/TableShape";
import { TableTooltip } from "./shapes/TableTooltip";
import { ZoneShape } from "./shapes/ZoneShape";
import type { GuideLineSpec } from "./utils/alignmentGuides";
import {
  LOD_THRESHOLD,
  TABLE_H,
  TABLE_W,
  TOOLTIP_SHOW_DELAY_MS,
} from "./utils/constants";
import { screenToWorld, tableH, tableW } from "./utils/editorUtils";

// ── TableShapeRow ──────────────────────────────────────────────────────────────
//
// A memo'd wrapper around TableShape that provides stable callback identities.
//
// Problem: tables.map() creates new arrow functions on every StageCanvas render,
// defeating React.memo on TableShape — any state change (hover, hoveredTableId,
// showDetail flip) would re-render all N table components.
//
// Solution:
//   • cbRef     — stores the latest parent callbacks; updated each render without
//                 triggering a re-render (a mutable ref, not state).
//   • idRef     — stores the latest table.id (shouldn't change, stays in sync).
//   • h.current — a single handler object created once on mount. Each handler
//                 closes over cbRef/idRef so it always calls the current version.
//   • Custom comparator — skips re-render when neither the table data, selection
//                         state, perfMode, showDetail, nor dragBoundFunc changed.
//                         Callbacks are excluded — always current via cbRef.

interface TableRowProps {
  table: HallTable;
  isSelected: boolean;
  perfMode: boolean;
  /** True when stage scale is at or above LOD_THRESHOLD. */
  showDetail: boolean;
  /** Stable reference (useMemo in StageCanvas). */
  dragBoundFunc: (pos: { x: number; y: number }) => { x: number; y: number };
  onTableSelect: (id: string, additive: boolean) => void;
  onDragStart: (id: string, x: number, y: number) => void;
  onDragMove: (id: string, x: number, y: number) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  /** Called with (tableId, isHovered). Parent uses functional-update to avoid stale clear. */
  onHoveredChange: (id: string, hovered: boolean) => void;
}

const TableShapeRow = memo(
  function TableShapeRow({
    table,
    isSelected,
    perfMode,
    showDetail,
    dragBoundFunc,
    onTableSelect,
    onDragStart,
    onDragMove,
    onDragEnd,
    onHoveredChange,
  }: TableRowProps) {
    // Always-current callback ref — no re-render on update.
    const cbRef = useRef({
      onTableSelect,
      onDragStart,
      onDragMove,
      onDragEnd,
      onHoveredChange,
    });
    cbRef.current = {
      onTableSelect,
      onDragStart,
      onDragMove,
      onDragEnd,
      onHoveredChange,
    };

    // Always-current table id ref (shouldn't change, but stay safe).
    const idRef = useRef(table.id);
    idRef.current = table.id;

    // Stable handler object: created once per row on mount, never replaced.
    // Each handler reads the latest version of everything through refs.
    const h = useRef<{
      onSelect: (additive: boolean) => void;
      onDragStart: (x: number, y: number) => void;
      onDragMove: (x: number, y: number) => void;
      onDragEnd: (x: number, y: number) => void;
      onHoverChange: (hovered: boolean) => void;
    } | null>(null);
    if (!h.current) {
      h.current = {
        onSelect: (additive) =>
          cbRef.current.onTableSelect(idRef.current, additive),
        onDragStart: (x, y) => cbRef.current.onDragStart(idRef.current, x, y),
        onDragMove: (x, y) => cbRef.current.onDragMove(idRef.current, x, y),
        onDragEnd: (x, y) => cbRef.current.onDragEnd(idRef.current, x, y),
        onHoverChange: (hovered) =>
          cbRef.current.onHoveredChange(idRef.current, hovered),
      };
    }

    return (
      <TableShape
        table={table}
        isSelected={isSelected}
        perfMode={perfMode}
        showDetail={showDetail}
        dragBoundFunc={dragBoundFunc}
        onSelect={h.current.onSelect}
        onDragStart={h.current.onDragStart}
        onDragMove={h.current.onDragMove}
        onDragEnd={h.current.onDragEnd}
        onHoverChange={h.current.onHoverChange}
      />
    );
  },
  // Custom comparator — intentionally excludes callbacks (handled via refs).
  // dragBoundFunc is stable (useMemo in parent), so safe to compare by ref.
  // showDetail is a boolean; it re-renders all tables only when LOD flips.
  (prev, next) =>
    prev.table === next.table &&
    prev.isSelected === next.isSelected &&
    prev.perfMode === next.perfMode &&
    prev.showDetail === next.showDetail &&
    prev.dragBoundFunc === next.dragBoundFunc,
);

// ── StageCanvas ────────────────────────────────────────────────────────────────

interface StageCanvasProps {
  scheme: Scheme;
  tables: HallTable[];
  selectedIds: string[];
  zones: Zone[];
  selectedZoneId: string | null;
  onZoneSelect: (id: string) => void;
  onZoneDragEnd: (id: string, x: number, y: number) => void;
  canvasSize: { width: number; height: number };
  stageScale: number;
  /** Stage pan offset in screen pixels. Updated after each pan drag ends and after fitView. */
  stagePos: { x: number; y: number };
  stageRef: RefObject<Konva.Stage | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  cursors: Record<string | number, CursorEventPayload>;
  showGrid: boolean;
  /**
   * When true the editor is in a performance-sensitive state (a table is being
   * dragged). Propagated to every TableShapeRow so shadows can be disabled.
   */
  perfMode: boolean;
  /** Ref to the currently dragged table id. That table is never culled. */
  draggedIdRef: RefObject<string | null>;
  onStageClick: (e: KonvaEventObject<MouseEvent>) => void;
  onWheel: (e: KonvaEventObject<WheelEvent>) => void;
  /** Called when the stage finishes a native pan drag. */
  onStageDragEnd: () => void;
  onMouseMove: () => void;
  onPointerLeave: () => void;
  onTableSelect: (id: string, additive: boolean) => void;
  /** Marquee (rubber-band) selection result — the enclosed table ids. */
  onMarqueeSelect: (ids: string[]) => void;
  onDragStart: (id: string, x: number, y: number) => void;
  onDragMove: (id: string, x: number, y: number) => void;
  onDragEnd: (id: string, x: number, y: number) => void;
  floatingToolbar?: ReactNode;
  guides: GuideLineSpec[];
  snapDragPosition?: (
    worldX: number,
    worldY: number,
  ) => { x: number; y: number };
  /** Translucent Auto-Layout preview (ghost) drawn before applying. */
  ghost?: {
    positions: Array<{ x: number; y: number }>;
    width: number;
    height: number;
  } | null;
}

export function StageCanvas({
  scheme,
  tables,
  selectedIds,
  zones,
  selectedZoneId,
  onZoneSelect,
  onZoneDragEnd,
  canvasSize,
  stageScale,
  stagePos,
  stageRef,
  containerRef,
  cursors,
  showGrid,
  perfMode,
  draggedIdRef,
  onStageClick,
  onWheel,
  onStageDragEnd,
  onMouseMove,
  onPointerLeave,
  onTableSelect,
  onMarqueeSelect,
  onDragStart,
  onDragMove,
  onDragEnd,
  floatingToolbar,
  guides,
  snapDragPosition,
  ghost,
}: StageCanvasProps) {
  // ── Tooltip state ─────────────────────────────────────────────────────────
  const [hoveredTableId, setHoveredTableId] = useState<string | null>(null);
  const hoveredTable = tables.find((t) => t.id === hoveredTableId) ?? null;

  // Pending show timer — cancelled on leave so transient hover events that are
  // shorter than TOOLTIP_SHOW_DELAY_MS never reach setHoveredTableId at all,
  // preventing overlay layer redraws when the mouse slides across table edges.
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tracks which table the mouse is PHYSICALLY over right now (synchronous).
  // Updated in the leave handler BEFORE any state update so the timer callback
  // can check it at React commit time even if the scheduler reorders updates.
  const pendingHoverIdRef = useRef<string | null>(null);

  // Stable hover handler — debounces show, instant-hides.
  //
  // Race condition that caused flicker on "previous" tables:
  //   1. Timer fires at t=150 → schedules setHoveredTableId('A') (low-priority)
  //   2. onMouseLeave fires at t=152 → schedules setHoveredTableId(null) (high-priority)
  //   3. React commits null first (user-event priority)
  //   4. React commits the timer update last → tooltip appears on already-left table!
  //
  // Fix: use a functional update in the timer callback so the ref is read at
  // React's COMMIT time, not at the time setTimeout fires. By then the leave
  // handler has already set pendingHoverIdRef to null synchronously, so the
  // check fails and the tooltip never shows for a table the mouse has left.
  const handleHoveredChange = useCallback((id: string, hovered: boolean) => {
    if (hovered) {
      pendingHoverIdRef.current = id;
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
      showTimerRef.current = setTimeout(() => {
        showTimerRef.current = null;
        // Functional update: pendingHoverIdRef is read at React commit time.
        // If the mouse has left (ref cleared by leave handler) before React
        // commits this update, the check fails and hoveredTableId stays as-is.
        setHoveredTableId((prev) =>
          pendingHoverIdRef.current === id ? id : prev,
        );
      }, TOOLTIP_SHOW_DELAY_MS);
    } else {
      // Clear the ref synchronously FIRST — before scheduling any state update —
      // so the timer's functional update sees null at React commit time.
      if (pendingHoverIdRef.current === id) pendingHoverIdRef.current = null;
      if (showTimerRef.current) {
        clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
      setHoveredTableId((prev) => (prev === id ? null : prev));
    }
  }, []);

  // ── LOD — level-of-detail flag ─────────────────────────────────────────────
  // Computed once per stageScale update (debounced to ~100 ms) and passed to
  // every TableShapeRow as a boolean. The memo comparator only invalidates
  // when this boolean flips, not on every intermediate scale value — so
  // zooming smoothly through the threshold triggers exactly 1 full re-render
  // of all table nodes (to add or remove their Circle/Text sub-shapes) rather
  // than N re-renders on every wheel tick.
  const showDetail = stageScale >= LOD_THRESHOLD;

  // ── Viewport culling ────────────────────────────────────────────────────────
  //
  // Filters tables to only those whose AABB overlaps the visible viewport
  // (in world/scheme coordinates). Tables outside the viewport contribute zero
  // visual pixels but still traverse the Konva scene graph on every layer
  // redraw — culling them removes O(n_offscreen) traversal cost.
  //
  // stagePos is updated after each pan drag ends and after fitView, so this
  // memo does NOT re-run on every drag frame — only when the pan settles.
  // stageScale is debounced 100 ms, so it also doesn't fire per wheel tick.
  //
  // Buffer: one TABLE_W / TABLE_H extra on each side so shapes pop in before
  // the viewport edge reaches them during normal pan.
  //
  // The dragged table and the selected table are always included:
  //   • dragged  — its Konva position moves but React state doesn't update
  //                during the drag, so it would incorrectly appear outside
  //                the viewport while being dragged toward the edge.
  //   • selected — the floating toolbar is DOM-positioned relative to the
  //                selected table; culling it would cause the toolbar to vanish.
  const visibleTables = useMemo(() => {
    const scale = stageScale;
    const sx = stagePos.x;
    const sy = stagePos.y;

    // Viewport rect in world (scheme) coordinates, expanded by one table unit.
    const bufX = TABLE_W;
    const bufY = TABLE_H;
    const vx = -sx / scale - bufX;
    const vy = -sy / scale - bufY;
    const vx2 = -sx / scale + canvasSize.width / scale + bufX;
    const vy2 = -sy / scale + canvasSize.height / scale + bufY;

    const draggedId = draggedIdRef.current;
    const selectedSet = new Set(selectedIds);

    return tables.filter((t) => {
      if (t.id === draggedId || selectedSet.has(t.id)) return true;
      // AABB overlap: [t.x, t.x+TABLE_W] ∩ [vx, vx2] and [t.y, t.y+TABLE_H] ∩ [vy, vy2]
      return t.x + TABLE_W > vx && t.x < vx2 && t.y + TABLE_H > vy && t.y < vy2;
    });
  }, [tables, stageScale, stagePos, canvasSize, selectedIds, draggedIdRef]);

  // ── Alignment snap — stable dragBoundFunc ─────────────────────────────────
  //
  // snapDragPosition is recreated by useAlignmentGuides whenever stageScale /
  // guidesEnabled / snapEnabled changes. Storing it in a ref and reading from
  // inside a stable useMemo(() => fn, []) keeps the dragBoundFunc reference
  // constant, so the TableShapeRow custom comparator always passes on that
  // prop and skips re-renders caused by scale changes.
  const snapRef = useRef(snapDragPosition);
  snapRef.current = snapDragPosition;

  const dragBoundFunc = useMemo(() => {
    return (absPos: { x: number; y: number }) => {
      const snap = snapRef.current;
      if (!snap) return absPos;
      const stage = stageRef.current;
      if (!stage) return absPos;
      const tf = stage.getAbsoluteTransform();
      const world = tf.copy().invert().point(absPos);
      const snapped = snap(world.x, world.y);
      return tf.point(snapped);
    };
  }, []);

  // ── Marquee (rubber-band) selection ─────────────────────────────────────────
  // Hold Shift and drag on empty canvas to box-select. While Shift is held the
  // stage's own pan-drag is disabled so the gesture starts a marquee instead.
  const [shiftHeld, setShiftHeld] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftHeld(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const [marquee, setMarquee] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const marqueeStartRef = useRef<{ x: number; y: number } | null>(null);
  // Set true right after a marquee so the trailing stage `click` doesn't clear it.
  const suppressClickRef = useRef(false);

  function marqueeWorld(): { x: number; y: number } | null {
    const stage = stageRef.current;
    const p = stage?.getPointerPosition();
    return stage && p ? screenToWorld(stage, p) : null;
  }

  function handleStageMouseDown(e: KonvaEventObject<MouseEvent>) {
    if (!shiftHeld || e.target !== stageRef.current) return;
    const w = marqueeWorld();
    if (!w) return;
    marqueeStartRef.current = w;
    setMarquee({ x: w.x, y: w.y, w: 0, h: 0 });
  }

  function handleStageMouseMove() {
    onMouseMove(); // existing cursor broadcast
    const start = marqueeStartRef.current;
    if (!start) return;
    const w = marqueeWorld();
    if (!w) return;
    setMarquee({
      x: Math.min(start.x, w.x),
      y: Math.min(start.y, w.y),
      w: Math.abs(w.x - start.x),
      h: Math.abs(w.y - start.y),
    });
  }

  function handleStageMouseUp() {
    const m = marquee;
    const start = marqueeStartRef.current;
    marqueeStartRef.current = null;
    if (!start || !m) return;
    setMarquee(null);
    if (m.w < 4 && m.h < 4) return; // tiny drag → treat as a click
    const ids = tables
      .filter((t) => {
        const tw = tableW(t);
        const th = tableH(t);
        return (
          t.x < m.x + m.w && t.x + tw > m.x && t.y < m.y + m.h && t.y + th > m.y
        );
      })
      .map((t) => t.id);
    suppressClickRef.current = true;
    onMarqueeSelect(ids);
  }

  function handleStageClickInternal(e: KonvaEventObject<MouseEvent>) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onStageClick(e);
  }

  return (
    <div
      ref={containerRef}
      className="relative h-full overflow-hidden rounded-lg border bg-slate-100/80 dark:bg-slate-800/60"
      onPointerLeave={onPointerLeave}
    >
      {/* Who's online — top-right overlay */}
      <div className="absolute right-3 top-3 z-40">
        <RealtimeAvatarStack roomName={`presence:${scheme.id}`} />
      </div>

      {/* Empty-state hint */}
      {tables.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <p className="rounded-md bg-background/80 px-4 py-2 text-sm text-muted-foreground shadow-sm">
            No tables yet — click "+ Add table" to start.
          </p>
        </div>
      )}

      <Stage
        ref={stageRef}
        width={canvasSize.width}
        height={canvasSize.height}
        draggable={!shiftHeld}
        onWheel={onWheel}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onClick={handleStageClickInternal}
        onDragEnd={onStageDragEnd}
      >
        {/*
         * ── Layer 1: Background (static) ───────────────────────────────────
         *
         * Contains only the scheme boundary Rect and the grid overlay.
         * listening={false} means Konva never builds a hit canvas for this
         * layer, and — more importantly — this layer is NOT redrawn when a
         * table is dragged. Only the tables layer below receives dirty marks
         * during drag, so the expensive scheme Rect shadow (shadowBlur=18)
         * and the grid Shape are skipped entirely on every drag frame.
         *
         * This layer redraws only during pan/zoom (unavoidable: all layers
         * redraw when the stage transform changes). With GridLines collapsed
         * to a single Shape, that redraw costs 2 canvas stroke() calls.
         */}
        <Layer listening={false}>
          <Rect
            x={0}
            y={0}
            width={scheme.width}
            height={scheme.height}
            fill="#fafafa"
            stroke="#cbd5e1"
            strokeWidth={2}
            shadowBlur={18}
            shadowColor="#000000"
            shadowOpacity={0.1}
            shadowOffsetY={3}
            cornerRadius={6}
            listening={false}
          />
          {showGrid && (
            <GridLines width={scheme.width} height={scheme.height} />
          )}
        </Layer>

        {/*
         * ── Zones layer (below tables) ─────────────────────────────────────
         * Functional areas (entrance, stage, …). Interactive: selectable and
         * draggable, but drawn under the tables so tables always sit on top.
         */}
        {zones.length > 0 && (
          <Layer>
            {zones.map((zone) => (
              <ZoneShape
                key={zone.id}
                zone={zone}
                isSelected={zone.id === selectedZoneId}
                showLabel={showDetail}
                onSelect={() => onZoneSelect(zone.id)}
                onDragEnd={(x, y) => onZoneDragEnd(zone.id, x, y)}
              />
            ))}
          </Layer>
        )}

        {/*
         * ── Layer 2: Interactive tables ────────────────────────────────────
         *
         * The only layer that receives dirty marks during drag (one table's
         * Group position changes → this layer redraws). The background and
         * overlay layers are untouched each frame.
         */}
        <Layer>
          {visibleTables.map((table) => (
            <TableShapeRow
              key={table.id}
              table={table}
              isSelected={selectedIds.includes(table.id)}
              perfMode={perfMode}
              showDetail={showDetail}
              dragBoundFunc={dragBoundFunc}
              onTableSelect={onTableSelect}
              onDragStart={onDragStart}
              onDragMove={onDragMove}
              onDragEnd={onDragEnd}
              onHoveredChange={handleHoveredChange}
            />
          ))}
        </Layer>

        {/*
         * ── Auto-Layout ghost preview ──────────────────────────────────────
         * Translucent outlines of the positions the Auto Layout dialog would
         * apply, so the user sees the result before committing. Non-interactive.
         */}
        {ghost && ghost.positions.length > 0 && (
          <Layer listening={false}>
            {ghost.positions.map((p, i) => (
              <Rect
                // biome-ignore lint/suspicious/noArrayIndexKey: ephemeral preview slots
                key={i}
                x={p.x}
                y={p.y}
                width={ghost.width}
                height={ghost.height}
                cornerRadius={8}
                fill="rgba(59,130,246,0.12)"
                stroke="#3b82f6"
                strokeWidth={1.5}
                dash={[6, 4]}
              />
            ))}
          </Layer>
        )}

        {/* ── Marquee (rubber-band) selection rectangle ── */}
        {marquee && (
          <Layer listening={false}>
            <Rect
              x={marquee.x}
              y={marquee.y}
              width={marquee.w}
              height={marquee.h}
              fill="rgba(59,130,246,0.10)"
              stroke="#3b82f6"
              strokeWidth={1}
              dash={[4, 4]}
            />
          </Layer>
        )}

        {/*
         * ── Layer 3: Non-interactive overlays ──────────────────────────────
         *
         * Consolidates alignment guides, remote cursors, and the hover tooltip
         * into a single non-interactive layer (previously three layers).
         * Fewer layers = fewer canvas elements in the DOM and less Konva
         * bookkeeping per draw cycle.
         *
         * This layer redraws when guides change (during drag snap), when
         * cursor positions update, or when the hovered table changes — all
         * independent of the tables layer, so they don't cross-contaminate.
         */}
        <Layer listening={false}>
          <AlignmentGuides
            guides={guides}
            schemeWidth={scheme.width}
            schemeHeight={scheme.height}
            stageScale={stageScale}
          />
          {Object.values(cursors).map((cursor) => (
            <RemoteCursor
              key={cursor.user.id}
              x={cursor.position.x}
              y={cursor.position.y}
              name={cursor.user.name}
              color={cursor.color}
              stageScale={stageScale}
            />
          ))}
          {hoveredTable && (
            <TableTooltip table={hoveredTable} stageScale={stageScale} />
          )}
        </Layer>
      </Stage>

      {/* ── Floating DOM overlays (e.g. table toolbar) — above canvas ── */}
      {floatingToolbar}
    </div>
  );
}
