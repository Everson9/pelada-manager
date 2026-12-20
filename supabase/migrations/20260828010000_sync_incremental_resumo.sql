-- O banco passou a saber dizer o que mudou (20260827350000). Esta migration
-- dá ao app um jeito BARATO de perguntar.
--
-- Hoje todo aviso de realtime e todo pós-escrita viram releitura completa:
-- ~14,6 KB por pull numa pelada de 10, 7 pulls por escrita, ~103 KB de egress
-- por check-in (.specs/MEDICAO-TETO-2026-08-27.md). O muro do Free é egress.
--
-- `sync_mudancas()` devolve um resumo de ~400 bytes: contagem + max(updated_at)
-- por tabela sincronizada, escopado pelo RLS do próprio chamador (security
-- invoker). O cliente compara com o resumo do pull anterior e decide: nada
-- mudou → fim; mudou tabela quente → busca só ela; mudou histórico/votação/
-- assinatura, ou qualquer dúvida → releitura completa, que continua existindo
-- como rede.
--
-- Votação não dá pra contar por RLS (voto alheio é invisível de propósito) —
-- o resumo usa as MESMAS funções security definer que já servem as views de
-- votação, então não abre nenhum dado que o app já não entregue.

-- 1. updated_at nas tabelas sincronizadas que ainda não tinham.
alter table public.peladas add column if not exists updated_at timestamptz not null default now();
alter table public.members add column if not exists updated_at timestamptz not null default now();
alter table public.pelada_history add column if not exists updated_at timestamptz not null default now();
-- Contestação de estatística edita a linha no lugar, sem mudar contagem —
-- sem esta coluna a edição ficaria invisível pro resumo.
alter table public.pelada_history_participants add column if not exists updated_at timestamptz not null default now();

drop trigger if exists trg_peladas_marca_quando_mudou on public.peladas;
create trigger trg_peladas_marca_quando_mudou
  before update on public.peladas
  for each row execute function public.marca_quando_mudou();

drop trigger if exists trg_members_marca_quando_mudou on public.members;
create trigger trg_members_marca_quando_mudou
  before update on public.members
  for each row execute function public.marca_quando_mudou();

drop trigger if exists trg_pelada_history_marca_quando_mudou on public.pelada_history;
create trigger trg_pelada_history_marca_quando_mudou
  before update on public.pelada_history
  for each row execute function public.marca_quando_mudou();

drop trigger if exists trg_pelada_history_participants_marca_quando_mudou on public.pelada_history_participants;
create trigger trg_pelada_history_participants_marca_quando_mudou
  before update on public.pelada_history_participants
  for each row execute function public.marca_quando_mudou();

-- 2. Delete de participante carimba o evento pai. updated_at só enxerga linha
-- que EXISTE: a linha apagada não aparece em nenhum "o que mudou desde X".
-- Carimbando o evento, o cliente sabe qual lista de participantes reler por
-- inteiro. Security definer porque quem apaga nem sempre pode escrever em
-- events (a RLS de events é do organizador), e o carimbo não é uma escrita do
-- usuário — é contabilidade da própria tabela.
create or replace function public.marca_evento_quando_participante_sai()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.events set updated_at = now() where id = old.event_id;
  return old;
end;
$$;

drop trigger if exists trg_event_participants_delete_marca_evento on public.event_participants;
create trigger trg_event_participants_delete_marca_evento
  after delete on public.event_participants
  for each row execute function public.marca_evento_quando_participante_sai();

-- 3. O resumo. Uma chamada, uma resposta pequena, visão idêntica à do RLS.
create or replace function public.sync_mudancas()
returns jsonb
language sql
stable
set search_path = public
as $$
  select jsonb_build_object(
    'agora', now(),
    'peladas', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.peladas),
    'members', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.members),
    'events', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.events),
    'event_participants', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.event_participants),
    'pelada_history', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.pelada_history),
    'pelada_history_participants', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.pelada_history_participants),
    'subscriptions', (select jsonb_build_object('n', count(*), 'm', max(updated_at)) from public.subscriptions),
    'votos', (select jsonb_build_object('n', coalesce(sum(vote_count), 0), 's', round(coalesce(sum(avg_stars), 0)::numeric, 2)) from public.get_pelada_vote_averages()),
    'vetos', (select jsonb_build_object('n', coalesce(sum(veto_count), 0)) from public.get_pelada_veto_counts()),
    'progresso', (select jsonb_build_object('n', coalesce(sum(voter_count), 0)) from public.get_pelada_vote_progress()),
    'conclusoes', (select jsonb_build_object('n', count(*) filter (where completed), 't', count(*)) from public.get_pelada_vote_completion_status())
  );
$$;

revoke all on function public.sync_mudancas() from public;
revoke all on function public.sync_mudancas() from anon;
grant execute on function public.sync_mudancas() to authenticated;
