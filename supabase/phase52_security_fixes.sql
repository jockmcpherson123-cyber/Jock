-- ============================================================================
-- Phase 52 — Part A security fixes
--   §11 helper: is_spray_manager()  (needed by the §4c trigger)
--   §4  spray approval moved to the server: hashed PINs, one approve function,
--       and a guard trigger so only that function can approve and crew can only
--       log an approved spray.
--   §5  atomic product-stock changes.
--
-- All functions are SECURITY DEFINER, SET search_path = '', schema-qualified,
-- with EXECUTE revoked from anon/public and granted to authenticated.
-- No existing spray/fert/stock/tournament records are deleted or rewritten
-- (the one data change is moving the plain approval PINs into bcrypt hashes and
-- blanking the old plaintext column).
-- ============================================================================

-- §11 — who counts as a spray manager (assistant / superintendent / director).
-- coalesce('') so a NULL role (no profile / no session) is treated as not-a-manager;
-- `NULL = any(...)` would be NULL, not false.
create or replace function public.is_spray_manager()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_user_role(), '') = any (array['assistant','superintendent','director'])
$$;
revoke execute on function public.is_spray_manager() from anon, public;
grant execute on function public.is_spray_manager() to authenticated;

-- ── §4a. PINs stored safely ────────────────────────────────────────────────

-- Hashed PIN store. RLS on with NO policies, so only SECURITY DEFINER functions
-- below can read or write it — no login can read a hash.
create table if not exists public.director_pin_hashes (
  director_name text primary key,
  pin_hash text not null,
  updated_at timestamptz not null default now()
);
alter table public.director_pin_hashes enable row level security;

-- Wrong-PIN log for the lock-out. RLS on, no policies.
create table if not exists public.pin_attempts (
  id bigint generated always as identity primary key,
  director_name text not null,
  sheet_id uuid,
  at timestamptz not null default now()
);
alter table public.pin_attempts enable row level security;
create index if not exists pin_attempts_dir_at_idx on public.pin_attempts (director_name, at);

-- Move each existing plain PIN into a bcrypt hash, then blank the plaintext.
do $$
declare r record;
begin
  for r in select key as name, value as pin
           from public.app_settings, jsonb_each_text(director_pins) where id = 1 loop
    insert into public.director_pin_hashes (director_name, pin_hash, updated_at)
    values (r.name, extensions.crypt(r.pin, extensions.gen_salt('bf')), now())
    on conflict (director_name) do update set pin_hash = excluded.pin_hash, updated_at = now();
  end loop;
  update public.app_settings set director_pins = '{}'::jsonb where id = 1;
end $$;

-- Set / replace a director's PIN. Director-only; name must be a director; 4–8 digits.
create or replace function public.set_director_pin(p_director text, p_pin text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.current_user_role(), '') <> 'director' then
    raise exception 'Only a director can set an approval PIN.';
  end if;
  if not exists (select 1 from public.app_settings where id = 1 and directors ? p_director) then
    raise exception 'That name is not in the Directors list.';
  end if;
  if p_pin !~ '^[0-9]{4,8}$' then
    raise exception 'A PIN must be 4 to 8 digits.';
  end if;
  insert into public.director_pin_hashes (director_name, pin_hash, updated_at)
  values (p_director, extensions.crypt(p_pin, extensions.gen_salt('bf')), now())
  on conflict (director_name) do update set pin_hash = excluded.pin_hash, updated_at = now();
end $$;
revoke execute on function public.set_director_pin(text, text) from anon, public;
grant execute on function public.set_director_pin(text, text) to authenticated;

-- Which directors have a PIN set (never the PIN itself).
create or replace function public.director_pin_status()
returns table (director_name text, has_pin boolean)
language sql stable security definer set search_path = '' as $$
  select d.name, exists (select 1 from public.director_pin_hashes h where h.director_name = d.name)
  from public.app_settings s, jsonb_array_elements_text(s.directors) as d(name)
  where s.id = 1;
$$;
revoke execute on function public.director_pin_status() from anon, public;
grant execute on function public.director_pin_status() to authenticated;

-- ── §4b. Approving through one function ────────────────────────────────────
-- Returns jsonb: {"ok":true,"sheet":{…}} or {"error":"…"}. It returns (not
-- raises) on a wrong PIN so the logged attempt is not rolled back with it.
create or replace function public.approve_spray_sheet(
  p_sheet_id uuid, p_director text, p_pin text, p_signature text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sheet public.spray_sheets;
  v_hash text;
  v_wrong int;
begin
  if coalesce(public.current_user_role(), '') <> 'director' then
    return jsonb_build_object('error', 'Only a director can approve a spray.');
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
end $$;
revoke execute on function public.approve_spray_sheet(uuid, text, text, text) from anon, public;
grant execute on function public.approve_spray_sheet(uuid, text, text, text) to authenticated;

-- ── §4c. Guard trigger on spray_sheets ─────────────────────────────────────
create or replace function public.spray_sheets_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  changed_key text;
  -- data keys the crew may change while logging an approved spray.
  allowed_crew_keys constant text[] := array[
    'completed','completedAt','completedBy','weather','tankChecks','applicatorSignature',
    'applicatorPesticideLicense','applicatorFertilizerLicense','stockDeducted','stockDeductions',
    'partialGallons','partialStockDeducted','tanks','tanksManual'];
  -- data keys that, when a manager changes them on an approved sheet, send it
  -- back for approval.
  reapprove_keys constant text[] := array[
    'products','targets','instructions','ppe','course','sqft','galTank','waterRate','nozzle','psi'];
  mgr boolean := public.is_spray_manager();
  old_data jsonb := coalesce(old.data, '{}'::jsonb);
  new_data jsonb := coalesce(new.data, '{}'::jsonb);
  reapprove boolean := false;
begin
  -- 1) Only approve_spray_sheet() may move a sheet into 'approved'.
  if new.status = 'approved' and old.status is distinct from 'approved'
     and coalesce(current_setting('app.spray_approve', true), '') <> 'on' then
    raise exception 'Approve through the Approve button.';
  end if;

  -- 2) A non-manager on an approved sheet may only log it: the approval-identity
  --    columns are locked and only the log/sign keys in data may change.
  --    (`operator` is intentionally NOT locked — sign-off records who sprayed.)
  if old.status = 'approved' and not mgr then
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

  -- 3) A manager editing the plan on an approved sheet sends it back for
  --    approval, or is refused if the spray is already logged done.
  if old.status = 'approved' and new.status = 'approved' and mgr then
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
end $$;

drop trigger if exists spray_sheets_guard_trg on public.spray_sheets;
create trigger spray_sheets_guard_trg
  before update on public.spray_sheets
  for each row execute function public.spray_sheets_guard();

-- ── §5. Product stock changed safely ───────────────────────────────────────
create or replace function public.adjust_product_stock(p_name text, p_delta numeric)
returns numeric language plpgsql security definer set search_path = '' as $$
declare v_new numeric;
begin
  update public.products
     set data = jsonb_set(coalesce(data, '{}'::jsonb), '{stock}',
                          to_jsonb(round(coalesce((data ->> 'stock')::numeric, 0) + p_delta, 2))),
         updated_at = now()
   where name = p_name
   returning (data ->> 'stock')::numeric into v_new;
  return v_new;  -- null when no product matched
end $$;
revoke execute on function public.adjust_product_stock(text, numeric) from anon, public;
grant execute on function public.adjust_product_stock(text, numeric) to authenticated;

-- NOTE: the "product stock updatable by field crew" policy is dropped in §5
-- (phase52b), together with the app change that routes deductStock through
-- adjust_product_stock, so no live stock-write path breaks in between.
