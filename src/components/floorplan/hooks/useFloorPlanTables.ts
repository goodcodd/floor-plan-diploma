"use client";

import type Konva from "konva";
import type { RefObject } from "react";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  createHallTable,
  deleteAllTables,
  deleteHallTable,
  updateHallTable,
  updateHallTablePosition,
} from "@/app/app/_actions/hall-tables";
import { createClient } from "@/lib/supabase/client";
import type { HallTable, TableShapeKind } from "@/lib/types";
import {
  GRID,
  SUPPRESS_REALTIME_MS,
  TABLE_H,
  TABLE_W,
} from "../utils/constants";
import {
  defaultSizeForShape,
  normalizeRow,
  snap,
  tableRotation,
} from "../utils/editorUtils";

interface UseFloorPlanTablesOptions {
  schemeId: string;
  schemeWidth: number;
  schemeHeight: number;
  initialTables: HallTable[];
  stageRef: RefObject<Konva.Stage | null>;
  canvasSize: { width: number; height: number };
}

export function useFloorPlanTables({
  schemeId,
  schemeWidth,
  schemeHeight,
  initialTables,
  stageRef,
  canvasSize,
}: UseFloorPlanTablesOptions) {
  const [tables, setTables] = useState<HallTable[]>(initialTables);
  // Selection is a set; `selectedId` is the single-selection convenience view
  // (null when 0 or >1 selected) that drives the properties panel / toolbar.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null;
  const [confirmDelete, setConfirmDelete] = useState(false);

  /** Replace the selection with a single table (plain click). */
  function selectOnly(id: string) {
    setSelectedIds([id]);
  }
  /** Toggle a table in/out of the selection (Shift/Ctrl-click). */
  function toggleInSelection(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    );
  }
  /** Replace the whole selection (marquee). */
  function setSelection(ids: string[]) {
    setSelectedIds(ids);
  }
  function clearSelection() {
    setSelectedIds([]);
  }
  const [sideError, setSideError] = useState<string | null>(null);
  const [seatsInput, setSeatsInput] = useState("");

  const [addPending, startAdd] = useTransition();
  const [deletePending, startDelete] = useTransition();
  const [savePending, startSave] = useTransition();
  const [clearPending, startClear] = useTransition();

  const draggingIdRef = useRef<string | null>(null);
  const preDragRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const positionUpdateInFlight = useRef(new Set<string>());
  // Debounced position-save timers for keyboard nudging, keyed by table id.
  const nudgeSaveRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  /** Clamp a table's top-left so its whole body stays inside the scheme. */
  function clampToScheme(x: number, y: number) {
    return {
      x: Math.max(0, Math.min(x, schemeWidth - TABLE_W)),
      y: Math.max(0, Math.min(y, schemeHeight - TABLE_H)),
    };
  }

  // Epoch timestamp (ms) until which realtime INSERT events are suppressed.
  // Armed by handleRestore() before setTables() to absorb the wave of
  // individual INSERT events that arrive after applyAutoLayout / restoreSnapshot
  // writes to the DB. Self-expiring — no cleanup required.
  const suppressRealtimeUntilRef = useRef<number>(0);

  // Sync seats input when selected table changes (also handles rollback)
  useEffect(() => {
    const t = tables.find((t) => t.id === selectedId);
    setSeatsInput(t ? String(t.seats) : "");
  }, [selectedId, tables]);

  // Postgres Changes (realtime table sync)
  useEffect(() => {
    const supabase = createClient();

    const channel = supabase
      .channel(`hall-tables:${schemeId}`)
      .on<HallTable>(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "hall_tables",
          filter: `scheme_id=eq.${schemeId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            // Skip individual INSERT events during the suppression window that
            // follows handleRestore() (applyAutoLayout / snapshot restore).
            // The full result has already been applied optimistically, so these
            // per-row events would only cause O(n) sequential re-renders.
            if (Date.now() < suppressRealtimeUntilRef.current) return;
            const row = normalizeRow(payload.new as Record<string, unknown>);
            setTables((prev) =>
              prev.some((t) => t.id === row.id) ? prev : [...prev, row],
            );
          } else if (payload.eventType === "UPDATE") {
            const row = normalizeRow(payload.new as Record<string, unknown>);
            if (draggingIdRef.current === row.id) return;
            setTables((prev) => {
              const idx = prev.findIndex((t) => t.id === row.id);
              if (idx === -1) return [...prev, row];
              return prev.map((t) => (t.id === row.id ? { ...t, ...row } : t));
            });
          } else if (payload.eventType === "DELETE") {
            const id = (payload.old as { id: string }).id;
            setTables((prev) => prev.filter((t) => t.id !== id));
            setSelectedIds((prev) => prev.filter((s) => s !== id));
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [schemeId]);

  // ── Actions ────────────────────────────────────────────────────────────────

  function handleAddTable() {
    setSideError(null);
    startAdd(async () => {
      const stage = stageRef.current;
      const cx = stage
        ? (-stage.x() + canvasSize.width / 2) / stage.scaleX() - TABLE_W / 2
        : schemeWidth / 2 - TABLE_W / 2;
      const cy = stage
        ? (-stage.y() + canvasSize.height / 2) / stage.scaleY() - TABLE_H / 2
        : schemeHeight / 2 - TABLE_H / 2;
      const result = await createHallTable(
        schemeId,
        snap(Math.round(cx)),
        snap(Math.round(cy)),
      );
      if ("error" in result) {
        setSideError("Couldn't add table. Please try again.");
      } else {
        setTables((prev) =>
          prev.some((t) => t.id === result.data.id)
            ? prev
            : [...prev, result.data],
        );
        setSelectedIds([result.data.id]);
        setConfirmDelete(false);
      }
    });
  }

  function handleDragStart(id: string, x: number, y: number) {
    draggingIdRef.current = id;
    preDragRef.current = { id, x, y };
  }

  // intentionally empty — Konva moves the Group imperatively during drag.
  // Updating React state on every mousemove causes O(n) re-renders per frame.
  // Only handleDragEnd writes the final position back to state and the server.
  // biome-ignore lint/correctness/noUnusedVariables: signature must match onDragMove prop
  function handleDragMove(_id: string, _x: number, _y: number) {}

  function handleDragEnd(
    id: string,
    rawX: number,
    rawY: number,
    applyGridSnap: { x: boolean; y: boolean } = { x: true, y: true },
  ) {
    // Skip grid-snap on an axis when alignment snap already positioned it exactly.
    const x = applyGridSnap.x ? snap(rawX) : rawX;
    const y = applyGridSnap.y ? snap(rawY) : rawY;
    setTables((prev) => prev.map((t) => (t.id === id ? { ...t, x, y } : t)));

    if (positionUpdateInFlight.current.has(id)) {
      setTimeout(() => {
        if (draggingIdRef.current === id) draggingIdRef.current = null;
      }, 300);
      return;
    }

    const prevPos =
      preDragRef.current?.id === id ? { ...preDragRef.current } : null;
    positionUpdateInFlight.current.add(id);

    updateHallTablePosition(id, x, y)
      .then((result) => {
        if (result && "error" in result) {
          if (prevPos)
            setTables((prev) =>
              prev.map((t) =>
                t.id === id ? { ...t, x: prevPos.x, y: prevPos.y } : t,
              ),
            );
          setSideError("Couldn't save position. Please try again.");
        }
      })
      .catch(() => {
        if (prevPos)
          setTables((prev) =>
            prev.map((t) =>
              t.id === id ? { ...t, x: prevPos.x, y: prevPos.y } : t,
            ),
          );
        setSideError("Couldn't save position. Please try again.");
      })
      .finally(() => {
        positionUpdateInFlight.current.delete(id);
        setTimeout(() => {
          if (draggingIdRef.current === id) draggingIdRef.current = null;
        }, 300);
      });
  }

  function handleStatusToggle() {
    if (!selectedId) return;
    const table = tables.find((t) => t.id === selectedId);
    if (!table) return;
    const id = selectedId;
    const prevStatus = table.status;
    const next: "free" | "reserved" =
      prevStatus === "free" ? "reserved" : "free";
    setTables((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status: next } : t)),
    );
    startSave(async () => {
      const result = await updateHallTable(id, { status: next });
      if (result && "error" in result) {
        setTables((prev) =>
          prev.map((t) => (t.id === id ? { ...t, status: prevStatus } : t)),
        );
        setSideError("Couldn't save changes. Please try again.");
      }
    });
  }

  /** Sets the selected table's shape and resets its size to that shape's default. */
  function handleSetShape(shape: TableShapeKind) {
    if (!selectedId) return;
    const id = selectedId;
    const src = tables.find((t) => t.id === id);
    if (!src) return;
    const dims = defaultSizeForShape(shape);
    const prev = { shape: src.shape, width: src.width, height: src.height };
    setTables((p) =>
      p.map((t) =>
        t.id === id
          ? { ...t, shape, width: dims.width, height: dims.height }
          : t,
      ),
    );
    startSave(async () => {
      const result = await updateHallTable(id, { shape, ...dims });
      if (result && "error" in result) {
        setTables((p) => p.map((t) => (t.id === id ? { ...t, ...prev } : t)));
        setSideError("Couldn't change shape. Please try again.");
      }
    });
  }

  /** Rotates the selected table by `delta` degrees (snapped into [0,360)). */
  function handleRotate(delta: number) {
    if (!selectedId) return;
    const id = selectedId;
    const src = tables.find((t) => t.id === id);
    if (!src) return;
    const prevRot = tableRotation(src);
    const next =
      (((Math.round((prevRot + delta) / 15) * 15) % 360) + 360) % 360;
    if (next === prevRot) return;
    setTables((p) =>
      p.map((t) => (t.id === id ? { ...t, rotation: next } : t)),
    );
    startSave(async () => {
      const result = await updateHallTable(id, { rotation: next });
      if (result && "error" in result) {
        setTables((p) =>
          p.map((t) => (t.id === id ? { ...t, rotation: prevRot } : t)),
        );
        setSideError("Couldn't rotate table. Please try again.");
      }
    });
  }

  function handleSeatsSave() {
    if (!selectedId) return;
    const n = parseInt(seatsInput, 10);
    if (Number.isNaN(n) || n < 1) return;
    const id = selectedId;
    const prevSeats = tables.find((t) => t.id === id)?.seats;
    setTables((prev) =>
      prev.map((t) => (t.id === id ? { ...t, seats: n } : t)),
    );
    startSave(async () => {
      const result = await updateHallTable(id, { seats: n });
      if (result && "error" in result) {
        if (prevSeats !== undefined)
          setTables((prev) =>
            prev.map((t) => (t.id === id ? { ...t, seats: prevSeats } : t)),
          );
        setSideError("Couldn't save changes. Please try again.");
      }
    });
  }

  /**
   * Immediately replaces local table state after a snapshot restore or
   * auto-layout generation.
   *
   * Arms `suppressRealtimeUntilRef` BEFORE calling setTables so that the wave
   * of individual INSERT events that Supabase Realtime delivers after the bulk
   * DB write are ignored — the full result is already applied optimistically.
   * DELETE events (from replaceExisting) are NOT suppressed; they are
   * idempotent against the already-replaced state.
   */
  function handleRestore(newTables: HallTable[]) {
    suppressRealtimeUntilRef.current = Date.now() + SUPPRESS_REALTIME_MS;
    setTables(newTables);
    clearSelection();
    setConfirmDelete(false);
    setSideError(null);
  }

  function handleSeatsAdjust(delta: number) {
    if (!selectedId) return;
    const table = tables.find((t) => t.id === selectedId);
    if (!table) return;
    const next = Math.max(1, Math.min(99, table.seats + delta));
    if (next === table.seats) return;
    const id = selectedId;
    const prevSeats = table.seats;
    setTables((prev) =>
      prev.map((t) => (t.id === id ? { ...t, seats: next } : t)),
    );
    setSeatsInput(String(next));
    startSave(async () => {
      const result = await updateHallTable(id, { seats: next });
      if (result && "error" in result) {
        setTables((prev) =>
          prev.map((t) => (t.id === id ? { ...t, seats: prevSeats } : t)),
        );
        setSeatsInput(String(prevSeats));
        setSideError("Couldn't save changes. Please try again.");
      }
    });
  }

  /** Duplicates every selected table, offset one grid step, preserving props. */
  function handleDuplicate() {
    const srcs = tables.filter((t) => selectedIds.includes(t.id));
    if (srcs.length === 0) return;
    setSideError(null);
    startAdd(async () => {
      const created: HallTable[] = [];
      for (const src of srcs) {
        const { x, y } = clampToScheme(snap(src.x + GRID), snap(src.y + GRID));
        const result = await createHallTable(schemeId, x, y, {
          seats: src.seats,
          status: src.status,
          shape: src.shape,
          rotation: src.rotation,
          width: src.width,
          height: src.height,
        });
        if ("error" in result) {
          setSideError("Couldn't duplicate table(s). Please try again.");
          break;
        }
        created.push(result.data);
      }
      if (created.length > 0) {
        setTables((prev) => {
          const have = new Set(prev.map((t) => t.id));
          return [...prev, ...created.filter((c) => !have.has(c.id))];
        });
        setSelectedIds(created.map((c) => c.id));
        setConfirmDelete(false);
      }
    });
  }

  /**
   * Moves the selected table by a pixel delta (arrow-key nudge). State updates
   * immediately; the server write is debounced so holding a key never floods
   * the network. Rolls position back into bounds via clampToScheme.
   */
  function handleNudge(dx: number, dy: number) {
    if (selectedIds.length === 0) return;
    // Compute clamped moves for every selected table up-front.
    const moves: { id: string; x: number; y: number }[] = [];
    for (const id of selectedIds) {
      const src = tables.find((t) => t.id === id);
      if (!src) continue;
      const { x, y } = clampToScheme(src.x + dx, src.y + dy);
      if (x !== src.x || y !== src.y) moves.push({ id, x, y });
    }
    if (moves.length === 0) return;

    const byId = new Map(moves.map((m) => [m.id, m]));
    setTables((prev) =>
      prev.map((t) => {
        const m = byId.get(t.id);
        return m ? { ...t, x: m.x, y: m.y } : t;
      }),
    );

    const timers = nudgeSaveRef.current;
    for (const m of moves) {
      const existing = timers.get(m.id);
      if (existing) clearTimeout(existing);
      timers.set(
        m.id,
        setTimeout(() => {
          timers.delete(m.id);
          void updateHallTablePosition(m.id, m.x, m.y).then((r) => {
            if (r && "error" in r) {
              setSideError("Couldn't save position. Please try again.");
            }
          });
        }, 350),
      );
    }
  }

  /** Deletes every table in the scheme, with optimistic clear + rollback. */
  function handleClearAll() {
    if (tables.length === 0) return;
    const snapshot = tables;
    setSideError(null);
    clearSelection();
    setConfirmDelete(false);
    setTables([]);
    startClear(async () => {
      const result = await deleteAllTables(schemeId);
      if ("error" in result) {
        setTables(snapshot);
        setSideError("Couldn't clear tables. Please try again.");
      }
    });
  }

  /** Deletes every selected table (1 or many), with optimistic remove + rollback. */
  function handleDelete() {
    const ids = [...selectedIds];
    const snapshot = tables.filter((t) => ids.includes(t.id));
    if (snapshot.length === 0) return;
    setTables((prev) => prev.filter((t) => !ids.includes(t.id)));
    setSelectedIds([]);
    setConfirmDelete(false);
    startDelete(async () => {
      const results = await Promise.all(ids.map((id) => deleteHallTable(id)));
      if (results.some((r) => r && "error" in r)) {
        setTables((prev) => {
          const have = new Set(prev.map((t) => t.id));
          return [...prev, ...snapshot.filter((s) => !have.has(s.id))];
        });
        setSideError("Couldn't delete some tables. Please try again.");
      }
    });
  }

  return {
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
  };
}
