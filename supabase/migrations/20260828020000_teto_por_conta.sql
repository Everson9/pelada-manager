-- Item 6 do plano de escala: teto por conta. Hoje a política de criação é só
-- `owner_id = auth.uid()` — uma conta cria mil peladas e mil rodadas, e cada
-- rodada nova é custo de banco/egress que ninguém pediu.
--
-- Decisão do dono (27/08): vale pra TODO MUNDO, não é recurso de plano.
-- - 5 peladas por conta. O uso real é 1–2; cinco é folga, não é régua.
-- - 1 rodada em andamento por pelada. A tela já assume isso (getActiveEvent
--   pega a última não-finalizada), e a produção inteira já respeita — mas o
--   banco não travava, então qualquer cliente podia empilhar rodadas.
--
-- Security definer nos dois: a contagem precisa enxergar a verdade inteira,
-- não a fatia que o RLS do chamador mostra. Nenhum dado sai — só um erro.

create or replace function public.trava_teto_de_peladas()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  quantas int;
begin
  select count(*) into quantas from public.peladas where owner_id = new.owner_id;
  if quantas >= 5 then
    raise exception 'Limite de 5 peladas por conta. Apague uma pelada que não usa mais para criar outra.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_peladas_teto on public.peladas;
create trigger trg_peladas_teto
  before insert on public.peladas
  for each row execute function public.trava_teto_de_peladas();

-- Rodada "em andamento" = qualquer status que não seja 'finalizada'
-- (aberta, rascunho, null). No update, o gatilho só morde quando o status
-- muda para um não-finalizado — reabrir uma rodada com outra já de pé.
create or replace function public.trava_uma_rodada_aberta()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.status is distinct from 'finalizada') and exists (
    select 1 from public.events e
    where e.pelada_id = new.pelada_id
      and e.id <> new.id
      and e.status is distinct from 'finalizada'
  ) then
    raise exception 'Esta pelada já tem uma rodada em andamento. Encerre a rodada atual antes de abrir outra.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_events_uma_rodada_aberta on public.events;
create trigger trg_events_uma_rodada_aberta
  before insert or update of status on public.events
  for each row execute function public.trava_uma_rodada_aberta();
