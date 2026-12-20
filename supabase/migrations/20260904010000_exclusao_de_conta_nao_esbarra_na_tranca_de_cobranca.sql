-- Quatro consertos de semântica achados na revisão de 04/09. Todos aditivos.
--
-- ---------------------------------------------------------------------------
-- 1) Excluir a CONTA voltou a ser possível para quem tem assinatura viva.
--
-- 20260903040000 recusa apagar pelada com cobrança viva, e diz, no próprio
-- arquivo, que apagar a CONTA "segue permitido, de propósito", porque a tranca
-- só vale para `scope='pelada'`. Não é o que acontece: `peladas.owner_id` é
-- `references auth.users(id) on delete cascade` (20260715180000), e
-- `delete_my_account()` apaga `auth.users` — o cascade chega em cada pelada do
-- dono e dispara a tranca. Resultado: qualquer assinante, inclusive quem está
-- no primeiro dia do teste grátis, recebe "Não foi possível excluir a conta".
--
-- Isso quebra duas coisas ao mesmo tempo: o direito de eliminação (LGPD, Art.
-- 18, VI) e um requisito obrigatório da Play Store — que foi exatamente o
-- motivo de 20260827170000 existir.
--
-- A saída mantém o objetivo da tranca. Ela existe para que ninguém apague a
-- pelada e continue sendo cobrado sem registro; e a linha de `subscriptions`
-- JÁ sobrevive ao alvo (20260903030000: só a cortesia morre junto), aparecendo
-- em `assinaturas_pagas_orfas`, que é a fila de cancelamento. Ou seja: no
-- caminho de exclusão de conta a prova não se perde, e é o mesmo desfecho que
-- o arquivo de 03/09 já aceita para `scope='member'`.
--
-- Então a tranca passa a respeitar uma marca de sessão que só
-- `delete_my_account()` liga, dentro da própria transação. Apagar pelada pela
-- mão (ou por qualquer outro caminho) continua recusado igual.

create or replace function public.impedir_apagar_pelada_com_cobranca()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  viva record;
begin
  -- Exclusão de conta em andamento: a assinatura fica órfã de propósito e a
  -- view `assinaturas_pagas_orfas` é quem cobra o cancelamento no provedor.
  if coalesce(current_setting('app.exclusao_de_conta', true), '') = '1' then
    return old;
  end if;

  select s.provider, s.status, s.stripe_subscription_id, s.asaas_subscription_id
    into viva
  from public.subscriptions s
  where s.scope = 'pelada'
    and s.scope_id = old.id
    and s.is_comp is not true
    and s.status in ('trialing', 'active')
  limit 1;

  if found then
    -- Sem id de provedor na mensagem: ela chega crua na tela do usuário
    -- (`AppStateContext.deletePelada` devolve `error.message`), e o
    -- `asaas_subscription_id` não é assunto de quem está apagando a pelada.
    raise exception
      'Esta pelada tem uma assinatura % ativa. Cancele a assinatura antes de apagar a pelada — senão a cobrança continua saindo sem dono.',
      viva.provider
      using errcode = 'restrict_violation';
  end if;

  return old;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2) `delete_my_account` olhava UMA pelada só, escolhida pelo critério errado.
--
-- A versão de 20260827170000 pega a pelada com mais MEMBROS (avulsos
-- inclusive) e só conta contas de outras pessoas naquela. Dono com a pelada A
-- (20 avulsos, nenhuma outra conta) e a pelada B (ele e mais 2 contas) passava
-- pela guarda olhando a A — e o cascade levava a B junto, com o histórico de
-- duas outras pessoas, sem aviso nenhum.
--
-- Agora a pergunta é feita sobre TODAS as peladas do dono, e o nome citado é o
-- da primeira que realmente tem gente dentro.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada text;
  v_quantos int;
begin
  if auth.uid() is null then
    raise exception 'Autenticação obrigatória';
  end if;

  select p.name, cnt.quantos
    into v_pelada, v_quantos
    from peladas p
    join lateral (
      select count(*) as quantos
        from members m
       where m.pelada_id = p.id
         and m.user_id is not null
         and m.user_id <> auth.uid()
    ) cnt on true
   where p.owner_id = auth.uid()
     and cnt.quantos > 0
   order by cnt.quantos desc
   limit 1;

  if v_quantos is not null and v_quantos > 0 then
    raise exception 'Você é dono da pelada "%", que tem % pessoa(s) além de você. Exclua a pelada ou passe-a para outra pessoa antes de excluir a conta.', v_pelada, v_quantos;
  end if;

  -- Marca de transação lida pela tranca de cobrança acima. `true` no terceiro
  -- argumento = local à transação: não vaza para a próxima consulta da conexão.
  perform set_config('app.exclusao_de_conta', '1', true);

  delete from auth.users where id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- 3) A fila de órfãs mostrava um recibo do Play que nunca é escrito.
--
-- 20260903080000 criou colunas `play_*` e uma versão da view que lê
-- `s.play_purchase_token`. 20260903140000 (posterior, e a que o código usa)
-- padronizou em `google_play_*`, e o `check` de provider nem aceita mais
-- 'play'. A view ficou apontando para a coluna morta: uma assinatura do Play
-- órfã entraria na fila com o recibo vazio, que é justamente o dado necessário
-- para cancelar na Play Developer API.

-- A view precisa CAIR antes de nascer de novo: `create or replace view` não
-- aceita renomear coluna existente (42P16), e a versão viva ainda expõe
-- `play_purchase_token`. Derrubar também é o que libera as colunas mortas.
drop view if exists public.assinaturas_pagas_orfas;

-- As colunas de 080000 nunca foram escritas por código nenhum (conferido no
-- app, nas edge functions e nos scripts). Saem junto com o índice, para não
-- deixarem dois esquemas do mesmo provedor convivendo — mas só se estiverem
-- de fato vazias; se houver dado, o comando não roda e o assunto volta à mão.
do $$
begin
  if exists (
       select 1 from information_schema.columns
        where table_schema = 'public' and table_name = 'subscriptions'
          and column_name = 'play_purchase_token'
     )
     and not exists (select 1 from public.subscriptions where play_purchase_token is not null)
  then
    drop index if exists public.subscriptions_play_purchase_token_key;
    alter table public.subscriptions drop column if exists play_purchase_token;
    alter table public.subscriptions drop column if exists play_product_id;
  end if;
end;
$$;

create view public.assinaturas_pagas_orfas as
select
  s.id,
  s.scope,
  s.scope_id,
  s.provider,
  s.status,
  s.stripe_subscription_id,
  s.asaas_subscription_id,
  s.google_play_purchase_token,
  s.current_period_end,
  s.created_at
from public.subscriptions s
where s.is_comp is not true
  and (
    (s.scope = 'pelada' and not exists (select 1 from public.peladas p where p.id = s.scope_id))
    or (s.scope = 'member' and not exists (select 1 from auth.users u where u.id = s.scope_id))
  );

alter view public.assinaturas_pagas_orfas set (security_invoker = true);

-- Derrubar a view apagou os grants dela junto; repõe exatamente os de
-- 20260903070000 (só service_role lê; anon/authenticated, nunca).
revoke all on public.assinaturas_pagas_orfas from anon, authenticated;
grant select on public.assinaturas_pagas_orfas to service_role;

-- ---------------------------------------------------------------------------
-- 4) O alarme de backup reescrevia incidentes já resolvidos.
--
-- O `update` de 20260828230000 casa por `source` + `message`, sem olhar se o
-- grupo está aberto. Como a purga só acontece aos 90 dias, o `ultimo_backup`
-- de um incidente antigo e já resolvido era sobrescrito pelo de agora — a
-- mesma mentira que aquele arquivo dizia estar corrigindo, pelo avesso.

create or replace function public.check_backup_atrasado()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_limite constant interval := interval '40 hours';
  c_mensagem constant text := 'O backup diário do banco não roda há mais de 40 horas. Confira o workflow backup-db em GitHub Actions.';
  v_ultima timestamptz;
  v_horas numeric;
  v_contexto jsonb;
begin
  select ultima_vez into v_ultima from public.system_heartbeats where nome = 'backup-db';

  -- Linha ausente é tão grave quanto linha velha: significa que nenhum backup
  -- jamais carimbou. Não vale sair calado por falta de dado.
  if v_ultima is not null and now() - v_ultima <= c_limite then
    return;
  end if;

  v_horas := case when v_ultima is null then null else round(extract(epoch from (now() - v_ultima)) / 3600) end;
  v_contexto := jsonb_build_object(
    'ultimo_backup', v_ultima,
    'horas_sem_backup', v_horas,
    'limite_horas', 40,
    'onde_conferir', 'github.com/hxdgDES/projeto-pelada/actions/workflows/backup-db.yml'
  );

  insert into public.app_errors (source, message, platform, context)
  values ('backup_atrasado', c_mensagem, 'database', v_contexto);

  -- Se a trigger colapsou este insert no grupo que já existia, o context que
  -- ficou gravado é o da PRIMEIRA vez. Reescreve com o de agora — mas SÓ no
  -- grupo aberto. Sem `resolved_at is null`, o incidente já resolvido de
  -- semanas atrás passava a exibir o horário de hoje como último backup.
  update public.app_errors
     set context = v_contexto
   where source = 'backup_atrasado'
     and message = c_mensagem
     and resolved_at is null;
end;
$$;

revoke all on function public.check_backup_atrasado() from public;
revoke execute on function public.check_backup_atrasado() from anon, authenticated;
