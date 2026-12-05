-- ============================================================================
--  Grounds Operations — PHASE 44 (Tournament Portal §1: lock down the tables)
-- ============================================================================
--  Run (once) in Supabase → SQL Editor. Safe to re-run.
--
--  Today the three tournament tables let ANY signed-in account read, change and
--  delete every row, and they have no club_id. Before portal links, emails and
--  (optional) phone numbers live in them, this scopes them to the club and to
--  grounds managers, exactly like the rest of the app (areas, moisture, …).
--
--  Also folds in the three non-Finance security-advisor fixes (functions that
--  anonymous callers could run; the per-row auth re-check on profiles). Finance
--  items are intentionally left for Jock to decide and are NOT touched here.
-- ============================================================================

-- ── 1. club_id on the three tournament tables ───────────────────────────────
alter table public.tournaments        add column if not exists club_id uuid references public.clubs (id) on delete cascade;
alter table public.tournament_people  add column if not exists club_id uuid references public.clubs (id) on delete cascade;
alter table public.tournament_signups add column if not exists club_id uuid references public.clubs (id) on delete cascade;

-- Backfill existing rows with the one club on this install, and default new
-- inserts to it too (a single-club convenience + a safety net; the app also
-- sets club_id explicitly). No hard-coded id — read it from clubs.
do $$
declare cid uuid;
begin
  select id into cid from public.clubs order by created_at limit 1;
  if cid is null then raise exception 'phase44: no club row found to scope the tournament tables'; end if;
  update public.tournaments        set club_id = cid where club_id is null;
  update public.tournament_people  set club_id = cid where club_id is null;
  update public.tournament_signups set club_id = cid where club_id is null;
  execute format('alter table public.tournaments        alter column club_id set default %L', cid);
  execute format('alter table public.tournament_people  alter column club_id set default %L', cid);
  execute format('alter table public.tournament_signups alter column club_id set default %L', cid);
end $$;

alter table public.tournaments        alter column club_id set not null;
alter table public.tournament_people  alter column club_id set not null;
alter table public.tournament_signups alter column club_id set not null;

create index if not exists tournaments_club_idx        on public.tournaments (club_id);
create index if not exists tournament_people_club_idx  on public.tournament_people (club_id);
create index if not exists tournament_signups_club_idx on public.tournament_signups (club_id);

-- ── 2. Replace the wide-open policies ───────────────────────────────────────
-- One policy per action (no overlapping readable + writable), and the
-- (select …) form so each check runs once per query, not once per row.

-- tournaments
drop policy if exists "tournaments readable"   on public.tournaments;
drop policy if exists "tournaments insertable"  on public.tournaments;
drop policy if exists "tournaments updatable"   on public.tournaments;
drop policy if exists "tournaments deletable"   on public.tournaments;
create policy "tournaments select" on public.tournaments for select to authenticated
  using (club_id = (select public.my_club()));
create policy "tournaments insert" on public.tournaments for insert to authenticated
  with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()));
create policy "tournaments update" on public.tournaments for update to authenticated
  using (club_id = (select public.my_club()) and (select public.is_grounds_manager()))
  with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()));
create policy "tournaments delete" on public.tournaments for delete to authenticated
  using (club_id = (select public.my_club()) and (select public.is_grounds_manager()));

-- tournament_people
drop policy if exists "tournament_people readable"   on public.tournament_people;
drop policy if exists "tournament_people insertable"  on public.tournament_people;
drop policy if exists "tournament_people updatable"   on public.tournament_people;
drop policy if exists "tournament_people deletable"   on public.tournament_people;
create policy "tournament_people select" on public.tournament_people for select to authenticated
  using (club_id = (select public.my_club()));
create policy "tournament_people insert" on public.tournament_people for insert to authenticated
  with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()));
create policy "tournament_people update" on public.tournament_people for update to authenticated
  using (club_id = (select public.my_club()) and (select public.is_grounds_manager()))
  with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()));
create policy "tournament_people delete" on public.tournament_people for delete to authenticated
  using (club_id = (select public.my_club()) and (select public.is_grounds_manager()));

-- tournament_signups (public sign-ups are inserted server-side with the service
-- role, which bypasses RLS — so no anon/authenticated insert policy is needed;
-- managers read, approve and delete them).
drop policy if exists "tournament_signups readable"  on public.tournament_signups;
drop policy if exists "tournament_signups updatable" on public.tournament_signups;
drop policy if exists "tournament_signups deletable" on public.tournament_signups;
create policy "tournament_signups select" on public.tournament_signups for select to authenticated
  using (club_id = (select public.my_club()));
create policy "tournament_signups update" on public.tournament_signups for update to authenticated
  using (club_id = (select public.my_club()) and (select public.is_grounds_manager()))
  with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()));
create policy "tournament_signups delete" on public.tournament_signups for delete to authenticated
  using (club_id = (select public.my_club()) and (select public.is_grounds_manager()));

-- ── 3. Security-advisor fixes (non-Finance) ─────────────────────────────────
-- (1) SECURITY DEFINER helpers should not be callable with the public (anon)
--     key. Postgres grants function EXECUTE to PUBLIC by default, so we revoke
--     from PUBLIC (not just anon) and then re-grant to `authenticated`, which
--     the RLS policies evaluate as the signed-in user and still need.
revoke execute on function public.current_user_role()  from public, anon;
revoke execute on function public.is_grounds_manager() from public, anon;
revoke execute on function public.my_club()            from public, anon;
grant  execute on function public.current_user_role()  to authenticated;
grant  execute on function public.is_grounds_manager() to authenticated;
grant  execute on function public.my_club()            to authenticated;
-- These two are only ever run by the database itself (a trigger / internal),
-- never by a client, so no client role may call them.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

-- (3) profiles: wrap auth.uid() in (select …) so it is evaluated once per query.
drop policy if exists "users can update their own profile" on public.profiles;
create policy "users can update their own profile" on public.profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Finance items (has_budget / has_budget_admin, and the forecasts / transfers /
-- line_notes / budget_audit policies) are HANDS OFF and deliberately not here.
