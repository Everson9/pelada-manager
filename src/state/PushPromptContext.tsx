import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { usePathname } from 'expo-router';

import { PushPermissionPrompt } from '@/src/components/PushPermissionPrompt';
import { isPushSupported, subscribeToPush } from '@/src/lib/push';
import { getNativePushPermissionStatus } from '@/src/lib/pushNative';
import { canOfferPush, type PushOfferState, type PushPermission } from '@/src/lib/pushPrompt';
import { ESTADO_INICIAL, loadPushOfferState, recordPushOffer } from '@/src/lib/pushOfferStorage';
import { useAuth } from '@/src/state/AuthContext';

type PushPromptContextValue = {
  /** Chamado depois de um check-in que deu certo. Ele decide sozinho se
   *  aparece — quem chama não precisa saber das regras. */
  offerAfterCheckIn: () => void;
};

const PushPromptContext = createContext<PushPromptContextValue | null>(null);

async function readPermission(): Promise<PushPermission> {
  if (!isPushSupported()) return 'unsupported';
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') return 'unsupported';
    const atual = Notification.permission;
    return atual === 'granted' ? 'granted' : atual === 'denied' ? 'denied' : 'default';
  }
  const nativo = await getNativePushPermissionStatus();
  if (nativo === 'granted') return 'granted';
  // No iOS, 'undetermined' é a primeira vez; 'denied' já foi respondido.
  return nativo === 'denied' ? 'denied' : 'default';
}

/**
 * Decide se e quando convidar a pessoa a ligar as notificações.
 *
 * O gatilho é o check-in: o instante em que ela acabou de dizer que vai jogar
 * é o único em que "te aviso se mudar" explica a si mesmo. Não é a abertura
 * do app — pedir permissão para quem ainda não sabe o que o app faz é o que
 * queima a única chance que o navegador dá (ver `pushPrompt.ts`).
 *
 * Domínio satélite, como o de feedback: nada aqui entra no `pushState` nem no
 * `AppState`.
 */
export function PushPromptProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const pathname = usePathname();
  const userId = session?.user.id ?? null;
  const [visivel, setVisivel] = useState(false);
  const estadoRef = useRef<PushOfferState>(ESTADO_INICIAL);
  // O teto de convites vive no aparelho, e a leitura dele é assíncrona.
  // Oferecer antes de a leitura voltar usaria o estado zerado — e a gravação
  // seguinte apagaria a contagem verdadeira, furando o próprio teto.
  const estadoCarregado = useRef(false);
  const ofereceuNestaSessao = useRef(false);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useEffect(() => {
    if (!userId) {
      estadoRef.current = ESTADO_INICIAL;
      estadoCarregado.current = false;
      ofereceuNestaSessao.current = false;
      setVisivel(false);
      return;
    }
    let ativo = true;
    void (async () => {
      const carregado = await loadPushOfferState(userId);
      if (!ativo) return;
      estadoRef.current = carregado;
      estadoCarregado.current = true;
    })();
    return () => { ativo = false; };
  }, [userId]);

  const offerAfterCheckIn = useCallback(() => {
    if (!userId || !estadoCarregado.current) return;
    void (async () => {
      const decisao = canOfferPush({
        now: Date.now(),
        permission: await readPermission(),
        state: estadoRef.current,
        // O check-in mora na tela de lista, e ela não é a tela de partida ao
        // vivo; o campo existe para quando outro gatilho for adicionado.
        liveMatch: false,
        legacyGateVisible: false,
        route: pathnameRef.current ?? '',
        offeredThisSession: ofereceuNestaSessao.current,
      });
      if (!decisao.allowed) return;
      ofereceuNestaSessao.current = true;
      estadoRef.current = await recordPushOffer(userId, estadoRef.current, Date.now());
      setVisivel(true);
    })();
  }, [userId]);

  const ativar = useCallback(async (): Promise<string | null> => {
    if (!userId) return 'Sessão expirada.';
    const falha = await subscribeToPush(userId);
    if (!falha) setVisivel(false);
    return falha;
  }, [userId]);

  return (
    <PushPromptContext.Provider value={{ offerAfterCheckIn }}>
      {children}
      {visivel && <PushPermissionPrompt onEnable={ativar} onDismiss={() => setVisivel(false)} />}
    </PushPromptContext.Provider>
  );
}

export function usePushPrompt(): PushPromptContextValue {
  const value = useContext(PushPromptContext);
  // Sem provider o convite simplesmente não acontece: um gatilho de
  // notificação nunca deve poder derrubar a tela que o disparou.
  return value ?? { offerAfterCheckIn: () => {} };
}
