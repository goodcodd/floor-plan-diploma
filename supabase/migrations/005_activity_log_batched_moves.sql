-- ============================================================
-- Migration 005: Batched move events in activity_log
--
-- Problem: dragging a table fires updateHallTablePosition on
-- every drag-end.  A user who repositions the same table five
-- times in quick succession would get five "Moved table" rows.
--
-- Solution: a SECURITY DEFINER SQL function that:
--   1. Verifies the caller (auth.uid() == p_user_id, is_member_of)
--   2. Looks for a recent 'table_moved' row for the same
--      entity_id by the same user within the last 10 seconds.
--   3. If found  → UPDATE payload.to with the new destination.
--   4. If not    → INSERT a fresh row (new batch window).
--
-- Why SECURITY DEFINER?
--   activity_log has no UPDATE RLS policy by design (append-only
--   from the client perspective).  The function needs the ability
--   to UPDATE its own rows for coalescing, but we keep the
--   table-level policy locked so raw clients cannot UPDATE at all.
--   The function adds equivalent security guards internally.
--
-- Realtime:
--   activity_log is added to supabase_realtime so that both
--   INSERT and UPDATE events are delivered to subscribers.
--   REPLICA IDENTITY FULL is required for UPDATE events to be
--   filtered correctly by the establishment_id column.
-- ============================================================


-- ── 1. Realtime publication ───────────────────────────────────────────────────

ALTER PUBLICATION supabase_realtime ADD TABLE activity_log;

-- FULL replica identity means every column is available in the WAL record,
-- which allows Supabase Realtime to apply column-level filters on UPDATE events.
ALTER TABLE activity_log REPLICA IDENTITY FULL;


-- ── 2. Batched-move function ──────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION log_table_moved_batched(
  p_establishment_id  uuid,
  p_user_id           uuid,
  p_table_id          uuid,
  p_from_x            numeric,
  p_from_y            numeric,
  p_to_x              numeric,
  p_to_y              numeric,
  p_actor             text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
-- Pin search_path so a rogue schema cannot shadow public objects.
SET search_path = public
AS $$
DECLARE
  v_existing_id uuid;
BEGIN
  -- ── Security guards ───────────────────────────────────────────────────────
  -- Although the function runs as the owner (SECURITY DEFINER), we still
  -- verify the caller so this function cannot be abused by any authenticated
  -- user to write log rows on behalf of someone else.

  IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
    RAISE EXCEPTION 'log_table_moved_batched: caller is not authenticated as the specified user';
  END IF;

  IF NOT is_member_of(p_establishment_id) THEN
    RAISE EXCEPTION 'log_table_moved_batched: caller is not a member of establishment %', p_establishment_id;
  END IF;

  -- ── Coalesce window lookup ────────────────────────────────────────────────
  -- Find the most recent 'table_moved' row for this table + user within 10 s.
  -- Restricting to the same user prevents one user's drag from silently
  -- overwriting another user's log entry.

  SELECT id
    INTO v_existing_id
    FROM activity_log
   WHERE action           = 'table_moved'
     AND entity_id        = p_table_id
     AND user_id          = p_user_id
     AND establishment_id = p_establishment_id
     AND created_at      >= now() - interval '10 seconds'
   ORDER BY created_at DESC
   LIMIT 1;

  IF v_existing_id IS NOT NULL THEN
    -- ── Coalesce branch ────────────────────────────────────────────────────
    -- Merge only the `to` position; `from` keeps the original start so the
    -- log still shows where the table was before this batch of moves.
    UPDATE activity_log
       SET payload = payload || jsonb_build_object(
                       'to', jsonb_build_object('x', p_to_x, 'y', p_to_y)
                     )
     WHERE id = v_existing_id;

  ELSE
    -- ── New batch window ────────────────────────────────────────────────────
    -- No recent row found — open a fresh batch by inserting a new entry.
    INSERT INTO activity_log (
      establishment_id, user_id, entity_type, entity_id,
      action, payload
    ) VALUES (
      p_establishment_id, p_user_id, 'hall_table', p_table_id,
      'table_moved',
      jsonb_build_object(
        'from',  jsonb_build_object('x', p_from_x, 'y', p_from_y),
        'to',    jsonb_build_object('x', p_to_x,   'y', p_to_y),
        'actor', p_actor
      )
    );
  END IF;
END;
$$;


-- ── 3. Grant ──────────────────────────────────────────────────────────────────
-- Any authenticated user may call the function.
-- The internal guards above ensure they can only write for themselves
-- and only within establishments they belong to.

GRANT EXECUTE
  ON FUNCTION log_table_moved_batched(uuid, uuid, uuid, numeric, numeric, numeric, numeric, text)
  TO authenticated;
