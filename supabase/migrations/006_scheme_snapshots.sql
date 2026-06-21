-- ============================================================
-- Migration 006: Scheme Version History (snapshots)
--
-- Allows users to save a named point-in-time snapshot of a
-- floor-plan scheme (scheme meta + all hall_tables) and later
-- restore it, reverting the scheme's tables to the saved state.
--
-- Design choices:
--   • Snapshots are stored as JSONB, not as a normalised audit
--     table.  This keeps restore simple (no reconstruction step)
--     and queries fast.
--   • Table ids are NOT preserved on restore; new UUIDs are
--     generated for the re-inserted rows.  The realtime
--     subscription in useFloorPlanTables handles DELETE/INSERT
--     events automatically — other open editors update live.
--   • RLS follows the same tenant-boundary pattern as the rest
--     of the schema (is_member_of / is_manager_or_owner_of).
-- ============================================================


-- ── Table ──────────────────────────────────────────────────────────────────────

CREATE TABLE scheme_snapshots (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- The scheme this snapshot belongs to.
  scheme_id        uuid        NOT NULL REFERENCES schemes(id) ON DELETE CASCADE,
  -- Tenant boundary — used for RLS and per-establishment filtering.
  establishment_id uuid        NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  -- Nullable so a deleted user doesn't orphan the snapshot.
  created_by       uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Human-readable label chosen by the user at save time.
  name             text        NOT NULL,
  -- Full point-in-time capture:
  --   { "scheme": { id, name, width, height },
  --     "tables": [{ table_number, seats, x, y, status }, ...] }
  snapshot         jsonb       NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);


-- ── Indexes ───────────────────────────────────────────────────────────────────

-- Primary access pattern: all snapshots for a scheme, newest first.
CREATE INDEX scheme_snapshots_scheme_id_idx
  ON scheme_snapshots (scheme_id, created_at DESC);

-- For per-establishment queries (e.g. future admin view).
CREATE INDEX scheme_snapshots_establishment_id_idx
  ON scheme_snapshots (establishment_id, created_at DESC);


-- ── Row Level Security ────────────────────────────────────────────────────────

ALTER TABLE scheme_snapshots ENABLE ROW LEVEL SECURITY;

-- Any member of the establishment can view its snapshots.
CREATE POLICY "scheme_snapshots: members can select"
  ON scheme_snapshots FOR SELECT TO authenticated
  USING (is_member_of(establishment_id));

-- Members can create snapshots for their establishment.
-- created_by must equal the caller — no impersonation.
CREATE POLICY "scheme_snapshots: members can insert"
  ON scheme_snapshots FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND is_member_of(establishment_id)
  );

-- Managers and owners can delete snapshots (viewers, if added later, cannot).
CREATE POLICY "scheme_snapshots: managers can delete"
  ON scheme_snapshots FOR DELETE TO authenticated
  USING (is_manager_or_owner_of(establishment_id));


-- ── Realtime ──────────────────────────────────────────────────────────────────
-- Adding scheme_snapshots lets clients receive INSERT events when a collaborator
-- creates a snapshot (so the list updates live for all open editors).

ALTER PUBLICATION supabase_realtime ADD TABLE scheme_snapshots;
