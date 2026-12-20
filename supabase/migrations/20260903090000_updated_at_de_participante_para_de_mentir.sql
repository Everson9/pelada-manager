-- `event_participants.updated_at` dizia a hora do INSERT, para sempre.
--
-- A coluna tem `default now()` e nenhum gatilho: o app não a envia no upsert
-- (`linhaDeParticipante`, src/state/sync.ts), então uma linha alterada mil vezes
-- continuava carimbada com o instante em que nasceu. Uma coluna chamada
-- `updated_at` que não anda é pior que não existir — quem confiar nela erra, e
-- erra em silêncio.
--
-- Serve para uma coisa concreta e para uma futura:
--
--  * hoje: o UAT precisa saber SE a escrita da ação já chegou ao banco. O app é
--    local-first (a tela responde no toque, o retrato sobe atrás), então ler
--    logo depois pode devolver o estado ANTERIOR — foi o que reprovou o F7 em
--    02/09 com o app certo. Sem um carimbo verdadeiro, a única alternativa é
--    contar silêncio, e silêncio também é o que se ouve quando nada começou.
--
--  * adiante: qualquer conciliação ou depuração que pergunte "quando esta linha
--    mudou pela última vez" passa a ter resposta.
--
-- `BEFORE UPDATE` e não `AFTER`: o valor entra na própria linha que está sendo
-- gravada, sem uma segunda escrita.
create or replace function public.carimba_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_event_participants_updated_at on public.event_participants;
create trigger trg_event_participants_updated_at
  before update on public.event_participants
  for each row execute function public.carimba_updated_at();
