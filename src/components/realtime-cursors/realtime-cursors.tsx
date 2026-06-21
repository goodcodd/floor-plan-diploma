"use client";

import type React from "react";
import { useEffect, useRef } from "react";
import { Cursor } from "./cursor";
import { useRealtimeCursors } from "./use-realtime-cursors";

const THROTTLE_MS = 50;

interface Props {
  roomName: string;
  username: string;
  /** When provided, listens to pointermove on this element and broadcasts
   *  canvas-relative coordinates. Cursors render as position:absolute and
   *  are clipped by the container's overflow:hidden. */
  containerRef?: React.RefObject<HTMLElement>;
}

export function RealtimeCursors({ roomName, username, containerRef }: Props) {
  const { cursors, broadcastCursor, hideCursor } = useRealtimeCursors({ roomName, username });
  const lastSendRef = useRef(0);

  useEffect(() => {
    const el = containerRef?.current;

    function onMove(e: MouseEvent | PointerEvent) {
      const now = Date.now();
      if (now - lastSendRef.current < THROTTLE_MS) return;
      lastSendRef.current = now;

      let x: number;
      let y: number;
      if (el) {
        const rect = el.getBoundingClientRect();
        x = e.clientX - rect.left;
        y = e.clientY - rect.top;
      } else {
        x = e.clientX;
        y = e.clientY;
      }
      broadcastCursor(x, y);
    }

    const target = el ?? window;
    const moveEvent = el ? "pointermove" : "mousemove";
    target.addEventListener(moveEvent, onMove as EventListener);
    if (el) el.addEventListener("pointerleave", hideCursor);

    return () => {
      target.removeEventListener(moveEvent, onMove as EventListener);
      if (el) el.removeEventListener("pointerleave", hideCursor);
    };
  }, [broadcastCursor, hideCursor, containerRef]);

  return (
    <>
      {Object.entries(cursors).map(([id, cursor]) => (
        <Cursor
          key={id}
          className="pointer-events-none absolute z-30 transition-transform ease-in-out"
          style={{
            transitionDuration: "20ms",
            top: 0,
            left: 0,
            transform: `translate(${cursor.position.x}px, ${cursor.position.y}px)`,
          }}
          color={cursor.color}
          name={cursor.user.name}
        />
      ))}
    </>
  );
}