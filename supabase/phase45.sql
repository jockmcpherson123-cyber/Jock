-- ============================================================================
--  Grounds Operations — PHASE 45 (Tournament Portal §2: the real tables)
-- ============================================================================
--  Run (once) in Supabase → SQL Editor, AFTER phase44. Safe to re-run.
--
--  Promotes the tournament data model from the `data` JSON blob to real columns
--  and tables, so assignments, shifts, check-ins and "seen" are each searched,
--  counted and kept unique in one place. Every table is club-scoped with the
--  same RLS as the rest of the app (phase44). SMS was dropped, so the outbox is
--  email-only and there is no texts_off / STOP handling.
--
--  These tables are empty and unused by the app until each portal step wires
--  them in, so this migration is non-breaking on its own.
-- ============================================================================

-- ── People: real columns for the fields the portal searches / needs unique ──
alter table public.tournament_people
  add column if not exists role text check (role in ('crew','volunteer','team_lead','staff')),
  add column if not exists email text,
  add column if not exists phone text,                       -- optional, tap-to-call only
  add column if not exists photo_url text,
  add column if not exists portal_token_hash text,           -- sha-256 of the link token
  add column if not exists portal_sent_at timestamptz,
  add column if not exists portal_first_opened_at timestamptz;
create unique index if not exists tournament_people_token_uniq
  on public.tournament_people (tournament_id, portal_token_hash) where portal_token_hash is not null;

-- ── Days / shifts / day-shifts ──────────────────────────────────────────────
create table if not exists public.tournament_days (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  date date not null,
  label text not null default '',
  sort int not null default 0,
  created_at timestamptz not null default now(),
  unique (tournament_id, date)
);

create table if not exists public.tournament_shifts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null default '',
  start_time time,
  end_time time,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

-- One row per day × shift (made for every combination). Editing a time for one
-- day edits only this row; `active=false` turns a shift off for that day.
create table if not exists public.day_shifts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  day_id uuid not null references public.tournament_days (id) on delete cascade,
  shift_id uuid not null references public.tournament_shifts (id) on delete cascade,
  start_time time,
  end_time time,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (day_id, shift_id)
);

-- ── Jobs / equipment ────────────────────────────────────────────────────────
create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null,
  description text not null default '',
  meet_at text not null default '',
  team_lead_id uuid references public.tournament_people (id) on delete set null,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.equipment (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists equipment_name_uniq on public.equipment (tournament_id, lower(name));

-- ── Assignments (person × day-shift × job) ──────────────────────────────────
-- holes: whole numbers 1–18 only (enforced in the database, not just the UI);
-- blanks are dropped before saving. position is the order within the job.
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  person_id uuid not null references public.tournament_people (id) on delete cascade,
  day_shift_id uuid not null references public.day_shifts (id) on delete cascade,
  job_id uuid not null references public.jobs (id) on delete cascade,
  equipment_id uuid references public.equipment (id) on delete set null,
  holes smallint[] check (holes is null or holes <@ array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18]::smallint[]),
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (person_id, day_shift_id, job_id)
);

-- ── Check-ins (one per person per day-shift) ────────────────────────────────
create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  person_id uuid not null references public.tournament_people (id) on delete cascade,
  day_shift_id uuid not null references public.day_shifts (id) on delete cascade,
  checked_in_at timestamptz not null default now(),
  station text not null default '',
  unique (person_id, day_shift_id)
);

-- ── Updates + per-recipient "seen" ──────────────────────────────────────────
create table if not exists public.updates (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  title text not null,
  body text not null default '',
  urgent boolean not null default false,
  audience jsonb not null default '{"type":"everyone"}'::jsonb,
  posted_by uuid references auth.users (id),
  posted_at timestamptz not null default now()
);

-- Rows made when an update is posted, so "Seen 41 of 52" is a simple count.
create table if not exists public.update_recipients (
  update_id uuid not null references public.updates (id) on delete cascade,
  person_id uuid not null references public.tournament_people (id) on delete cascade,
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  seen_at timestamptz,
  primary key (update_id, person_id)
);

-- ── Outbox (email only; written server-side, drained by a worker) ───────────
create table if not exists public.outbox (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  tournament_id uuid not null references public.tournaments (id) on delete cascade,
  person_id uuid references public.tournament_people (id) on delete set null,
  channel text not null default 'email' check (channel in ('email')),
  kind text not null default '',
  body text not null default '',
  status text not null default 'queued' check (status in ('queued','sent','delivered','failed')),
  provider_id text,
  attempts int not null default 0,
  error text,
  idempotency_key text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ── Indexes (the ones the spec calls for + the FK columns) ──────────────────
create index if not exists tournament_days_tid    on public.tournament_days (tournament_id, sort);
create index if not exists tournament_days_club   on public.tournament_days (club_id);
create index if not exists tournament_shifts_tid  on public.tournament_shifts (tournament_id, sort);
create index if not exists tournament_shifts_club on public.tournament_shifts (club_id);
create index if not exists day_shifts_tid   on public.day_shifts (tournament_id);
create index if not exists day_shifts_day   on public.day_shifts (day_id);
create index if not exists day_shifts_shift on public.day_shifts (shift_id);
create index if not exists day_shifts_club  on public.day_shifts (club_id);
create index if not exists jobs_tid  on public.jobs (tournament_id, sort);
create index if not exists jobs_lead on public.jobs (team_lead_id);
create index if not exists jobs_club on public.jobs (club_id);
create index if not exists equipment_tid  on public.equipment (tournament_id);
create index if not exists equipment_club on public.equipment (club_id);
create index if not exists assignments_dsj    on public.assignments (day_shift_id, job_id, position);
create index if not exists assignments_person on public.assignments (person_id);
create index if not exists assignments_job    on public.assignments (job_id);
create index if not exists assignments_equip  on public.assignments (equipment_id);
create index if not exists assignments_tid    on public.assignments (tournament_id);
create index if not exists assignments_club   on public.assignments (club_id);
create index if not exists checkins_ds     on public.checkins (day_shift_id);
create index if not exists checkins_person on public.checkins (person_id);
create index if not exists checkins_tid    on public.checkins (tournament_id);
create index if not exists checkins_club   on public.checkins (club_id);
create index if not exists updates_tid      on public.updates (tournament_id, posted_at desc);
create index if not exists updates_postedby on public.updates (posted_by);
create index if not exists updates_club     on public.updates (club_id);
create index if not exists update_recipients_unseen on public.update_recipients (person_id) where seen_at is null;
create index if not exists update_recipients_person on public.update_recipients (person_id);
create index if not exists update_recipients_club   on public.update_recipients (club_id);
create index if not exists update_recipients_tid    on public.update_recipients (tournament_id);
create index if not exists outbox_queued on public.outbox (status) where status = 'queued';
create index if not exists outbox_person on public.outbox (person_id);
create index if not exists outbox_tid    on public.outbox (tournament_id);
create index if not exists outbox_club   on public.outbox (club_id);

-- ── RLS: club-scoped, manager-writable, one policy per action ───────────────
do $$
declare t text;
begin
  foreach t in array array[
    'tournament_days','tournament_shifts','day_shifts','jobs','equipment',
    'assignments','checkins','updates','update_recipients','outbox'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "%s select" on public.%I', t, t);
    execute format('create policy "%s select" on public.%I for select to authenticated using (club_id = (select public.my_club()))', t, t);
    execute format('drop policy if exists "%s insert" on public.%I', t, t);
    execute format('create policy "%s insert" on public.%I for insert to authenticated with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()))', t, t);
    execute format('drop policy if exists "%s update" on public.%I', t, t);
    execute format('create policy "%s update" on public.%I for update to authenticated using (club_id = (select public.my_club()) and (select public.is_grounds_manager())) with check (club_id = (select public.my_club()) and (select public.is_grounds_manager()))', t, t);
    execute format('drop policy if exists "%s delete" on public.%I', t, t);
    execute format('create policy "%s delete" on public.%I for delete to authenticated using (club_id = (select public.my_club()) and (select public.is_grounds_manager()))', t, t);
  end loop;
end $$;
