import { REALTIME_SUBSCRIBE_STATES, type RealtimeChannel } from '@supabase/supabase-js'
import { useCallback, useEffect, useRef, useState } from 'react'

import { createClient } from '@/lib/supabase/client'

const supabase = createClient()

const generateRandomColor = () => `hsl(${Math.floor(Math.random() * 360)}, 100%, 70%)`
const generateRandomNumber = () => Math.floor(Math.random() * 100)

const EVENT_NAME = 'realtime-cursor-move'

export type CursorEventPayload = {
  position: { x: number; y: number }
  user: { id: number; name: string }
  color: string
  timestamp: number
  hidden?: boolean
}

/**
 * Manages a Supabase Realtime broadcast channel for cursor sharing.
 * Does NOT attach DOM listeners — callers are responsible for calling
 * broadcastCursor / hideCursor at the right times.
 */
export const useRealtimeCursors = ({
  roomName,
  username,
}: {
  roomName: string
  username: string
}) => {
  const [color] = useState(generateRandomColor)
  const [userId] = useState(generateRandomNumber)
  const [cursors, setCursors] = useState<Record<string, CursorEventPayload>>({})
  const channelRef = useRef<RealtimeChannel | null>(null)

  // ── Subscription ────────────────────────────────────────────────────────

  // biome-ignore lint/correctness/useExhaustiveDependencies: roomName and userId are stable
  useEffect(() => {
    const channel = supabase.channel(roomName)

    channel
      .on('presence', { event: 'leave' }, ({ leftPresences }) => {
        leftPresences.forEach((p) => {
          setCursors((prev) => {
            const next = { ...prev }
            delete next[p.key]
            return next
          })
        })
      })
      .on('broadcast', { event: EVENT_NAME }, (data: { payload: CursorEventPayload }) => {
        const { user, hidden } = data.payload
        if (user.id === userId) return

        if (hidden) {
          setCursors((prev) => {
            const next = { ...prev }
            delete next[user.id]
            return next
          })
          return
        }

        setCursors((prev) => ({ ...prev, [user.id]: data.payload }))
      })
      .subscribe(async (status) => {
        if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
          await channel.track({ key: userId })
          channelRef.current = channel
        } else {
          setCursors({})
          channelRef.current = null
        }
      })

    return () => {
      void supabase.removeChannel(channel)
      channelRef.current = null
    }
  }, [roomName, userId])

  // ── Public API ───────────────────────────────────────────────────────────

  const broadcastCursor = useCallback(
    (x: number, y: number) => {
      channelRef.current?.send({
        type: 'broadcast',
        event: EVENT_NAME,
        payload: {
          position: { x, y },
          user: { id: userId, name: username },
          color,
          timestamp: Date.now(),
        } satisfies CursorEventPayload,
      })
    },
    [color, userId, username],
  )

  const hideCursor = useCallback(() => {
    channelRef.current?.send({
      type: 'broadcast',
      event: EVENT_NAME,
      payload: {
        position: { x: 0, y: 0 },
        user: { id: userId, name: username },
        color,
        timestamp: Date.now(),
        hidden: true,
      } satisfies CursorEventPayload,
    })
  }, [color, userId, username])

  return { cursors, broadcastCursor, hideCursor }
}