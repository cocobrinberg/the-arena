-- =====================================================================
-- THE ARENA: database schema
-- Run this once in Supabase: Dashboard -> SQL Editor -> New query ->
-- paste everything -> Run. Then run grants.sql the same way.
-- =====================================================================

-- ---------------------------------------------------------------------
-- GAMES: one row per game. Anyone signed in can look a game up by code.
-- ---------------------------------------------------------------------
create table public.games (
  id                 uuid primary key default gen_random_uuid(),
  code               text unique not null default '',
  host_id            uuid not null default auth.uid() references auth.users on delete cascade,
  mode               text not null default 'standard' check (mode in ('standard', 'quell')),
  twist              text check (twist in ('double_trouble', 'shrinking_arena', 'daily_feast', 'lone_wolves')),
  per_district       int  not null default 2 check (per_district between 1 and 4),
  status             text not null default 'lobby'
                       check (status in ('lobby', 'reaping', 'training', 'arena', 'finished')),
  day                int  not null default 0,
  phase              text not null default 'reaping'
                       check (phase in ('reaping', 'bloodbath', 'day', 'night')),
  winner_tribute_id  uuid,
  created_at         timestamptz not null default now()
);

-- Give every new game a short, unique join code like "K7QX".
create or replace function public.set_game_code()
returns trigger
language plpgsql
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O/1/I
  candidate text;
begin
  if new.code <> '' then
    return new;
  end if;
  loop
    candidate := '';
    for i in 1..4 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.games where code = candidate);
  end loop;
  new.code := candidate;
  return new;
end;
$$;

create trigger games_set_code
  before insert on public.games
  for each row execute function public.set_game_code();

-- ---------------------------------------------------------------------
-- GAME ENTRIES: players in the lobby, and the district bowl they picked.
-- ---------------------------------------------------------------------
create table public.game_entries (
  game_id       uuid not null references public.games on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  display_name  text not null check (char_length(display_name) between 1 and 24),
  district      int  not null check (district between 1 and 12),
  joined_at     timestamptz not null default now(),
  primary key (game_id, user_id)
);

-- ---------------------------------------------------------------------
-- TRIBUTES: the people (and bots) actually in the public.
-- Created by the server at the reaping; players only edit their training.
-- ---------------------------------------------------------------------
create table public.tributes (
  id            uuid primary key default gen_random_uuid(),
  game_id       uuid not null references public.games on delete cascade,
  user_id       uuid references auth.users on delete set null, -- null for bots
  name          text not null,
  district      int  not null check (district between 1 and 12),
  is_bot        boolean not null default false,
  volunteered   boolean not null default false,
  health        int  not null default 100 check (health between 0 and 100),
  hunger        int  not null default 0   check (hunger between 0 and 100),
  strength      int  not null default 3   check (strength between 1 and 5),
  speed         int  not null default 3   check (speed between 1 and 5),
  survival      int  not null default 3   check (survival between 1 and 5),
  skill         text not null default 'fists'
                  check (skill in ('spear', 'knives', 'bow', 'fists', 'traps')),
  inventory     jsonb not null default '[]'::jsonb,
  location      text,
  alive         boolean not null default true,
  kills         int  not null default 0,
  died_day      int,
  created_at    timestamptz not null default now(),
  constraint stat_points check (strength + speed + survival = 9)
);

-- ---------------------------------------------------------------------
-- CHOICES: what each tribute picked in their story scene this round.
-- Secret: players can only see their own.
-- ---------------------------------------------------------------------
create table public.choices (
  id          bigint generated always as identity primary key,
  game_id     uuid not null references public.games on delete cascade,
  tribute_id  uuid not null references public.tributes on delete cascade,
  day         int  not null,
  phase       text not null check (phase in ('bloodbath', 'day', 'night')),
  scene_id    text not null,
  choice_id   text not null,
  created_at  timestamptz not null default now(),
  unique (tribute_id, day, phase)
);

-- ---------------------------------------------------------------------
-- EVENTS: the story log everyone sees ("Day 3: Mara ambushed Theo").
-- ---------------------------------------------------------------------
create table public.events (
  id           bigint generated always as identity primary key,
  game_id      uuid not null references public.games on delete cascade,
  day          int  not null,
  phase        text not null,
  kind         text not null default 'story', -- story | death | fight | arena | reaping
  text         text not null,
  tribute_ids  uuid[] not null default '{}',
  created_at   timestamptz not null default now()
);

create index on public.game_entries (user_id);
create index on public.tributes (game_id);
create index on public.choices (game_id, day, phase);
create index on public.events (game_id, id);

-- ---------------------------------------------------------------------
-- Helper checks used by the security rules below.
-- ---------------------------------------------------------------------
create or replace function public.is_game_member(gid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.games g where g.id = gid and g.host_id = auth.uid())
      or exists (select 1 from public.game_entries e where e.game_id = gid and e.user_id = auth.uid());
$$;

create or replace function public.game_status(gid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select status from public.games where id = gid;
$$;

-- ---------------------------------------------------------------------
-- ROW LEVEL SECURITY: who may read and write what.
-- Anything not allowed here is blocked. Dice rolls, the reaping and
-- round results are written by the server, never by players' browsers.
-- ---------------------------------------------------------------------
alter table public.games        enable row level security;
alter table public.game_entries enable row level security;
alter table public.tributes     enable row level security;
alter table public.choices      enable row level security;
alter table public.events       enable row level security;

-- games
create policy "signed-in users can look up games"
  on public.games for select to authenticated using (true);
create policy "users can host games"
  on public.games for insert to authenticated with check (host_id = auth.uid());
create policy "hosts can update their games"
  on public.games for update to authenticated
  using (host_id = auth.uid()) with check (host_id = auth.uid());
create policy "hosts can delete their games"
  on public.games for delete to authenticated using (host_id = auth.uid());

-- game_entries (the lobby)
create policy "members can see the lobby"
  on public.game_entries for select to authenticated using (public.is_game_member(game_id));
create policy "players can join a game in the lobby"
  on public.game_entries for insert to authenticated
  with check (user_id = auth.uid() and public.game_status(game_id) = 'lobby');
create policy "players can switch district while in the lobby"
  on public.game_entries for update to authenticated
  using (user_id = auth.uid() and public.game_status(game_id) = 'lobby')
  with check (user_id = auth.uid());
create policy "players can leave, hosts can kick"
  on public.game_entries for delete to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.games g where g.id = game_id and g.host_id = auth.uid())
  );

-- tributes: readable by the game's members; players may only edit their
-- own training choices (stats + skill), and only during training.
create policy "members can see tributes"
  on public.tributes for select to authenticated using (public.is_game_member(game_id));
create policy "players can set their own training"
  on public.tributes for update to authenticated
  using (user_id = auth.uid() and public.game_status(game_id) = 'training')
  with check (user_id = auth.uid());
revoke update on public.tributes from anon, authenticated;
grant update (strength, speed, survival, skill) on public.tributes to authenticated;

-- choices: secret, own tribute only, only while the arena is running
create policy "players see their own choices"
  on public.choices for select to authenticated
  using (exists (select 1 from public.tributes t where t.id = tribute_id and t.user_id = auth.uid()));
create policy "players make choices for their own living tribute"
  on public.choices for insert to authenticated
  with check (
    public.game_status(game_id) = 'arena'
    and exists (
      select 1 from public.tributes t
      where t.id = tribute_id and t.game_id = choices.game_id
        and t.user_id = auth.uid() and t.alive
    )
  );
create policy "players can change their choice"
  on public.choices for update to authenticated
  using (
    public.game_status(game_id) = 'arena'
    and exists (select 1 from public.tributes t where t.id = tribute_id and t.user_id = auth.uid() and t.alive)
  );
revoke update on public.choices from anon, authenticated;
grant update (scene_id, choice_id) on public.choices to authenticated;

-- events: read-only for players
create policy "members can read the story log"
  on public.events for select to authenticated using (public.is_game_member(game_id));

-- ---------------------------------------------------------------------
-- REALTIME: push changes to everyone's screen instantly.
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.games, public.game_entries, public.tributes, public.events;
