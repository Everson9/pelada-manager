-- auto_open_peladas/auto_close_peladas cascade into member-facing effects
-- (round opens, mensalistas auto-confirmed) that users expect to feel
-- realtime. Sharing the 10-min "notification-checks" job with the
-- lower-urgency checks (birthdays, payment reminders) meant a round could
-- sit "should be open" for up to 10 minutes before anyone saw it, then
-- dump every mensalista's auto-confirmation notification at once when it
-- finally ran. Splitting these two into their own 1-min job shrinks that
-- window to effectively instant without touching the low-urgency checks'
-- cadence.
select cron.unschedule('notification-checks');

select cron.schedule(
  'auto-open-close-checks',
  '* * * * *',
  $$
  select auto_open_peladas();
  select auto_close_peladas();
  $$
);

select cron.schedule(
  'notification-checks',
  '*/10 * * * *',
  $$
  select check_encerramento_warning();
  select check_payment_reminders();
  select check_mercado_results();
  select check_birthdays();
  $$
);
