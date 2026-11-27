-- =====================================================================
-- THE ARENA: full game update (reaping, training, story arena, fights)
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Requires schema.sql and grants.sql to have been run first.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Games: reaping schedule, phase progress, current arena event.
-- ---------------------------------------------------------------------
alter table public.games
  add column if not exists reaping            jsonb,
  add column if not exists reaping_started_at timestamptz,
  add column if not exists phase_state        text not null default 'choosing',
  add column if not exists arena_event        jsonb,
  add column if not exists closed_zones       text[] not null default '{}',
  add column if not exists quiet_phases       int not null default 0;

alter table public.games drop constraint if exists games_phase_state_check;
alter table public.games add constraint games_phase_state_check
  check (phase_state in ('choosing', 'resolving', 'fighting', 'recap'));

-- ---------------------------------------------------------------------
-- Tributes: training, alliances, story scene, outcome, death details.
-- ---------------------------------------------------------------------
alter table public.tributes
  add column if not exists trained       boolean not null default false,
  add column if not exists has_chosen    boolean not null default false,
  add column if not exists ally_id       uuid,
  add column if not exists scene         jsonb,
  add column if not exists last_outcome  text,
  add column if not exists drawn_name    text,
  add column if not exists reap_order    int,
  add column if not exists killed_by     text,
  add column if not exists personality   text,
  add column if not exists place         int;

-- ---------------------------------------------------------------------
-- Fights: one row per encounter between two tributes.
-- ---------------------------------------------------------------------
create table if not exists public.fights (
  id           uuid primary key default gen_random_uuid(),
  game_id      uuid not null references public.games on delete cascade,
  day          int  not null,
  phase        text not null,
  a_id         uuid not null references public.tributes on delete cascade,
  b_id         uuid not null references public.tributes on delete cascade,
  a_start_hp   int  not null,
  b_start_hp   int  not null,
  status       text not null default 'pending' check (status in ('pending', 'done')),
  seed         int  not null,
  winner_id    uuid,
  fled_id      uuid,
  a_hp         int,
  b_hp         int,
  summary      text,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index if not exists fights_game_status on public.fights (game_id, status);

alter table public.fights enable row level security;
drop policy if exists "members can see fights" on public.fights;
create policy "members can see fights"
  on public.fights for select to authenticated using (public.is_game_member(game_id));

-- ---------------------------------------------------------------------
-- Everything in the arena now goes through the game server, so players
-- can read but no longer write tributes or choices directly.
-- ---------------------------------------------------------------------
revoke update on public.tributes from authenticated;
revoke insert, update on public.choices from authenticated;
drop policy if exists "players can set their own training" on public.tributes;
drop policy if exists "players make choices for their own living tribute" on public.choices;
drop policy if exists "players can change their choice" on public.choices;

grant select on public.fights to authenticated;
grant all on public.fights to service_role;
grant all on all tables in schema public to service_role;

-- ---------------------------------------------------------------------
-- Realtime for fights (games, entries, tributes, events already added).
-- ---------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.fights;
exception when duplicate_object then null;
end $$;
