// ── Layout ─────────────────────────────────────────────────────────────────────
export const TABLE_W = 80;
export const TABLE_H = 60;
export const MIN_SCALE = 0.15;
export const MAX_SCALE = 4;
export const SCHEME_PAD = 32;
export const GRID = 20;
export const CURSOR_THROTTLE_MS = 50;

// ── Grid ───────────────────────────────────────────────────────────────────────
/** Draw a major (slightly stronger) grid line every N minor lines. */
export const MAJOR_GRID_EVERY = 5;

// ── Seat indicators ────────────────────────────────────────────────────────────
/** Radius of each chair-dot circle (world units). */
export const SEAT_DOT_R = 5;
/** Gap in px between the table edge and the near edge of each seat dot. */
export const SEAT_GAP = 2;
/** Maximum number of chair dots rendered around a table. */
export const MAX_SEAT_DOTS = 8;

// ── Table colours ──────────────────────────────────────────────────────────────
// Shared between TableShape (Konva) and the toolbar legend (HTML).
export const TABLE_FREE_FILL = "#f0fdf4";
export const TABLE_FREE_STROKE = "#86efac";
export const TABLE_RES_FILL = "#fffbeb";
export const TABLE_RES_STROKE = "#fcd34d";
export const TABLE_SEL_STROKE = "#3b82f6";
export const TABLE_SEL_SHADOW = "#3b82f6";

// ── Level-of-detail threshold ──────────────────────────────────────────────────
/**
 * Stage scale below which seat-dot circles and label Text nodes are hidden.
 *
 * At this zoom level each table occupies 80×0.4 = 32px × 60×0.4 = 24px on
 * screen. Seat dots (radius 5px world → 2px screen) are invisible, and the
 * 16px label renders at 6–7 screen pixels — unreadably small. Hiding them
 * removes ~60 % of Konva nodes per table at overview zoom without any
 * perceptible visual change.
 */
export const LOD_THRESHOLD = 0.4;

// ── Tooltip ─────────────────────────────────────────────────────────────────────
/**
 * Milliseconds the cursor must dwell on a table before the tooltip appears.
 * Eliminates flicker when the mouse slides quickly across table edges —
 * the overlay layer never redraws for transient hover events shorter than
 * this threshold. Instant-hide is unaffected (the timer is cancelled on leave).
 */
export const TOOLTIP_SHOW_DELAY_MS = 150;

// ── Realtime suppression ────────────────────────────────────────────────────────
/**
 * Duration (ms) to suppress realtime INSERT events after handleRestore() runs.
 * Prevents the wave of individual INSERT events from applyAutoLayout / snapshot
 * restore from causing O(n) sequential setState calls when the full result has
 * already been applied optimistically via setTables(newTables).
 *
 * 8 s is conservative: Supabase Realtime typically delivers all events within
 * 1–2 s. After the window expires, INSERTs from other users are processed
 * normally; the deduplication check in the handler handles any late arrivals.
 */
export const SUPPRESS_REALTIME_MS = 8_000;

// ── Alignment guides ────────────────────────────────────────────────────────────
/** Screen-space snap threshold (px). Divided by stageScale → world-space threshold. */
export const SNAP_THRESHOLD_SCREEN = 8;
/** Colour shared by all guide lines. */
export const GUIDE_COLOR = "#3b82f6";
/** Opacity when snapped. */
export const GUIDE_OPACITY_SNAPPED = 0.75;
/** Dash pattern [dash, gap] in world units (counter-scaled at render time). */
export const GUIDE_DASH: [number, number] = [6, 4];
