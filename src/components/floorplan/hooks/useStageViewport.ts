"use client";

import type Konva from "konva";
import type { KonvaEventObject } from "konva/lib/Node";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_SCALE, MIN_SCALE, SCHEME_PAD } from "../utils/constants";

interface UseStageViewportOptions {
  schemeWidth: number;
  schemeHeight: number;
}

export function useStageViewport({
  schemeWidth,
  schemeHeight,
}: UseStageViewportOptions) {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const [canvasSize, setCanvasSize] = useState({ width: 800, height: 600 });
  const [stageScale, setStageScale] = useState(1);
  // Tracks the stage's pan offset in screen pixels. Updated after each drag
  // ends (onDragEnd on the Stage) and after fitView. Used by StageCanvas for
  // viewport culling — no need for per-frame accuracy during the pan gesture.
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  // Debounce handle — we update stageScale in React state only when the wheel
  // stops. The visual zoom is already applied imperatively to the Konva stage.
  const scaleUpdateRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      setCanvasSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function fitView() {
    const stage = stageRef.current;
    if (!stage || canvasSize.width < 100) return;
    const availW = canvasSize.width - SCHEME_PAD * 2;
    const availH = canvasSize.height - SCHEME_PAD * 2;
    const scale = Math.min(
      availW / schemeWidth,
      availH / schemeHeight,
      MAX_SCALE,
    );
    const clamped = Math.max(MIN_SCALE, scale);
    stage.scale({ x: clamped, y: clamped });
    stage.position({
      x: (canvasSize.width - schemeWidth * clamped) / 2,
      y: (canvasSize.height - schemeHeight * clamped) / 2,
    });
    stage.batchDraw();
    setStageScale(clamped);
    setStagePos({
      x: (canvasSize.width - schemeWidth * clamped) / 2,
      y: (canvasSize.height - schemeHeight * clamped) / 2,
    });
  }

  // Fit-to-view on first render (once canvas size is known)
  const centeredRef = useRef(false);
  useEffect(() => {
    if (centeredRef.current || !stageRef.current) return;
    if (canvasSize.width < 100) return;
    centeredRef.current = true;
    fitView();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvasSize]);

  const handleWheel = useCallback((e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const oldScale = stage.scaleX();
    const pointer = stage.getPointerPosition()!;
    const scaleBy = 1.06;
    const newScale = e.evt.deltaY < 0 ? oldScale * scaleBy : oldScale / scaleBy;
    const clamped = Math.min(MAX_SCALE, Math.max(MIN_SCALE, newScale));
    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };

    // ── Imperative Konva update — instant, zero React renders ─────────────
    stage.scale({ x: clamped, y: clamped });
    stage.position({
      x: pointer.x - mousePointTo.x * clamped,
      y: pointer.y - mousePointTo.y * clamped,
    });

    // ── Debounced React state update ───────────────────────────────────────
    // stageScale is consumed by AlignmentGuides / RemoteCursor / TableTooltip
    // for counter-scaling — a 100 ms lag is imperceptible for those elements,
    // and avoids triggering a full React render tree on every wheel tick.
    if (scaleUpdateRef.current) clearTimeout(scaleUpdateRef.current);
    scaleUpdateRef.current = setTimeout(() => {
      scaleUpdateRef.current = null;
      setStageScale(clamped);
    }, 100);
  }, []);

  // Called by StageCanvas's Stage onDragEnd — reads the final pan position
  // from Konva imperatively and pushes it into React state for culling.
  const handleStageDragEnd = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    setStagePos({ x: stage.x(), y: stage.y() });
  }, []);

  return {
    containerRef,
    stageRef,
    canvasSize,
    stageScale,
    stagePos,
    fitView,
    handleWheel,
    handleStageDragEnd,
  };
}
