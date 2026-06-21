"use server";

/**
 * Server actions for the scheme (canvas) itself — currently resizing.
 *
 * Auth mirrors hall-tables.ts / auto-layout.ts: the caller must be an
 * authenticated member (owner or manager) of the establishment that owns the
 * scheme. Dimensions are clamped to a sane range so a typo can't produce a
 * 5-pixel or 500 000-pixel canvas.
 */

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { actorName, logActivity } from "./_activity-log";
import {
  assertMember,
  getEstablishmentForScheme,
  getMembership,
  logUnauthorized,
} from "./_auth";

// biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
type AnySupabase = any;

// Allowed canvas dimension range (world pixels). Kept module-private because a
// "use server" file may only export async functions.
const MIN_SCHEME_DIM = 200;
const MAX_SCHEME_DIM = 6000;

function clampDim(v: number): number {
  if (!Number.isFinite(v)) return MIN_SCHEME_DIM;
  return Math.round(Math.max(MIN_SCHEME_DIM, Math.min(MAX_SCHEME_DIM, v)));
}

async function assertSchemeAccess(
  supabase: AnySupabase,
  schemeId: string,
): Promise<
  | { error: string }
  | { userId: string; userEmail: string | null; establishmentId: string }
> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not authenticated." };

  const establishmentId = await getEstablishmentForScheme(supabase, schemeId);
  if (!establishmentId) {
    logUnauthorized("schemes access", { schemeId, userId: user.id });
    return { error: "Not authorized." };
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("schemes access", {
      schemeId,
      establishmentId,
      userId: user.id,
    });
    return authError;
  }

  return { userId: user.id, userEmail: user.email ?? null, establishmentId };
}

/**
 * Updates a scheme's canvas dimensions. Returns the clamped values that were
 * actually persisted so the editor can sync its local state.
 */
export async function updateSchemeDimensions(
  schemeId: string,
  width: number,
  height: number,
): Promise<{ data: { width: number; height: number } } | { error: string }> {
  const supabase = createClient(await cookies());

  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  const w = clampDim(width);
  const h = clampDim(height);

  // .select("id") so a silent RLS block (0 rows, no error) surfaces as an error.
  const { data: updated, error } = await supabase
    .from("schemes")
    .update({ width: w, height: h })
    .eq("id", schemeId)
    .select("id");

  if (error) return { error: error.message };
  if (!updated?.length) {
    logUnauthorized("updateSchemeDimensions", { schemeId });
    return { error: "Not authorized." };
  }

  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "scheme",
    entityId: schemeId,
    action: "scheme_resized",
    payload: {
      width: w,
      height: h,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: { width: w, height: h } };
}
