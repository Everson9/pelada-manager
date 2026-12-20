-- Corrige o nome da coluna de voto na purga de convidados.
--
-- `20260827200000` protegeu quem tem voto usando `pelada_votes.member_id` — que
-- não existe. As colunas são `voter_member_id` (quem votou) e `ratee_member_id`
-- (quem levou a nota). A função subia sem reclamar, porque plpgsql só resolve
-- nome de coluna na EXECUÇÃO; ela quebraria de madrugada, no cron, com
-- `42703: column v.member_id does not exist`.
--
-- Efeito prático se tivesse ficado assim: a purga falharia inteira todo dia às
-- 6h — o que, por sorte, é mais seguro do que apagar errado, mas seria mais uma
-- automação quebrada em silêncio.
--
-- Pego rodando a função uma vez à mão, antes de dar por pronta. É o mesmo
-- motivo de sempre: função de banco só está testada quando alguém a executa.
create or replace function purge_stale_unpaid_guests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purged integer;
  v_nomes text;
begin
  with candidates as (
    select m.id, m.name, m.pelada_id
      from members m
     where m.is_guest = true
       and m.created_at < now() - interval '30 days'
       and not exists (
         select 1 from diarista_pagamentos dp
          where dp.member_id = m.id and dp.pago_em is not null
       )
       -- Rastro que importa: apagar isto mexeria em rodada já fechada, porque
       -- a nota das rodadas arquivadas é calculada de `pelada_votes` na
       -- leitura, e os votos são `on delete cascade`.
       and not exists (
         select 1 from pelada_votes v
          where v.ratee_member_id = m.id or v.voter_member_id = m.id
       )
       and not exists (
         select 1 from pelada_history_participants hp where hp.member_id = m.id
       )
  ),
  apagados as (
    delete from members where id in (select id from candidates)
    returning name
  )
  select count(*), string_agg(name, ', ') into v_purged, v_nomes from apagados;

  if coalesce(v_purged, 0) > 0 then
    begin
      insert into app_errors (source, message, platform, context)
      values (
        'purga_de_convidados',
        'Purga diária apagou ' || v_purged || ' convidado(s) sem pagamento e sem rastro.',
        'database',
        jsonb_build_object('quantos', v_purged, 'nomes', v_nomes)
      );
    exception when others then
      raise warning 'purga de convidados: nao consegui registrar em app_errors: %', sqlerrm;
    end;
  end if;

  return coalesce(v_purged, 0);
end;
$$;
