-- =====================================================================
-- THE ARENA: table access for the app
-- Newer Supabase projects don't grant the app access to new tables
-- automatically. Row Level Security (in schema.sql) still decides which
-- rows each player can see or change; these grants just open the door.
-- Safe to run more than once.
-- =====================================================================

grant usage on schema public to authenticated, service_role;

-- Lobby: players create, join, switch district, leave.
grant select, insert, update, delete on public.games        to authenticated;
grant select, insert, update, delete on public.game_entries to authenticated;

-- Tributes: read everyone's; edit only your own training stats.
grant select on public.tributes to authenticated;
grant update (strength, speed, survival, skill) on public.tributes to authenticated;

-- Choices: make and change your own (RLS hides everyone else's).
grant select, insert on public.choices to authenticated;
grant update (scene_id, choice_id) on public.choices to authenticated;

-- Story log: read only.
grant select on public.events to authenticated;

-- Helper checks used by the security rules.
grant execute on function public.is_game_member(uuid) to authenticated;
grant execute on function public.game_status(uuid)    to authenticated;

-- The server (secret key) can do everything: reaping, dice, results.
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
