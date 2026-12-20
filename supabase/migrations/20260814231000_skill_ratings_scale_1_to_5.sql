-- Classificação técnica (member_skill_ratings) was the only rating scale in
-- the app still 1-10 — Tribunal voting (pelada_votes/pelada_history_participants)
-- was already fixed to 1-5 in 20260807190000. Rescale existing rows
-- proportionally (round(old/2), clamped into 1-5) before tightening the
-- constraint, so any pre-existing 6-10 rating doesn't violate it outright.
update member_skill_ratings
set stars = greatest(1, least(5, round(stars / 2.0)))::smallint;

alter table member_skill_ratings drop constraint member_skill_ratings_stars_check;
alter table member_skill_ratings add constraint member_skill_ratings_stars_check check (stars between 1 and 5);
