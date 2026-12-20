import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { usePathname } from 'expo-router';
import * as Updates from 'expo-updates';
import Constants from 'expo-constants';
import { dispararRpc } from '@/src/lib/dispararRpc';

import { FeedbackPrompt, type FeedbackAnswer } from '@/src/components/FeedbackPrompt';
import { canPrompt, type FeedbackFeatureKey, type FeedbackPromptState } from '@/src/lib/feedbackPrompt';
import { flushFeedbackQueue, submitFeedback, type PendingFeedback } from '@/src/lib/feedbackQueue';
import { recordUseDay, takeFeedbackTrigger } from '@/src/lib/feedbackTriggers';
import { lastReportedErrorAt } from '@/src/lib/errorReporting';
import { supabase } from '@/src/lib/supabase';
import { useAuth } from '@/src/state/AuthContext';

type FeedbackContextValue = {
  /** Abre o card por vontade do usuário, fora de qualquer gatilho (FDBK-08). */
  openSpontaneous: () => void;
  optedOut: boolean;
  setOptedOut: (value: boolean) => Promise<void>;
};

const FeedbackContext = createContext<FeedbackContextValue | null>(null);

const APP_VERSION = (Constants.expoConfig?.version as string | undefined) ?? null;

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Decide se e quando pedir feedback, e monta o card.
 *
 * Domínio satélite: nada aqui passa por `pushState` nem entra em `AppState`.
 * Ele LÊ o estado do app para decidir, e escreve direto nas tabelas próprias.
 * Ver o princípio no design — enfiar isto no motor de sync reabriria os
 * incidentes de 08-12/08-15.
 */
export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const pathname = usePathname();
  const [promptState, setPromptState] = useState<FeedbackPromptState | null>(null);
  const [activeKey, setActiveKey] = useState<FeedbackFeatureKey | null>(null);
  const promptedThisSession = useRef(false);
  const userId = session?.user.id ?? null;
  // O pathname muda o tempo todo; guardar em ref evita reavaliar o gatilho a
  // cada navegação, mas mantém o valor atual na hora de decidir.
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const loadPromptState = useCallback(async (): Promise<FeedbackPromptState | null> => {
    const { data } = await supabase
      .from('feedback_prompt_state')
      .select('next_eligible_at,consecutive_dismissals,opted_out,asked_keys')
      .eq('user_id', userId)
      .maybeSingle();
    if (!data) return null;
    const loaded: FeedbackPromptState = {
      nextEligibleAt: data.next_eligible_at as string,
      consecutiveDismissals: data.consecutive_dismissals as number,
      optedOut: data.opted_out as boolean,
      askedKeys: (data.asked_keys as string[] | null) ?? [],
    };
    setPromptState(loaded);
    return loaded;
  }, [userId]);

  // Uma avaliação por sessão, na abertura. O gatilho foi marcado quando o
  // evento aconteceu; perguntar agora, com o usuário calmo, é escolha de
  // desenho, não limitação técnica.
  useEffect(() => {
    if (!userId) {
      setPromptState(null);
      setActiveKey(null);
      promptedThisSession.current = false;
      return;
    }
    let active = true;
    void (async () => {
      void flushFeedbackQueue(userId);
      const days = await recordUseDay(userId, todayKey());
      const loaded = await loadPromptState();
      const trigger = await takeFeedbackTrigger(userId);
      if (!active || !trigger) return;
      const decision = canPrompt({
        now: Date.now(),
        featureKey: trigger,
        state: loaded,
        accountCreatedAt: session?.user.created_at ?? null,
        distinctUseDays: days,
        route: pathnameRef.current ?? '',
        liveMatch: false,
        legacyGateVisible: false,
        lastErrorAt: lastReportedErrorAt(),
        promptedThisSession: promptedThisSession.current,
      });
      if (!decision.allowed) return;
      promptedThisSession.current = true;
      setActiveKey(trigger);
      dispararRpc('feedback_mark_prompted', { p_feature_key: trigger });
    })();
    return () => { active = false; };
  }, [loadPromptState, session?.user.created_at, userId]);

  // A fila também esvazia ao voltar do background: é o momento em que a rede
  // costuma ter voltado.
  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') void flushFeedbackQueue(userId);
    });
    return () => subscription.remove();
  }, [userId]);

  async function handleAnswer(answer: FeedbackAnswer) {
    const key = activeKey;
    setActiveKey(null);
    if (!key || !userId) return;
    const item: PendingFeedback = {
      feature_key: key,
      sentiment: answer.sentiment,
      comment: answer.comment,
      route: pathnameRef.current ?? null,
      pelada_id: null,
      role: null,
      app_version: APP_VERSION,
      // Qual OTA estava rodando NO MOMENTO DA COLETA. Se um update entrar
      // antes do envio, é este valor que continua valendo (Edge Case da spec).
      runtime_id: Updates.updateId ?? null,
      platform: Platform.OS === 'web' ? 'web' : 'native',
      collected_at: new Date().toISOString(),
    };
    await submitFeedback(userId, item);
    if (key !== 'espontaneo') {
      await supabase.rpc('feedback_record_outcome', { p_feature_key: key, p_answered: true });
      await loadPromptState();
    }
  }

  async function handleDismiss() {
    const key = activeKey;
    setActiveKey(null);
    if (!key || !userId || key === 'espontaneo') return;
    await supabase.rpc('feedback_record_outcome', { p_feature_key: key, p_answered: false });
    await loadPromptState();
  }

  const setOptedOut = useCallback(async (value: boolean) => {
    if (!userId) return;
    await supabase.rpc('feedback_set_opt_out', { p_opted_out: value });
    await loadPromptState();
  }, [loadPromptState, userId]);

  async function handleOptOut() {
    setActiveKey(null);
    await setOptedOut(true);
  }

  const openSpontaneous = useCallback(() => setActiveKey('espontaneo'), []);

  return (
    <FeedbackContext.Provider value={{ openSpontaneous, optedOut: promptState?.optedOut ?? false, setOptedOut }}>
      {children}
      {activeKey && (
        <FeedbackPrompt
          featureKey={activeKey}
          onAnswer={(answer) => void handleAnswer(answer)}
          onDismiss={() => void handleDismiss()}
          onOptOut={() => void handleOptOut()}
        />
      )}
    </FeedbackContext.Provider>
  );
}

export function useFeedback(): FeedbackContextValue {
  const value = useContext(FeedbackContext);
  if (!value) throw new Error('useFeedback precisa estar dentro de FeedbackProvider');
  return value;
}

export type { FeedbackContextValue };
