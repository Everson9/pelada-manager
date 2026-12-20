-- `check_mercado_results()` (fires on every pullRemoteRaw, for every user)
-- has always inserted notifications with type='mercado_results', but
-- `notifications_type_check` never included that value — every single
-- insert has failed with 23514 since this feature shipped, silently
-- (client wraps the RPC call in try/catch, best-effort). Net effect: nobody
-- has ever received the "Resultado do Mercado das Notas" notification.
-- Found live-testing an unrelated fix (browser automation hit the 400 on
-- every pull).

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type = any (array[
    'confirmation', 'round_opened', 'round_cancelled', 'payment_reminder',
    'monthly_payment_open', 'monthly_due_reminder', 'monthly_payment_overdue',
    'round_finished', 'round_postponed', 'round_local_changed',
    'confirmation_deadline_reminder', 'arrival', 'payment_confirmed',
    'round_started', 'mural_post', 'birthday', 'mercado_results'
  ]));
