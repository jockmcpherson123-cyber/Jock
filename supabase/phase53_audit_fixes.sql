-- ============================================================================
-- Phase 53 — Part B audit fixes (DB side)
--
-- All functions are SECURITY DEFINER, SET search_path = '', schema-qualified,
-- with EXECUTE revoked from anon/public and granted to authenticated.
-- No existing spray/fert/stock/tournament records are deleted or rewritten.
-- Applied as named Supabase migrations; this file is the consolidated record.
-- ============================================================================

-- ── §9. Patch a spray sheet's data without clobbering concurrent edits ──────
-- Several iPads edit the same approved sheet (tank ticks, weather, signature).
-- A whole-row save races and wipes another device's keys. patch_spray_sheet
-- merges only the keys sent (data = data || p_patch) and leaves the rest alone.
-- The §4c BEFORE UPDATE guard trigger still runs, so crew are held to the
-- allowed log/sign keys and managers' plan edits still trigger re-approval.
create or replace function public.patch_spray_sheet(p_id uuid, p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sheet public.spray_sheets;
begin
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    return jsonb_build_object('error', 'Nothing to save.');
  end if;
  select * into v_sheet from public.spray_sheets where id = p_id;
  if not found then
    return jsonb_build_object('error', 'That spray sheet no longer exists.');
  end if;
  -- Mirror the field-crew RLS: a non-manager may only touch an approved sheet
  -- (the guard trigger then limits which keys). Managers may patch any sheet.
  if not public.is_spray_manager() and v_sheet.status <> 'approved' then
    return jsonb_build_object('error', 'Only a manager can change this spray.');
  end if;
  update public.spray_sheets
     set data = coalesce(data, '{}'::jsonb) || p_patch,
         updated_at = now()
   where id = p_id
   returning * into v_sheet;
  return jsonb_build_object('ok', true, 'sheet', row_to_json(v_sheet));
end $$;
revoke execute on function public.patch_spray_sheet(uuid, jsonb) from anon, public;
grant execute on function public.patch_spray_sheet(uuid, jsonb) to authenticated;

-- ── §10. Settings saves ─────────────────────────────────────────────────────
-- The Soil Types column never existed in the live database, so saving it failed.
alter table public.app_settings add column if not exists soil_types jsonb default '[]'::jsonb;

-- Merge-save single keys of course_info (course_info = course_info || patch), so
-- two screens saving different keys don't overwrite each other's whole blob.
-- Managers only.
create or replace function public.patch_course_info(p_patch jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_info jsonb;
begin
  if not public.is_spray_manager() then
    return jsonb_build_object('error', 'Only a manager can change settings.');
  end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    return jsonb_build_object('error', 'Nothing to save.');
  end if;
  update public.app_settings
     set course_info = coalesce(course_info, '{}'::jsonb) || p_patch,
         updated_at = now()
   where id = 1
   returning course_info into v_info;
  if not found then
    insert into public.app_settings (id, course_info, updated_at)
    values (1, p_patch, now())
    returning course_info into v_info;
  end if;
  return jsonb_build_object('ok', true, 'course_info', v_info);
end $$;
revoke execute on function public.patch_course_info(jsonb) from anon, public;
grant execute on function public.patch_course_info(jsonb) to authenticated;

-- ── §11. Assistant counts as a manager for writes ──────────────────────────
-- The UI treats `assistant` as a manager, but the write policies only allowed
-- superintendent/director, so an assistant's saves failed and their deletes
-- "worked" then reappeared. Move every write policy onto is_spray_manager()
-- (assistant/superintendent/director). Approval stays director-only through
-- approve_spray_sheet; the §4c trigger already uses is_spray_manager().
drop policy if exists "settings writable by managers" on public.app_settings;
create policy "settings writable by managers" on public.app_settings
  for all to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());

drop policy if exists "products writable by managers" on public.products;
create policy "products writable by managers" on public.products
  for all to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());

drop policy if exists "sheets deletable by managers" on public.spray_sheets;
create policy "sheets deletable by managers" on public.spray_sheets
  for delete to authenticated using (public.is_spray_manager());

drop policy if exists "sheets insertable by managers" on public.spray_sheets;
create policy "sheets insertable by managers" on public.spray_sheets
  for insert to authenticated with check (public.is_spray_manager());

drop policy if exists "sheets updatable by managers" on public.spray_sheets;
create policy "sheets updatable by managers" on public.spray_sheets
  for update to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());

drop policy if exists "sheets readable by role" on public.spray_sheets;
create policy "sheets readable by role" on public.spray_sheets
  for select to authenticated using (public.is_spray_manager() or status = 'approved');

-- Fert sheets were writable by ANY authenticated user; crew now have the fert
-- fields read-only (§9), so lock writes to managers like the spray sheets.
drop policy if exists "fert insertable" on public.fert_sheets;
create policy "fert insertable" on public.fert_sheets
  for insert to authenticated with check (public.is_spray_manager());

drop policy if exists "fert updatable" on public.fert_sheets;
create policy "fert updatable" on public.fert_sheets
  for update to authenticated using (public.is_spray_manager()) with check (public.is_spray_manager());

drop policy if exists "fert deletable" on public.fert_sheets;
create policy "fert deletable" on public.fert_sheets
  for delete to authenticated using (public.is_spray_manager());

-- ── §14. Tournament — unique badge codes ───────────────────────────────────
-- A badge code must be unique within a tournament (two people can't share a
-- scan code). Partial index so multiple rows with no code yet are still fine.
create unique index if not exists tournament_people_code_uq
  on public.tournament_people (tournament_id, code)
  where code is not null;

-- Outbox rows hold message bodies and recipient addresses — only managers
-- should read them, not every club member.
drop policy if exists "outbox select" on public.outbox;
create policy "outbox select" on public.outbox
  for select using (club_id = (select public.my_club()) and (select public.is_grounds_manager()));

-- Lead Crew tab: read each member's check-in PER SHIFT HALF (checkins[date].AM
-- / .PM, the per-half structure), derived from the shift's start time, falling
-- back to the legacy whole-day cell and then the old flat field. (Replaces the
-- phase51 version that only read the whole-day ->>'in'.)
create or replace function public.lead_bundle(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $function$
declare
  per public.tournament_people; v_teams jsonb;
begin
  if p_token_hash is null or length(p_token_hash) < 32 then return null; end if;
  select * into per from public.tournament_people where portal_token_hash = p_token_hash limit 1;
  if not found then return null; end if;
  if per.portal_expires_at is not null and per.portal_expires_at < now() then return null; end if;

  select coalesce(jsonb_agg(s.grp order by s.dsort, s.ssort, s.jobname), '[]'::jsonb)
  into v_teams from (
    select td.sort as dsort, ts.sort as ssort, j.name as jobname,
      jsonb_build_object(
        'dayShiftId', a.day_shift_id, 'date', td.date, 'dayLabel', td.label,
        'shiftName', ts.name, 'start', to_char(coalesce(ds.start_time, ts.start_time), 'HH24:MI'),
        'jobName', j.name,
        'members', jsonb_agg(jsonb_build_object(
          'id', op.id, 'name', op.name, 'first', split_part(op.name, ' ', 1),
          'role', coalesce(op.role, op.data->>'role', 'Volunteer'),
          'phone', coalesce(nullif(op.phone, ''), op.data->>'phone', ''),
          'photo', coalesce(nullif(op.photo_url, ''), op.data->>'photo', ''),
          'holes', coalesce(to_jsonb(a.holes), '[]'::jsonb),
          'equipment', coalesce(eq.name, ''),
          'inAt', coalesce(
            op.data->'checkins'->(td.date::text)->(case when extract(hour from coalesce(ds.start_time, ts.start_time)) < 12 then 'AM' else 'PM' end)->>'in',
            op.data->'checkins'->(td.date::text)->>'in',
            case when not (op.data ? 'checkins') then op.data->>'checkedInAt' end),
          'outAt', coalesce(
            op.data->'checkins'->(td.date::text)->(case when extract(hour from coalesce(ds.start_time, ts.start_time)) < 12 then 'AM' else 'PM' end)->>'out',
            op.data->'checkins'->(td.date::text)->>'out',
            case when not (op.data ? 'checkins') then op.data->>'checkedOutAt' end)
        ) order by a.position, op.name)
      ) as grp
    from public.jobs j
    join public.assignments a on a.job_id = j.id
    join public.day_shifts ds on ds.id = a.day_shift_id
    join public.tournament_days td on td.id = ds.day_id
    join public.tournament_shifts ts on ts.id = ds.shift_id
    left join public.equipment eq on eq.id = a.equipment_id
    join public.tournament_people op on op.id = a.person_id
    where j.team_lead_id = per.id and a.person_id <> per.id
    group by a.day_shift_id, td.date, td.label, td.sort, ts.name, ts.sort, j.id, j.name,
             coalesce(ds.start_time, ts.start_time)
  ) s;

  return jsonb_build_object(
    'isLead', exists(select 1 from public.jobs where team_lead_id = per.id),
    'firstName', split_part(per.name, ' ', 1),
    'teams', v_teams);
end; $function$;
revoke all on function public.lead_bundle(text) from public, anon, authenticated;
grant execute on function public.lead_bundle(text) to service_role;

-- Check-in writes ONLY the check-in cell (data.checkins[date][half]) plus the
-- flat mirror fields, via jsonb_set — never a whole-data overwrite — so a
-- concurrent desk edit of the same person isn't clobbered. First scan wins;
-- a manual check-in from a far-away phone is flagged needsReview for the desk.
create or replace function public.tp_set_checkin(
  p_id uuid, p_checked_in boolean, p_date text, p_half text default 'AM',
  p_method text default 'desk', p_needs_review boolean default false)
returns public.tournament_people language plpgsql security definer set search_path = public as $$
declare
  v public.tournament_people;
  d jsonb; day jsonb; cell jsonb; v_half text := coalesce(nullif(p_half, ''), 'AM');
  now_ts text := now()::text;
begin
  select * into v from public.tournament_people where id = p_id for update;
  if not found then raise exception 'That person is not on the roster.'; end if;
  d := coalesce(v.data, '{}'::jsonb);

  if p_date is not null and p_date <> '' then
    day := coalesce(d->'checkins'->p_date, '{}'::jsonb);
    -- Migrate a legacy whole-day cell into its AM slot the first time it's touched.
    if (day ? 'in') or (day ? 'out') or (day ? 'method') then
      day := jsonb_build_object('AM', jsonb_build_object('in', day->'in', 'out', day->'out', 'method', day->'method'));
    end if;
    cell := coalesce(day->v_half, '{}'::jsonb);
    if p_checked_in then
      if not (cell ? 'in') or cell->>'in' is null then cell := jsonb_set(cell, '{in}', to_jsonb(now_ts)); end if;
      cell := jsonb_set(cell, '{out}', 'null'::jsonb);
      if not (cell ? 'method') or cell->>'method' is null then cell := jsonb_set(cell, '{method}', to_jsonb(p_method)); end if;
      if p_needs_review then cell := jsonb_set(cell, '{needsReview}', 'true'::jsonb); end if;
    else
      cell := jsonb_set(cell, '{out}', to_jsonb(now_ts));
    end if;
    day := jsonb_set(day, array[v_half], cell, true);
    d := jsonb_set(d, array['checkins', p_date], day, true);
    d := jsonb_set(d, '{checkedInAt}', coalesce(cell->'in', 'null'::jsonb));
    d := jsonb_set(d, '{checkedOutAt}', coalesce(cell->'out', 'null'::jsonb));
    d := jsonb_set(d, '{checkinMethod}', coalesce(cell->'method', d->'checkinMethod', 'null'::jsonb));
  else
    if p_checked_in then d := jsonb_set(jsonb_set(d, '{checkedInAt}', to_jsonb(now_ts)), '{checkedOutAt}', 'null'::jsonb);
    else d := jsonb_set(d, '{checkedOutAt}', to_jsonb(now_ts)); end if;
  end if;

  update public.tournament_people set data = d, updated_at = now() where id = p_id returning * into v;
  return v;
end $$;
revoke all on function public.tp_set_checkin(uuid, boolean, text, text, text, boolean) from public, anon;
grant execute on function public.tp_set_checkin(uuid, boolean, text, text, text, boolean) to authenticated, service_role;

-- Portal links expire (default = event end + 2 days), so an old link stops
-- working. Set at mint time (lib/db.setPortalToken); checked in portal_bundle,
-- lead_bundle, mark_seen and the portal check-in route.
alter table public.tournament_people add column if not exists portal_expires_at timestamptz;

-- portal_bundle (phase51 body) + the expiry guard.
create or replace function public.portal_bundle(p_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $function$
declare
  per public.tournament_people; tn public.tournaments; club_name text;
  v_days jsonb; v_assign jsonb; v_team jsonb; v_updates jsonb; v_islead boolean;
begin
  if p_token_hash is null or length(p_token_hash) < 32 then return null; end if;
  select * into per from public.tournament_people where portal_token_hash = p_token_hash limit 1;
  if not found then return null; end if;
  if per.portal_expires_at is not null and per.portal_expires_at < now() then return null; end if;
  if per.portal_first_opened_at is null then
    update public.tournament_people set portal_first_opened_at = now() where id = per.id;
  end if;
  select * into tn from public.tournaments where id = per.tournament_id;
  select name into club_name from public.clubs where id = per.club_id;

  select coalesce(jsonb_agg(jsonb_build_object('date', td.date, 'label', td.label, 'shifts', coalesce(sh.shifts, '[]'::jsonb)) order by td.sort, td.date), '[]'::jsonb)
  into v_days from public.tournament_days td
  left join lateral (
    select jsonb_agg(jsonb_build_object('name', ts.name,
      'start', to_char(coalesce(ds.start_time, ts.start_time), 'HH24:MI'),
      'end', to_char(coalesce(ds.end_time, ts.end_time), 'HH24:MI'), 'active', ds.active) order by ts.sort, ts.name) as shifts
    from public.day_shifts ds join public.tournament_shifts ts on ts.id = ds.shift_id where ds.day_id = td.id
  ) sh on true where td.tournament_id = per.tournament_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'dayShiftId', a.day_shift_id, 'date', td.date, 'dayLabel', td.label, 'shiftName', ts.name,
    'start', to_char(coalesce(ds.start_time, ts.start_time), 'HH24:MI'),
    'end', to_char(coalesce(ds.end_time, ts.end_time), 'HH24:MI'), 'active', ds.active,
    'job', jsonb_build_object('name', j.name, 'description', j.description, 'meetAt', j.meet_at),
    'holes', coalesce(to_jsonb(a.holes), '[]'::jsonb), 'equipment', coalesce(eq.name, ''),
    'teamLead', case when tl.id is not null and tl.id <> per.id
      then jsonb_build_object('name', tl.name, 'phone', coalesce(nullif(tl.phone, ''), tl.data->>'phone', '')) else null end,
    'position', a.position) order by td.sort, td.date, ts.sort), '[]'::jsonb)
  into v_assign from public.assignments a
  join public.day_shifts ds on ds.id = a.day_shift_id
  join public.tournament_days td on td.id = ds.day_id
  join public.tournament_shifts ts on ts.id = ds.shift_id
  join public.jobs j on j.id = a.job_id
  left join public.equipment eq on eq.id = a.equipment_id
  left join public.tournament_people tl on tl.id = j.team_lead_id
  where a.person_id = per.id;

  select coalesce(jsonb_object_agg(ds_id, members), '{}'::jsonb) into v_team from (
    select a.day_shift_id::text as ds_id,
      jsonb_agg(distinct jsonb_build_object('name', op.name, 'first', split_part(op.name, ' ', 1),
        'photo', coalesce(nullif(op.photo_url, ''), op.data->>'photo', ''))) as members
    from public.assignments a
    join public.assignments oa on oa.day_shift_id = a.day_shift_id and oa.job_id = a.job_id and oa.person_id <> per.id
    join public.tournament_people op on op.id = oa.person_id
    where a.person_id = per.id group by a.day_shift_id
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'title', u.title, 'body', u.body,
    'urgent', u.urgent, 'postedAt', u.posted_at, 'seenAt', ur.seen_at) order by u.posted_at desc), '[]'::jsonb)
  into v_updates from public.update_recipients ur join public.updates u on u.id = ur.update_id
  where ur.person_id = per.id;

  select exists(select 1 from public.jobs where team_lead_id = per.id) into v_islead;

  return jsonb_build_object(
    'person', jsonb_build_object('id', per.id, 'name', per.name, 'firstName', split_part(per.name, ' ', 1),
      'role', coalesce(per.role, per.data->>'role', 'Volunteer'), 'photo', coalesce(nullif(per.photo_url, ''), per.data->>'photo', ''),
      'isLead', v_islead),
    'tournament', jsonb_build_object('id', tn.id, 'name', tn.name, 'startDate', tn.start_date, 'endDate', tn.end_date, 'location', tn.location,
      'logo', coalesce(tn.data->'handbook'->>'logo', ''), 'clubName', coalesce(club_name, ''),
      'sponsors', coalesce(tn.data->'handbook'->'sponsors', '[]'::jsonb),
      'meals', coalesce(tn.data->'meals', '[]'::jsonb),
      'contacts', coalesce(tn.data->'contacts', '[]'::jsonb),
      'hasMap', (jsonb_typeof(tn.data->'maps') = 'array' and jsonb_array_length(coalesce(tn.data->'maps','[]'::jsonb)) > 0)),
    'days', v_days, 'assignments', v_assign, 'team', v_team, 'updates', v_updates);
end; $function$;

-- mark_seen + the expiry guard.
create or replace function public.mark_seen(p_token_hash text, p_update_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare per_id uuid; v_exp timestamptz;
begin
  if p_token_hash is null or p_update_id is null then return false; end if;
  select id, portal_expires_at into per_id, v_exp from public.tournament_people where portal_token_hash = p_token_hash limit 1;
  if per_id is null then return false; end if;
  if v_exp is not null and v_exp < now() then return false; end if;
  update public.update_recipients set seen_at = coalesce(seen_at, now())
    where update_id = p_update_id and person_id = per_id;
  return found;
end; $$;
revoke execute on function public.mark_seen(text, uuid) from public, anon, authenticated;
grant  execute on function public.mark_seen(text, uuid) to service_role;

-- ── §16. Database tidy-up ───────────────────────────────────────────────────
-- Cover every unindexed foreign key the Supabase advisor flagged (43).
create index if not exists actuals_import_batch_id_fkey_ix on public.actuals (import_batch_id);
create index if not exists area_history_changed_by_fkey_ix on public.area_history (changed_by);
create index if not exists area_history_club_id_fkey_ix on public.area_history (club_id);
create index if not exists areas_course_id_fkey_ix on public.areas (course_id);
create index if not exists areas_updated_by_fkey_ix on public.areas (updated_by);
create index if not exists budget_audit_user_id_fkey_ix on public.budget_audit (user_id);
create index if not exists budget_years_approved_by_fkey_ix on public.budget_years (approved_by);
create index if not exists clippings_created_by_fkey_ix on public.clippings (created_by);
create index if not exists club_settings_default_imagery_id_fkey_ix on public.club_settings (default_imagery_id);
create index if not exists course_shapes_created_by_fkey_ix on public.course_shapes (created_by);
create index if not exists crew_tasks_created_by_fkey_ix on public.crew_tasks (created_by);
create index if not exists cultural_practices_created_by_fkey_ix on public.cultural_practices (created_by);
create index if not exists fert_sheets_created_by_fkey_ix on public.fert_sheets (created_by);
create index if not exists forecasts_created_by_fkey_ix on public.forecasts (created_by);
create index if not exists greens_speeds_created_by_fkey_ix on public.greens_speeds (created_by);
create index if not exists imagery_course_id_fkey_ix on public.imagery (course_id);
create index if not exists imagery_uploaded_by_fkey_ix on public.imagery (uploaded_by);
create index if not exists import_batches_uploaded_by_fkey_ix on public.import_batches (uploaded_by);
create index if not exists irrigation_features_created_by_fkey_ix on public.irrigation_features (created_by);
create index if not exists irrigation_parts_created_by_fkey_ix on public.irrigation_parts (created_by);
create index if not exists line_notes_author_id_fkey_ix on public.line_notes (author_id);
create index if not exists moisture_readings_area_id_fkey_ix on public.moisture_readings (area_id);
create index if not exists moisture_readings_course_id_fkey_ix on public.moisture_readings (course_id);
create index if not exists moisture_rounds_area_id_fkey_ix on public.moisture_rounds (area_id);
create index if not exists moisture_targets_course_id_fkey_ix on public.moisture_targets (course_id);
create index if not exists playbook_items_created_by_fkey_ix on public.playbook_items (created_by);
create index if not exists program_applications_linked_sheet_id_fkey_ix on public.program_applications (linked_sheet_id);
create index if not exists scouting_created_by_fkey_ix on public.scouting (created_by);
create index if not exists soil_tests_created_by_fkey_ix on public.soil_tests (created_by);
create index if not exists spray_sheets_created_by_fkey_ix on public.spray_sheets (created_by);
create index if not exists target_exceptions_area_id_fkey_ix on public.target_exceptions (area_id);
create index if not exists target_exceptions_target_id_fkey_ix on public.target_exceptions (target_id);
create index if not exists tournament_people_created_by_fkey_ix on public.tournament_people (created_by);
create index if not exists tournament_shift_assignments_person_id_fkey_ix on public.tournament_shift_assignments (person_id);
create index if not exists tournaments_created_by_fkey_ix on public.tournaments (created_by);
create index if not exists transfers_decided_by_fkey_ix on public.transfers (decided_by);
create index if not exists transfers_from_line_id_fkey_ix on public.transfers (from_line_id);
create index if not exists transfers_requested_by_fkey_ix on public.transfers (requested_by);
create index if not exists transfers_to_line_id_fkey_ix on public.transfers (to_line_id);
create index if not exists watering_day_approved_by_fkey_ix on public.watering_day (approved_by);
create index if not exists watering_day_club_id_fkey_ix on public.watering_day (club_id);
create index if not exists watering_plan_chosen_by_fkey_ix on public.watering_plan (chosen_by);
create index if not exists watering_plan_course_id_fkey_ix on public.watering_plan (course_id);

-- The 4 RLS policies that re-evaluated auth per row — wrapped in (select ...).
drop policy if exists "forecasts insertable" on public.forecasts;
create policy "forecasts insertable" on public.forecasts for insert to authenticated
  with check ((select public.has_budget()) and (created_by = (select auth.uid())));
drop policy if exists "transfers requestable" on public.transfers;
create policy "transfers requestable" on public.transfers for insert to authenticated
  with check ((select public.has_budget()) and (requested_by = (select auth.uid())) and (status = 'pending'::text));
drop policy if exists "line_notes insertable" on public.line_notes;
create policy "line_notes insertable" on public.line_notes for insert to authenticated
  with check ((select public.has_budget()) and (author_id = (select auth.uid())));
drop policy if exists "budget_audit insertable" on public.budget_audit;
create policy "budget_audit insertable" on public.budget_audit for insert to authenticated
  with check ((select public.has_budget()) and (user_id = (select auth.uid())));

-- Budget helpers shouldn't be callable by anon. They carry a public grant
-- (which includes anon), so revoke from public and re-grant authenticated: anon
-- is blocked, the signed-in Finance app is unchanged, and the bodies are
-- untouched. The spray guard is a trigger function nothing should call directly.
revoke execute on function public.has_budget() from public, anon;
revoke execute on function public.has_budget_admin() from public, anon;
grant execute on function public.has_budget() to authenticated;
grant execute on function public.has_budget_admin() to authenticated;
revoke execute on function public.spray_sheets_guard() from anon, authenticated, public;

-- NOT done here, deliberately: dropping the advisor's "unused" indexes (the
-- list now includes pin_attempts_dir_at_idx, which backs the §4 PIN lockout,
-- and the composite area/date indexes back real low-traffic query patterns —
-- dropping them is net-negative and easily deferred), and the blanket
-- `set search_path=''` rewrite of pre-existing / Finance security-definer
-- functions (their bodies aren't in this repo and Finance is hands-off; the
-- functions added in phase52/53 already set search_path).
