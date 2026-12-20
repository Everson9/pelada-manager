-- Corretiva de `20260824010000_baixa_rastro_e_notificacao.sql`, achada na
-- revisão pré-deploy do mesmo dia.
--
-- **O erro:** reescrevi os dois gatilhos a partir de
-- `20260806020000_payment_confirmed_notification.sql`, que era o arquivo citado
-- na spec — sem verificar qual versão estava de fato em produção. A que valia
-- era `20260807010000_financial_notification_levels.sql`, e ela fazia três
-- coisas que a antiga não fazia:
--
--  1. **Avisava a pelada inteira** que fulano ficou em dia ("transparência do
--     financeiro", audiência 3 daquela migration). Minha reescrita apagou esse
--     aviso — membro comum parou de receber uma notificação que recebia.
--  2. Usava `coalesce(nullif(pr.apelido, ''), m.name)` pro nome do pagador. A
--     minha caiu pra `m.name` puro, então a notificação passou a chamar a
--     pessoa por um nome diferente do resto do app.
--  3. Já tinha `notif_organizer_recipients` — idêntica à
--     `pelada_organizer_user_ids` que criei alegando que "faltava a lista".
--
-- Esta migration restaura 1 e 2, mantém o que a 010000 acrescentou de fato
-- (rastro de quem deu a baixa e aviso à diretoria), e apaga a função duplicada.
--
-- **A lição, registrada:** a spec apontava um arquivo, e eu segui o ponteiro em
-- vez de perguntar ao banco qual função estava viva. `create or replace` não
-- avisa que você está regredindo — ele aceita, e o estrago só aparece pra quem
-- deixou de receber.

-- ---------------------------------------------------------------------------
-- Mensalidade: as TRÊS audiências, agora com o rastro de quem deu a baixa.
create or replace function trg_notify_mensalista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_id uuid;
  v_pelada_name text;
  v_member_name text;
  v_valor numeric;
  v_autor text;
  v_autor_id uuid;
  v_title text;
  v_body text;
  r record;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then return new; end if;

  select m.user_id, m.pelada_id, p.name, coalesce(nullif(pr.apelido, ''), m.name), p.mensalista_valor
    into v_user_id, v_pelada_id, v_pelada_name, v_member_name, v_valor
    from members m join peladas p on p.id = m.pelada_id left join profiles pr on pr.id = m.user_id
   where m.id = new.member_id;
  if v_pelada_id is null then return new; end if;

  -- `coalesce` com `auth.uid()` cobre a janela entre o deploy do banco e o do
  -- app: baixa vinda de cliente antigo, que ainda não manda `baixa_por`, mesmo
  -- assim registra o autor certo.
  v_autor_id := coalesce(new.baixa_por, auth.uid());
  select coalesce(nullif(pr.apelido, ''), m.name) into v_autor
    from members m left join profiles pr on pr.id = m.user_id
   where m.pelada_id = v_pelada_id and m.user_id = v_autor_id;

  -- 1. O pagador: recibo privado, com valor, agora dizendo por quem (FBN-02).
  if v_user_id is not null then
    v_title := 'Mensalidade confirmada';
    v_body := v_pelada_name || ': baixa dada na mensalidade de ' || to_char(new.competencia, 'MM/YYYY')
      || ' (+R$ ' || coalesce(to_char(v_valor, 'FM999G999G990D00'), '—') || ')'
      || coalesce(' — por ' || v_autor, '') || '.';
    insert into notifications (user_id, pelada_id, type, title, body)
      values (v_user_id, v_pelada_id, 'payment_confirmed', v_title, v_body);
    perform notif_fire_push(v_user_id, v_title, v_body);
  end if;

  -- 2. A pelada: transparência, SEM valor. **Restaurado** — foi o que a
  --    010000 apagou sem querer.
  v_title := 'Baixa de mensalidade confirmada';
  v_body := v_pelada_name || ': ' || coalesce(v_member_name, 'um jogador') || ' está em dia.';
  for r in select * from notif_recipients(v_pelada_id, coalesce(v_autor_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
    if v_user_id is null or r.user_id <> v_user_id then
      insert into notifications (user_id, pelada_id, type, title, body)
        values (r.user_id, v_pelada_id, 'payment_confirmed', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end if;
  end loop;

  -- 3. A diretoria: quem pagou, quanto e quem deu a baixa (FBN-01). Quem
  --    executou não é avisado do próprio ato.
  v_title := 'Baixa registrada';
  v_body := v_pelada_name || ': ' || coalesce(v_member_name, 'um mensalista')
    || ' teve baixa na mensalidade de ' || to_char(new.competencia, 'MM/YYYY')
    || ' (R$ ' || coalesce(to_char(v_valor, 'FM999G999G990D00'), '—') || ')'
    || coalesce(' — dada por ' || v_autor, '') || '.';
  for r in select user_id from notif_organizer_recipients(v_pelada_id) loop
    if v_autor_id is not null and r.user_id = v_autor_id then continue; end if;
    if v_user_id is not null and r.user_id = v_user_id then continue; end if;
    insert into notifications (user_id, pelada_id, type, title, body)
      values (r.user_id, v_pelada_id, 'payment_registered', v_title, v_body);
    perform notif_fire_push(r.user_id, v_title, v_body);
  end loop;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Diária: mesma estrutura. A diária é POR RODADA, então cita a data do jogo.
create or replace function trg_notify_diarista_payment_confirmed()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user_id uuid;
  v_pelada_name text;
  v_member_name text;
  v_autor text;
  v_autor_id uuid;
  v_data text;
  v_title text;
  v_body text;
  r record;
begin
  if new.pago_em is null or (tg_op = 'UPDATE' and old.pago_em is not null) then return new; end if;

  select p.name into v_pelada_name from peladas p where p.id = new.pelada_id;
  -- `member_id` é nullable de propósito: o gatilho de baixa apaga o convidado e
  -- o pagamento sobrevive sem vínculo. Nada aqui pode assumir que ele existe.
  select m.user_id, coalesce(nullif(pr.apelido, ''), m.name) into v_user_id, v_member_name
    from members m left join profiles pr on pr.id = m.user_id where m.id = new.member_id;
  select e.date into v_data from events e where e.id = new.event_id;

  v_autor_id := coalesce(new.baixa_por, auth.uid());
  select coalesce(nullif(pr.apelido, ''), m.name) into v_autor
    from members m left join profiles pr on pr.id = m.user_id
   where m.pelada_id = new.pelada_id and m.user_id = v_autor_id;

  if v_user_id is not null then
    v_title := 'Diária confirmada';
    v_body := v_pelada_name || ': baixa dada na diária'
      || coalesce(' de ' || v_data, ' desta rodada')
      || ' (+R$ ' || coalesce(to_char(new.valor, 'FM999G999G990D00'), '—') || ')'
      || coalesce(' — por ' || v_autor, '') || '.';
    insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (v_user_id, new.pelada_id, new.event_id, 'payment_confirmed', v_title, v_body);
    perform notif_fire_push(v_user_id, v_title, v_body);
  end if;

  -- Restaurado.
  v_title := 'Baixa de diária confirmada';
  v_body := v_pelada_name || ': ' || coalesce(v_member_name, 'um jogador') || ' está confirmado para esta rodada.';
  for r in select * from notif_recipients(new.pelada_id, coalesce(v_autor_id, '00000000-0000-0000-0000-000000000000'::uuid)) loop
    if v_user_id is null or r.user_id <> v_user_id then
      insert into notifications (user_id, pelada_id, event_id, type, title, body)
        values (r.user_id, new.pelada_id, new.event_id, 'payment_confirmed', v_title, v_body);
      perform notif_fire_push(r.user_id, v_title, v_body);
    end if;
  end loop;

  v_title := 'Baixa registrada';
  v_body := v_pelada_name || ': ' || coalesce(v_member_name, 'um jogador')
    || ' teve baixa na diária' || coalesce(' de ' || v_data, ' desta rodada')
    || ' (R$ ' || coalesce(to_char(new.valor, 'FM999G999G990D00'), '—') || ')'
    || coalesce(' — dada por ' || v_autor, '') || '.';
  for r in select user_id from notif_organizer_recipients(new.pelada_id) loop
    if v_autor_id is not null and r.user_id = v_autor_id then continue; end if;
    if v_user_id is not null and r.user_id = v_user_id then continue; end if;
    insert into notifications (user_id, pelada_id, event_id, type, title, body)
      values (r.user_id, new.pelada_id, new.event_id, 'payment_registered', v_title, v_body);
    perform notif_fire_push(r.user_id, v_title, v_body);
  end loop;

  return new;
end;
$$;

-- A duplicata sai. `notif_organizer_recipients` (20260807010000) já fazia
-- exatamente isto, e manter as duas garante que uma delas fique pra trás na
-- próxima mudança.
drop function if exists pelada_organizer_user_ids(uuid);
