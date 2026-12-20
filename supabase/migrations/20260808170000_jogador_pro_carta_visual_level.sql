-- Purely cosmetic frame selection for Jogador Pro. The app clamps this to
-- the player's earned level, so it can never represent extra progress.
alter table public.profiles add column if not exists carta_visual_level smallint;

alter table public.profiles
  add constraint profiles_carta_visual_level_range
  check (carta_visual_level is null or carta_visual_level between 1 and 10);
