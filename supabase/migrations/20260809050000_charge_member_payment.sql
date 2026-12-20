-- "Cobrar" button in Financeiro's payment-management modal — organizer sends
-- an on-demand push reminder to one specific debtor. Distinct from
-- check_payment_reminders() (that's a batch/cron-style opportunistic job);
-- this is a single-target, organizer-triggered notification.
alter table notifications drop constraint if exists notifications_type_check;
alter table notifications add constraint notifications_type_check check (
  type in (
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday', 'mercado_results',
    'stat_contestation', 'payment_charge'
  )
);

create or replace function charge_member_payment(p_pelada_id uuid, p_member_id uuid, p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_title text := 'Cobrança';
begin
  if not is_pelada_organizer(p_pelada_id) then
    raise exception 'sem permissão';
  end if;
  if p_message is null or length(trim(p_message)) = 0 then
    raise exception 'mensagem vazia';
  end if;

  select user_id into v_user_id from members where id = p_member_id and pelada_id = p_pelada_id;
  if v_user_id is null then
    raise exception 'jogador não encontrado ou sem conta';
  end if;

  insert into notifications (user_id, pelada_id, type, title, body)
  values (v_user_id, p_pelada_id, 'payment_charge', v_title, p_message);
  perform notif_fire_push(v_user_id, v_title, p_message);
end;
$$;

revoke all on function charge_member_payment(uuid, uuid, text) from public;
grant execute on function charge_member_payment(uuid, uuid, text) to authenticated;
revoke execute on function charge_member_payment(uuid, uuid, text) from anon;
