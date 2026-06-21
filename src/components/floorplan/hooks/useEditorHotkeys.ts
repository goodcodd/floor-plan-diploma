"use client";

import { useEffect, useRef } from "react";
import { GRID } from "../utils/constants";

interface UseEditorHotkeysOptions {
  selectedId: string | null;
  onDeselect: () => void;
  onDelete: () => void;
  /** Duplicate the selected table (Ctrl/Cmd+D). */
  onDuplicate: () => void;
  /** Nudge the selected table by a pixel delta (arrow keys). */
  onNudge: (dx: number, dy: number) => void;
}

const ARROW_DELTAS: Record<string, [number, number]> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
};

export function useEditorHotkeys({
  selectedId,
  onDeselect,
  onDelete,
  onDuplicate,
  onNudge,
}: UseEditorHotkeysOptions) {
  // Keep latest callbacks in refs so the once-registered listener never goes stale.
  const deselectRef = useRef(onDeselect);
  const deleteRef = useRef(onDelete);
  const duplicateRef = useRef(onDuplicate);
  const nudgeRef = useRef(onNudge);
  const selectedIdRef = useRef(selectedId);

  useEffect(() => {
    deselectRef.current = onDeselect;
  }, [onDeselect]);
  useEffect(() => {
    deleteRef.current = onDelete;
  }, [onDelete]);
  useEffect(() => {
    duplicateRef.current = onDuplicate;
  }, [onDuplicate]);
  useEffect(() => {
    nudgeRef.current = onNudge;
  }, [onNudge]);
  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  // Register once — reads current values via refs at call time.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA";

      if (e.key === "Escape") {
        deselectRef.current();
        return;
      }

      // Duplicate — Ctrl/Cmd+D
      if ((e.metaKey || e.ctrlKey) && (e.key === "d" || e.key === "D")) {
        if (typing || !selectedIdRef.current) return;
        e.preventDefault();
        duplicateRef.current();
        return;
      }

      if (e.key === "Delete" || e.key === "Backspace") {
        if (typing) return;
        if (selectedIdRef.current) deleteRef.current();
        return;
      }

      // Arrow-key nudge — plain = one grid step, Shift = 1px fine adjustment.
      const delta = ARROW_DELTAS[e.key];
      if (delta && !typing && selectedIdRef.current) {
        e.preventDefault();
        const step = e.shiftKey ? 1 : GRID;
        nudgeRef.current(delta[0] * step, delta[1] * step);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
