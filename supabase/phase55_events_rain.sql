-- ============================================================================
-- Phase 55 — §19.5: move the calendar (events) and rain history (rainDaily)
-- out of the app_settings.course_info blob into their own tables.
--
-- course_info was a 63 KB catch-all, 33 KB of it the `events` calendar and
-- ~6 KB the `rainDaily` running total — reloaded and re-sent on every settings
-- read and every patchCourseInfo. These two tables hold that data instead.
--
-- Safe + reversible: additive (new tables), idempotent (re-runnable), and the
-- original course_info.events / course_info.rainDaily keys are KEPT as a backup
-- (plus the full settings_archive from phase54). The app code is dual-safe —
-- it reads the tables but falls back to course_info, and writes the tables but
-- falls back to patchCourseInfo — so code and migration can land in any order.
-- A later cleanup removes the old keys once this is verified in production.
-- ============================================================================

-- ── Calendar events ─────────────────────────────────────────────────────────
-- One row per calendar event; the whole event object lives in `data`, with its
-- date mirrored to `event_date` for ordering. Writes go only through set_events()
-- (a single-transaction replace), so there's no non-atomic delete+insert window.
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  event_date date,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists events_date_idx on public.events (event_date);
alter table public.events enable row level security;
drop policy if exists "events readable by authenticated" on public.events;
create policy "events readable by authenticated" on public.events
  for select to authenticated using (true);
-- No direct write policy: all writes go through set_events() below.

create or replace function public.set_events(p_list jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_spray_manager(), false) then
    raise exception 'not authorized';
  end if;
  delete from public.events;
  insert into public.events (event_date, data)
    select nullif(e->>'date', '')::date, e
    from jsonb_array_elements(coalesce(p_list, '[]'::jsonb)) as e;
end $$;
revoke all on function public.set_events(jsonb) from public, anon;
grant execute on function public.set_events(jsonb) to authenticated;

-- ── Rain history (frozen daily totals) ──────────────────────────────────────
-- One row per day. Rain only grows or is corrected, never deleted, so a plain
-- upsert is enough — no replace semantics needed.
create table if not exists public.rain_daily (
  day date primary key,
  inches numeric not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.rain_daily enable row level security;
drop policy if exists "rain_daily readable by authenticated" on public.rain_daily;
create policy "rain_daily readable by authenticated" on public.rain_daily
  for select to authenticated using (true);
drop policy if exists "rain_daily insertable by managers" on public.rain_daily;
create policy "rain_daily insertable by managers" on public.rain_daily
  for insert to authenticated with check (public.is_spray_manager());
drop policy if exists "rain_daily updatable by managers" on public.rain_daily;
create policy "rain_daily updatable by managers" on public.rain_daily
  for update to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());

-- ── One-time copy (course_info keys kept as backup) ─────────────────────────
-- Events: only if the table is still empty, so a re-run can't duplicate.
insert into public.events (event_date, data)
  select nullif(e->>'date', '')::date, e
  from public.app_settings, jsonb_array_elements(coalesce(course_info->'events', '[]'::jsonb)) as e
  where id = 1
    and jsonb_typeof(course_info->'events') = 'array'
    and not exists (select 1 from public.events);

-- Rain: upsert each day; on conflict keep what's already there (idempotent).
insert into public.rain_daily (day, inches)
  select key::date, (value)::numeric
  from public.app_settings, jsonb_each_text(coalesce(course_info->'rainDaily', '{}'::jsonb))
  where id = 1 and key ~ '^\d{4}-\d{2}-\d{2}$'
  on conflict (day) do nothing;
