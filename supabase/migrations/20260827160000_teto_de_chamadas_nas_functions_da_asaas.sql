-- Teto por conta nas functions que falam com a Asaas.
--
-- Item 2 da auditoria de limites (`.specs/AUDITORIA-LIMITES-2026-08-27.md`):
-- `asaas-checkout` e `asaas-resync-subscription` exigem login, mas nada impede
-- uma conta de chamá-las em laço. Cada chamada cria ou consulta cliente e
-- cobrança na Asaas — o custo cai do lado de lá, em cadastro sujo e cota de
-- API, não aqui. Por isso não é urgente, e por isso também é barato de fechar.
--
-- Mesmo padrão de `join_pelada_attempts` (`20260820010000`): tabela de
-- tentativas, limpeza inline (volume baixo não justifica pg_cron) e uma função
-- `security definer` que ninguém além do servidor pode chamar.
--
-- O número — 10 por hora por conta, por ação — é escolha minha e vale dizer o
-- porquê: uma pessoa de verdade abre o checkout uma a três vezes (desiste,
-- volta, troca de cartão). Dez dá folga pra teimosia legítima e ainda corta
-- laço. Se algum dia apertar num usuário real, aparece em `app_errors` com
-- `source = 'asaas_teto_de_chamadas'` em vez de ficar mudo.

create table if not exists edge_call_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  acao text not null,
  called_at timestamptz not null default now()
);

create index if not exists edge_call_attempts_user_acao_time_idx
  on edge_call_attempts (user_id, acao, called_at);

alter table edge_call_attempts enable row level security;
-- Sem policy pro client: só a function `security definer` abaixo escreve aqui,
-- e ninguém precisa ler isso pelo app.
revoke all on table edge_call_attempts from anon, authenticated;

-- Devolve `true` quando a chamada pode seguir. Registra a tentativa **antes**
-- de decidir, então uma rajada gasta a própria cota — o contrário deixaria o
-- atacante em vantagem por ser rápido.
--
-- `p_user_id` vem por parâmetro, não de `auth.uid()`: quem chama é a edge
-- function com a service-role key, e ali `auth.uid()` é nulo.
create or replace function registra_chamada_e_checa_teto(
  p_user_id uuid,
  p_acao text,
  p_teto integer default 10,
  p_janela interval default interval '1 hour'
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recentes int;
begin
  if p_user_id is null or p_acao is null then
    -- Sem saber de quem é a chamada não dá pra contar. Deixa passar: um teto
    -- que não sabe contar não pode virar um bloqueio arbitrário.
    return true;
  end if;

  delete from edge_call_attempts where called_at < now() - interval '2 hours';

  insert into edge_call_attempts (user_id, acao) values (p_user_id, p_acao);

  select count(*) into v_recentes
    from edge_call_attempts
   where user_id = p_user_id
     and acao = p_acao
     and called_at > now() - p_janela;

  if v_recentes > p_teto then
    begin
      insert into app_errors (source, message, platform, user_id, context)
      values (
        'asaas_teto_de_chamadas',
        'Conta passou do teto de chamadas em ' || p_acao || '.',
        'database',
        p_user_id,
        jsonb_build_object('acao', p_acao, 'teto', p_teto, 'chamadas', v_recentes)
      );
    exception when others then
      raise warning 'teto de chamadas: nao consegui registrar em app_errors: %', sqlerrm;
    end;
    return false;
  end if;

  return true;
end;
$$;

revoke all on function registra_chamada_e_checa_teto(uuid, text, integer, interval) from public;
revoke execute on function registra_chamada_e_checa_teto(uuid, text, integer, interval) from anon, authenticated;
grant execute on function registra_chamada_e_checa_teto(uuid, text, integer, interval) to service_role;
