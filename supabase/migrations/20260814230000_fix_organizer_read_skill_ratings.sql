-- 20260812223000 split "organizers manage skill ratings" (FOR ALL, which
-- also covers SELECT) into insert/update/delete only, on the same wrong
-- assumption already caught and fixed for mensalista/diarista payments in
-- 20260812232000: that the existing "members read skill ratings" SELECT
-- policy was the single read rule everyone needed. It isn't — that policy
-- only lets a member read their OWN rating. The diretoria/dono setting
-- someone ELSE's classificação (app/classificacao.tsx) wrote successfully,
-- but the upsert's follow-up SELECT (PostgREST returns the affected row by
-- default) came back denied, so the client saw an error and silently
-- reverted the star rating with no message — looked like nothing worked.
create policy "organizers read skill ratings" on public.member_skill_ratings for select
  using (is_pelada_organizer(pelada_id));
