-- Fecha no servidor dois gates que só existiam na tela.
--
-- Decisão do dono (2026-08-21), depois de eu recomendar o contrário no caso das
-- temporadas: travar os dois de verdade. A recomendação de não travar
-- temporadas se apoiava num risco que, ao verificar, NÃO existe — está
-- explicado no bloco 1.

-- ---------------------------------------------------------------------------
-- 1. Temporadas (Pelada Pro no catálogo desde sempre, sem gate de servidor).
--
-- O motivo registrado pra não travar era: "travar no servidor congelaria o
-- carimbo de temporada de quem oscila de plano". Fui verificar antes de
-- escrever e o receio não se sustenta — `season_id_for_date` é `language sql
-- stable`, um SELECT puro. O terceiro parâmetro dela é `p_exclude_finished`,
-- não "criar se faltar". Ou seja, arquivar rodada só LÊ `pelada_seasons`.
--
-- Então uma pelada que assina, usa temporadas e depois cancela mantém as
-- temporadas que já existem, o carimbo automático continua funcionando e o
-- histórico não quebra. O que ela perde é só criar/editar/encerrar/apagar —
-- que é exatamente "congela, não apaga", a regra do resto do Pro.
--
-- Um gatilho na TABELA em vez de uma checagem dentro de cada RPC: são cinco
-- funções que escrevem aqui (`create_pelada_season`, `upsert_pelada_season`,
-- `finish_pelada_season`, `delete_pelada_season` e o que mais vier). Repetir a
-- checagem em cinco lugares é cinco chances de esquecer numa; a tabela é o
-- ponto por onde todas passam.
create or replace function trg_pelada_seasons_require_pro()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pelada_id uuid;
begin
  v_pelada_id := coalesce(new.pelada_id, old.pelada_id);
  if v_pelada_id is null then
    return coalesce(new, old);
  end if;

  -- `auth.uid()` nulo = chamada interna (pg_cron, service role): passa. Só o
  -- caminho do usuário é cobrado, mesma regra que 20260821090000 usou pra
  -- `archive_pelada_history`.
  if auth.uid() is not null and not is_pelada_pro(v_pelada_id) then
    raise exception 'Temporadas fazem parte do Pelada Pro. As temporadas que já existem continuam valendo e o histórico segue sendo carimbado normalmente.';
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists pelada_seasons_require_pro on pelada_seasons;
create trigger pelada_seasons_require_pro
  before insert or update or delete on pelada_seasons
  for each row execute function trg_pelada_seasons_require_pro();

-- ---------------------------------------------------------------------------
-- 2. Cosméticos da carta (Jogador Pro — "Estúdio da carta" no catálogo).
--
-- `carta_cosmetico`, `carta_visual_level` e `carta_brasao_pelada_id` eram
-- gravadas direto pelo dono do perfil; o gate era só o `jogadorPro` do
-- `MyCardScreenContent`. `foto_carta_url`/`foto_carta_panel_start` ficam DE
-- FORA de propósito — a foto da carta não passa por aquele gate no cliente,
-- é livre, e travá-la aqui tiraria de graça algo que nunca foi pago.
--
-- PRESERVA em vez de recusar, ao contrário das temporadas. A linha de
-- `profiles` é salva inteira por vários caminhos que nada têm a ver com carta
-- (nome, apelido, aniversário, posição, foto de perfil). Um `raise` aqui
-- faria o usuário free não conseguir mais editar o próprio nome só porque a
-- linha carrega um cosmético antigo. Mesmo raciocínio de
-- `trg_freeze_pro_settings` (20260815045000): congelar o campo pago sem
-- derrubar a escrita legítima em volta.
create or replace function trg_freeze_carta_cosmeticos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if is_member_pro(new.id) then
    return new;
  end if;
  new.carta_cosmetico := old.carta_cosmetico;
  new.carta_visual_level := old.carta_visual_level;
  new.carta_brasao_pelada_id := old.carta_brasao_pelada_id;
  return new;
end;
$$;

drop trigger if exists freeze_carta_cosmeticos on profiles;
create trigger freeze_carta_cosmeticos
  before update on profiles
  for each row execute function trg_freeze_carta_cosmeticos();
