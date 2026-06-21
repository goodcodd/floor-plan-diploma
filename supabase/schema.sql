-- ================================================================
-- FloorPlan SaaS — Consolidated Schema
-- ================================================================
-- IDEMPOTENT: safe to re-run on an existing database.
--   • Tables   → CREATE TABLE IF NOT EXISTS
--   • Functions→ CREATE OR REPLACE FUNCTION
--   • Indexes  → CREATE INDEX IF NOT EXISTS
--   • Triggers → DROP … IF EXISTS, then CREATE
--   • Policies → DROP … IF EXISTS, then CREATE
-- ================================================================


-- ----------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS establishments (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text        NOT NULL,
  slug       text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid        NOT NULL REFERENCES auth.users(id)     ON DELETE CASCADE,
  establishment_id  uuid        NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  role              text        NOT NULL CHECK (role IN ('owner', 'manager')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, establishment_id)
);

CREATE TABLE IF NOT EXISTS halls (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id  uuid        NOT NULL REFERENCES establishments(id) ON DELETE CASCADE,
  name              text        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS schemes (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  hall_id    uuid        NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
  name       text        NOT NULL,
  is_active  boolean     NOT NULL DEFAULT true,
  width      int         NOT NULL DEFAULT 1000,
  height     int         NOT NULL DEFAULT 600,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- At most one active scheme per hall (partial unique index)
CREATE UNIQUE INDEX IF NOT EXISTS schemes_one_active_per_hall_idx
  ON schemes (hall_id)
  WHERE is_active = true;

CREATE TABLE IF NOT EXISTS hall_tables (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  scheme_id    uuid        NOT NULL REFERENCES schemes(id) ON DELETE CASCADE,
  table_number int,
  seats        int         NOT NULL DEFAULT 2,
  x            numeric     NOT NULL DEFAULT 0,
  y            numeric     NOT NULL DEFAULT 0,
  status       text        NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'reserved')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);


-- ----------------------------------------------------------------
-- 2. INDEXES
-- ----------------------------------------------------------------

CREATE INDEX IF NOT EXISTS memberships_user_id_idx          ON memberships (user_id);
CREATE INDEX IF NOT EXISTS memberships_establishment_id_idx ON memberships (establishment_id);
CREATE INDEX IF NOT EXISTS halls_establishment_id_idx       ON halls       (establishment_id);
CREATE INDEX IF NOT EXISTS schemes_hall_id_idx              ON schemes     (hall_id);
CREATE INDEX IF NOT EXISTS hall_tables_scheme_id_idx        ON hall_tables (scheme_id);


-- ----------------------------------------------------------------
-- 3. FUNCTIONS & TRIGGERS
-- ----------------------------------------------------------------

-- 3a. updated_at trigger function
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS hall_tables_set_updated_at ON hall_tables;
CREATE TRIGGER hall_tables_set_updated_at
  BEFORE UPDATE ON hall_tables
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- 3b. Auto-create owner membership on establishment INSERT
--     SECURITY DEFINER: the inserting user is not yet a member,
--     so the trigger must bypass RLS to write into memberships.
CREATE OR REPLACE FUNCTION handle_new_establishment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  INSERT INTO memberships (user_id, establishment_id, role)
  VALUES (auth.uid(), NEW.id, 'owner');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_establishment_created ON establishments;
CREATE TRIGGER on_establishment_created
  AFTER INSERT ON establishments
  FOR EACH ROW EXECUTE FUNCTION handle_new_establishment();


-- ----------------------------------------------------------------
-- 4. RLS HELPER FUNCTIONS
--    SECURITY DEFINER + STABLE so Postgres can cache them per
--    query and they bypass the memberships RLS (no recursion).
-- ----------------------------------------------------------------

-- True if current user has any membership for this establishment
CREATE OR REPLACE FUNCTION is_member_of(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships
    WHERE establishment_id = p_establishment_id
      AND user_id = auth.uid()
  )
$$;

-- True if current user is an 'owner' of this establishment
CREATE OR REPLACE FUNCTION is_owner_of(p_establishment_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM memberships
    WHERE establishment_id = p_establishment_id
      AND user_id = auth.uid()
      AND role = 'owner'
  )
$$;


-- ----------------------------------------------------------------
-- 5. RPC: create_establishment_with_owner
--    Thin client-callable wrapper. The trigger handles membership.
--    SECURITY INVOKER so the caller's RLS applies on establishments.
-- ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION create_establishment_with_owner(
  p_name text,
  p_slug text
)
RETURNS establishments
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_result establishments;
BEGIN
  INSERT INTO establishments (name, slug)
  VALUES (p_name, p_slug)
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE EXECUTE ON FUNCTION create_establishment_with_owner(text, text) FROM public;
GRANT  EXECUTE ON FUNCTION create_establishment_with_owner(text, text) TO authenticated;


-- ----------------------------------------------------------------
-- 6. ENABLE ROW LEVEL SECURITY
--    ALTER … ENABLE ROW LEVEL SECURITY is idempotent.
-- ----------------------------------------------------------------

ALTER TABLE establishments ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships    ENABLE ROW LEVEL SECURITY;
ALTER TABLE halls          ENABLE ROW LEVEL SECURITY;
ALTER TABLE schemes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE hall_tables    ENABLE ROW LEVEL SECURITY;


-- ----------------------------------------------------------------
-- 7. RLS POLICIES — establishments
-- ----------------------------------------------------------------

DROP POLICY IF EXISTS "establishments: members can select"    ON establishments;
DROP POLICY IF EXISTS "establishments: authenticated can insert" ON establishments;
DROP POLICY IF EXISTS "establishments: owners can update"     ON establishments;
DROP POLICY IF EXISTS "establishments: owners can delete"     ON establishments;

-- Any member can read the establishment
CREATE POLICY "establishments: members can select"
  ON establishments FOR SELECT TO authenticated
  USING (is_member_of(id));

-- Any authenticated user can create; trigger adds owner membership
CREATE POLICY "establishments: authenticated can insert"
  ON establishments FOR INSERT TO authenticated
  WITH CHECK (true);

-- Only owners can rename / update settings
CREATE POLICY "establishments: owners can update"
  ON establishments FOR UPDATE TO authenticated
  USING     (is_owner_of(id))
  WITH CHECK (is_owner_of(id));

-- Only owners can delete
CREATE POLICY "establishments: owners can delete"
  ON establishments FOR DELETE TO authenticated
  USING (is_owner_of(id));


-- ----------------------------------------------------------------
-- 8. RLS POLICIES — memberships
-- ----------------------------------------------------------------

DROP POLICY IF EXISTS "memberships: members can select" ON memberships;
DROP POLICY IF EXISTS "memberships: owners can insert"  ON memberships;
DROP POLICY IF EXISTS "memberships: owners can update"  ON memberships;
DROP POLICY IF EXISTS "memberships: owners can delete"  ON memberships;

-- All members see each other in their establishment
CREATE POLICY "memberships: members can select"
  ON memberships FOR SELECT TO authenticated
  USING (is_member_of(establishment_id));

-- Only owners can invite new members
CREATE POLICY "memberships: owners can insert"
  ON memberships FOR INSERT TO authenticated
  WITH CHECK (is_owner_of(establishment_id));

-- Only owners can change roles
CREATE POLICY "memberships: owners can update"
  ON memberships FOR UPDATE TO authenticated
  USING     (is_owner_of(establishment_id))
  WITH CHECK (is_owner_of(establishment_id));

-- Only owners can remove members
CREATE POLICY "memberships: owners can delete"
  ON memberships FOR DELETE TO authenticated
  USING (is_owner_of(establishment_id));


-- ----------------------------------------------------------------
-- 9. RLS POLICIES — halls
-- ----------------------------------------------------------------

DROP POLICY IF EXISTS "halls: members can select" ON halls;
DROP POLICY IF EXISTS "halls: members can insert" ON halls;
DROP POLICY IF EXISTS "halls: members can update" ON halls;
DROP POLICY IF EXISTS "halls: members can delete" ON halls;

CREATE POLICY "halls: members can select"
  ON halls FOR SELECT TO authenticated
  USING (is_member_of(establishment_id));

CREATE POLICY "halls: members can insert"
  ON halls FOR INSERT TO authenticated
  WITH CHECK (is_member_of(establishment_id));

CREATE POLICY "halls: members can update"
  ON halls FOR UPDATE TO authenticated
  USING     (is_member_of(establishment_id))
  WITH CHECK (is_member_of(establishment_id));

CREATE POLICY "halls: members can delete"
  ON halls FOR DELETE TO authenticated
  USING (is_member_of(establishment_id));


-- ----------------------------------------------------------------
-- 10. RLS POLICIES — schemes
--     Membership resolved via: scheme → hall → establishment
-- ----------------------------------------------------------------

DROP POLICY IF EXISTS "schemes: members can select" ON schemes;
DROP POLICY IF EXISTS "schemes: members can insert" ON schemes;
DROP POLICY IF EXISTS "schemes: members can update" ON schemes;
DROP POLICY IF EXISTS "schemes: members can delete" ON schemes;

CREATE POLICY "schemes: members can select"
  ON schemes FOR SELECT TO authenticated
  USING (
    hall_id IN (SELECT id FROM halls WHERE is_member_of(establishment_id))
  );

CREATE POLICY "schemes: members can insert"
  ON schemes FOR INSERT TO authenticated
  WITH CHECK (
    hall_id IN (SELECT id FROM halls WHERE is_member_of(establishment_id))
  );

CREATE POLICY "schemes: members can update"
  ON schemes FOR UPDATE TO authenticated
  USING     (hall_id IN (SELECT id FROM halls WHERE is_member_of(establishment_id)))
  WITH CHECK (hall_id IN (SELECT id FROM halls WHERE is_member_of(establishment_id)));

CREATE POLICY "schemes: members can delete"
  ON schemes FOR DELETE TO authenticated
  USING (
    hall_id IN (SELECT id FROM halls WHERE is_member_of(establishment_id))
  );


-- ----------------------------------------------------------------
-- 11. RLS POLICIES — hall_tables
--     Membership resolved via: hall_table → scheme → hall → establishment
-- ----------------------------------------------------------------

DROP POLICY IF EXISTS "hall_tables: members can select" ON hall_tables;
DROP POLICY IF EXISTS "hall_tables: members can insert" ON hall_tables;
DROP POLICY IF EXISTS "hall_tables: members can update" ON hall_tables;
DROP POLICY IF EXISTS "hall_tables: members can delete" ON hall_tables;

CREATE POLICY "hall_tables: members can select"
  ON hall_tables FOR SELECT TO authenticated
  USING (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_member_of(h.establishment_id)
    )
  );

CREATE POLICY "hall_tables: members can insert"
  ON hall_tables FOR INSERT TO authenticated
  WITH CHECK (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_member_of(h.establishment_id)
    )
  );

CREATE POLICY "hall_tables: members can update"
  ON hall_tables FOR UPDATE TO authenticated
  USING (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_member_of(h.establishment_id)
    )
  )
  WITH CHECK (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_member_of(h.establishment_id)
    )
  );

CREATE POLICY "hall_tables: members can delete"
  ON hall_tables FOR DELETE TO authenticated
  USING (
    scheme_id IN (
      SELECT s.id FROM schemes s
      JOIN halls h ON h.id = s.hall_id
      WHERE is_member_of(h.establishment_id)
    )
  );


-- ----------------------------------------------------------------
-- 12. REALTIME PUBLICATION
--     Allows Supabase Realtime postgres_changes subscriptions.
--     Also configurable in Dashboard → Database → Replication.
-- ----------------------------------------------------------------

ALTER PUBLICATION supabase_realtime ADD TABLE hall_tables;
ALTER PUBLICATION supabase_realtime ADD TABLE schemes;
