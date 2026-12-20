-- `app_errors` guardava para sempre.
--
-- A tabela existe para diagnosticar falha, e diagnóstico velho não diagnostica
-- nada: o que sobra é uma pilha de `stack` (até 16 KB por linha) amarrada a
-- `user_id`, com nome, e-mail ou id de pelada podendo aparecer dentro do texto
-- do erro. A LGPD (Art. 15 e 16) manda eliminar o dado quando o tratamento
-- acaba, e aqui o tratamento acaba quando o defeito é resolvido.
--
-- Régua: resolvido some em 90 dias, aberto some em 180. O aberto vive o dobro
-- porque erro que ninguém resolveu ainda pode voltar — mas não vive para
-- sempre, senão a retenção vira "até alguém lembrar".
create or replace function purge_old_app_errors()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_apagados integer;
begin
  with mortos as (
    delete from app_errors
     where (resolved_at is not null and resolved_at < now() - interval '90 days')
        or (occurred_at < now() - interval '180 days')
    returning 1
  )
  select count(*) into v_apagados from mortos;

  return v_apagados;
end;
$$;

revoke all on function purge_old_app_errors() from public;
revoke execute on function purge_old_app_errors() from anon, authenticated;

-- 03:40 UTC: fora da janela dos outros crons (03:10 usage, 06:00 convidados),
-- para não disputar a mesma fatia de CPU do banco.
select cron.unschedule('purge-app-errors')
 where exists (select 1 from cron.job where jobname = 'purge-app-errors');

select cron.schedule('purge-app-errors', '40 3 * * *', $cron$select purge_old_app_errors();$cron$);
