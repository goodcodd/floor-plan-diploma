-- ================================================================
-- seed_demo_data — RPC function for manual E2E testing
-- ================================================================
--
-- WHY AN RPC INSTEAD OF PLAIN INSERTs?
--
-- When RLS is enabled, plain INSERTs run from the SQL editor as
-- the `postgres` superuser — they BYPASS RLS entirely, so they
-- do not test the real permission chain. They also don't set
-- auth.uid(), so the handle_new_establishment() trigger would
-- throw "not authenticated".
--
-- Instead we create a SECURITY DEFINER function callable by any
-- authenticated user. It:
--   1. Runs as `postgres` (bypasses RLS) so all inserts succeed.
--   2. Uses auth.uid() to bind data to the calling user.
--   3. Respects tenant isolation — data is owned by YOUR user.
--   4. Can be called safely from the Supabase SQL editor by
--      switching to the "authenticated" role (see instructions).
--
-- HOW TO GET YOUR USER ID
-- ─────────────────────────────────────────────────────────────
-- Option A — Dashboard:
--   Authentication → Users → copy the UUID from your user row.
--
-- Option B — SQL editor:
--   SELECT id FROM auth.users ORDER BY created_at DESC LIMIT 5;
--
-- Option C — After sign-in, your app logs it. Add this anywhere:
--   const { data: { user } } = await supabase.auth.getUser();
--   console.log(user?.id);
-- ================================================================


-- ----------------------------------------------------------------
-- Create the RPC function
-- Run this block ONCE in the SQL editor (as postgres / default).
-- ----------------------------------------------------------------

CREATE OR REPLACE FUNCTION seed_demo_data(
  p_name text DEFAULT 'Demo Restaurant',
  p_slug text DEFAULT 'demo-restaurant'
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER          -- bypass RLS for inserts; auth.uid() still works
SET search_path = public
AS $$
DECLARE
  v_establishment_id  uuid;
  v_hall1_id          uuid;
  v_hall2_id          uuid;
  v_scheme1_id        uuid;
  v_scheme2_id        uuid;
BEGIN
  -- Guard: must be called by a real authenticated user
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'seed_demo_data must be called by an authenticated user';
  END IF;

  -- Guard: prevent duplicate slug
  IF EXISTS (SELECT 1 FROM establishments WHERE slug = p_slug) THEN
    RAISE EXCEPTION
      'Establishment with slug "%" already exists. '
      'Pass a different p_slug, e.g. SELECT seed_demo_data(''Demo 2'', ''demo-2'');',
      p_slug;
  END IF;

  -- 1. Establishment
  --    The handle_new_establishment trigger fires here and creates
  --    the owner membership for auth.uid() automatically.
  INSERT INTO establishments (name, slug)
  VALUES (p_name, p_slug)
  RETURNING id INTO v_establishment_id;

  -- 2. Halls
  INSERT INTO halls (establishment_id, name)
  VALUES (v_establishment_id, 'Main Hall')
  RETURNING id INTO v_hall1_id;

  INSERT INTO halls (establishment_id, name)
  VALUES (v_establishment_id, 'Terrace')
  RETURNING id INTO v_hall2_id;

  -- 3. Schemes (one active per hall)
  INSERT INTO schemes (hall_id, name, is_active, width, height)
  VALUES (v_hall1_id, 'Main Layout', true, 1200, 800)
  RETURNING id INTO v_scheme1_id;

  INSERT INTO schemes (hall_id, name, is_active, width, height)
  VALUES (v_hall2_id, 'Terrace Layout', true, 800, 600)
  RETURNING id INTO v_scheme2_id;

  -- 4. Tables — Main Hall (varied positions + statuses)
  INSERT INTO hall_tables (scheme_id, table_number, seats, x, y, status) VALUES
    (v_scheme1_id, 1,  4, 100, 100, 'free'),
    (v_scheme1_id, 2,  2, 280, 100, 'reserved'),
    (v_scheme1_id, 3,  6, 460, 100, 'free'),
    (v_scheme1_id, 4,  4, 100, 300, 'reserved'),
    (v_scheme1_id, 5,  2, 280, 300, 'free'),
    (v_scheme1_id, 6,  8, 460, 300, 'free'),
    (v_scheme1_id, 7,  4, 100, 500, 'free'),
    (v_scheme1_id, 8,  2, 280, 500, 'reserved');

  -- 5. Tables — Terrace
  INSERT INTO hall_tables (scheme_id, table_number, seats, x, y, status) VALUES
    (v_scheme2_id, 1, 4,  80,  80, 'free'),
    (v_scheme2_id, 2, 4, 240,  80, 'reserved'),
    (v_scheme2_id, 3, 2, 400,  80, 'free'),
    (v_scheme2_id, 4, 4, 160, 260, 'free');

  RETURN format(
    'Seeded: establishment=%s, halls=%s & %s, schemes=%s & %s',
    v_establishment_id, v_hall1_id, v_hall2_id, v_scheme1_id, v_scheme2_id
  );
END;
$$;

-- Security: only authenticated users may call this
REVOKE EXECUTE ON FUNCTION seed_demo_data(text, text) FROM public;
GRANT  EXECUTE ON FUNCTION seed_demo_data(text, text) TO authenticated;


-- ================================================================
-- HOW TO CALL IT
-- ================================================================
--
-- ── Option A: Supabase SQL editor (impersonate authenticated) ───
--
--   1. Open Supabase Dashboard → SQL Editor.
--   2. Paste and run the CREATE FUNCTION block above.
--   3. Then run:
--
--        -- Set JWT claims so auth.uid() works in this session:
--        SELECT set_config(
--          'request.jwt.claims',
--          '{"sub":"YOUR-USER-UUID-HERE","role":"authenticated"}',
--          true
--        );
--        SELECT set_config('role', 'authenticated', true);
--
--        -- Call the seed function:
--        SELECT seed_demo_data();
--        -- or with custom name:
--        SELECT seed_demo_data('My Test Restaurant', 'my-test');
--
--   Replace YOUR-USER-UUID-HERE with your actual user id.
--
--
-- ── Option B: Call from browser / app console ───────────────────
--
--   Open browser DevTools on any /app/* page and run:
--
--     const sb = window.__supabase  // only works if you expose it
--
--   Or add this temporarily to any Server Action or page:
--
--     const { data, error } = await supabase.rpc('seed_demo_data');
--     console.log(data, error);
--
--
-- ── Option C: Supabase CLI (psql) ────────────────────────────────
--
--   psql "postgresql://postgres.[PROJECT_REF]:[DB_PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres"
--
--   -- Then inside psql:
--   SET request.jwt.claims = '{"sub":"YOUR-USER-UUID","role":"authenticated"}';
--   SET role = authenticated;
--   SELECT seed_demo_data();
--
-- ================================================================
--
-- VERIFY RESULTS
--
--   SELECT * FROM establishments;
--   SELECT * FROM memberships;
--   SELECT * FROM halls;
--   SELECT * FROM schemes;
--   SELECT * FROM hall_tables ORDER BY table_number;
--
-- ================================================================
