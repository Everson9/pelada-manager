/**
 * Escrita confirmada do caminho crítico (spec `sync-conflitos`).
 *
 * O que está sendo travado aqui: uma ação de pelada (sorteio, relógio, gol,
 * resultado) só pode continuar na tela se o servidor aceitou. Se o push
 * falhar, a tela precisa VOLTAR ao que era — senão o usuário vê um gol que
 * o servidor não tem, pede pra outra pessoa marcar o mesmo gol no celular
 * dela, e quando a rede voltar viram dois gols pro mesmo jogador.
 *
 * Estes testes existem porque os 158 anteriores passavam igual com a
 * reversão quebrada: eles cobrem o reducer e as funções puras, não o
 * caminho provider → push → falha.
 */
import { render, act } from '@testing-library/react-native';
import { Text } from 'react-native';
import { useEffect } from 'react';

const mockPushState = jest.fn();
const mockPullLatest = jest.fn();

jest.mock('./sync', () => ({
  pushState: (...args: unknown[]) => mockPushState(...args),
  pullLatest: (...args: unknown[]) => mockPullLatest(...args),
  pullHistoryPage: jest.fn(async () => null),
  pullMyOrganizerPeladaIds: jest.fn(async () => []),
  deleteMemberRemote: jest.fn(async () => null),
  // Resumo indisponível → decidirPull cai em 'completo' e o fluxo continua
  // passando pelo pullLatest mockado, como antes do pull incremental existir.
  pullResumo: jest.fn(async () => null),
  pullParcial: jest.fn(async () => null),
}));

const mockConfirmAction = jest.fn();
jest.mock('@/src/lib/confirm', () => ({
  confirmAction: (...args: unknown[]) => mockConfirmAction(...args),
}));

jest.mock('@/src/lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => ({ eq: async () => ({ error: null }) }) }),
      select: () => ({ eq: async () => ({ data: [], error: null }) }),
    }),
    rpc: async () => ({ data: null, error: null }),
    channel: () => ({ on: function () { return this; }, subscribe: () => ({}) }),
    removeChannel: jest.fn(),
  },
}));

jest.mock('./AuthContext', () => ({
  // `loaded: true` é obrigatório — o provider espera a auth resolver antes de
  // carregar qualquer coisa, então sem isso ele nunca fica pronto.
  useAuth: () => ({ session: { user: { id: 'user-1' } }, loaded: true, offline: false }),
}));

jest.mock('./ProfileContext', () => ({ useProfile: () => ({ profile: null }) }));

jest.mock('expo-router', () => ({ usePathname: () => '/matchday' }));
jest.mock('expo-web-browser', () => ({}));

// Estado mínimo pra o caminho crítico existir: uma pelada do próprio usuário
// (senão `canManageActivePelada` é falso e a ação nem despacha) e uma rodada
// em jogo (senão o efeito de push sai cedo no `!pelada` e nada é enviado).
const mockSeededState = {
  peladas: [{ id: 'pelada-1', name: 'Teste', ownerId: 'user-1' }],
  activePeladaId: 'pelada-1',
  members: [{ id: 'membro-1', peladaId: 'pelada-1', name: 'Fulano' }],
  events: [
    {
      id: 'evento-1',
      peladaId: 'pelada-1',
      date: '2026-08-21',
      local: 'Quadra',
      started: true,
      status: 'em_jogo',
      participants: [],
      teamSize: 5,
    },
  ],
  history: [],
  voteAverages: [],
  vetoCounts: [],
  voteProgress: [],
  voteCompletions: [],
  subscriptions: [],
};

jest.mock('./storage', () => ({
  loadState: jest.fn(async () => JSON.parse(JSON.stringify(mockSeededState))),
  saveState: jest.fn(async () => undefined),
  loadOrganizerPeladaIds: jest.fn(async () => []),
  saveOrganizerPeladaIds: jest.fn(async () => undefined),
}));

// Importado depois dos mocks, senão o módulo real entra antes.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { AppStateProvider, useAppState } = require('./AppStateContext');

/** Expõe o contexto pra fora do render, pra o teste chamar as ações. */
function Probe({ onReady }: { onReady: (ctx: ReturnType<typeof useAppState>) => void }) {
  const ctx = useAppState();
  useEffect(() => {
    onReady(ctx);
  });
  return <Text>probe</Text>;
}

/** Monta o provider e só devolve quando ele terminou de carregar o estado.
 *  Sem isso o teste chama a ação antes de `loaded`, o efeito de push sai cedo
 *  e nada é enviado — o teste passaria/falharia por motivo errado. */
async function montarPronto() {
  let ctx: ReturnType<typeof useAppState> | null = null;
  // `render` PRECISA estar dentro de `act`. Fora dele, sob
  // `IS_REACT_ACT_ENVIRONMENT`, o escopo de act do React se corrompe
  // ("overlapping act() calls") e a raiz para de aplicar atualizações depois do
  // primeiro ciclo: a segunda ação de qualquer teste some sem erro nenhum, e o
  // sintoma se disfarça de bug de produto. Custou uma investigação inteira.
  await act(async () => {
    render(
      <AppStateProvider>
        <Probe onReady={(c) => { ctx = c; }} />
      </AppStateProvider>
    );
  });
  for (let tentativa = 0; tentativa < 50; tentativa++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    const atual = ctx as ReturnType<typeof useAppState> | null;
    if (atual?.loaded && atual.state.peladas.length > 0) break;
  }
  const pronto = ctx as ReturnType<typeof useAppState> | null;
  if (!pronto?.loaded) throw new Error('provider não ficou pronto');
  if (pronto.state.peladas.length === 0) throw new Error('estado semeado não chegou');
  return () => ctx as ReturnType<typeof useAppState>;
}

/** Dispara a ação e deixa o ciclo completo acontecer: efeito de push nasce,
 *  `pushState` resolve e `commitConfirmed` decide manter ou reverter.
 *
 *  Precisa ser em fatias de `act` separadas da chamada: as ações do caminho
 *  crítico são disparadas sem retorno (`void`), então o teste não tem promessa
 *  pra aguardar — e o laço interno do `commitConfirmed` só enxerga o push novo
 *  depois que o React libera os efeitos, o que `act` só faz ao fechar. */
async function deixarAssentar(disparar: () => void) {
  // Disparo FORA do `act`: a ação começa uma cadeia assíncrona própria, e
  // envolvê-la no `act` faria o laço interno do `commitConfirmed` correr
  // inteiro antes do React liberar os efeitos — o push nasceria tarde demais
  // e o teste concluiria "não houve erro" sem ter exercitado nada.
  disparar();
  for (let ciclo = 0; ciclo < 20; ciclo++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
  }
}

describe('escrita confirmada do caminho crítico', () => {
  beforeEach(() => {
    mockPushState.mockReset();
    mockPullLatest.mockReset().mockResolvedValue(null);
    mockConfirmAction.mockReset();
  });

  // Um teste só de propósito: o provider guarda estado de módulo que não se
  // reinicia entre `render`s no mesmo arquivo, então uma segunda montagem
  // nunca fica pronta. Como os dois casos (aceito e recusado) acontecem no
  // MESMO provider durante uma pelada real — a rede cai no meio do jogo, não
  // entre sessões —, exercitar os dois em sequência é mais fiel de qualquer
  // jeito.
  it('mantém a marcação quando o servidor aceita, e desfaz quando recusa', async () => {
    // Mesmo provider pros dois casos: é assim no uso real (a rede cai no meio
    // da pelada, não entre sessões) e evita depender de remontagem limpa.
    // Rede fora desde o começo: a primeira ação já tem que ser recusada.
    mockPushState.mockResolvedValue('network down');
    const ctx = await montarPronto();

    const tamanhoAntes = ctx().state.events.find((e: { id: string }) => e.id === 'evento-1')?.teamSize;
    expect(tamanhoAntes).toBe(5);

    await deixarAssentar(() => ctx().setTeamSize(7));

    // Guarda contra falso positivo: sem push, "não mudou" passaria à toa.
    expect(mockPushState).toHaveBeenCalled();
    // Recusado: avisa o usuário E o valor volta ao que era.
    expect(mockConfirmAction).toHaveBeenCalled();
    expect(ctx().state.events.find((e: { id: string }) => e.id === 'evento-1')?.teamSize).toBe(5);

    // A rede volta e o usuário refaz a ação. É o fluxo real "perdi sinal,
    // marquei, reconectei e marquei de novo" — precisa funcionar normalmente,
    // sem ficar entupido pela falha anterior.
    mockConfirmAction.mockClear();
    mockPushState.mockResolvedValue(null);

    await deixarAssentar(() => ctx().setTeamSize(7));

    expect(mockConfirmAction).not.toHaveBeenCalled();
    expect(ctx().state.events.find((e: { id: string }) => e.id === 'evento-1')?.teamSize).toBe(7);
  });

  it('não avisa nem desfaz quando a ação não muda nada', async () => {
    // `SET_PRE_ORGANIZED_TEAM_COUNT` com contagem < 2 é no-op no reducer.
    // Antes esse caminho esperava um push que nunca nasceria; agora precisa
    // sair na hora, sem alarme falso.
    mockPushState.mockResolvedValue('network down');
    const ctx = await montarPronto();

    await deixarAssentar(() => ctx().setPreOrganizedTeamCount(1));

    expect(mockConfirmAction).not.toHaveBeenCalled();
  });
});
