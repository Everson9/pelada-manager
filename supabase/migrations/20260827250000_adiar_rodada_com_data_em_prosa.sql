-- Adiar a rodada não pode estourar porque a data foi escrita em prosa.
--
-- Diferente das outras três de hoje, esta **não é mina: é bug vivo**, e alcança
-- qualquer organizador agora.
--
-- `events.date` é texto livre e sempre foi — a prova está na própria base, que
-- tem rodadas gravadas como "Sábado" e "Ghhh". Só que `postpone_event()` faz
-- `to_date(p_new_date, 'DD/MM/YYYY')` pra recalcular o corte de pagamento, e
-- estoura quando a data nova não é numérica. Reproduzido com o dono real de
-- uma rodada que tem corte:
--
--   select postpone_event('45cea307-...', 'Sábado que vem', null);
--   ERROR 22007: invalid value "Sá" for "DD"
--
-- O organizador vê um erro cru de banco e o adiamento simplesmente não
-- acontece. E só acontece em rodada COM corte de pagamento — quem não usa
-- cobrança nunca viu, o que explica o defeito ter sobrevivido.
--
-- **A escolha do fallback.** Sem conseguir ler a data nova, não há como
-- recalcular "véspera do jogo, no mesmo horário". As saídas eram duas:
--
--   (a) zerar `corte_pagamento` — apaga em silêncio uma regra que o
--       organizador configurou. É a família de defeito que este projeto passou
--       o dia inteiro corrigindo;
--   (b) manter o corte como está — preserva a intenção ("existe prazo"), ainda
--       que a data dele não acompanhe o adiamento.
--
-- Fica (b). Não é perfeito, e o imperfeito aqui é visível: o prazo continua
-- apontando pro dia antigo, e o organizador enxerga isso na tela de pagamentos.
-- O invisível seria pior.
--
-- Adiar para uma data numérica normal segue recalculando exatamente como antes.
create or replace function postpone_event(p_event_id uuid, p_new_date text, p_new_hora text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_nova_data date;
begin
  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'rodada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  v_nova_data := data_da_rodada(p_new_date);

  update events
     set date = p_new_date,
         hora = coalesce(p_new_hora, hora),
         corte_pagamento = case
           when corte_pagamento is not null and v_nova_data is not null then
             timezone(
               'America/Recife',
               (v_nova_data - 1) + timezone('America/Recife', corte_pagamento)::time
             )
           else corte_pagamento
         end
   where id = p_event_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sobre `archive_pelada_history`, que tem o mesmo `to_date` cru:
--
-- Lá o cast só roda no ramo `not is_pelada_organizer(...)` — ou seja, quando
-- quem chama é o cron do encerramento automático, e não uma pessoa. Depois de
-- `20260827240000`, `auto_close_peladas()` filtra por `data_da_rodada` e
-- `hora_da_rodada`, então nenhuma rodada ilegível chega até lá. O caminho está
-- fechado a montante.
--
-- Deixo a função como está de propósito. Ela é a que ARQUIVA a rodada — o
-- caminho por onde passa todo o histórico da pelada — e é longa. Reescrevê-la
-- inteira, em produção, por um cenário que já não é alcançável, troca um risco
-- teórico por um risco real. Se um dia surgir outro chamador não-organizador,
-- é aqui que ele precisa ser lembrado.
