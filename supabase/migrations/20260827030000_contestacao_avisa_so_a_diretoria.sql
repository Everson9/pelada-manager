-- A notificação de contestação estava indo para a PELADA INTEIRA.
--
-- O filtro parecia certo — "só quem é dono ou está em pelada_organizers" — mas
-- o segundo `exists` comparava `o.user_id = user_id` sem qualificar o lado
-- direito. `pelada_organizers` TEM uma coluna `user_id`, então o Postgres
-- resolve o nome pela tabela mais interna: a condição vira `o.user_id =
-- o.user_id`, verdadeira em qualquer linha. Bastava existir UM organizador na
-- pelada para o `exists` valer para todo mundo.
--
-- Em campo: uma contestação do Evso gerou 30 notificações e 30 pushes, um para
-- cada membro com conta. O primeiro `exists` escapou por acaso — `peladas` não
-- tem coluna `user_id`, então ali o nome caiu no `members` de fora, como se
-- pretendia.
--
-- A correção é dar um alias ao `members` de fora e qualificar os dois lados.
create or replace function trg_notify_on_stat_contestation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member_name text;
  v_event_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  begin
    select name into v_member_name from members where id = new.member_id;
    select event_id into v_event_id from pelada_history where id = new.history_id;
    v_title := 'Contestação de estatística';
    v_body := coalesce(v_member_name, 'Alguém') || ' contestou os dados da rodada — dá uma olhada no Tribunal da Pelada.';
    for r in
      select m.user_id from members m
        where m.pelada_id = new.pelada_id and m.user_id is not null
          and (
            exists (select 1 from peladas p where p.id = new.pelada_id and p.owner_id = m.user_id)
            or exists (select 1 from pelada_organizers o where o.pelada_id = new.pelada_id and o.user_id = m.user_id)
          )
    loop
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, v_event_id, 'stat_contestation', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end loop;
  exception when others then
    raise warning 'trg_notify_on_stat_contestation failed: %', sqlerrm;
  end;
  return new;
end;
$$;
