-- 008_zones.sql
-- Functional zones (entrance, stage, dance floor, bar, …) drawn under the
-- tables. Membership is resolved exactly like hall_tables: zone → scheme →
-- hall → establishment, reusing the is_member_of / is_manager_or_owner_of
-- helper functions defined in the base schema.
--
-- Safe to run more than once.

create table if not exists public.zones (
  id          uuid        primary key default gen_random_uuid(),
  scheme_id   uuid        not null references public.schemes(id) on delete cascade,
  name        text        not null default '',
  kind        text        not null default 'generic',
  x           numeric     not null default 0,
  y           numeric     not null default 0,
  width       numeric     not null default 200,
  height      numeric     not null default 150,
  color       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Constrain kind to the supported set.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'zones_kind_check') then
    alter table public.zones add constraint zones_kind_check
      check (kind in ('generic','entrance','stage','dancefloor','bar','kitchen','blocked'));
  end if;
end $$;

create index if not exists zones_scheme_id_idx on public.zones (scheme_id);

-- updated_at trigger (reuse the shared set_updated_at function).
drop trigger if exists zones_set_updated_at on public.zones;
create trigger zones_set_updated_at
  before update on public.zones
  for each row execute function public.set_updated_at();

-- ── Row-level security (mirrors hall_tables) ────────────────────────────────
alter table public.zones enable row level security;

drop policy if exists "zones: members can select" on public.zones;
create policy "zones: members can select"
  on public.zones for select to authenticated
  using (
    scheme_id in (
      select s.id from public.schemes s
      join public.halls h on h.id = s.hall_id
      where public.is_member_of(h.establishment_id)
    )
  );

drop policy if exists "zones: managers can insert" on public.zones;
create policy "zones: managers can insert"
  on public.zones for insert to authenticated
  with check (
    scheme_id in (
      select s.id from public.schemes s
      join public.halls h on h.id = s.hall_id
      where public.is_manager_or_owner_of(h.establishment_id)
    )
  );

drop policy if exists "zones: managers can update" on public.zones;
create policy "zones: managers can update"
  on public.zones for update to authenticated
  using (
    scheme_id in (
      select s.id from public.schemes s
      join public.halls h on h.id = s.hall_id
      where public.is_manager_or_owner_of(h.establishment_id)
    )
  )
  with check (
    scheme_id in (
      select s.id from public.schemes s
      join public.halls h on h.id = s.hall_id
      where public.is_manager_or_owner_of(h.establishment_id)
    )
  );

drop policy if exists "zones: managers can delete" on public.zones;
create policy "zones: managers can delete"
  on public.zones for delete to authenticated
  using (
    scheme_id in (
      select s.id from public.schemes s
      join public.halls h on h.id = s.hall_id
      where public.is_manager_or_owner_of(h.establishment_id)
    )
  );
