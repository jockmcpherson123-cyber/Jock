-- ============================================================================
--  Grounds Operations — PHASE 48 (Tournament Portal §5: updates + "seen")
-- ============================================================================
--  Run (once) in Supabase → SQL Editor, AFTER phase47. Safe to re-run.
--
--  mark_seen(token_hash, update_id): the portal "Got it" button. First tap wins
--  (seen_at = coalesce(seen_at, now())). SECURITY DEFINER, service_role only.
--  portal_bundle also now returns the person's updates (newest first) with each
--  one's seen_at, so the Today tab can show unread cards and the bell its dot.
-- ============================================================================

create or replace function public.mark_seen(p_token_hash text, p_update_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare per_id uuid;
begin
  if p_token_hash is null or p_update_id is null then return false; end if;
  select id into per_id from public.tournament_people where portal_token_hash = p_token_hash limit 1;
  if per_id is null then return false; end if;
  update public.update_recipients set seen_at = coalesce(seen_at, now())
    where update_id = p_update_id and person_id = per_id;
  return found;
end;
$$;
revoke execute on function public.mark_seen(text, uuid) from public, anon, authenticated;
grant  execute on function public.mark_seen(text, uuid) to service_role;

-- portal_bundle v3: adds 'updates'.
create or replace function public.portal_bundle(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  per public.tournament_people;
  tn  public.tournaments;
  club_name text;
  v_days jsonb;
  v_assign jsonb;
  v_team jsonb;
  v_updates jsonb;
begin
  if p_token_hash is null or length(p_token_hash) < 32 then return null; end if;
  select * into per from public.tournament_people where portal_token_hash = p_token_hash limit 1;
  if not found then return null; end if;

  if per.portal_first_opened_at is null then
    update public.tournament_people set portal_first_opened_at = now() where id = per.id;
  end if;

  select * into tn from public.tournaments where id = per.tournament_id;
  select name into club_name from public.clubs where id = per.club_id;

  select coalesce(jsonb_agg(jsonb_build_object('date', td.date, 'label', td.label, 'shifts', coalesce(sh.shifts, '[]'::jsonb)) order by td.sort, td.date), '[]'::jsonb)
  into v_days
  from public.tournament_days td
  left join lateral (
    select jsonb_agg(jsonb_build_object(
      'name', ts.name,
      'start', to_char(coalesce(ds.start_time, ts.start_time), 'HH24:MI'),
      'end',   to_char(coalesce(ds.end_time,   ts.end_time),   'HH24:MI'),
      'active', ds.active
    ) order by ts.sort, ts.name) as shifts
    from public.day_shifts ds join public.tournament_shifts ts on ts.id = ds.shift_id
    where ds.day_id = td.id
  ) sh on true
  where td.tournament_id = per.tournament_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'dayShiftId', a.day_shift_id,
    'date', td.date, 'dayLabel', td.label, 'shiftName', ts.name,
    'start', to_char(coalesce(ds.start_time, ts.start_time), 'HH24:MI'),
    'end',   to_char(coalesce(ds.end_time,   ts.end_time),   'HH24:MI'),
    'active', ds.active,
    'job', jsonb_build_object('name', j.name, 'description', j.description, 'meetAt', j.meet_at),
    'holes', coalesce(to_jsonb(a.holes), '[]'::jsonb),
    'equipment', coalesce(eq.name, ''),
    'teamLead', case when tl.id is not null and tl.id <> per.id
      then jsonb_build_object('name', tl.name, 'phone', coalesce(nullif(tl.phone, ''), tl.data->>'phone', '')) else null end,
    'position', a.position
  ) order by td.sort, td.date, ts.sort), '[]'::jsonb)
  into v_assign
  from public.assignments a
  join public.day_shifts ds on ds.id = a.day_shift_id
  join public.tournament_days td on td.id = ds.day_id
  join public.tournament_shifts ts on ts.id = ds.shift_id
  join public.jobs j on j.id = a.job_id
  left join public.equipment eq on eq.id = a.equipment_id
  left join public.tournament_people tl on tl.id = j.team_lead_id
  where a.person_id = per.id;

  select coalesce(jsonb_object_agg(ds_id, members), '{}'::jsonb)
  into v_team
  from (
    select a.day_shift_id::text as ds_id,
      jsonb_agg(distinct jsonb_build_object(
        'name', op.name, 'first', split_part(op.name, ' ', 1),
        'photo', coalesce(nullif(op.photo_url, ''), op.data->>'photo', '')
      )) as members
    from public.assignments a
    join public.assignments oa on oa.day_shift_id = a.day_shift_id and oa.job_id = a.job_id and oa.person_id <> per.id
    join public.tournament_people op on op.id = oa.person_id
    where a.person_id = per.id
    group by a.day_shift_id
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', u.id, 'title', u.title, 'body', u.body, 'urgent', u.urgent,
    'postedAt', u.posted_at, 'seenAt', ur.seen_at
  ) order by u.posted_at desc), '[]'::jsonb)
  into v_updates
  from public.update_recipients ur join public.updates u on u.id = ur.update_id
  where ur.person_id = per.id;

  return jsonb_build_object(
    'person', jsonb_build_object(
      'id', per.id, 'name', per.name, 'firstName', split_part(per.name, ' ', 1),
      'role', coalesce(per.role, per.data->>'role', 'Volunteer'),
      'photo', coalesce(nullif(per.photo_url, ''), per.data->>'photo', '')
    ),
    'tournament', jsonb_build_object(
      'name', tn.name, 'startDate', tn.start_date, 'endDate', tn.end_date, 'location', tn.location,
      'logo', coalesce(tn.data->'handbook'->>'logo', ''), 'clubName', coalesce(club_name, ''),
      'sponsors', coalesce(tn.data->'handbook'->'sponsors', '[]'::jsonb)
    ),
    'days', v_days, 'assignments', v_assign, 'team', v_team, 'updates', v_updates
  );
end;
$$;
revoke execute on function public.portal_bundle(text) from public, anon, authenticated;
grant  execute on function public.portal_bundle(text) to service_role;
