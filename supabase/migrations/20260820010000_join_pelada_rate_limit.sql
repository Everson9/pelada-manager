-- Achado revisando o convite (2026-08-20): join_pelada_by_code não tinha
-- limite de tentativas — com auth exigida mas sem rate-limit, dava pra
-- tentar código atrás de código sem travar. Espaço de código é grande
-- (33^6 ~= 1.29 bilhões, alfabeto sem caracteres ambíguos em app/invite.tsx),
-- então força bruta pura não era prática, mas nada impedia um script tentando
-- mesmo assim. Só conta tentativa em código INVÁLIDO — digitar errado 1-2x
-- não pune ninguém, só quem insiste feito bot.
create table if not exists join_pelada_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  attempted_at timestamptz not null default now()
);

create index if not exists join_pelada_attempts_user_time_idx
  on join_pelada_attempts (user_id, attempted_at);

alter table join_pelada_attempts enable row level security;
-- Sem policy pro client: só a function SECURITY DEFINER abaixo escreve
-- aqui, ninguém precisa ler essa tabela pelo app. Mesmo padrão de
-- asaas_pending_checkouts (20260819000000).
revoke all on join_pelada_attempts from anon, authenticated;

create or replace function join_pelada_by_code(p_code text)
returns peladas language plpgsql security definer set search_path = public as $$
declare
  target peladas;
  v_email text;
  v_recent_failures int;
begin
  -- Auto-limpeza inline: volume baixo, não justifica pg_cron pra isso.
  delete from join_pelada_attempts where attempted_at < now() - interval '10 minutes';

  select count(*) into v_recent_failures from join_pelada_attempts
    where user_id = auth.uid() and attempted_at > now() - interval '10 minutes';
  if v_recent_failures >= 10 then
    raise exception 'Muitas tentativas com código inválido — aguarde alguns minutos e tente de novo';
  end if;

  select * into target from peladas where invite_code = p_code;
  if target.id is null then
    insert into join_pelada_attempts (user_id) values (auth.uid());
    raise exception 'Código de convite inválido';
  end if;

  select email into v_email from auth.users where id = auth.uid();
  insert into members (pelada_id, user_id, name)
  values (target.id, auth.uid(), coalesce(split_part(v_email, '@', 1), 'jogador'))
  on conflict (pelada_id, user_id) where user_id is not null do nothing;
  return target;
end;
$$;
