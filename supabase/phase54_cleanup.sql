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

-- ── §18d. Drop the two empty legacy tables ──────────────────────────────────
-- Check-ins now live in tournament_people.data.checkins and sign-ups go to
-- tournament_people, so `checkins` and `tournament_signups` are unused.
-- APPLIED 2026-12-15 (migration phase54_18d_drop_empty_legacy_tables): both
-- tables were verified empty (0 rows) and dropped; tournament_people intact.
-- The guard only drops if still empty, so a surprise row stops it rather than
-- losing data. (Leave club_secrets, forecasts, transfers, assignments and
-- program_applications — empty-but-used or kept for history, per §17/§18d.)
do $$
declare n_checkins bigint; n_signups bigint;
begin
  select count(*) into n_checkins from public.checkins;
  select count(*) into n_signups from public.tournament_signups;
  if n_checkins <> 0 then raise exception 'checkins is not empty (% rows) — not dropping', n_checkins; end if;
  if n_signups <> 0 then raise exception 'tournament_signups is not empty (% rows) — not dropping', n_signups; end if;
  drop table public.checkins;
  drop table public.tournament_signups;
end $$;

-- ── §18e (part 1). Archive course_info, then drop the dead keys ──────────────
-- APPLIED 2026-12-15. Jock approved the course-settings cleanup. Done in two
-- guarded steps so it stays reversible:
--
-- 1) phase54_18e_settings_archive — a full, timestamped backup of course_info
--    into settings_archive BEFORE touching anything. Managers may read it; only
--    the service role (migrations) ever writes it.
create table if not exists public.settings_archive (
  id uuid primary key default gen_random_uuid(),
  taken_at timestamptz not null default now(),
  note text not null default '',
  course_info jsonb not null
);
alter table public.settings_archive enable row level security;
drop policy if exists "settings_archive readable by managers" on public.settings_archive;
create policy "settings_archive readable by managers" on public.settings_archive
  for select to authenticated using (public.is_spray_manager());
insert into public.settings_archive (note, course_info)
  select 'Pre-cleanup backup (§18e/§19.5): full course_info before any key removal or table move', course_info
  from public.app_settings where id = 1;

-- 2) phase54_18e_drop_dead_course_info_keys — remove the three keys only dead
--    code used (aiBrief, programAdvice, adviceInReport). Their readers were
--    deleted in §18b/§18c; a repo grep confirmed nothing reads them. course_info
--    went 39 → 36 keys; events, rainDaily and the live config all intact.
update public.app_settings
set course_info = course_info - array['aiBrief','programAdvice','adviceInReport']::text[]
where id = 1;

-- Still PENDING (NOT a DB-only change — needs matching code shipped together):
--   • §19.5 move `events` and `rainDaily` out of course_info into their own
--     tables. Both are read live in SprayApp/Weather/WeeklyReport/CommandCenter/
--     lib/weather, so a bare DB move would make the calendar + rain history
--     vanish until the readers are updated. Must ship as a code+migration PR.
--   • §18e re-sourcing of the always-empty keys (address, location,
--     emergencyPhone, directorName, sensorKey) — code changes, no destructive DB.
