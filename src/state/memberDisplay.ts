import type { Member } from './types';

interface ProfileDisplayRow {
  id: string;
  apelido: string | null;
  foto_url: string | null;
  foto_carta_url: string | null;
  carta_cosmetico: string | null;
  carta_visual_level?: number | null;
  carta_brasao_pelada_id?: string | null;
}

/**
 * An account's apelido is its canonical public name. `members.name` remains
 * the per-pelada label for legacy and guest rows, but must never make an old
 * email-derived value reappear for an account that already has an apelido.
 */
export function applyProfileDisplayData(members: Member[], profileRows: ProfileDisplayRow[]) {
  const profileByUserId = new Map(
    profileRows.map((profile) => [profile.id, {
      apelido: profile.apelido?.trim() || undefined,
      fotoUrl: profile.foto_url ?? undefined,
      fotoCartaUrl: profile.foto_carta_url ?? undefined,
      cartaCosmetico: profile.carta_cosmetico ?? undefined,
      cartaVisualLevel: profile.carta_visual_level ?? undefined,
      cartaBrasaoPeladaId: profile.carta_brasao_pelada_id ?? undefined,
    }])
  );

  for (const member of members) {
    if (!member.userId) continue;
    const profile = profileByUserId.get(member.userId);
    if (!profile) continue;
    if (profile.apelido) member.name = profile.apelido;
    member.fotoUrl = profile.fotoUrl;
    member.fotoCartaUrl = profile.fotoCartaUrl;
    member.cartaCosmetico = profile.cartaCosmetico;
    member.cartaVisualLevel = profile.cartaVisualLevel;
    member.cartaBrasaoPeladaId = profile.cartaBrasaoPeladaId;
  }
}
