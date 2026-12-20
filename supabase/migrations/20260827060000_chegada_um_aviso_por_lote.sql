-- Chegada: um aviso por OPERAÇÃO, não um por pessoa.
--
-- Spec: `.specs/features/chegada-aviso-agregado/spec.md` (CAG-01 a CAG-04).
--
-- Medido em produção às 02:01 de 27/08: o dono deu check-in em UMA pessoa e
-- aquilo gerou 29 notificações e 29 pushes — um por membro com conta. Marcar
-- 8 de uma vez gerava 232 envios; com o teto de 20260821040000, 145.
--
-- A causa raiz sempre foi o `for each row`: o gatilho rodava uma vez por
-- jogador e cada volta abria o leque inteiro da pelada. O teto de 21/08 cortou
-- o barulho, mas cortando informação junto — quem chegava depois do quinto
-- simplesmente não era anunciado. `20260821120000` já tinha melhorado isso
-- mandando o excedente pra uma fila que um job de 1 minuto fecha.
--
-- Agora o gatilho passa a ser `for each statement` com `referencing new table`:
-- ele enxerga a operação inteira de uma vez e sabe o total ANTES de avisar. Um
-- check-in em massa vira UM aviso por membro, e nenhuma chegada deixa de ser
-- contada.
--
-- Decisão do dono sobre o texto: sem nomes no aviso de lote. "Só de chegar no
-- usuário que alguém chegou, ele abre o app e vê quem." O push serve pra dizer
-- que a rodada se mexeu; a tela de check-in mostra quem chegou muito melhor do
-- que qualquer notificação. De quebra, não vaza nome de quem chegou pra quem
-- só olhou a notificação sem entrar no app.
--
-- O teto e a fila de `20260821120000` FICAM (CAG-03), como rede de segurança
-- pra uma escrita patológica que chegue por outro caminho — cem statements de
-- uma linha cada, por exemplo. No uso normal ele para de ser acionado.

create or replace function trg_notify_on_arrival()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lote record;
  v_pelada_id uuid;
  v_title text;
  v_body text;
  v_actor_user_id uuid;
  v_recentes int;
  r record;
  -- Quantos AVISOS de chegada uma mesma rodada ainda emite dentro da janela.
  -- Com o gatilho agregando por operação, um check-in em massa gasta um só.
  c_teto constant int := 5;
  c_janela constant interval := interval '2 minutes';
begin
  v_actor_user_id := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);

  begin
    -- Uma volta por rodada tocada nesta operação. `antigas` entra no join
    -- porque só interessa quem virou presente AGORA: reescrever uma linha que
    -- já estava presente não é chegada.
    for v_lote in
      select
        n.event_id,
        count(*)::int as quantos,
        min(m.name)   as nome_unico
      from novas n
      join antigas a on a.id = n.id
      join members m on m.id = n.member_id
      where n.presente is true
        and a.presente is not true
      group by n.event_id
    loop
      select e.pelada_id into v_pelada_id from events e where e.id = v_lote.event_id;
      if v_pelada_id is null then
        continue;
      end if;

      -- Conta quantos avisos de chegada esta rodada já produziu na janela.
      -- Como `notifications` recebe uma linha por destinatário, contar
      -- destinatários não serve — o que importa é quantos AVISOS houve.
      select count(distinct n.body) into v_recentes
      from notifications n
      where n.event_id = v_lote.event_id
        and n.type = 'arrival'
        and n.created_at > now() - c_janela;

      if v_recentes >= c_teto then
        -- Rede de segurança: em vez de sumir, o lote inteiro entra na fila e
        -- o job de 1 minuto fecha a conta assim que a rajada parar.
        insert into arrival_notifications_pending (event_id, member_id, member_name)
        select n.event_id, n.member_id, m.name
          from novas n
          join antigas a on a.id = n.id
          join members m on m.id = n.member_id
         where n.event_id = v_lote.event_id
           and n.presente is true
           and a.presente is not true
        on conflict (event_id, member_id) do nothing;
        continue;
      end if;

      v_title := 'Chegou no jogo';
      v_body := case
        when v_lote.quantos = 1 then v_lote.nome_unico || ' chegou e fez check-in.'
        else v_lote.quantos || ' jogadores chegaram e fizeram check-in.'
      end;

      for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
        insert into notifications (user_id, pelada_id, event_id, type, title, body)
        values (r.user_id, v_pelada_id, v_lote.event_id, 'arrival', v_title, v_body);
        perform notif_fire_push(r.user_id, v_title, v_body);
      end loop;
    end loop;
  exception when others then
    -- Aviso nunca pode derrubar o check-in em si.
    raise warning 'trg_notify_on_arrival failed: %', sqlerrm;
  end;

  return null;
end;
$$;

-- O gatilho velho é `for each row` e precisa cair: transition table só existe
-- em gatilho de statement, e manter os dois faria o aviso sair duas vezes.
drop trigger if exists notify_on_arrival on event_participants;
create trigger notify_on_arrival
  after update on event_participants
  referencing old table as antigas new table as novas
  for each statement execute function trg_notify_on_arrival();
