-- `updated_at` existia nas duas tabelas quentes e NUNCA era escrito.
--
-- Achado na medição da noite de 27/08. As fases que testavam sync incremental
-- e polling perguntavam "o que mudou desde a última vez?" — e a resposta era
-- sempre "nada", em 3.118 consultas seguidas, enquanto 298 escritas
-- aconteciam ao lado. A coluna existe desde o começo e nenhum gatilho a
-- mantinha: ela guarda a hora em que a linha foi CRIADA e congela ali.
--
-- Isso não é detalhe de medição. Significa que **hoje o banco não sabe dizer o
-- que mudou**, e por isso o app relê a pelada inteira a cada aviso — não por
-- escolha de arquitetura, mas porque não existe a informação que permitiria
-- reler menos. Qualquer sync incremental depende disto aqui primeiro.
--
-- Os índices são compostos e nesta ordem de propósito: a pergunta real é
-- sempre "desta rodada (ou desta pelada), o que mudou depois de tal hora?" —
-- a coluna de escopo primeiro, o tempo depois.

create or replace function public.marca_quando_mudou()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_events_marca_quando_mudou on public.events;
create trigger trg_events_marca_quando_mudou
  before update on public.events
  for each row execute function public.marca_quando_mudou();

drop trigger if exists trg_event_participants_marca_quando_mudou on public.event_participants;
create trigger trg_event_participants_marca_quando_mudou
  before update on public.event_participants
  for each row execute function public.marca_quando_mudou();

create index if not exists events_pelada_id_updated_at_idx
  on public.events (pelada_id, updated_at);

create index if not exists event_participants_event_id_updated_at_idx
  on public.event_participants (event_id, updated_at);
