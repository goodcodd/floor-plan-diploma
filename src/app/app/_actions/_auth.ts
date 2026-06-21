/**
 * Shared authorization helpers for Server Actions.
 *
 * Role model (mirrors memberships.role CHECK constraint):
 *   owner   — full control: create/delete halls & establishments, manage members, CRUD tables
 *   manager — operational access: CRUD hall_tables and schemes; no structural changes
 *
 * Error strings are intentionally generic. Never expose whether a resource
 * exists to an unauthorized caller (treat as not-found).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySupabase = any;

const AUTH_ERROR = "Not authorized.";

export type Membership = { role: "owner" | "manager" };

// ── Membership lookup ─────────────────────────────────────────────────────────

/**
 * Fetches the caller's membership row for a given establishment.
 * Returns null when the user is not a member (or the row is RLS-hidden).
 */
export async function getMembership(
  supabase: AnySupabase,
  establishmentId: string,
  userId: string,
): Promise<Membership | null> {
  const { data } = await supabase
    .from("memberships")
    .select("role")
    .eq("establishment_id", establishmentId)
    .eq("user_id", userId)
    .single();
  return data as Membership | null;
}

/**
 * Resolves the establishment_id for a scheme via the halls FK.
 * Returns null when the scheme doesn't exist or RLS hides it from the caller.
 */
export async function getEstablishmentForScheme(
  supabase: AnySupabase,
  schemeId: string,
): Promise<string | null> {
  const { data } = await supabase
    .from("schemes")
    .select("halls(establishment_id)")
    .eq("id", schemeId)
    .single();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((data as any)?.halls?.establishment_id as string | undefined) ?? null;
}

// ── Role checks (return error sentinel or null) ───────────────────────────────

/** Fails unless the user holds the owner role. */
export function assertOwner(m: Membership | null): { error: string } | null {
  if (!m || m.role !== "owner") return { error: AUTH_ERROR };
  return null;
}

/** Fails unless the user is any member (owner or manager). */
export function assertMember(m: Membership | null): { error: string } | null {
  if (!m) return { error: AUTH_ERROR };
  return null;
}

// ── Dev-only logging ──────────────────────────────────────────────────────────

/**
 * Logs unauthorized access attempts in development only.
 * Never logs in production — callers must not pass PII/secrets as context.
 */
export function logUnauthorized(
  action: string,
  context?: Record<string, string>,
): void {
  if (process.env.NODE_ENV !== "development") return;
  const ctx = context ? ` — ${JSON.stringify(context)}` : "";
  console.warn(`[security] Unauthorized: ${action}${ctx}`);
}
