-- Jogador Pro cosmetic slot on the evolutionary card. Purely decorative
-- (a color-ring preset key), no gameplay meaning — gated client-side by
-- isMemberPro(), not by RLS (same trust boundary as foto_carta_url below).
alter table public.profiles add column if not exists carta_cosmetico text;
