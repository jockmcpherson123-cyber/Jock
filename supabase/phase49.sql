-- ============================================================================
--  Grounds Operations — PHASE 49 (Tournament Portal §6: email outbox worker)
-- ============================================================================
--  Run (once) in Supabase → SQL Editor, AFTER phase48. Safe to re-run.
--
--  Email goes out through the outbox: posting an update or issuing a link only
--  writes queued rows, and a once-a-minute worker drains them via Resend. This
--  adds a subject column and a next_attempt_at (for 1/5/15-min retries), a
--  'sending' status so a claimed row isn't picked twice, and claim_outbox() —
--  which atomically claims a batch with FOR UPDATE SKIP LOCKED (urgent first)
--  so two workers never grab the same row. service_role only.
-- ============================================================================

alter table public.outbox add column if not exists subject text;
alter table public.outbox add column if not exists next_attempt_at timestamptz;
alter table public.outbox drop constraint if exists outbox_status_check;
alter table public.outbox add constraint outbox_status_check
  check (status in ('queued', 'sending', 'sent', 'delivered', 'failed'));

create or replace function public.claim_outbox(p_limit int)
returns setof public.outbox
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  update public.outbox o
    set status = 'sending', attempts = o.attempts + 1, updated_at = now()
  from (
    select id from public.outbox
    where status = 'queued' and (next_attempt_at is null or next_attempt_at <= now())
    order by case when kind like 'urgent%' then 0 else 1 end, created_at
    limit greatest(coalesce(p_limit, 50), 1)
    for update skip locked
  ) pick
  where o.id = pick.id
  returning o.*;
end;
$$;
revoke execute on function public.claim_outbox(int) from public, anon, authenticated;
grant  execute on function public.claim_outbox(int) to service_role;
