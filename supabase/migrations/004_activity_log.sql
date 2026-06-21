-- ============================================================
-- Migration 004: Activity Log (audit trail)
-- Tracks important user actions on hall_tables within each tenant.
-- ============================================================

-- ── Table ─────────────────────────────────────────────────────────────────────

CREATE TABLE activity_log (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Tenant boundary — cascade-delete when the establishment is removed.
  establishment_id uuid        NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  -- Nullable so user deletion does not orphan or block the log entry.
  -- actor name is preserved in payload->>'actor'.
  user_id          uuid        REFERENCES auth.users(id) ON DELETE SET NULL,
  -- Logical type of the affected entity, e.g. "hall_table"
  entity_type      text        NOT NULL,
  -- UUID of the affected entity row
  entity_id        uuid        NOT NULL,
  -- Verb: created | moved | deleted | updated
  action           text        NOT NULL,
  -- Contextual data: old/new values, actor display name, etc.
  payload          jsonb       NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- ── Indexes ───────────────────────────────────────────────────────────────────

-- Primary access pattern: all entries for an establishment, newest first.
CREATE INDEX activity_log_establishment_created_idx
  ON activity_log (establishment_id, created_at DESC);

-- Secondary: all events touching a specific entity (e.g. one table).
CREATE INDEX activity_log_entity_id_idx
  ON activity_log (entity_id);

-- ── Row Level Security ────────────────────────────────────────────────────────

ALTER TABLE activity_log ENABLE ROW LEVEL SECURITY;

-- Members of the establishment can read its full log.
CREATE POLICY "activity_log: members can select"
  ON activity_log FOR SELECT TO authenticated
  USING (is_member_of(establishment_id));

-- Members can insert entries for their own establishment.
-- user_id must equal the authenticated caller — no impersonation.
CREATE POLICY "activity_log: members can insert"
  ON activity_log FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND is_member_of(establishment_id)
  );

-- No UPDATE or DELETE policies — the log is append-only.
