-- Trava a rajada de push do check-in em massa.
--
-- Incidente real (registrado no STATE.md): marcar presença de ~25 jogadores de
-- uma vez gerou ~1000 notificações e pushes de verdade. A causa raiz continua
-- viva: `notify_on_arrival` é `for each row` e, para CADA jogador que chega,
-- percorre todos os membros da pelada disparando um push por pessoa.
-- 25 chegadas × 40 membros = 1000 envios num único upsert.
--
-- A correção definitiva é um trigger `for each statement` com
-- `referencing new table`, emitindo UMA notificação agregada ("8 jogadores
-- chegaram"). Isso muda o texto que o usuário recebe e o formato da linha em
-- `notifications`, então fica pra uma mudança de produto decidida com calma.
--
-- Aqui vai o teto: as primeiras chegadas continuam avisando normalmente (é o
-- que interessa — "fulano chegou"), e a partir de um limite por rodada dentro
-- de uma janela curta o fan-out para. Ninguém recebe 40 pushes por causa de
-- uma tela de check-in, e o comportamento normal (gente chegando aos poucos)
-- fica idêntico ao de hoje.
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

    -- Conta quantos avisos de chegada esta rodada já produziu na janela. Como
    -- `notifications` recebe uma linha por destinatário, conta destinatários
    -- distintos não serve — o que importa é quantas CHEGADAS distintas houve.
    select count(distinct n.body) into v_recentes
    from notifications n
    where n.event_id = new.event_id
      and n.type = 'arrival'
      and n.created_at > now() - c_janela;

    if v_recentes >= c_teto then
      return new;
    end if;

    select name into v_member_name from members where id = new.member_id;
    if v_member_name is null then return new; end if;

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

-- Índice que a contagem acima usa; sem ele o teto vira scan em `notifications`
-- a cada check-in.
create index if not exists notifications_event_type_created_idx
  on notifications (event_id, type, created_at desc);
