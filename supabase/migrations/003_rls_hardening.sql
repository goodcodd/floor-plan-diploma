-- ============================================================
-- Migration 003: RLS hardening
-- Aligns DB-level DELETE policies with server-action checks.
-- ============================================================

-- ── New helper ────────────────────────────────────────────────
-- is_manager_or_owner_of: explicit role check for future-proofing.
-- If a "viewer" or "guest" role is added later, hall_tables policies
-- can be switched from is_member_of → is_manager_or_owner_of
-- without a schema redesign.
CREATE OR REPLACE FUNCTION is_manager_or_owner_of(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships
    WHERE establishment_id = p_establishment_id
      AND user_id = auth.uid()
      AND role IN ('owner', 'manager')
  )
$$;


-- ── halls: DELETE ─────────────────────────────────────────────
-- Was: any member (is_member_of) — mismatched the server action (owner-only).
-- Fix: owner-only at the DB layer to match application logic and provide
--      a true defense-in-depth backstop if the server action is bypassed.

DROP POLICY IF EXISTS "halls: members can delete" ON halls;

CREATE POLICY "halls: owners can delete"
  ON halls FOR DELETE TO authenticated
  USING (is_owner_of(establishment_id));


-- ── schemes: DELETE ───────────────────────────────────────────
-- Was: any member — no server-action guard existed, so any member could
--      delete a scheme directly via a crafted Supabase client call.
-- Fix: owner-only (consistent with halls).

DROP POLICY IF EXISTS "schemes: members can delete" ON schemes;

CREATE POLICY "schemes: owners can delete"
  ON schemes FOR DELETE TO authenticated
  USING (
    hall_id IN (
      SELECT id FROM halls WHERE is_owner_of(establishment_id)
    )
  );


-- ── hall_tables: INSERT / UPDATE / DELETE ─────────────────────
-- Current policies use is_member_of which is equivalent to
-- is_manager_or_owner_of today (only two roles exist).
-- Swap to the explicit role check so adding a "viewer" role
-- in future does NOT silently grant write access to tables.

DROP POLICY IF EXISTS "hall_tables: members can insert" ON hall_tables;
CREATE POLICY "hall_tables: managers can insert"
  ON hall_tables FOR INSERT TO authenticated
  WITH CHECK (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_manager_or_owner_of(h.establishment_id)
    )
  );

DROP POLICY IF EXISTS "hall_tables: members can update" ON hall_tables;
CREATE POLICY "hall_tables: managers can update"
  ON hall_tables FOR UPDATE TO authenticated
  USING (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_manager_or_owner_of(h.establishment_id)
    )
  )
  WITH CHECK (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_manager_or_owner_of(h.establishment_id)
    )
  );

DROP POLICY IF EXISTS "hall_tables: members can delete" ON hall_tables;
CREATE POLICY "hall_tables: managers can delete"
  ON hall_tables FOR DELETE TO authenticated
  USING (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_manager_or_owner_of(h.establishment_id)
    )
  );
