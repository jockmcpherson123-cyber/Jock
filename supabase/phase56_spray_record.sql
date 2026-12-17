-- ════════════════════════════════════════════════════════════════════════
--  phase56_spray_record.sql — Spray 1: approval + the applicator's record.
--
--  Builds on the existing spray functions (approve_spray_sheet,
--  patch_spray_sheet, adjust_product_stock, set_director_pin,
--  spray_sheets_guard). Adds:
--    • approval by a director OR a superintendent (was director-only);
--    • set_director_pin: a superintendent may set their OWN PIN, a director
--      may set anyone's on the Approve-sprays list;
--    • cancel_spray_sheet — release an approved-but-never-sprayed hold;
--    • file_spray_record — the applicator sign-off that files the Maryland
--      record and moves stock off for good, in one transaction;
--    • a filed-record lock (and a no-delete guard) on spray_sheets;
--    • spray_sheet_history + reopen_spray_sheet — reopen a filed record for a
--      correction, keeping the whole old row and putting its stock back.
--
--  Every function is security definer, search_path = '', schema-qualified,
--  with execute revoked from anon and public. No existing sheet data is
--  touched. Safe to re-run (idempotent).
--
--  NOTE: this project is on the Supabase free plan, so there is no database
--  branch to dry-run against. This migration is committed but NOT applied by
--  the agent; it is applied once, by hand, alongside the client deploy.
-- ════════════════════════════════════════════════════════════════════════

-- ── Columns: fast report filtering, set only by file_spray_record ──────────
alter table public.spray_sheets add column if not exists filed_by text;
alter table public.spray_sheets add column if not exists filed_at timestamptz;

-- ── §1  Approval by a director OR a superintendent ─────────────────────────
-- Only the role check (and its message) change; everything else is as before.
create or replace function public.approve_spray_sheet(p_sheet_id uuid, p_director text, p_pin text, p_signature text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sheet public.spray_sheets;
  v_hash text;
  v_wrong int;
begin
  if coalesce(public.current_user_role(), '') not in ('director','superintendent') then
    return jsonb_build_object('error', 'Only a director or superintendent can approve a spray.');
  end if;
  select * into v_sheet from public.spray_sheets where id = p_sheet_id;
  if not found then return jsonb_build_object('error', 'That spray sheet no longer exists.'); end if;
  if v_sheet.status = 'approved' then return jsonb_build_object('error', 'This spray is already approved.'); end if;
  if not exists (select 1 from public.app_settings where id = 1 and directors ? p_director) then
    return jsonb_build_object('error', 'That name is not in the Directors list.');
  end if;
  select pin_hash into v_hash from public.director_pin_hashes where director_name = p_director;
  if v_hash is null then
    return jsonb_build_object('error', 'Set an approval PIN in Settings → People first.');
  end if;
  select count(*) into v_wrong from public.pin_attempts
    where director_name = p_director and at > now() - interval '15 minutes';
  if v_wrong >= 5 then
    return jsonb_build_object('error', 'Too many wrong PINs. Try again in 15 minutes.');
  end if;
  if extensions.crypt(p_pin, v_hash) <> v_hash then
    insert into public.pin_attempts (director_name, sheet_id) values (p_director, p_sheet_id);
    return jsonb_build_object('error', 'That PIN doesn''t match — try again.');
  end if;

  perform set_config('app.spray_approve', 'on', true);
  update public.spray_sheets
     set status = 'approved',
         director_sig = p_director,
         director_date = now(),
         data = coalesce(data, '{}'::jsonb) || jsonb_build_object('directorSignature', p_signature)
   where id = p_sheet_id
   returning * into v_sheet;
  return jsonb_build_object('ok', true, 'sheet', row_to_json(v_sheet));
end $function$;

-- ── §1.4  set_director_pin: own name for a superintendent, anyone for a director
create or replace function public.set_director_pin(p_director text, p_pin text)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_role text := coalesce(public.current_user_role(), '');
  v_name text;
begin
  if v_role not in ('director','superintendent') then
    raise exception 'Only a director or superintendent can set an approval PIN.';
  end if;
  if not exists (select 1 from public.app_settings where id = 1 and directors ? p_director) then
    raise exception 'That name is not in the Directors list.';
  end if;
  if v_role = 'superintendent' then
    select full_name into v_name from public.profiles where id = auth.uid();
    if coalesce(v_name, '') <> p_director then
      raise exception 'A superintendent can only set their own PIN.';
    end if;
  end if;
  if p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'A PIN must be 4 to 8 digits.';
  end if;
  insert into public.director_pin_hashes (director_name, pin_hash, updated_at)
  values (p_director, extensions.crypt(p_pin, extensions.gen_salt('bf')), now())
  on conflict (director_name) do update set pin_hash = excluded.pin_hash, updated_at = now();
end $function$;

-- ── §1b  Cancel an approved-but-never-sprayed spray (releases its hold) ─────
create or replace function public.cancel_spray_sheet(p_sheet_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sheet public.spray_sheets;
  v_name text;
begin
  if not public.is_spray_manager() then
    return jsonb_build_object('error', 'Only an assistant, superintendent or director can cancel a spray.');
  end if;
  if length(coalesce(btrim(p_reason), '')) < 3 then
    return jsonb_build_object('error', 'Give a reason for cancelling (at least 3 characters).');
  end if;
  select * into v_sheet from public.spray_sheets where id = p_sheet_id;
  if not found then return jsonb_build_object('error', 'That spray sheet no longer exists.'); end if;
  if v_sheet.filed_at is not null then
    return jsonb_build_object('error', 'A filed spray record can''t be cancelled.');
  end if;
  if v_sheet.status not in ('pending', 'approved') then
    return jsonb_build_object('error', 'Only a pending or approved spray can be cancelled.');
  end if;

  select full_name into v_name from public.profiles where id = auth.uid();
  perform set_config('app.spray_cancel', 'on', true);
  update public.spray_sheets
     set status = 'cancelled',
         data = coalesce(data, '{}'::jsonb) || jsonb_build_object(
           'cancelledBy', coalesce(v_name, ''),
           'cancelledAt', now(),
           'cancelReason', p_reason)
   where id = p_sheet_id
   returning * into v_sheet;
  -- Linked Annual Program rows show as Planned again.
  update public.program_applications set linked_sheet_id = null where linked_sheet_id = p_sheet_id;
  return jsonb_build_object('ok', true, 'sheet', row_to_json(v_sheet));
end $function$;

-- ── §3b  The applicator signs: file the record and move stock off for good ──
create or replace function public.file_spray_record(p_sheet_id uuid, p_patch jsonb, p_deductions jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sheet public.spray_sheets;
  v_data jsonb;
  v_name text;
  v_is_pesticide boolean;
  v_allowed constant text[] := array[
    'sprayerId','sprayerName','equipmentType','startedAt','finishedAt','changesFromPlan',
    'completed','completedAt','completedBy','weather','tankChecks','applicatorSignature',
    'applicatorPesticideLicense','applicatorFertilizerLicense','tanks','tanksManual','partialGallons'];
  k text;
  v_line jsonb;
  v_prod text;
  v_amt numeric;
begin
  select * into v_sheet from public.spray_sheets where id = p_sheet_id;
  if not found then return jsonb_build_object('error', 'That spray sheet no longer exists.'); end if;
  if v_sheet.status <> 'approved' then return jsonb_build_object('error', 'This spray isn''t approved yet.'); end if;
  if v_sheet.filed_at is not null then return jsonb_build_object('error', 'This spray is already filed.'); end if;

  -- Only the agreed keys may be patched here.
  for k in select jsonb_object_keys(coalesce(p_patch, '{}'::jsonb)) loop
    if not (k = any (v_allowed)) then
      return jsonb_build_object('error', format('That field can''t be set when filing: %s', k));
    end if;
  end loop;

  v_data := coalesce(v_sheet.data, '{}'::jsonb) || coalesce(p_patch, '{}'::jsonb);

  -- Pesticide sheet = any product that isn't a fertilizer / wetting agent /
  -- adjuvant / surfactant / dye / colorant (mirrors lib/calc isPesticideType).
  v_is_pesticide := exists (
    select 1
    from jsonb_array_elements(coalesce(v_data -> 'products', '[]'::jsonb)) pr
    left join public.products p on p.name = pr->>'name'
    where coalesce(p.data->>'type', pr->>'type', '') !~* 'fert|wetting|adjuvant|surfactant|\ydye\y|colou?rant'
  );

  -- Required Maryland items — the error names the first one missing.
  if coalesce(v_data->>'completedBy', '') = '' then return jsonb_build_object('error', 'Who sprayed it is missing.'); end if;
  if coalesce(v_data->>'applicatorSignature', '') = '' then return jsonb_build_object('error', 'The applicator signature is missing.'); end if;
  if coalesce(v_data->>'sprayerId', '') = '' then return jsonb_build_object('error', 'The equipment is missing.'); end if;
  if coalesce(v_data->>'startedAt', '') = '' then return jsonb_build_object('error', 'The start time is missing.'); end if;
  if coalesce(v_data->>'finishedAt', '') = '' then return jsonb_build_object('error', 'The finish time is missing.'); end if;
  if coalesce(v_data#>>'{weather,wind}', '') = '' then return jsonb_build_object('error', 'The wind speed is missing.'); end if;
  if coalesce(v_data#>>'{weather,windDir}', '') = '' then return jsonb_build_object('error', 'The wind direction is missing.'); end if;
  if v_is_pesticide and coalesce(v_data->>'applicatorPesticideLicense', '') = '' then
    return jsonb_build_object('error', 'The applicator pesticide license is missing.');
  end if;

  v_name := v_data->>'completedBy';
  perform set_config('app.spray_file', 'on', true);

  update public.spray_sheets
     set data = v_data
            || jsonb_build_object('completed', true)
            || jsonb_build_object('completedAt', coalesce(nullif(v_data->>'completedAt',''), to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')))
            || jsonb_build_object('filedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
            || jsonb_build_object('filedBy', v_name)
            || jsonb_build_object('stockDeductions', coalesce(p_deductions, '[]'::jsonb))
            || jsonb_build_object('stockDeducted', true),
         filed_by = v_name,
         filed_at = now()
   where id = p_sheet_id
   returning * into v_sheet;

  -- Stock off for good — one adjust per line, in this same transaction.
  for v_line in select value from jsonb_array_elements(coalesce(p_deductions, '[]'::jsonb)) as t(value) loop
    v_prod := v_line->>'product';
    v_amt := coalesce((v_line->>'amount')::numeric, 0);
    if v_prod is not null and v_amt <> 0 then
      perform public.adjust_product_stock(v_prod, -v_amt);
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'sheet', row_to_json(v_sheet));
end $function$;

-- ── §4b  History of changes made after filing ──────────────────────────────
create table if not exists public.spray_sheet_history (
  id bigint generated always as identity primary key,
  sheet_id uuid not null,
  changed_at timestamptz not null default now(),
  changed_by uuid,
  changed_by_name text,
  reason text not null,
  before jsonb not null
);
alter table public.spray_sheet_history enable row level security;
-- Managers may read it; nobody writes it directly (only reopen_spray_sheet,
-- which runs as the definer and so bypasses RLS).
drop policy if exists spray_sheet_history_select on public.spray_sheet_history;
create policy spray_sheet_history_select on public.spray_sheet_history
  for select to authenticated using (public.is_spray_manager());
grant select on public.spray_sheet_history to authenticated;
revoke insert, update, delete on public.spray_sheet_history from authenticated;
revoke all on public.spray_sheet_history from anon;

-- ── §4b.2  Reopen a filed record for a correction ──────────────────────────
create or replace function public.reopen_spray_sheet(p_sheet_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sheet public.spray_sheets;
  v_name text;
  v_line jsonb;
  v_prod text;
  v_amt numeric;
begin
  if coalesce(public.current_user_role(), '') not in ('director','superintendent','assistant') then
    return jsonb_build_object('error', 'Only the director, a superintendent or an assistant superintendent can reopen a record.');
  end if;
  if length(coalesce(btrim(p_reason), '')) < 5 then
    return jsonb_build_object('error', 'Give a reason for reopening (at least 5 characters).');
  end if;
  select * into v_sheet from public.spray_sheets where id = p_sheet_id;
  if not found then return jsonb_build_object('error', 'That spray sheet no longer exists.'); end if;
  if v_sheet.filed_at is null then return jsonb_build_object('error', 'This spray isn''t filed, so there''s nothing to reopen.'); end if;

  select full_name into v_name from public.profiles where id = auth.uid();

  -- Keep the whole old row.
  insert into public.spray_sheet_history (sheet_id, changed_by, changed_by_name, reason, before)
  values (p_sheet_id, auth.uid(), coalesce(v_name, ''), p_reason, row_to_json(v_sheet)::jsonb);

  -- Put the filed stock back on the shelf, exactly as it came off.
  for v_line in select value from jsonb_array_elements(coalesce(v_sheet.data -> 'stockDeductions', '[]'::jsonb)) as t(value) loop
    v_prod := v_line->>'product';
    v_amt := coalesce((v_line->>'amount')::numeric, 0);
    if v_prod is not null and v_amt <> 0 then
      perform public.adjust_product_stock(v_prod, v_amt);
    end if;
  end loop;

  perform set_config('app.spray_reopen', 'on', true);
  update public.spray_sheets
     set status = 'approved',
         filed_by = null,
         filed_at = null,
         data = (coalesce(data, '{}'::jsonb)
                   - 'filedAt' - 'filedBy' - 'completed' - 'completedAt'
                   - 'applicatorSignature' - 'stockDeducted' - 'stockDeductions')
                || jsonb_build_object('amendedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
   where id = p_sheet_id
   returning * into v_sheet;

  return jsonb_build_object('ok', true, 'sheet', row_to_json(v_sheet));
end $function$;

-- ── §1b / §3a / §4a  Extend the before-update guard ────────────────────────
-- Adds: a filed-record lock; cancel must go through cancel_spray_sheet; the
-- updated crew-key list (equipment/time/changesFromPlan in, stock keys out);
-- and a bypass for filing / reopening, which run as the definer functions.
create or replace function public.spray_sheets_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  changed_key text;
  allowed_crew_keys constant text[] := array[
    'completed','completedAt','completedBy','weather','tankChecks','applicatorSignature',
    'applicatorPesticideLicense','applicatorFertilizerLicense','partialGallons','tanks','tanksManual',
    'sprayerId','sprayerName','equipmentType','startedAt','finishedAt','changesFromPlan'];
  reapprove_keys constant text[] := array[
    'products','targets','instructions','ppe','course','sqft','galTank','waterRate','nozzle','psi'];
  mgr boolean := public.is_spray_manager();
  old_data jsonb := coalesce(old.data, '{}'::jsonb);
  new_data jsonb := coalesce(new.data, '{}'::jsonb);
  reapprove boolean := false;
  filing boolean := coalesce(current_setting('app.spray_file', true), '') = 'on';
  reopening boolean := coalesce(current_setting('app.spray_reopen', true), '') = 'on';
begin
  -- §4a A filed record is locked; only file_spray_record / reopen_spray_sheet touch it.
  if old.filed_at is not null and not filing and not reopening then
    raise exception 'This spray is filed. Reopen it to make changes.';
  end if;

  -- Approval goes through the Approve button.
  if new.status = 'approved' and old.status is distinct from 'approved'
     and coalesce(current_setting('app.spray_approve', true), '') <> 'on' then
    raise exception 'Approve through the Approve button.';
  end if;

  -- §1b Cancellation goes through "Cancel this spray".
  if new.status = 'cancelled' and old.status is distinct from 'cancelled'
     and coalesce(current_setting('app.spray_cancel', true), '') <> 'on' then
    raise exception 'Cancel through the Cancel button.';
  end if;

  -- Crew edits to an approved sheet are limited to the crew keys — unless a
  -- definer function (filing / reopening) is driving the change.
  if old.status = 'approved' and not mgr and not filing and not reopening then
    if new.sheet_type   is distinct from old.sheet_type
       or new.spray_date   is distinct from old.spray_date
       or new.area         is distinct from old.area
       or new.status       is distinct from old.status
       or new.director_sig is distinct from old.director_sig
       or new.director_date is distinct from old.director_date
       or new.created_by   is distinct from old.created_by then
      raise exception 'Only a manager can change an approved spray.';
    end if;
    for changed_key in
      select k from (
        select jsonb_object_keys(old_data) as k
        union
        select jsonb_object_keys(new_data)
      ) ks
      where old_data -> k is distinct from new_data -> k
    loop
      if not (changed_key = any (allowed_crew_keys)) then
        raise exception 'Only a manager can change an approved spray.';
      end if;
    end loop;
  end if;

  -- A manager editing the plan on an approved sheet drops it back to pending
  -- (not while filing / reopening, which only touch the record fields).
  if old.status = 'approved' and new.status = 'approved' and mgr and not filing and not reopening then
    if new.sheet_type is distinct from old.sheet_type
       or new.spray_date is distinct from old.spray_date
       or new.area is distinct from old.area then
      reapprove := true;
    end if;
    if not reapprove then
      foreach changed_key in array reapprove_keys loop
        if old_data -> changed_key is distinct from new_data -> changed_key then
          reapprove := true; exit;
        end if;
      end loop;
    end if;
    if reapprove then
      if coalesce((old_data ->> 'completed')::boolean, false) then
        raise exception 'This spray is logged as done. Reopen it first.';
      end if;
      new.status := 'pending';
      new.director_sig := null;
      new.director_date := null;
      new.data := new_data - 'directorSignature';
    end if;
  end if;

  return new;
end $function$;

-- ── §4a  A filed record can't be deleted ───────────────────────────────────
create or replace function public.spray_sheets_delete_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if old.filed_at is not null then
    raise exception 'Filed spray records are kept for 2 years and can''t be deleted.';
  end if;
  return old;
end $function$;

drop trigger if exists spray_sheets_delete_guard on public.spray_sheets;
create trigger spray_sheets_delete_guard
  before delete on public.spray_sheets
  for each row execute function public.spray_sheets_delete_guard();

-- ── Grants ─────────────────────────────────────────────────────────────────
revoke all on function public.cancel_spray_sheet(uuid, text) from anon, public;
grant execute on function public.cancel_spray_sheet(uuid, text) to authenticated;
revoke all on function public.file_spray_record(uuid, jsonb, jsonb) from anon, public;
grant execute on function public.file_spray_record(uuid, jsonb, jsonb) to authenticated;
revoke all on function public.reopen_spray_sheet(uuid, text) from anon, public;
grant execute on function public.reopen_spray_sheet(uuid, text) to authenticated;
