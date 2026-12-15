-- Phase 28 — Green firmness readings (build brief §D).
-- Mirrors greens_speeds: one firmness reading per green per day. DEACON and
-- Playbooks both report firmness alongside green speed.
--
-- NOTE: this file was never applied to the live database — the table was
-- actually created by supabase/phase54_cleanup.sql (§18a), which is the source
-- of truth. This file is kept in sync with that live definition: the policies
-- are tightened (only a spray manager may edit/delete, not any signed-in user)
-- and a unique key (area, reading_date, unit) de-duplicates re-sent readings.
-- Safe to re-run.

create table if not exists public.greens_firmness (
  id uuid primary key default gen_random_uuid(),
  area text not null,
  reading_date date not null,
  firmness numeric,                       -- Gravities (DEACON) / Clegg / club unit
  unit text not null default 'Gravities',
  notes text not null default '',
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists greens_firmness_area_date_idx on public.greens_firmness (area, reading_date);
create unique index if not exists greens_firmness_area_date_unit_uq on public.greens_firmness (area, reading_date, unit);

alter table public.greens_firmness enable row level security;

drop policy if exists "greens_firmness readable" on public.greens_firmness;
drop policy if exists "firmness readable by authenticated" on public.greens_firmness;
create policy "firmness readable by authenticated"
  on public.greens_firmness for select to authenticated using (true);

drop policy if exists "greens_firmness insertable" on public.greens_firmness;
drop policy if exists "firmness insertable by authenticated" on public.greens_firmness;
create policy "firmness insertable by authenticated"
  on public.greens_firmness for insert to authenticated with check (true);

-- Tighter than the original phase28 draft: only a spray manager edits or deletes.
drop policy if exists "greens_firmness updatable" on public.greens_firmness;
drop policy if exists "firmness updatable by managers" on public.greens_firmness;
create policy "firmness updatable by managers"
  on public.greens_firmness for update to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());

drop policy if exists "greens_firmness deletable" on public.greens_firmness;
drop policy if exists "firmness deletable by managers" on public.greens_firmness;
create policy "firmness deletable by managers"
  on public.greens_firmness for delete to authenticated using (public.is_spray_manager());
