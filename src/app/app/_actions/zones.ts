"use server";

/**
 * CRUD server actions for functional zones (migration 008).
 *
 * Auth mirrors hall-tables.ts: the caller must be a member (owner/manager) of
 * the establishment that owns the scheme. RLS enforces the same at the DB layer;
 * the explicit guard gives deterministic errors and blocks IDOR.
 */

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import type { Zone, ZoneKind } from "@/lib/types";
import { actorName, logActivity } from "./_activity-log";
import {
  assertMember,
  getEstablishmentForScheme,
  getMembership,
  logUnauthorized,
} from "./_auth";

// biome-ignore lint/suspicious/noExplicitAny: Supabase client has no exported type
type AnySupabase = any;

const KINDS: ZoneKind[] = [
  "generic",
  "entrance",
  "stage",
  "dancefloor",
  "bar",
  "kitchen",
  "blocked",
];

/** Coerce numeric DB columns to JS numbers. */
function normalize(row: Record<string, unknown>): Zone {
  return {
    ...(row as Zone),
    x: Number(row.x),
    y: Number(row.y),
    width: Number(row.width),
    height: Number(row.height),
  };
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
    logUnauthorized("zones access", { schemeId, userId: user.id });
    return { error: "Not authorized." };
  }

  const membership = await getMembership(supabase, establishmentId, user.id);
  const authError = assertMember(membership);
  if (authError) {
    logUnauthorized("zones access", {
      schemeId,
      establishmentId,
      userId: user.id,
    });
    return authError;
  }

  return { userId: user.id, userEmail: user.email ?? null, establishmentId };
}

export async function listZones(
  schemeId: string,
): Promise<{ data: Zone[] } | { error: string }> {
  const supabase = createClient(await cookies());
  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  const { data, error } = await supabase
    .from("zones")
    .select("*")
    .eq("scheme_id", schemeId)
    .order("created_at", { ascending: true });

  if (error) return { error: error.message };
  return { data: ((data ?? []) as Record<string, unknown>[]).map(normalize) };
}

export interface CreateZoneInput {
  kind: ZoneKind;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string | null;
}

export async function createZone(
  schemeId: string,
  input: CreateZoneInput,
): Promise<{ data: Zone } | { error: string }> {
  const supabase = createClient(await cookies());
  const auth = await assertSchemeAccess(supabase, schemeId);
  if ("error" in auth) return auth;

  const kind = KINDS.includes(input.kind) ? input.kind : "generic";

  const { data, error } = await supabase
    .from("zones")
    .insert({
      scheme_id: schemeId,
      kind,
      name: input.name ?? "",
      x: Math.round(input.x),
      y: Math.round(input.y),
      width: Math.max(20, Math.round(input.width)),
      height: Math.max(20, Math.round(input.height)),
      color: input.color ?? null,
    })
    .select()
    .single();

  if (error) return { error: error.message };

  void logActivity({
    supabase,
    establishmentId: auth.establishmentId,
    userId: auth.userId,
    entityType: "zone",
    entityId: data.id,
    action: "zone_created",
    payload: {
      kind,
      actor: actorName({ id: auth.userId, email: auth.userEmail }),
    },
  });

  return { data: normalize(data) };
}

export async function updateZone(
  id: string,
  updates: Partial<
    Pick<Zone, "name" | "kind" | "x" | "y" | "width" | "height" | "color">
  >,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  // Round/clamp numeric fields defensively.
  const patch: Record<string, unknown> = { ...updates };
  for (const k of ["x", "y"] as const) {
    if (patch[k] != null) patch[k] = Math.round(Number(patch[k]));
  }
  for (const k of ["width", "height"] as const) {
    if (patch[k] != null) patch[k] = Math.max(20, Math.round(Number(patch[k])));
  }
  if (patch.kind != null && !KINDS.includes(patch.kind as ZoneKind)) {
    delete patch.kind;
  }

  const { data: updated, error } = await supabase
    .from("zones")
    .update(patch)
    .eq("id", id)
    .select("id");

  if (error) return { error: error.message };
  if (!updated?.length) {
    logUnauthorized("updateZone", { id });
    return { error: "Not authorized." };
  }
}

export async function deleteZone(
  id: string,
): Promise<{ error: string } | undefined> {
  const supabase = createClient(await cookies());

  const { data: deleted, error } = await supabase
    .from("zones")
    .delete()
    .eq("id", id)
    .select("id");

  if (error) return { error: error.message };
  if (!deleted?.length) {
    logUnauthorized("deleteZone", { id });
    return { error: "Not authorized." };
  }
}
