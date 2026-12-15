-- create_tournament_shift_assignments — the tournament shift-board table.
-- Pulled from the live database (supabase_migrations, version 20261210134642)
-- so the repo matches what's running.
create table if not exists public.tournament_shift_assignments (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null,
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  day int not null,
  half text not null check (half in ('AM','PM')),
  course text not null,
  assignment text not null default '',
  area text not null default '',
  tools text not null default '',
  supervisor text not null default '',
  person_id uuid references public.tournament_people(id) on delete set null,
  person_name text not null default '',
  source_tab text not null default '',
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists tsa_shift_idx
  on public.tournament_shift_assignments (tournament_id, day, half, course, sort);
create index if not exists tsa_source_idx
  on public.tournament_shift_assignments (tournament_id, source_tab);

alter table public.tournament_shift_assignments enable row level security;

create policy "tsa select" on public.tournament_shift_assignments
  for select using (club_id = (select my_club()));
create policy "tsa insert" on public.tournament_shift_assignments
  for insert with check ((club_id = (select my_club())) and (select is_grounds_manager()));
create policy "tsa update" on public.tournament_shift_assignments
  for update using ((club_id = (select my_club())) and (select is_grounds_manager()))
  with check ((club_id = (select my_club())) and (select is_grounds_manager()));
create policy "tsa delete" on public.tournament_shift_assignments
  for delete using ((club_id = (select my_club())) and (select is_grounds_manager()));
