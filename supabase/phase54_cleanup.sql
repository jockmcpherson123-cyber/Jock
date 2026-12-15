-- ============================================================================
-- Phase 54 — Part D cleanup (DB side)
-- ============================================================================

-- ── §18a. Firmness: keep it, and create its table ──────────────────────────
-- Jock wants Firmness. The table was defined in phase28 but never applied, so
-- the tab was always empty and crew/sensor firmness writes failed. Same columns
-- as phase28, but with tighter rules (only managers may edit/delete) and a
-- unique key so a re-sent reading updates instead of duplicating.
create table if not exists public.greens_firmness (
  id uuid primary key default gen_random_uuid(),
  area text not null,
  reading_date date not null,
  firmness numeric,
  unit text not null default 'Gravities',
  notes text not null default '',
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists greens_firmness_area_date_idx on public.greens_firmness (area, reading_date);
-- One reading per area/day/unit — a re-sent DEACON file or a second tap upserts.
create unique index if not exists greens_firmness_area_date_unit_uq on public.greens_firmness (area, reading_date, unit);

alter table public.greens_firmness enable row level security;
-- Any signed-in user may read and add; only a spray manager may edit or delete.
-- (The crew page and sensor feed write through the service role, so need no policy.)
create policy "firmness readable by authenticated" on public.greens_firmness
  for select to authenticated using (true);
create policy "firmness insertable by authenticated" on public.greens_firmness
  for insert to authenticated with check (true);
create policy "firmness updatable by managers" on public.greens_firmness
  for update to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());
create policy "firmness deletable by managers" on public.greens_firmness
  for delete to authenticated using (public.is_spray_manager());

-- Greens Speed had the same duplicate risk (re-sent file / second tap). No
-- existing duplicates, so add the matching unique key (no unit column here).
-- Applied LAST, after the upsert code is live, so a plain insert can't error.
create unique index if not exists greens_speeds_area_date_uq on public.greens_speeds (area, reading_date);
