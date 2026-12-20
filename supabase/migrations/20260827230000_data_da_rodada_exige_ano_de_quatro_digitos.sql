-- `data_da_rodada` passa a exigir ano de quatro dígitos.
--
-- Testando o parse novo de `20260827220000` apareceu um caso que eu não tinha
-- previsto: `to_date` é tolerante demais.
--
--   data_da_rodada('Sábado')     -> NULL   (certo)
--   data_da_rodada('2026-09-03') -> NULL   (certo)
--   data_da_rodada('22/08')      -> 0001-08-22 BC   (ERRADO, e perigoso)
--
-- Existe uma rodada com `date = '22/08'` em produção. Uma data no ano 1 a.C.
-- passa em qualquer comparação de "já passou do horário", então essa rodada
-- seria **encerrada automaticamente no minuto seguinte ao apito** — o
-- organizador começa a partida e ela finaliza sozinha.
--
-- Silenciar não bastava; era preciso silenciar a coisa certa. O formato da casa
-- é `DD/MM/YYYY`, e qualquer coisa fora disso não é data em que se possa
-- confiar pra tomar decisão automática.
--
-- Fica registrado que o defeito apareceu porque rodei o parse contra os quatro
-- formatos que existem de verdade na base, e não só contra o feliz.
create or replace function data_da_rodada(p_texto text)
returns date
language plpgsql
immutable
set search_path = public
as $$
begin
  if p_texto is null then
    return null;
  end if;
  -- Só o formato canônico do app. `to_date` aceitaria '22/08' e devolveria uma
  -- data no ano 1, que passa em qualquer "já passou" e dispara automação.
  if btrim(p_texto) !~ '^[0-9]{2}/[0-9]{2}/[0-9]{4}$' then
    return null;
  end if;
  return to_date(btrim(p_texto), 'DD/MM/YYYY');
exception when others then
  return null;
end;
$$;
