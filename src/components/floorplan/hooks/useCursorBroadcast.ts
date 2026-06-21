"use client";

import type Konva from "konva";
import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { useRealtimeCursors } from "@/components/realtime-cursors/use-realtime-cursors";
import { createClient } from "@/lib/supabase/client";
import { CURSOR_THROTTLE_MS } from "../utils/constants";
import { screenToWorld } from "../utils/editorUtils";

interface UseCursorBroadcastOptions {
  schemeId: string;
  stageRef: RefObject<Konva.Stage | null>;
}

export function useCursorBroadcast({
  schemeId,
  stageRef,
}: UseCursorBroadcastOptions) {
  const [me, setMe] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => {
        if (!user) return;
        setMe({
          id: user.id,
          name: (user.email ?? user.id).split("@")[0].slice(0, 14),
        });
      });
  }, []);

  const { cursors, broadcastCursor, hideCursor } = useRealtimeCursors({
    roomName: `cursor:${schemeId}`,
    username: me?.name ?? "",
  });

  const lastCursorSendRef = useRef(0);

  function handleStageCursorMove() {
    const now = Date.now();
    if (now - lastCursorSendRef.current < CURSOR_THROTTLE_MS) return;
    lastCursorSendRef.current = now;

    const stage = stageRef.current;
    if (!stage) return;
    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const worldPos = screenToWorld(stage, pointer);
    broadcastCursor(worldPos.x, worldPos.y);
  }

  return { cursors, handleStageCursorMove, hideCursor };
}
