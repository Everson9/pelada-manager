-- A notificação de confirmação anunciava "27/25 preenchidas".
--
-- `trg_notify_on_confirmation` compara TODO mundo confirmado — goleiro junto —
-- com `events.capacidade`. Isso estava certo enquanto `capacidade` era o total
-- da quadra, mas desde `20260824000000_capacidade_goleiros.sql` ela passou a
-- significar capacidade de LINHA sempre que a rodada tem cota de gol. O goleiro
-- entrava no numerador e não no denominador, e o número estourava.
--
-- Mesmo defeito de família do cabeçalho "4/3" corrigido em 351b8a8: a regra da
-- cota mudou e uma contagem antiga ficou para trás.
--
-- O denominador passa a ser o que o organizador combina com a quadra —
-- linha + gol — que é a mesma escolha que `capacityLabelComGol` já fez na tela
-- (CAP-05). Sem cota de gol nada muda: `coalesce(...)` devolve a capacidade de
-- sempre.
--
-- Estourar o total continua sendo possível (ninguém é impedido de confirmar), e
-- aí o texto diz "lotada" com o excedente ao lado, em vez de uma fração
-- impossível. "Sem vaga", e não "na espera", pela mesma razão do rótulo da tela:
-- a fila de espera é quem confirmou e ainda deve pagar.
create or replace function trg_notify_on_confirmation()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_pelada_id uuid;
  v_pelada_name text;
  v_actor_user_id uuid;
  v_actor_name text;
  v_confirmed_count int;
  v_waiting_count int;
  v_capacidade int;
  v_cap_gol int;
  v_total int;
  v_excedente int;
  v_ocupacao text;
  v_title text;
  v_body text;
  r record;
begin
  if tg_op = 'UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;
  if new.status not in ('confirmou', 'confirmado') then
    return new;
  end if;

  begin
    select e.pelada_id, e.capacidade, e.capacidade_goleiros
      into v_pelada_id, v_capacidade, v_cap_gol
    from events e where e.id = new.event_id;
    if v_pelada_id is null then return new; end if;

    select name into v_pelada_name from peladas where id = v_pelada_id;

    select m.user_id, m.name into v_actor_user_id, v_actor_name
    from members m where m.id = new.member_id;
    if v_actor_user_id is null then return new; end if;

    select
      count(*) filter (where status = 'confirmado'),
      count(*) filter (where status = 'confirmou')
      into v_confirmed_count, v_waiting_count
    from event_participants
    where event_id = new.event_id;

    if v_capacidade is not null then
      v_total := v_capacidade + coalesce(v_cap_gol, 0);
      v_excedente := greatest(0, v_confirmed_count - v_total);
      v_ocupacao := case
        when v_excedente = 0 then v_confirmed_count || '/' || v_total || ' preenchidas'
        else 'lotada, ' || v_excedente || ' sem vaga'
      end;
    end if;

    v_title := case when new.status = 'confirmado' then 'Vaga confirmada' else 'Fila de espera' end;

    for r in select * from notif_recipients(v_pelada_id, v_actor_user_id) loop
      v_body := case
        when new.status = 'confirmado' and r.is_organizer and v_capacidade is not null then
          v_pelada_name || ': ' || v_actor_name || ' garantiu a vaga — ' || v_ocupacao
        when new.status = 'confirmado' and r.is_organizer then
          v_pelada_name || ': ' || v_actor_name || ' garantiu a vaga — ' || v_confirmed_count || ' confirmado(s)'
        when new.status = 'confirmado' then
          v_pelada_name || ': ' || v_actor_name || ' garantiu a vaga pra pelada'
        when r.is_organizer then
          v_pelada_name || ': ' || v_actor_name || ' entrou na fila de espera (' || v_waiting_count || ' aguardando)'
        else
          v_pelada_name || ': ' || v_actor_name || ' entrou na fila de espera'
      end;

      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, v_pelada_id, new.event_id, 'confirmation', v_title, v_body);

      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_confirmation failed: %', sqlerrm;
  end;

  return new;
end;
$function$;
