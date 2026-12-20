-- A leitura horária de CPU/RAM existia, mas a curva não.
--
-- `platform_usage_snapshots` tem chave (provider, metric, measured_on) e o
-- coletor faz UPSERT nela. Ou seja: a leitura das 5h sobrescreve a das 4h e o
-- dia inteiro cabe numa linha só. Para o /admin ("quanto está agora") isso é
-- exatamente o certo, e fica como está. Para responder "a CPU sobe durante a
-- pelada?", que é a pergunta em aberto sobre o custo de realtime, é inútil:
-- não há duas leituras para comparar.
--
-- `platform_runtime_samples` já é INSERT, uma linha por coleta — mas só guarda
-- os contadores de CPU. A RAM, que é o número que o dono viu alto, não tinha
-- onde ficar. Aditivo: as colunas nascem nulas e as 424 linhas antigas seguem
-- válidas para o cálculo de CPU, que não depende delas.
alter table platform_runtime_samples
  add column if not exists memory_percent numeric,
  add column if not exists memory_total_bytes numeric,
  add column if not exists memory_available_bytes numeric;

comment on column platform_runtime_samples.memory_percent is
  'RAM usada no instante da coleta. Série temporal: uma linha por coleta, sem upsert.';

-- Ler a série é consulta de dono da plataforma, e o /admin já é o lugar dela.
create index if not exists platform_runtime_samples_collected_at_idx
  on platform_runtime_samples (collected_at desc);
