-- User-adjustable line where the card's panel art starts covering the
-- player's photo (PlayerCard.tsx's panelMaskStage) — was a hardcoded 60% for
-- every card, but the right spot depends on where each specific photo's
-- torso/shoulders actually are, so it needs to be a per-user choice made in
-- PositionCutoutModal, not a single fixed constant.
alter table profiles add column if not exists foto_carta_panel_start numeric;
