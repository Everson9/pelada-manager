-- Chegada: individual quando é aos poucos, agregada quando é em rajada.
--
-- Decisão do dono (2026-08-21): "se for 1 por 1 com intervalos razoáveis
-- prefiro manter 'o Pedro chegou', porque é interessante saber pela
-- notificação quem chegou sem abrir o app. Mas se muita gente marcar de uma
-- vez, dá pra botar 'X jogadores chegaram'".
--
-- O que existia (20260821040000) era só o teto: os 5 primeiros avisavam e do
-- sexto em diante o app ficava MUDO. Isso resolveu a rajada de ~1000 pushes,
-- mas jogou fora a informação — numa chegada em massa ninguém ficava sabendo
-- que o pessoal chegou.
--
-- Agora o excedente não some, vira um aviso só. O teto de 5 continua sendo a
-- fronteira entre "aos poucos" e "de uma vez", porque é o comportamento que
-- já está em produção e que o dono já viu funcionando.
--
-- Por que não dá pra agregar na hora, dentro do próprio gatilho: ele roda uma
-- vez POR JOGADOR. No momento em que o sexto dispara, os outros dezenove
-- ainda não chegaram — um agregado emitido ali diria "6 jogadores", e os
-- dezenove seguintes cairiam no mesmo bloqueio e não diriam nada. O agregado
-- só sabe o total depois que a rajada termina, então ele precisa ser emitido
-- DEPOIS: o gatilho enfileira, e um job de 1 minuto fecha a conta e avisa.

-- Fila de chegadas ainda não anunciadas. Uma linha por jogador; some assim
-- que o agregado é enviado.
create table if not exists arrival_notifications_pending (
  event_id uuid not null references events(id) on delete cascade,
  member_id uuid not null references members(id) on delete cascade,
  member_name text not null,
  created_at timestamptz not null default now(),
  primary key (event_id, member_id)
);

-- Só gatilho e cron escrevem (ambos `security definer`/superusuário). O
-- cliente não tem o que fazer aqui.
alter table arrival_notifications_pending enable row level security;
revoke all on table arrival_notifications_pending from anon, authenticated;

create index if not exists arrival_pending_created_idx
  on arrival_notifications_pending (created_at);

-- ---------------------------------------------------------------------------
-- Gatilho: individual até o teto, enfileira depois dele.
create or replace function trg_notify_on_arrival()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
  v_member_name text;
  v_title text;
  v_body text;
  v_actor_user_id uuid;
  v_recentes int;
  r record;
  -- Quantas chegadas de uma mesma rodada ainda geram aviso individual dentro
  -- da janela. Acima disso é check-in em massa, não gente chegando.
  c_teto constant int := 5;
  c_janela constant interval := interval '2 minutes';
begin
  if new.presente is not true or old.presente is true then
    return new;
  end if;

  begin
    select e.pelada_id into v_pelada_id from events e where e.id = new.event_id;
    if v_pelada_id is null then return new; end if;

    select name into v_member_name from members where id = new.member_id;
    if v_member_name is null then return new; end if;

    -- Conta quantos avisos de chegada esta rodada já produziu na janela. Como
    -- `notifications` recebe uma linha por destinatário, contar destinatários
    -- não serve — o que importa é quantas CHEGADAS distintas houve.
    select count(distinct n.body) into v_recentes
    from notifications n
    where n.event_id = new.event_id
      and n.type = 'arrival'
      and n.created_at > now() - c_janela;

    if v_recentes >= c_teto then
      -- Passou do teto: entra na fila em vez de sumir. O job de 1 minuto
      -- transforma a fila num aviso só assim que a rajada parar.
      insert into arrival_notifications_pending (event_id, member_id, member_name)
      values (new.event_id, new.member_id, v_member_name)
      on conflict (event_id, member_id) do nothing;
      return new;
    end if;

    v_actor_user_id := coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid);
    v_title := 'Chegou no jogo';
    v_body := v_member_name || ' chegou e fez check-in.';

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, v_pelada_id, new.event_id, 'arrival', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_arrival failed: %', sqlerrm;
  end;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Fecha a conta e avisa uma vez só.
--
-- Só mexe numa rodada cuja fila parou de crescer há pelo menos 40 segundos —
-- senão o agregado sairia no meio da rajada e diria um número menor que o
-- real, exatamente o defeito que motivou tirar isso do gatilho.
create or replace function flush_arrival_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_evento record;
  v_pelada_id uuid;
  v_quantos int;
  v_title text;
  v_body text;
  v_enviados int := 0;
  r record;
begin
  for v_evento in
    select event_id, count(*) as quantos
      from arrival_notifications_pending
     group by event_id
    having max(created_at) < now() - interval '40 seconds'
  loop
    select e.pelada_id into v_pelada_id from events e where e.id = v_evento.event_id;
    if v_pelada_id is null then
      delete from arrival_notifications_pending where event_id = v_evento.event_id;
      continue;
    end if;

    v_quantos := v_evento.quantos;
    v_title := 'Pessoal chegando';
    v_body := case
      when v_quantos = 1 then 'Mais 1 jogador chegou e fez check-in.'
      else 'Mais ' || v_quantos || ' jogadores chegaram e fizeram check-in.'
    end;

    -- Ator nulo de propósito: não há "quem fez" num agregado, então ninguém é
    -- excluído da lista de destinatários por ser o autor.
    for r in select * from notif_recipients(v_pelada_id, '00000000-0000-0000-0000-000000000000'::uuid) loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, v_pelada_id, v_evento.event_id, 'arrival', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;

    delete from arrival_notifications_pending where event_id = v_evento.event_id;
    v_enviados := v_enviados + 1;
  end loop;

  return v_enviados;
end;
$$;

revoke all on function flush_arrival_notifications() from public;
revoke execute on function flush_arrival_notifications() from anon, authenticated;

-- A cada minuto, mesma cadência do job de abertura/fechamento — chegada é
-- coisa que o usuário espera saber "na hora", não em 10 minutos.
select cron.unschedule('flush-arrival-notifications')
  where exists (select 1 from cron.job where jobname = 'flush-arrival-notifications');

select cron.schedule(
  'flush-arrival-notifications',
  '* * * * *',
  $$select flush_arrival_notifications();$$
);
