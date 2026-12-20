-- Apagar temporada — só quando ela está vazia.
--
-- Faltava na interface: uma temporada de teste sem rodada nenhuma (criada por
-- engano, ou como a "T1 2026" que sobrou de antes do calendário existir) só
-- podia ser tirada do caminho mexendo direto no banco.
--
-- Trava no servidor, não só na tela: apagar uma temporada COM rodada
-- gravada apagaria o carimbo dela (a FK já é `on delete set null`), o que
-- reescreveria silenciosamente o ranking de uma temporada que já foi
-- exibida — a mesma preocupação da REGRA-02b, aplicada a um caminho
-- diferente. Pra mexer numa temporada com histórico, o caminho continua
-- sendo ajustar as datas.
create or replace function delete_pelada_season(p_season_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_pelada_id uuid; v_rounds bigint;
begin
  select pelada_id into v_pelada_id from pelada_seasons where id = p_season_id;
  if v_pelada_id is null then raise exception 'temporada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then
    raise exception 'apenas dono e diretoria podem apagar temporada';
  end if;

  select count(*) into v_rounds from pelada_history where season_id = p_season_id;
  if v_rounds = 1 then
    raise exception 'Essa temporada tem 1 rodada gravada — não dá pra apagar. Ajuste as datas em vez de excluir.';
  elsif v_rounds > 1 then
    raise exception 'Essa temporada tem % rodadas gravadas — não dá pra apagar. Ajuste as datas em vez de excluir.', v_rounds;
  end if;

  delete from pelada_seasons where id = p_season_id;
end;
$$;

revoke all on function delete_pelada_season(uuid) from public;
revoke execute on function delete_pelada_season(uuid) from anon;
grant execute on function delete_pelada_season(uuid) to authenticated;
