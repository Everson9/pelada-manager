-- VERIFICAÇÃO — não altera nada. Só lê e reporta.
--
-- Motivo: `20260811050000` semeou o programa com `select id from auth.users`,
-- ou seja, TODA conta existente em 11/08 — não apenas as de e-mail duvidoso.
-- E `status = 'completed'` é escrito num único lugar (o callback do link, na
-- Edge Function). Nenhum trigger fecha a linha quando a conta prova o e-mail
-- por outro caminho: troca pela tela Segurança da conta, ou login Google.
--
-- Efeito: em 2026-09-10 o bloqueio duro sobe também para quem já tem e-mail
-- real e confirmado. Escapável (digitar o próprio endereço é aceito), mas é
-- barrar quem não precisava ser barrado.
--
-- A correção óbvia — trocar o critério do gate por `email_confirmed_at is not
-- null` — pode ser ARMADILHA, e a linha 27 da migration original avisa disso:
-- se a confirmação de e-mail estava DESLIGADA quando essas contas nasceram, o
-- Supabase carimba `email_confirmed_at` no instante da criação, e um endereço
-- falso apareceria como confirmado. Então o carimbo sozinho não prova nada.
--
-- O que separa os dois casos:
--   - `email_confirmed_at` > `created_at`  -> alguém clicou num link depois.
--     Prova real de que o endereço existe e é acessível.
--   - `email_confirmed_at` = `created_at`  -> carimbo automático de quando a
--     confirmação estava desligada. NÃO prova nada.
--   - identidade `google` em auth.identities -> o endereço é do Google. Prova
--     real, independente do carimbo.
--
-- Esses números decidem se o falso positivo é 1 conta ou 30.
do $$
declare
  v_pendentes int;
  v_sem_carimbo int;
  v_carimbo_na_criacao int;
  v_carimbo_posterior int;
  v_google int;
  v_provados int;
begin
  select count(*) into v_pendentes
    from legacy_email_migrations m
    join auth.users u on u.id = m.user_id
   where m.status <> 'completed';

  select count(*) into v_sem_carimbo
    from legacy_email_migrations m
    join auth.users u on u.id = m.user_id
   where m.status <> 'completed' and u.email_confirmed_at is null;

  -- Um segundo de folga: criação e carimbo automático acontecem na mesma
  -- transação, mas não necessariamente no mesmo microssegundo.
  select count(*) into v_carimbo_na_criacao
    from legacy_email_migrations m
    join auth.users u on u.id = m.user_id
   where m.status <> 'completed'
     and u.email_confirmed_at is not null
     and u.email_confirmed_at <= u.created_at + interval '1 second';

  select count(*) into v_carimbo_posterior
    from legacy_email_migrations m
    join auth.users u on u.id = m.user_id
   where m.status <> 'completed'
     and u.email_confirmed_at is not null
     and u.email_confirmed_at > u.created_at + interval '1 second';

  select count(*) into v_google
    from legacy_email_migrations m
    join auth.identities i on i.user_id = m.user_id and i.provider = 'google'
   where m.status <> 'completed';

  select count(*) into v_provados
    from legacy_email_migrations m
    join auth.users u on u.id = m.user_id
   where m.status <> 'completed'
     and (
       (u.email_confirmed_at is not null
         and u.email_confirmed_at > u.created_at + interval '1 second')
       or exists (
         select 1 from auth.identities i
          where i.user_id = m.user_id and i.provider = 'google')
     );

  raise notice '--- Falso positivo do bloqueio de e-mail legado ---';
  raise notice 'Pendentes hoje: %', v_pendentes;
  raise notice '  sem carimbo de confirmacao: %  (precisam agir de verdade)', v_sem_carimbo;
  raise notice '  carimbo NA criacao (nao prova nada): %', v_carimbo_na_criacao;
  raise notice '  carimbo POSTERIOR (clicou num link): %', v_carimbo_posterior;
  raise notice '  com identidade Google: %', v_google;
  raise notice 'JA PROVARAM o e-mail (link posterior OU Google): % -> seriam bloqueados a toa', v_provados;
end $$;
