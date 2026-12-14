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
