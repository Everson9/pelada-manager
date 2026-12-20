-- Escolher qual goleiro ocupa a vaga de gol na rodada (GD-01..GD-06).
--
-- Quando há mais goleiros confirmados que a cota, `reserveGoalkeeperSlots`
-- decide sozinho pela ordem de confirmação. O dono pediu, durante o UAT de
-- 24/08, poder dizer "hoje esse joga na linha" sem mexer no cadastro do membro.
--
-- A marcação é de DISPENSA, não de escolha: ela tira alguém da disputa pela cota
-- e deixa a ordem automática promover o próximo. Guardar uma escolha positiva
-- exigiria uma ordenação manual paralela, com a pergunta extra de o que fazer
-- quando o escolhido desiste.
--
-- Fica em `event_participants` e não em `members` porque vale só nesta rodada:
-- a linha morre com a rodada, sem ninguém precisar lembrar de desfazer.
--
-- **Default `false` preserva exatamente o comportamento de hoje.** Nenhuma
-- pelada muda de comportamento por esta migration.
alter table event_participants
  add column if not exists gol_dispensado boolean not null default false;

comment on column event_participants.gol_dispensado is
  'Quando true, este goleiro não ocupa vaga de gol NESTA rodada e disputa vaga de linha como qualquer outro. Não altera o cadastro do membro.';

-- Mesma porta das outras ações de rodada: organizador, checado no servidor.
create or replace function public.set_participant_gol_dispensado(
  p_event_id uuid,
  p_member_id uuid,
  p_dispensado boolean
) returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_pelada_id uuid;
  v_tier text;
begin
  select pelada_id into v_pelada_id from events where id = p_event_id;
  if v_pelada_id is null then raise exception 'pelada não encontrada'; end if;
  if not is_pelada_organizer(v_pelada_id) then raise exception 'sem permissão'; end if;

  select tier into v_tier from members where id = p_member_id and pelada_id = v_pelada_id;
  if v_tier is null then raise exception 'jogador não pertence a esta pelada'; end if;

  -- Só atualiza quem já está na rodada. Dispensar da cota de gol não é uma
  -- forma de inscrever ninguém: sem linha em event_participants não há
  -- participação para reposicionar.
  update event_participants
     set gol_dispensado = p_dispensado
   where event_id = p_event_id
     and member_id = p_member_id;
  if not found then raise exception 'jogador não está nesta rodada'; end if;
end;
$function$;
