-- ============================================================================
--  Grounds Operations — PHASE 46 (Tournament Portal §3: portal_bundle)
-- ============================================================================
--  Run (once) in Supabase → SQL Editor, AFTER phase45. Safe to re-run.
--
--  The crew portal at /me/<token> is a SERVER route: it hashes the link token
--  and calls this one function with the service key to get everything the page
--  needs in a single round trip, without ever loosening row-level security for
--  the public. The function is SECURITY DEFINER, EXECUTE is revoked from anon
--  and authenticated, and granted to service_role only — so the public API key
--  cannot call it and a database leak of the hash cannot open anyone's portal.
--
--  This version returns the person + the event's basics and stamps the first
--  open; later steps extend the same function with shifts, team and updates.
-- ============================================================================

create or replace function public.portal_bundle(p_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  per  public.tournament_people;
  tn   public.tournaments;
  club_name text;
begin
  if p_token_hash is null or length(p_token_hash) < 32 then
    return null;
  end if;

  select * into per from public.tournament_people where portal_token_hash = p_token_hash limit 1;
  if not found then
    return null;
  end if;

  -- Record the first time the link is opened (no extra request).
  if per.portal_first_opened_at is null then
    update public.tournament_people set portal_first_opened_at = now() where id = per.id;
  end if;

  select * into tn from public.tournaments where id = per.tournament_id;
  select name into club_name from public.clubs where id = per.club_id;

  return jsonb_build_object(
    'person', jsonb_build_object(
      'id', per.id,
      'name', per.name,
      'firstName', split_part(per.name, ' ', 1),
      'role', coalesce(per.role, per.data->>'role', 'Volunteer')
    ),
    'tournament', jsonb_build_object(
      'name', tn.name,
      'startDate', tn.start_date,
      'endDate', tn.end_date,
      'location', tn.location,
      'logo', coalesce(tn.data->'handbook'->>'logo', ''),
      'clubName', coalesce(club_name, '')
    )
  );
end;
$$;

revoke execute on function public.portal_bundle(text) from public, anon, authenticated;
grant  execute on function public.portal_bundle(text) to service_role;
