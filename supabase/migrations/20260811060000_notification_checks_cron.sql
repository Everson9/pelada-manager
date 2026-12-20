-- Fixes the notification-storm bug: check_payment_reminders/check_birthdays/
-- check_mercado_results/check_encerramento_warning/auto_open_peladas/
-- auto_close_peladas only ever ran opportunistically from a client's refresh
-- cycle (see NOTIF-07 in .specs/features/m2.6b-notifications/design.md — no
-- pg_cron, by explicit earlier user decision). With nobody opening the app
-- for days, every pending check fires at once on the next open, dumping a
-- backlog of notifications/pushes on every device at once. Running these on
-- a real schedule means they fire as events actually become due, not in a
-- pile whenever someone happens to reopen the app. The client-side calls in
-- AppStateContext.tsx stay as-is (harmless — each function dedupes via log
-- tables / reminder_sent_at, so a cron run and a client-triggered run racing
-- on the same window is a no-op, not a duplicate).
create extension if not exists pg_cron with schema extensions;

grant usage on schema cron to postgres;

select cron.schedule(
  'notification-checks',
  '*/10 * * * *',
  $$
  select auto_open_peladas();
  select auto_close_peladas();
  select check_encerramento_warning();
  select check_payment_reminders();
  select check_mercado_results();
  select check_birthdays();
  $$
);
