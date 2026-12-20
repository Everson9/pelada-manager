import React, { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '@/src/lib/supabase';
import { assinarFotosDasLinhas, limparCacheDeFotos } from '@/src/lib/fotoAssinada';
import { useAuth } from './AuthContext';

export type Posicao = 'lateral' | 'atacante' | 'zagueiro' | 'gandula' | 'meia' | 'goleiro' | 'outro';

/** Porta de entrada escolhida no primeiro uso. NÃO é permissão: quem manda em
 *  quem dentro da pelada continua sendo dono/diretoria/membro, decidido pelo
 *  servidor. Isto aqui só escolhe por qual fila de dicas a pessoa começa. */
export type PapelInicial = 'organizador' | 'jogador';

// Shared with ProfileModal.tsx (account-level, up to 2) and classificacao.tsx
// (guest-only, single override — no account to hold posicao/posicao2).
export const POSICAO_OPTIONS: { key: Posicao; label: string }[] = [
  { key: 'goleiro', label: 'Goleiro' },
  { key: 'lateral', label: 'Lateral' },
  { key: 'zagueiro', label: 'Zagueiro' },
  { key: 'meia', label: 'Meia' },
  { key: 'atacante', label: 'Atacante' },
  { key: 'gandula', label: 'Gandula' },
  { key: 'outro', label: 'Outro' },
];

export interface Profile {
  id: string;
  fullName: string | null;
  apelido: string | null;
  fotoUrl: string | null;
  /** Separate from fotoUrl on purpose — background-removed photo used only by
   *  the evolutionary card (minha-carta.tsx), never the small avatar icon
   *  shown everywhere else. See src/lib/cardPhoto.ts. */
  fotoCartaUrl: string | null;
  /** Jogador Pro cosmetic ring preset key on the evolutionary card (null = default frame only). */
  cartaCosmetico: string | null;
  cartaVisualLevel: number | null;
  cartaBrasaoPeladaId: string | null;
  nascimento: string | null; // ISO 'YYYY-MM-DD'
  /** Up to 2 posições — posicao2 is optional, null when only 1 is picked. */
  posicao: Posicao | null;
  posicao2: Posicao | null;
  /** Free-text label when posicao and/or posicao2 is 'outro'. */
  posicaoOutroLabel: string | null;
  /** Primeiro uso: por onde a pessoa disse que entrou. null = ainda não respondeu. */
  papelInicial: PapelInicial | null;
  /** Chaves das dicas de primeiro uso já dispensadas. Dica dispensada não volta. */
  dicasVistas: string[];
}

export interface ProfileUpdate {
  fullName?: string | null;
  apelido?: string | null;
  fotoUrl?: string | null;
  fotoCartaUrl?: string | null;
  cartaCosmetico?: string | null;
  cartaVisualLevel?: number | null;
  cartaBrasaoPeladaId?: string | null;
  nascimento?: string | null;
  posicao?: Posicao | null;
  posicao2?: Posicao | null;
  posicaoOutroLabel?: string | null;
  papelInicial?: PapelInicial | null;
  dicasVistas?: string[];
}

interface ProfileContextValue {
  profile: Profile | null;
  loaded: boolean;
  /** True once loaded and the profile still lacks a display name — used to nudge first-time setup. */
  needsSetup: boolean;
  updateProfile: (patch: ProfileUpdate) => Promise<string | null>;
  /** Dispensa dicas do guia de primeiro uso somando ao que JÁ está no servidor. */
  marcarDicasVistas: (chaves: string[]) => Promise<string | null>;
  refresh: () => Promise<void>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

function fromRow(row: Record<string, unknown> | null, id: string): Profile {
  return {
    id,
    fullName: (row?.full_name as string) ?? null,
    apelido: (row?.apelido as string) ?? null,
    fotoUrl: (row?.foto_url as string) ?? null,
    fotoCartaUrl: (row?.foto_carta_url as string) ?? null,
    cartaCosmetico: (row?.carta_cosmetico as string) ?? null,
    cartaVisualLevel: (row?.carta_visual_level as number) ?? null,
    cartaBrasaoPeladaId: (row?.carta_brasao_pelada_id as string) ?? null,
    nascimento: (row?.nascimento as string) ?? null,
    posicao: (row?.posicao as Posicao) ?? null,
    posicao2: (row?.posicao2 as Posicao) ?? null,
    posicaoOutroLabel: (row?.posicao_outro_label as string) ?? null,
    papelInicial: (row?.papel_inicial as PapelInicial) ?? null,
    dicasVistas: (row?.dicas_vistas as string[]) ?? [],
  };
}

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const { session, loaded: authLoaded } = useAuth();
  const userId = session?.user.id ?? null;
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loaded, setLoaded] = useState(false);

  async function load(uid: string, isRetry = false) {
    const { data, error } = await supabase
      .from('profiles')
      .select('full_name, apelido, foto_url, foto_carta_url, carta_cosmetico, carta_visual_level, carta_brasao_pelada_id, nascimento, posicao, posicao2, posicao_outro_label, papel_inicial, dicas_vistas')
      .eq('id', uid)
      .maybeSingle();
    // Bucket privado: o banco guarda caminho, a tela recebe URL assinada.
    if (data) await assinarFotosDasLinhas([data as Record<string, unknown>]);
    // A transient fetch failure (network blip on returning to Home) must not
    // overwrite an already-loaded good profile with an empty one — that was
    // wiping apelido and re-triggering the mandatory setup modal for no
    // reason. But nothing was ever retrying the fetch itself, so on a
    // genuinely fresh load (no profile in memory yet) that one blip left
    // `loaded=true` with `profile=null` — the account's real apelido never
    // showing up, and (before peladas.tsx's needsSetup fix) the mandatory
    // setup modal stuck open — until the whole app got manually reloaded.
    // One quiet automatic retry covers the common "blip", without looping
    // forever against a real outage.
    if (error) {
      if (!isRetry) {
        setTimeout(() => load(uid, true), 1500);
        return;
      }
      setLoaded(true);
      return;
    }
    setProfile(fromRow(data ?? null, uid));
    setLoaded(true);
  }

  useEffect(() => {
    if (!authLoaded) return;
    if (!userId) {
      setProfile(null);
      setLoaded(true);
      // URL assinada é ligada à sessão que a assinou: guardá-la depois do
      // logout entregaria foto de uma conta na sessão da seguinte.
      limparCacheDeFotos();
      return;
    }
    setLoaded(false);
    load(userId);
  }, [authLoaded, userId]);

  async function updateProfile(patch: ProfileUpdate): Promise<string | null> {
    if (!userId) return 'Sessão expirada.';
    const row: Record<string, unknown> = {};
    if ('fullName' in patch) row.full_name = patch.fullName;
    if ('apelido' in patch) row.apelido = patch.apelido;
    if ('fotoUrl' in patch) row.foto_url = patch.fotoUrl;
    if ('fotoCartaUrl' in patch) row.foto_carta_url = patch.fotoCartaUrl;
    if ('cartaCosmetico' in patch) row.carta_cosmetico = patch.cartaCosmetico;
    if ('cartaVisualLevel' in patch) row.carta_visual_level = patch.cartaVisualLevel;
    if ('cartaBrasaoPeladaId' in patch) row.carta_brasao_pelada_id = patch.cartaBrasaoPeladaId;
    if ('nascimento' in patch) row.nascimento = patch.nascimento;
    if ('posicao' in patch) row.posicao = patch.posicao;
    if ('posicao2' in patch) row.posicao2 = patch.posicao2;
    if ('posicaoOutroLabel' in patch) row.posicao_outro_label = patch.posicaoOutroLabel;
    if ('papelInicial' in patch) row.papel_inicial = patch.papelInicial;
    if ('dicasVistas' in patch) row.dicas_vistas = patch.dicasVistas;
    const { error } = await supabase.from('profiles').update(row).eq('id', userId);
    if (error) return 'Não foi possível salvar o perfil.';
    setProfile((prev) => (prev ? { ...prev, ...patch } as Profile : prev));
    return null;
  }

  /**
   * Dispensar dica é o único lugar onde duas telas da MESMA conta escrevem a mesma
   * coluna sem se ver: o app aberto no celular e no computador ao mesmo tempo é
   * cenário comum aqui. Gravar a lista que está na memória desta tela apagaria o
   * que a outra dispensou, e a dica sumida voltaria a aparecer lá.
   *
   * Por isso lê a coluna imediatamente antes de escrever e soma. Não é atômico —
   * duas dispensas no mesmo instante ainda podem se cruzar —, mas encurta a janela
   * de segundos (a sessão inteira) para milissegundos, sem inventar uma RPC nova
   * para uma dica de canto de tela. A leitura só acontece quando alguém dispensa.
   */
  async function marcarDicasVistas(chaves: string[]): Promise<string | null> {
    if (!userId) return 'Sessão expirada.';
    // Some da tela ANTES de falar com o servidor. Sem isto, tocar no botão que leva
    // à ação abre a tela de destino com a mesma dica ainda válida: numa rede lenta
    // ela reaparece lá, e com os botões travados enquanto a gravação não volta.
    setProfile((prev) =>
      prev ? { ...prev, dicasVistas: Array.from(new Set([...prev.dicasVistas, ...chaves])) } : prev
    );
    const { data } = await supabase.from('profiles').select('dicas_vistas').eq('id', userId).maybeSingle();
    const noServidor = (data?.dicas_vistas as string[] | null) ?? profile?.dicasVistas ?? [];
    const uniao = Array.from(new Set([...noServidor, ...chaves]));
    const { error } = await supabase.from('profiles').update({ dicas_vistas: uniao }).eq('id', userId);
    if (error) return 'Não foi possível salvar.';
    setProfile((prev) => (prev ? { ...prev, dicasVistas: uniao } : prev));
    return null;
  }

  const needsSetup = loaded && !!userId && !profile?.apelido;

  return (
    <ProfileContext.Provider
      value={{ profile, loaded, needsSetup, updateProfile, marcarDicasVistas, refresh: () => (userId ? load(userId) : Promise.resolve()) }}
    >
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile(): ProfileContextValue {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error('useProfile must be used within ProfileProvider');
  return ctx;
}
