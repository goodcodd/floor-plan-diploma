-- ================================================================
-- DEV SEED EXAMPLE — run manually after 001_initial_schema.sql
-- Shows how to bootstrap an establishment for the logged-in user.
-- ================================================================
--
-- You do NOT need a special transaction or function —
-- inserting into establishments automatically triggers
-- handle_new_establishment() which creates the owner membership.
--
-- Run this while authenticated as the target user (e.g. via
-- Supabase dashboard SQL editor when logged in, or from the app).
--
-- In practice the app will call this INSERT via a Server Action.
-- ================================================================

INSERT INTO establishments (name, slug)
VALUES ('My Restaurant', 'my-restaurant');

-- Verify: the trigger should have created an owner membership
SELECT
  e.name  AS establishment,
  m.role,
  m.user_id
FROM establishments e
JOIN memberships m ON m.establishment_id = e.id
WHERE e.slug = 'my-restaurant';

-- Add a hall
INSERT INTO halls (establishment_id, name)
SELECT id, 'Main Hall'
FROM establishments
WHERE slug = 'my-restaurant';

-- Add an active scheme to the hall
INSERT INTO schemes (hall_id, name, is_active)
SELECT h.id, 'Default Layout', true
FROM halls h
JOIN establishments e ON e.id = h.establishment_id
WHERE e.slug = 'my-restaurant'
  AND h.name = 'Main Hall';
