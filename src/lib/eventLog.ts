/**
 * Client-side in-memory event log.
 *
 * Holds up to MAX_EVENTS entries in a ring buffer (oldest dropped on overflow).
 * Every event is also written to console.info so it appears in DevTools without
 * any setup.
 *
 * Intentionally free of React, Supabase, and any async I/O — `logEvent` is
 * synchronous and never throws so it is safe to call in any context.
 *
 * ── Migration path to persistent storage ─────────────────────────────────────
 * When you are ready to persist events, add a server action, e.g.:
 *
 *   // src/app/app/_actions/_client-events.ts
 *   "use server";
 *   export async function persistClientEvent(
 *     schemeId: string,
 *     type: string,
 *     payload: Record<string, unknown>,
 *   ) {
 *     const supabase = createClient(await cookies());
 *     const auth = await assertSchemeAccess(supabase, schemeId);
 *     if ("error" in auth) return;
 *     void logActivity({ supabase, ...auth, entityType: "scheme",
 *       entityId: schemeId, action: type, payload });
 *   }
 *
 * Then replace the console.info call in logEvent with:
 *
 *   void persistClientEvent(schemeId, type, payload);
 *
 * The in-memory buffer can stay as a fast local copy for debugging.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const EVENT_TYPES = {
  OPTIMIZE_LAYOUT_RUN: "OPTIMIZE_LAYOUT_RUN",
  OPTIMIZE_LAYOUT_RESULT: "OPTIMIZE_LAYOUT_RESULT",
} as const;

export type EventType = (typeof EVENT_TYPES)[keyof typeof EVENT_TYPES];

export interface LoggedEvent {
  type: string;
  payload: Record<string, unknown>;
  /** ISO-8601 timestamp set at call time. */
  timestamp: string;
}

const MAX_EVENTS = 100;
const _buffer: LoggedEvent[] = [];

/**
 * Records an event in the in-memory ring buffer and prints it to the console.
 *
 * `payload` must be JSON-serializable (plain objects / primitives only).
 * Call sites should use the `EVENT_TYPES` constants for `type`.
 */
export function logEvent(type: string, payload: Record<string, unknown>): void {
  const entry: LoggedEvent = {
    type,
    payload,
    timestamp: new Date().toISOString(),
  };

  if (_buffer.length >= MAX_EVENTS) _buffer.shift(); // drop oldest
  _buffer.push(entry);

  // biome-ignore lint/suspicious/noConsole: intentional diagnostic trace
  console.info("[eventLog]", type, payload);
}

/**
 * Returns a snapshot of the current buffer.
 * Useful for debugging or for a future "flush to server" call.
 */
export function getEventLog(): readonly LoggedEvent[] {
  return [..._buffer];
}
