-- Modo de organização de times da pelada.
-- Spec: .specs/features/times-fechados/spec.md (TF-02)
--
-- Motivo: existe uma pelada inteira que o motor não modela. O app é centrado no
-- JOGADOR (fila individual, sorteio pessoa a pessoa) e há peladas centradas no
-- TIME — times prontos que giram numa fila. Nas palavras do testador: "em
-- pelada com times fechados, não se faz nada". Hoje eles saem do app no meio da
-- pelada pra usar o sorteio.com.
--
-- `default 'sorteio'` é a garantia de TF-02: **nenhuma pelada existente muda de
-- comportamento**. O modo novo só existe pra quem escolher.
alter table public.peladas
  add column if not exists modo_times text not null default 'sorteio';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'peladas_modo_times_check'
  ) then
    alter table public.peladas
      add constraint peladas_modo_times_check
      check (modo_times in ('sorteio', 'fechados'));
  end if;
end $$;

-- DELIBERADAMENTE FORA DO CONGELAMENTO PRO.
--
-- O trigger de 20260815045000 preserva o valor antigo das colunas Pro quando
-- uma pelada free tenta alterá-las. `modo_times` não entra ali: organizar times
-- é free (o `ProLock` do PreOrganizeTeamsTab cobre só a distribuição
-- automática, que é o que usa classificação). Cobrar pra escolher COMO os times
-- rodam seria cobrar pela organização manual, que é justamente o que a pelada
-- free faz.
--
-- Registrado explicitamente porque a auditoria de 08-15 mostrou que o perigo
-- aqui é a omissão: coluna cuja cobrança nunca foi decidida acaba virando Pro
-- por acidente, ou o contrário.
comment on column public.peladas.modo_times is
  'sorteio (padrão) ou fechados. Free nos dois casos — ver 20260821220000.';
