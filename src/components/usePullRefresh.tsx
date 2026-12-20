import { useCallback, useState } from 'react';
import { RefreshControl } from 'react-native';

import { useAppState } from '@/src/state/AppStateContext';
import { colors } from '@/src/theme/colors';

/**
 * Puxar pra baixo pra recarregar, nas telas que não têm realtime.
 *
 * **Por que não abrir realtime em toda tela:** `LIVE_SYNC_ROUTES` mantém a
 * conexão viva só em `/roster` e `/matchday` de propósito — canal aberto custa
 * bateria e conexão em tela que muda pouco. Decisão do dono em 2026-08-23:
 * *"só roster/matchday mesmo; só que as telas que não têm realtime, sempre
 * deixa opção de quando ele arrastar a tela pra baixo ele conseguir reiniciar,
 * fazer o load novamente da tela"*.
 *
 * Ou seja: em vez de o app decidir sozinho quando buscar, quem olha decide. É
 * mais barato que realtime e resolve o sintoma que motivou tudo — "as coisas
 * não atualizam na tela, tem que ficar recarregando a página".
 *
 * Devolve o elemento pronto porque o ponto é ser trivial de ligar em dezoito
 * telas sem repetir cor, estado e tratamento de erro em cada uma:
 *
 * ```tsx
 * const pullRefresh = usePullRefresh();              // so' o estado global
 * const pullRefresh = usePullRefresh(carregarTudo);  // + a carga da tela
 * <ScrollView refreshControl={pullRefresh}>
 * ```
 *
 * **Passe o segundo argumento sempre que a tela buscar dados por conta
 * propria.** Sem ele, a tela so' recarrega o que vem do `AppState`.
 *
 * Ver `.specs/features/realtime-fora-do-roster/spec.md`.
 */
export function usePullRefresh(recarregarTela?: () => void | Promise<void>) {
  const { refreshFromRemote } = useAppState();
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      // Duas cargas, porque sao duas fontes. `refreshFromRemote` traz o estado
      // global (peladas, rodada, membros), mas varias telas montam o que
      // mostram com efeito proprio, chaveado por ids que nao mudam num refresh
      // — sem `recarregarTela`, a rodinha girava e a tela continuava igual, que
      // e' o oposto de "fazer o load novamente da tela".
      await Promise.all([refreshFromRemote(), recarregarTela?.()]);
    } catch {
      // `refreshFromRemote` já trata o próprio erro; aqui só não pode deixar a
      // rodinha girando pra sempre se ele escapar.
    } finally {
      setRefreshing(false);
    }
  }, [refreshFromRemote, recarregarTela]);

  return (
    <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.primary} />
  );
}
