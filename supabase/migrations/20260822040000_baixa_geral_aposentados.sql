-- Baixa geral na Aposentados FC antes do teste de campo de 2026-08-23.
--
-- Pedido do dono durante o UAT: deixar mensalistas, diaristas e convidados
-- todos com pagamento em dia, pra que o jogo real não trave em cobrança.
--
-- Os gatilhos de notificação são desligados durante a operação e religados no
-- fim: são ~30 pessoas REAIS, e sem isso cada uma receberia um push
-- ("Mensalidade confirmada" / "Diária confirmada") de madrugada. Mesmo
-- procedimento que `seed_test_participation` usa desde 20260815061000.
--
-- O gatilho de inadimplência (`sync_monthly_delinquency`) fica LIGADO de
-- propósito — é ele que destrava quem estava bloqueado por mensalidade
-- vencida, que é justamente o efeito desejado.
do $$
declare
  v_pelada uuid;
  v_event uuid;
  v_mens_valor numeric;
  v_dia_valor numeric;
  v_competencia date := date_trunc('month', timezone('America/Recife', now()))::date;
  v_mens int;
  v_dia int;
  v_bloq_antes int;
  v_bloq_depois int;
begin
  select id, mensalista_valor, diarista_valor into v_pelada, v_mens_valor, v_dia_valor
    from peladas where invite_code = '7GQW4N';
  if v_pelada is null then
    raise exception 'Aposentados FC (7GQW4N) não encontrada';
  end if;

  select count(*) into v_bloq_antes from members
   where pelada_id = v_pelada and (bloqueado or inadimplente_bloqueado);

  -- Rodada aberta (a diária é por rodada, não mensal).
  select id into v_event from events
   where pelada_id = v_pelada and status <> 'finalizada'
   order by created_at desc limit 1;

  alter table mensalista_pagamentos disable trigger notify_mensalista_payment_confirmed;
  alter table diarista_pagamentos disable trigger notify_diarista_payment_confirmed;

  insert into mensalista_pagamentos (pelada_id, member_id, competencia, pago_em, valor)
  select v_pelada, m.id, v_competencia, now(), v_mens_valor
    from members m
   where m.pelada_id = v_pelada and m.tier = 'mensalista'
  on conflict (member_id, competencia) do update
    set pago_em = coalesce(mensalista_pagamentos.pago_em, excluded.pago_em);
  get diagnostics v_mens = row_count;

  if v_event is not null then
    insert into diarista_pagamentos (pelada_id, event_id, member_id, valor, pago_em)
    select v_pelada, v_event, ep.member_id, v_dia_valor, now()
      from event_participants ep
      join members m on m.id = ep.member_id
     where ep.event_id = v_event
       and ep.status = 'confirmado'
       and m.tier is distinct from 'mensalista'
    on conflict (event_id, member_id) do update
      set pago_em = coalesce(diarista_pagamentos.pago_em, excluded.pago_em);
    get diagnostics v_dia = row_count;
  else
    v_dia := 0;
  end if;

  alter table mensalista_pagamentos enable trigger notify_mensalista_payment_confirmed;
  alter table diarista_pagamentos enable trigger notify_diarista_payment_confirmed;

  select count(*) into v_bloq_depois from members
   where pelada_id = v_pelada and (bloqueado or inadimplente_bloqueado);

  raise notice 'mensalidades baixadas (competência %): %', v_competencia, v_mens;
  raise notice 'diárias baixadas na rodada aberta: %', v_dia;
  raise notice 'bloqueados: % -> %', v_bloq_antes, v_bloq_depois;
end $$;
