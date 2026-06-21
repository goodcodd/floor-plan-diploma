"use client";

import type Konva from "konva";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  PanelRightIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { HallTable } from "@/lib/types";
import { cn } from "@/lib/utils";
import { tableH, tableW, worldToScreen } from "./utils/editorUtils";

// ── Props ──────────────────────────────────────────────────────────────────────

interface FloatingTableToolbarProps {
  table: HallTable;
  stageRef: RefObject<Konva.Stage | null>;
  containerRef: RefObject<HTMLDivElement | null>;
  savePending: boolean;
  deletePending: boolean;
  onStatusToggle: () => void;
  onSeatsAdjust: (delta: number) => void;
  onDelete: () => void;
  onOpenDetails: () => void;
}

// Gap (px) between table edge and toolbar
const MARGIN = 8;

// ── Component ─────────────────────────────────────────────────────────────────

export function FloatingTableToolbar({
  table,
  stageRef,
  containerRef,
  savePending,
  deletePending,
  onStatusToggle,
  onSeatsAdjust,
  onDelete,
  onOpenDetails,
}: FloatingTableToolbarProps) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  // Keep table position available inside the RAF loop without restarting it.
  const tableRef = useRef(table);
  useEffect(() => {
    tableRef.current = table;
  }, [table]);

  const [awaitingDelete, setAwaitingDelete] = useState(false);

  // ── RAF positioning loop ────────────────────────────────────────────────────
  // Directly mutates toolbar.style.transform — zero React renders per frame.
  // Deps are stable refs so the effect runs exactly once per mount.
  useEffect(() => {
    const toolbar = toolbarRef.current;
    const stage = stageRef.current;
    const container = containerRef.current;
    if (!toolbar || !stage || !container) return;

    toolbar.style.visibility = "hidden";

    function tick() {
      const tb = toolbarRef.current;
      const s = stageRef.current;
      const c = containerRef.current;
      if (!tb || !s || !c) return;

      const t = tableRef.current;

      // World-space anchor points → screen pixels (relative to container)
      const tw = tableW(t);
      const topCenter = worldToScreen(s, { x: t.x + tw / 2, y: t.y });
      const botCenter = worldToScreen(s, {
        x: t.x + tw / 2,
        y: t.y + tableH(t),
      });

      const tbW = tb.offsetWidth;
      const tbH = tb.offsetHeight;
      const cW = c.offsetWidth;
      const cH = c.offsetHeight;

      // Skip until the browser has laid out the toolbar
      if (tbW === 0 || tbH === 0) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      // Prefer above the table; flip below when too close to the top edge
      let left = topCenter.x - tbW / 2;
      let top = topCenter.y - tbH - MARGIN;
      if (top < MARGIN) {
        top = botCenter.y + MARGIN;
      }

      // Clamp within container bounds
      left = Math.max(MARGIN, Math.min(left, cW - tbW - MARGIN));
      top = Math.max(MARGIN, Math.min(top, cH - tbH - MARGIN));

      tb.style.transform = `translate(${left}px, ${top}px)`;
      tb.style.visibility = "visible";

      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [stageRef, containerRef]);

  // ── Render ─────────────────────────────────────────────────────────────────

  const isFree = table.status === "free";
  const busy = savePending || deletePending;

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label="Table options"
      // Prevent any pointer-down bubbling to the Stage container so toolbar
      // interactions never trigger canvas deselect logic.
      onMouseDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        visibility: "hidden",
        zIndex: 30,
        willChange: "transform",
      }}
      className="flex items-center gap-1 rounded-lg border bg-background/95 px-2 py-1.5 shadow-lg backdrop-blur-sm"
    >
      {/* ── Status segmented control ── */}
      <div className="flex overflow-hidden rounded border text-xs">
        <button
          type="button"
          onClick={() => {
            if (!isFree) onStatusToggle();
          }}
          disabled={busy}
          className={cn(
            "px-2 py-0.5 font-medium transition-colors",
            isFree
              ? "cursor-default bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300"
              : "text-muted-foreground hover:bg-muted disabled:opacity-50",
          )}
        >
          Free
        </button>
        <button
          type="button"
          onClick={() => {
            if (isFree) onStatusToggle();
          }}
          disabled={busy}
          className={cn(
            "border-l px-2 py-0.5 font-medium transition-colors",
            !isFree
              ? "cursor-default bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
              : "text-muted-foreground hover:bg-muted disabled:opacity-50",
          )}
        >
          Rsrvd
        </button>
      </div>

      {/* ── Divider ── */}
      <div className="mx-0.5 h-5 w-px bg-border" />

      {/* ── Seats stepper ── */}
      <div className="flex items-center gap-0.5">
        <Button
          size="icon"
          variant="ghost"
          className="h-6 w-6"
          disabled={busy || table.seats <= 1}
          onClick={() => onSeatsAdjust(-1)}
        >
          <ChevronDownIcon className="h-3 w-3" />
        </Button>
        <span className="min-w-[2ch] text-center text-xs font-medium tabular-nums">
          {table.seats}
        </span>
        <Button
          size="icon"
          variant="ghost"
          className="h-6 w-6"
          disabled={busy || table.seats >= 99}
          onClick={() => onSeatsAdjust(1)}
        >
          <ChevronUpIcon className="h-3 w-3" />
        </Button>
      </div>

      {/* ── Divider ── */}
      <div className="mx-0.5 h-5 w-px bg-border" />

      {/* ── Delete (with inline confirm) ── */}
      {awaitingDelete ? (
        <div className="flex items-center gap-0.5">
          <Button
            size="icon"
            variant="destructive"
            className="h-6 w-6"
            disabled={deletePending}
            onClick={() => {
              setAwaitingDelete(false);
              onDelete();
            }}
          >
            <CheckIcon className="h-3 w-3" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            onClick={() => setAwaitingDelete(false)}
          >
            <XIcon className="h-3 w-3" />
          </Button>
        </div>
      ) : (
        <Button
          size="icon"
          variant="ghost"
          className="h-6 w-6 text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={deletePending}
          onClick={() => setAwaitingDelete(true)}
        >
          <Trash2Icon className="h-3 w-3" />
        </Button>
      )}

      {/* ── Divider ── */}
      <div className="mx-0.5 h-5 w-px bg-border" />

      {/* ── Open details in side panel ── */}
      <Button
        size="icon"
        variant="ghost"
        className="h-6 w-6"
        onClick={onOpenDetails}
        title="Open in panel"
      >
        <PanelRightIcon className="h-3 w-3" />
      </Button>
    </div>
  );
}
