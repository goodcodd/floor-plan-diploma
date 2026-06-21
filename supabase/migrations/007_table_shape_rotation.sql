-- 007_table_shape_rotation.sql
-- Adds per-table shape, rotation and optional explicit size to hall_tables.
--
-- These are additive, nullable/defaulted columns, so existing rows keep working
-- (shape='rect', rotation=0, width/height NULL → the app falls back to its
-- default 80×60 footprint). No RLS changes are needed: new columns inherit the
-- existing hall_tables row-level security policies.
--
-- Safe to run more than once (IF NOT EXISTS / idempotent CHECKs).

alter table public.hall_tables
  add column if not exists shape text not null default 'rect',
  add column if not exists rotation integer not null default 0,
  add column if not exists width numeric,
  add column if not exists height numeric;

-- Constrain shape to the supported set.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'hall_tables_shape_check'
  ) then
    alter table public.hall_tables
      add constraint hall_tables_shape_check
      check (shape in ('rect', 'round', 'square'));
  end if;
end $$;

-- Constrain rotation to [0, 360).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'hall_tables_rotation_check'
  ) then
    alter table public.hall_tables
      add constraint hall_tables_rotation_check
      check (rotation >= 0 and rotation < 360);
  end if;
end $$;
