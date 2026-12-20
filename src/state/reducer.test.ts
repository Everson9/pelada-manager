import { appStateReducer, getActiveEvent, initialAppState } from './reducer';
import { teamQueueOrder } from '@/src/lib/teamQueue';
import { orderForDraw, priorityOrder } from '@/src/lib/drawOrder';
import type { AppState } from './types';

function createPelada(
  state: AppState,
  peladaName = 'Pelada dos Amigos',
  date = '2026-07-20',
  local = 'Quadra do Bairro'
): AppState {
  return appStateReducer(state, {
    type: 'CREATE_PELADA',
    ownerId: 'test-owner',
    peladaName,
    date,
    hora: '',
    local,
  });
}

function activeEvent(state: AppState) {
  return getActiveEvent(state)!;
}

describe('appStateReducer', () => {
  it('CREATE_PELADA creates pelada + event and makes it active', () => {
    const state = createPelada(initialAppState, 'Pelada dos Amigos', '2026-07-20', 'Quadra do Bairro');
    expect(state.peladas).toHaveLength(1);
    expect(state.peladas[0].name).toBe('Pelada dos Amigos');
    expect(state.activePeladaId).toBe(state.peladas[0].id);
    expect(activeEvent(state).local).toBe('Quadra do Bairro');
    expect(activeEvent(state).started).toBe(false);
    expect(activeEvent(state).participants).toEqual([]);
  });

  it('DELETE_PELADA removes the pelada, its members/events, and clears activePeladaId', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B'] });
    const peladaId = state.peladas[0].id;

    state = appStateReducer(state, { type: 'DELETE_PELADA', peladaId });

    expect(state.peladas).toHaveLength(0);
    expect(state.members).toHaveLength(0);
    expect(state.events).toHaveLength(0);
    expect(state.activePeladaId).toBeNull();
  });

  it('DELETE_PELADA leaves other peladas untouched', () => {
    let state = createPelada(initialAppState, 'Pelada A');
    const peladaAId = state.peladas[0].id;
    state = createPelada(state, 'Pelada B');
    const peladaBId = state.peladas[1].id;

    state = appStateReducer(state, { type: 'DELETE_PELADA', peladaId: peladaAId });

    expect(state.peladas.map((p) => p.id)).toEqual([peladaBId]);
    expect(state.activePeladaId).toBe(peladaBId);
  });

  it('CREATE_PELADA can include its owner in the permanent member list', () => {
    const state = appStateReducer(initialAppState, {
      type: 'CREATE_PELADA',
      ownerId: 'owner-id',
      ownerMemberName: 'Tiago',
      peladaName: 'Pelada dos Amigos',
      date: '',
      hora: '',
      local: '',
    });

    expect(state.members).toHaveLength(1);
    expect(state.members[0]).toMatchObject({ name: 'Tiago', userId: 'owner-id' });
  });

  it('CREATE_PELADA preserves server-created ids when hydrating the local state', () => {
    const state = appStateReducer(initialAppState, {
      type: 'CREATE_PELADA',
      ownerId: 'owner-id',
      ownerMemberName: 'Tiago',
      ownerMemberId: 'member-id',
      peladaId: 'pelada-id',
      eventId: 'event-id',
      peladaName: 'Pelada dos Amigos',
      date: '',
      hora: '',
      local: '',
    });

    expect(state.peladas[0].id).toBe('pelada-id');
    expect(state.events[0].id).toBe('event-id');
    expect(state.members[0].id).toBe('member-id');
  });

  it('CREATE_PELADA a second time adds a separate pelada and switches active to it', () => {
    let state = createPelada(initialAppState, 'Pelada A', '2026-07-20', 'Quadra A');
    const firstPeladaId = state.peladas[0].id;
    state = createPelada(state, 'Pelada B', '2026-07-27', 'Quadra B');

    expect(state.peladas).toHaveLength(2);
    expect(state.activePeladaId).not.toBe(firstPeladaId);
    expect(activeEvent(state).local).toBe('Quadra B');
  });

  it('SELECT_PELADA switches the active pelada/event', () => {
    let state = createPelada(initialAppState, 'Pelada A', '2026-07-20', 'Quadra A');
    const peladaAId = state.peladas[0].id;
    state = createPelada(state, 'Pelada B', '2026-07-27', 'Quadra B');

    state = appStateReducer(state, { type: 'SELECT_PELADA', peladaId: peladaAId });
    expect(state.activePeladaId).toBe(peladaAId);
    expect(activeEvent(state).local).toBe('Quadra A');
  });

  it('ADD_PARTICIPANTS creates members scoped to the active pelada (deduped case-insensitively) and participants', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['João', 'Maria', 'joão'],
    });

    // "João" and "joão" resolve to the same member (case-insensitive dedup)
    expect(state.members).toHaveLength(2);
    const participants = activeEvent(state).participants;
    expect(participants).toHaveLength(2);
    participants.forEach((p) => {
      expect(p.status).toBe('confirmou');
      expect(p.presente).toBe(false);
      expect(p.pinned).toBe(false);
      expect(p.teamId).toBeNull();
    });
  });

  it('members are scoped per pelada — same name in two peladas creates two distinct members', () => {
    let state = createPelada(initialAppState, 'Pelada A');
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    state = createPelada(state, 'Pelada B');
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });

    expect(state.members).toHaveLength(2);
    expect(state.members[0].peladaId).not.toBe(state.members[1].peladaId);
  });

  it('members persist in the pool and ADD_MEMBER_TO_EVENT adds them to the active event', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, { type: 'REMOVE_PARTICIPANT', memberId: joaoId });
    expect(state.members).toHaveLength(1); // member persisted even though not in this event

    state = appStateReducer(state, { type: 'ADD_MEMBER_TO_EVENT', memberId: joaoId });
    expect(activeEvent(state).participants).toHaveLength(1);
    expect(activeEvent(state).participants[0].memberId).toBe(joaoId);
  });

  it('SET_PARTICIPANT_STATUS updates a single participant by memberId', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, {
      type: 'SET_PARTICIPANT_STATUS',
      memberId: joaoId,
      status: 'confirmado',
    });
    expect(activeEvent(state).participants[0].status).toBe('confirmado');
  });

  it("START_MATCH_DAY locks the event without touching anyone's status or membership", () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['João', 'Maria', 'Pedro'],
    });
    const [joao, , pedro] = state.members;
    state = appStateReducer(state, {
      type: 'SET_PARTICIPANT_STATUS',
      memberId: joao.id,
      status: 'confirmado',
    });
    state = appStateReducer(state, {
      type: 'SET_PARTICIPANT_STATUS',
      memberId: pedro.id,
      status: 'desistiu',
    });

    state = appStateReducer(state, { type: 'START_MATCH_DAY' });

    // nobody gets removed, regardless of status — starting matchday is non-destructive
    expect(activeEvent(state).participants).toHaveLength(3);
    expect(activeEvent(state).started).toBe(true);
    expect(state.members).toHaveLength(3);
  });

  it('UNDO_START_MATCH_DAY unlocks and keeps the roster, but wipes match-day artifacts', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João', 'Pedro'] });
    state = appStateReducer(state, { type: 'START_MATCH_DAY' });
    const memberId = activeEvent(state).participants[0].memberId;
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId });
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });

    state = appStateReducer(state, { type: 'UNDO_START_MATCH_DAY' });

    expect(activeEvent(state).started).toBe(false);
    // Roster itself (who's confirmed) is untouched — only what the day-of-game
    // screen produced (presence, teams, stats) gets reset.
    expect(activeEvent(state).participants).toHaveLength(2);
    // teamSize SURVIVES the undo (this used to assert undefined). It was a
    // pure match-day artifact back when the sorteio was the only thing that
    // set it; the "Times" tab now sets it before the round as planning
    // config ("jogadores de linha por time"), so wiping it here threw away
    // work the undo has no business touching — undo means "voltar ao estado
    // anterior", not "apagar o planejamento".
    expect(activeEvent(state).teamSize).toBe(1);
    for (const p of activeEvent(state).participants) {
      expect(p.presente).toBe(false);
      expect(p.teamId).toBeNull();
      expect(p.gamesPlayed).toBeUndefined();
    }
  });

  it('UNDO_START_MATCH_DAY também zera V/E/D, defesas e dribles do dia', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    state = appStateReducer(state, { type: 'START_MATCH_DAY' });
    const ev = activeEvent(state);
    state = {
      ...state,
      events: state.events.map((e) =>
        e.id !== ev.id
          ? e
          : {
              ...e,
              participants: e.participants.map((p) => ({
                ...p,
                vitoriasDia: 2,
                empatesDia: 1,
                derrotasDia: 1,
                defesasDia: 3,
                driblesDia: 4,
              })),
            }
      ),
    };
    state = appStateReducer(state, { type: 'UNDO_START_MATCH_DAY' });
    const p = activeEvent(state).participants[0];
    expect(p.vitoriasDia).toBeUndefined();
    expect(p.empatesDia).toBeUndefined();
    expect(p.derrotasDia).toBeUndefined();
    expect(p.defesasDia).toBeUndefined();
    expect(p.driblesDia).toBeUndefined();
  });

  it('START_MATCH_DAY is a no-op when there is no active pelada', () => {
    const state = appStateReducer(initialAppState, { type: 'START_MATCH_DAY' });
    expect(state).toEqual(initialAppState);
  });

  it('RENAME_PELADA updates only the active pelada name', () => {
    let state = createPelada(initialAppState, 'Pelada dos Amigos');
    state = appStateReducer(state, { type: 'RENAME_PELADA', name: 'Pelada da Firma' });
    expect(state.peladas.find((p) => p.id === state.activePeladaId)!.name).toBe(
      'Pelada da Firma'
    );
  });

  it('UPDATE_EVENT changes date/local without touching participants', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    state = appStateReducer(state, {
      type: 'UPDATE_EVENT',
      date: '2026-07-27',
      hora: '20:00',
      local: 'Quadra Nova',
    });
    expect(activeEvent(state)).toMatchObject({
      date: '2026-07-27',
      local: 'Quadra Nova',
    });
    expect(activeEvent(state).participants).toHaveLength(1);
  });

  it('SET_PARTICIPANT_STATUS marking "confirmado" is presence only — no longer an implicit payment record', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, {
      type: 'SET_PARTICIPANT_STATUS',
      memberId: joaoId,
      status: 'confirmado',
    });
    // Confirming presence used to auto-mark diarista payment too — split
    // apart on purpose: paying is now only ever the explicit "dar baixa" in
    // Financeiro, never a side effect of confirming attendance.
    expect(activeEvent(state).participants[0].pagouEm).toBeUndefined();
    expect(activeEvent(state).participants[0].confirmouEm).toBeTruthy();
  });

  it('RENAME_MEMBER updates the member name everywhere it is referenced', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['Joao'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, { type: 'RENAME_MEMBER', memberId: joaoId, name: 'João' });
    expect(state.members[0].name).toBe('João');
  });

  it('RENAME_MEMBER ignores blank names', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, { type: 'RENAME_MEMBER', memberId: joaoId, name: '   ' });
    expect(state.members[0].name).toBe('João');
  });

  it('REMOVE_PARTICIPANT drops the participant but keeps the member in the pool', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, { type: 'REMOVE_PARTICIPANT', memberId: joaoId });
    expect(activeEvent(state).participants).toHaveLength(0);
    expect(state.members).toHaveLength(1);
  });

  it('DELETE_MEMBER removes the member everywhere, including as a participant', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João', 'Maria'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, { type: 'DELETE_MEMBER', memberId: joaoId });
    expect(state.members).toHaveLength(1);
    expect(state.members[0].name).toBe('Maria');
    expect(activeEvent(state).participants).toHaveLength(1);
    expect(
      activeEvent(state).participants.find((p) => p.memberId === joaoId)
    ).toBeUndefined();
  });

  it('TOGGLE_PRESENTE flips the presente flag', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['João'] });
    const joaoId = state.members[0].id;

    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: joaoId });
    expect(activeEvent(state).participants[0].presente).toBe(true);

    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: joaoId });
    expect(activeEvent(state).participants[0].presente).toBe(false);
  });

  // Onde entra o retardatário — decisão do dono no UAT de 2026-08-22. Ele
  // mantém a prioridade de "nunca entrou" enquanto a rodada não engrenou, e cai
  // pro fim da fila quando a partida em andamento passa de 5 min ou quando já
  // houve partida e ele chegou no intervalo.
  describe('TOGGLE_PRESENTE — retardatário', () => {
    /** Pelada com 4 em quadra (time de 2) e um quinto membro ainda ausente. */
    function comTimesMontados() {
      let state = createPelada(initialAppState);
      state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D', 'E'] });
      const ids = state.members.map((m) => m.id);
      for (const id of ids.slice(0, 4)) {
        state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
      }
      state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
      state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids.slice(0, 4) });
      return { state, ids };
    }
    const chegada = (state: ReturnType<typeof appStateReducer>, id: string) =>
      activeEvent(state).participants.find((p) => p.memberId === id)!;

    it('chega antes da bola rolar: mantém a prioridade de quem nunca entrou', () => {
      let { state, ids } = comTimesMontados();
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: ids[4] });

      const tardio = chegada(state, ids[4]);
      expect(tardio.presente).toBe(true);
      expect(tardio.teamId).toBeNull();
      expect(tardio.queuePosition).toBeNull();
    });

    it('chega com menos de 5 min de partida: ainda tem prioridade', () => {
      let { state, ids } = comTimesMontados();
      state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
      // Bola rolando há 2 minutos.
      const event = activeEvent(state);
      state = { ...state, events: state.events.map((e) => (e.id === event.id ? { ...e, match: { ...e.match!, startedAt: Date.now() - 120_000 } } : e)) };

      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: ids[4] });
      expect(chegada(state, ids[4]).queuePosition).toBeNull();
    });

    it('chega depois de 5 min de partida: vai pro fim da fila', () => {
      let { state, ids } = comTimesMontados();
      state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 900 });
      const event = activeEvent(state);
      state = { ...state, events: state.events.map((e) => (e.id === event.id ? { ...e, match: { ...e.match!, startedAt: Date.now() - 400_000 } } : e)) };

      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: ids[4] });
      expect(chegada(state, ids[4]).queuePosition).toBe(0);
    });

    it('partida em andamento manda mais que o histórico: 2 min do 2º jogo ainda tem prioridade', () => {
      // A primeira versão da regra somava "já houve partida" com OU, e a
      // janela de 5 min morria a partir do segundo jogo.
      let { state, ids } = comTimesMontados();
      state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 60 });
      state = appStateReducer(state, { type: 'END_MATCH_TIME' });
      state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
      // Segundo jogo começa; o time A segue em quadra.
      state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
      const event = activeEvent(state);
      state = { ...state, events: state.events.map((e) => (e.id === event.id ? { ...e, match: { ...e.match!, startedAt: Date.now() - 120_000 } } : e)) };

      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: ids[4] });
      expect(chegada(state, ids[4]).queuePosition).toBeNull();
    });

    it('chega no intervalo, com partida já jogada: vai pro fim da fila', () => {
      let { state, ids } = comTimesMontados();
      state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 60 });
      state = appStateReducer(state, { type: 'END_MATCH_TIME' });
      state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: ids[4] });
      const tardio = chegada(state, ids[4]);
      expect(tardio.queuePosition).not.toBeNull();
      // Atrás de quem acabou de perder — nunca na frente.
      const perdedores = activeEvent(state).participants.filter(
        (p) => p.memberId !== ids[4] && p.queuePosition != null
      );
      for (const perdedor of perdedores) {
        expect(tardio.queuePosition!).toBeGreaterThan(perdedor.queuePosition!);
      }
    });

    /**
     * A8 — a regra virou ajuste da pelada. O reducer não enxerga a pelada, então
     * o valor viaja na action; ausente = o padrão de sempre, que é o que os
     * testes acima continuam exercitando sem passar nada.
     */
    describe('configurável (A8)', () => {
      /** Bola rolando há `segundos`, com times já montados. */
      function comPartidaRolando(segundos: number) {
        let { state, ids } = comTimesMontados();
        state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 3600 });
        const event = activeEvent(state);
        state = {
          ...state,
          events: state.events.map((e) =>
            e.id === event.id ? { ...e, match: { ...e.match!, startedAt: Date.now() - segundos * 1000 } } : e
          ),
        };
        return { state, ids };
      }

      it('desligada, quem chega no intervalo mantém a prioridade de quem nunca entrou', () => {
        let { state, ids } = comTimesMontados();
        state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 60 });
        state = appStateReducer(state, { type: 'END_MATCH_TIME' });
        state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

        state = appStateReducer(state, {
          type: 'TOGGLE_PRESENTE',
          memberId: ids[4],
          retardatario: { enabled: false, graceSeconds: 5 * 60 },
        });
        // Sem a regra, o mesmo cenário que manda pro fim da fila logo acima
        // devolve o marcador de "nunca entrou".
        expect(chegada(state, ids[4]).queuePosition).toBeNull();
      });

      it('desligada, nem uma partida longa em curso tira a prioridade', () => {
        const { state: base, ids } = comPartidaRolando(40 * 60);
        const state = appStateReducer(base, {
          type: 'TOGGLE_PRESENTE',
          memberId: ids[4],
          retardatario: { enabled: false, graceSeconds: 5 * 60 },
        });
        expect(chegada(state, ids[4]).queuePosition).toBeNull();
      });

      it('janela maior segura a prioridade onde o padrão de 5 min já teria cortado', () => {
        const { state: base, ids } = comPartidaRolando(8 * 60);
        const padrao = appStateReducer(base, { type: 'TOGGLE_PRESENTE', memberId: ids[4] });
        expect(chegada(padrao, ids[4]).queuePosition).not.toBeNull();

        const generosa = appStateReducer(base, {
          type: 'TOGGLE_PRESENTE',
          memberId: ids[4],
          retardatario: { enabled: true, graceSeconds: 15 * 60 },
        });
        expect(chegada(generosa, ids[4]).queuePosition).toBeNull();
      });

      it('janela zero corta assim que a bola rola', () => {
        const { state: base, ids } = comPartidaRolando(1);
        const state = appStateReducer(base, {
          type: 'TOGGLE_PRESENTE',
          memberId: ids[4],
          retardatario: { enabled: true, graceSeconds: 0 },
        });
        expect(chegada(state, ids[4]).queuePosition).not.toBeNull();
      });

      it('sem partida em curso, a janela não muda nada — quem decide é o estado da rodada', () => {
        // Antes do primeiro apito não há relógio pra comparar: a janela é
        // irrelevante e o chegante mantém prioridade com qualquer valor.
        let { state, ids } = comTimesMontados();
        state = appStateReducer(state, {
          type: 'TOGGLE_PRESENTE',
          memberId: ids[4],
          retardatario: { enabled: true, graceSeconds: 0 },
        });
        expect(chegada(state, ids[4]).queuePosition).toBeNull();
      });
    });
  });

  it('REORDER_CHEGADA stamps sequential chegadaOrdem for the given order', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C'] });
    const [aId, bId, cId] = state.members.map((m) => m.id);
    for (const id of [aId, bId, cId]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }

    // B actually arrived first — drag them to the top.
    state = appStateReducer(state, { type: 'REORDER_CHEGADA', orderedMemberIds: [bId, aId, cId] });

    const byId = new Map(activeEvent(state).participants.map((p) => [p.memberId, p]));
    expect(byId.get(bId)!.chegadaOrdem).toBe(0);
    expect(byId.get(aId)!.chegadaOrdem).toBe(1);
    expect(byId.get(cId)!.chegadaOrdem).toBe(2);
  });

  it('TOGGLE_PRESENTE clears a stale chegadaOrdem on uncheck so it can\'t outrank a later real arrival', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B'] });
    const [aId, bId] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: aId });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: bId });
    state = appStateReducer(state, { type: 'REORDER_CHEGADA', orderedMemberIds: [aId, bId] });
    expect(activeEvent(state).participants.find((p) => p.memberId === aId)!.chegadaOrdem).toBe(0);

    // A leaves (uncheck) then checks back in — the old chegadaOrdem=0 must not survive.
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: aId });
    expect(activeEvent(state).participants.find((p) => p.memberId === aId)!.chegadaOrdem).toBeUndefined();
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: aId });
    expect(activeEvent(state).participants.find((p) => p.memberId === aId)!.chegadaOrdem).toBeUndefined();
  });

  it('o gol continua valendo pro time em que foi marcado depois de o autor ser substituído', () => {
    // Bug real: o placar somava os gols dos jogadores que estão em quadra
    // AGORA. Substituir quem marcou zerava o `teamId` dele e o gol sumia do
    // placar na hora — na tela em que o dono escolhe o vencedor. Pior, o
    // resultado ia errado pro histórico arquivado, que é irrecuperável.
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'B1', 'B2', 'Q1'] });
    const [a1, a2, b1, b2, q1] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });

    const timeDe = (memberId: string) =>
      activeEvent(state).participants.find((p) => p.memberId === memberId)?.teamId;
    const timeA = timeDe(a1);
    expect(timeA).toBeTruthy();

    state = appStateReducer(state, { type: 'LOG_MATCH_EVENT', memberId: a1, eventType: 'gol' });
    const gol = activeEvent(state).match!.events.find((e) => e.type === 'gol')!;
    expect(gol.teamId).toBe(timeA);

    // Sai de campo: o time atual dele deixa de existir...
    state = appStateReducer(state, {
      type: 'SUBSTITUTE_PARTICIPANT',
      outMemberId: a1,
      inMemberId: q1,
      markForaDaRotacao: false,
    });
    expect(timeDe(a1)).toBeFalsy();
    // ...mas o gol segue amarrado ao time em que foi feito.
    expect(activeEvent(state).match!.events.find((e) => e.type === 'gol')!.teamId).toBe(timeA);

    // E o resultado gravado no histórico reflete isso.
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: timeA as 'A' | 'B' });
    const partida = activeEvent(state).matchHistory!.at(-1)!;
    const golsDoVencedor = timeA === 'A' ? partida.goalsA : partida.goalsB;
    expect(golsDoVencedor).toBe(1);
  });

  it('SUBSTITUTE_PARTICIPANT logs a timeline event while a match is running, but not pre-match', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1', 'Q2'] });
    const [a1, a2, q1, q2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });

    // Pre-match: roster edit, nothing to timeline (no match yet).
    state = appStateReducer(state, {
      type: 'SUBSTITUTE_PARTICIPANT',
      outMemberId: a1,
      inMemberId: q1,
      markForaDaRotacao: false,
    });
    expect(activeEvent(state).match).toBeFalsy();

    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, {
      type: 'SUBSTITUTE_PARTICIPANT',
      outMemberId: a2,
      inMemberId: q2,
      markForaDaRotacao: false,
    });

    const events = activeEvent(state).match?.events ?? [];
    const subEvent = events.find((e) => e.type === 'substituicao');
    expect(subEvent).toBeDefined();
    expect(subEvent!.memberId).toBe(a2);
    expect(subEvent!.relatedMemberId).toBe(q2);
  });

  it('SUBSTITUTE_PARTICIPANT swaps a player out for a queued one and counts the match the substitute played (A7)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1'] });
    const [a1, a2, q1] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    expect(activeEvent(state).participants.find((p) => p.memberId === a1)!.gamesPlayed).toBe(1);

    state = appStateReducer(state, {
      type: 'SUBSTITUTE_PARTICIPANT',
      outMemberId: a1,
      inMemberId: q1,
      markForaDaRotacao: false,
    });

    const participants = activeEvent(state).participants;
    const out = participants.find((p) => p.memberId === a1)!;
    const sub = participants.find((p) => p.memberId === q1)!;
    expect(out.teamId).toBeNull();
    expect(out.queuePosition).not.toBeNull();
    expect(sub.teamId).toBe('A');
    // A7 — ele jogou, então a tela precisa dizer que jogou. O zero de antes
    // existia pra não penalizar a fila; a fila hoje é `queuePosition`, e essa
    // continua intacta logo abaixo. Estatística e critério deixaram de ser a
    // mesma coisa.
    expect(sub.gamesPlayed ?? 0).toBe(1);
    // O lugar na fila NÃO é cobrado por entrar de favor (SEP-03): ele nunca
    // tinha entrado em quadra, então segue sem número — o marcador de "nunca
    // entrou", que é a maior prioridade no próximo sorteio.
    expect(sub.queuePosition).toBeNull();
  });

  it('substituição ANTES do apito não conta partida — quem conta é o START_MATCH (A7)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1'] });
    const [a1, a2, q1] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });

    // Troca de escalação com a bola ainda parada.
    state = appStateReducer(state, {
      type: 'SUBSTITUTE_PARTICIPANT',
      outMemberId: a1,
      inMemberId: q1,
      markForaDaRotacao: false,
    });
    expect(activeEvent(state).participants.find((p) => p.memberId === q1)!.gamesPlayed ?? 0).toBe(0);

    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    // Uma partida, contada uma vez — não duas.
    expect(activeEvent(state).participants.find((p) => p.memberId === q1)!.gamesPlayed).toBe(1);
  });

  it('SUBSTITUTE_PARTICIPANT with markForaDaRotacao excludes the outgoing player instead of queueing them', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2'] });
    const [a1, a2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });

    state = appStateReducer(state, {
      type: 'SUBSTITUTE_PARTICIPANT',
      outMemberId: a1,
      markForaDaRotacao: true,
    });

    const out = activeEvent(state).participants.find((p) => p.memberId === a1)!;
    expect(out.teamId).toBeNull();
    expect(out.foraDaRotacao).toBe(true);
    expect(out.queuePosition).toBeNull();
  });

  it('ASSIGN_PARTICIPANT_TO_TEAM places a specific waiting player into a team, bypassing sorteio order', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1', 'Q2'] });
    const [a1, a2, q1, q2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });
    for (const id of [q1, q2]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }

    // Q2 picked by hand instead of Q1 (who'd normally be first in the queue).
    state = appStateReducer(state, { type: 'ASSIGN_PARTICIPANT_TO_TEAM', memberId: q2, teamId: 'B' });

    const participants = activeEvent(state).participants;
    expect(participants.find((p) => p.memberId === q2)!.teamId).toBe('B');
    expect(participants.find((p) => p.memberId === q1)!.teamId).toBeNull();
  });

  it('ASSIGN_TEAM_MANUAL commits a hand-edited preview list straight to a team', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1', 'Q2', 'Q3'] });
    const [a1, a2, q1, q2, q3] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] }); // Team A full
    for (const id of [q1, q2, q3]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }

    // Hand-picked Q2 and Q3 for Team B, skipping Q1 entirely.
    state = appStateReducer(state, { type: 'ASSIGN_TEAM_MANUAL', teamId: 'B', memberIds: [q2, q3] });

    const participants = activeEvent(state).participants;
    const teamB = participants.filter((p) => p.teamId === 'B');
    expect(teamB.map((p) => p.memberId).sort()).toEqual([q2, q3].sort());
    expect(participants.find((p) => p.memberId === q1)!.teamId).toBeNull();
    // Desde 29/08 ninguém é pinado por posição na lista. Lote sem goleiro
    // informado entra sem goleiro, e a vaga do gol fica aberta — o mesmo que o
    // sorteio faz. Ver o teste seguinte, que pina o goleiro DITO pelo chamador.
    expect(participants.every((p) => !p.pinned)).toBe(true);
  });

  it('ASSIGN_TEAM_MANUAL pina o goleiro indicado, não o último da lista', () => {
    // O previsor do desafiante manda a LINHA e o goleiro junto, dizendo qual é
    // qual. Sem isso o reducer adivinhava pela posição: com o lote completo,
    // pinava um jogador de linha; com só a linha (vaga do gol reservada), o
    // time entrava em campo sem goleiro nenhum. Os dois aconteceram em campo
    // no UAT de 2026-08-22.
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1', 'Q2', 'GK'] });
    const [a1, a2, q1, q2, gk] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 3 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });
    for (const id of [q1, q2, gk]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }

    state = appStateReducer(state, {
      type: 'ASSIGN_TEAM_MANUAL',
      teamId: 'B',
      memberIds: [q1, q2, gk],
      goalkeeperMemberId: gk,
    });

    const participants = activeEvent(state).participants;
    expect(participants.filter((p) => p.teamId === 'B').map((p) => p.memberId).sort()).toEqual([q1, q2, gk].sort());
    expect(participants.find((p) => p.memberId === gk)!.pinned).toBe(true);
    expect(participants.filter((p) => p.teamId === 'B' && p.pinned)).toHaveLength(1);
  });

  it('ASSIGN_TEAM_MANUAL respeita o goleiro indicado mesmo fora do fim da lista', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'GK', 'Q1', 'Q2'] });
    const [a1, gk, q1, q2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 3 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1] });
    for (const id of [gk, q1, q2]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }

    // Goleiro no MEIO do lote — a heurística antiga teria pinado q2.
    state = appStateReducer(state, {
      type: 'ASSIGN_TEAM_MANUAL',
      teamId: 'B',
      memberIds: [q1, gk, q2],
      goalkeeperMemberId: gk,
    });

    const participants = activeEvent(state).participants;
    expect(participants.find((p) => p.memberId === gk)!.pinned).toBe(true);
    expect(participants.find((p) => p.memberId === q2)!.pinned).toBeFalsy();
  });

  it('ASSIGN_TEAM_MANUAL truncates to remaining capacity and skips invalid ids', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['Q1', 'Q2', 'Q3'] });
    const [q1, q2, q3] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    for (const id of [q1, q2]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }
    // q3 never checked in (not presente) — should be silently skipped.
    state = appStateReducer(state, { type: 'ASSIGN_TEAM_MANUAL', teamId: 'A', memberIds: [q1, q2, q3] });

    const teamA = activeEvent(state).participants.filter((p) => p.teamId === 'A');
    expect(teamA.map((p) => p.memberId).sort()).toEqual([q1, q2].sort());
  });

  it('ASSIGN_PARTICIPANT_TO_TEAM refuses to exceed teamSize', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'Q1'] });
    const [a1, a2, q1] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] }); // Team A already full (2/2)
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: q1 });

    state = appStateReducer(state, { type: 'ASSIGN_PARTICIPANT_TO_TEAM', memberId: q1, teamId: 'A' });

    expect(activeEvent(state).participants.find((p) => p.memberId === q1)!.teamId).toBeNull();
  });

  it('DRAW_TEAMS only fills the REMAINING capacity of a team a manual pick already partially filled', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'A3', 'B1', 'B2', 'Manual'],
    });
    const [a1, a2, a3, b1, b2, manual] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 3 });
    for (const id of [manual]) {
      state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    }
    // Hand-pick one player into Team B before running the real draw for the rest.
    state = appStateReducer(state, { type: 'ASSIGN_PARTICIPANT_TO_TEAM', memberId: manual, teamId: 'B' });
    expect(activeEvent(state).participants.filter((p) => p.teamId === 'B')).toHaveLength(1);

    // Draw should only pull 3 for Team A + 2 more for Team B (not 3) — 5 total, not 6.
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: [a1, a2, a3, b1, b2],
    });

    const participants = activeEvent(state).participants;
    expect(participants.filter((p) => p.teamId === 'A')).toHaveLength(3);
    const teamB = participants.filter((p) => p.teamId === 'B');
    expect(teamB).toHaveLength(3); // manual pick + 2 drawn, not manual pick + 3
    expect(teamB.map((p) => p.memberId)).toContain(manual);
  });

  it('SET_TEAM_SIZE stores the team size on the active event', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 6 });
    expect(activeEvent(state).teamSize).toBe(6);
  });

  it('SET_TEAM_SIZE ignores non-positive values', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 0 });
    expect(activeEvent(state).teamSize).toBeUndefined();
  });

  it('DRAW_TEAMS splits the ordered list into Team A, Team B, and leaves the rest waiting', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A', 'B', 'C', 'D', 'E', 'F', 'G'],
    });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });

    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });

    const participants = activeEvent(state).participants;
    const teamA = participants.filter((p) => p.teamId === 'A');
    const teamB = participants.filter((p) => p.teamId === 'B');
    const sobra = participants.filter((p) => p.teamId == null);

    expect(teamA.map((p) => p.memberId)).toEqual(ids.slice(0, 2));
    expect(teamB.map((p) => p.memberId)).toEqual(ids.slice(2, 4));
    // A sobra do sorteio NÃO é numerada (SEP-02): eles nunca entraram em
    // quadra, e `queuePosition == null` é exatamente o que significa isso.
    // Numerar aqui os rebaixava a "fila comum" e fazia quem já tinha jogado
    // passar na frente de quem nunca jogou.
    expect(sobra).toHaveLength(3);
    expect(sobra.map((p) => p.queuePosition)).toEqual([null, null, null]);
    // E quem foi escalado também não perde a posição que trazia (SEP-03) —
    // aqui todos vinham de `null`, então continuam `null`.
    expect([...teamA, ...teamB].map((p) => p.queuePosition)).toEqual([null, null, null, null]);
  });

  it('DRAW_TEAMS preserva a posição de fila de quem é escalado (SEP-03)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const [aId, bId, cId, dId] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [aId, bId, cId, dId] });
    // B perde e vai pra fila com número próprio.
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    const posicaoDeB = activeEvent(state).participants.find((p) => p.memberId === bId)!.queuePosition;
    expect(posicaoDeB).toBe(0);

    // C nunca entrou, então entra na frente de B; B continua esperando.
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [cId, dId, bId] });
    const depois = activeEvent(state).participants;
    expect(depois.find((p) => p.memberId === cId)!.teamId).toBe('B');
    // O número de B não foi reescrito por ter sobrado do sorteio.
    expect(depois.find((p) => p.memberId === bId)!.queuePosition).toBe(posicaoDeB);
  });

  // Achado da revisão pré-deploy de 2026-08-23: o time que VENCE fica em quadra
  // sem nunca passar pela fila, então carrega `queuePosition` nulo — que
  // significa "nunca entrou". Devolvê-lo assim fazia um time que acabou de
  // ganhar furar a fila inteira, inclusive quem tinha acabado de perder pra ele.
  it('desfazer o time que VENCEU manda ele pro fim, não pra frente (SEP-04)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const [aId, bId, cId] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: state.members.map((m) => m.id) });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    // B perdeu e pegou o primeiro número da fila.
    const posicaoDeB = activeEvent(state).participants.find((p) => p.memberId === bId)!.queuePosition;
    expect(posicaoDeB).toBe(0);

    state = appStateReducer(state, { type: 'UNDO_DRAW', teamId: 'A' });
    const a = activeEvent(state).participants.find((p) => p.memberId === aId)!;
    expect(a.teamId).toBeNull();
    // Jogou: não pode voltar como "nunca entrou".
    expect(a.queuePosition).not.toBeNull();
    expect(a.queuePosition!).toBeGreaterThan(posicaoDeB!);
    // E a fila resultante coloca quem perdeu na frente de quem venceu.
    const esperando = activeEvent(state).participants.filter((p) => p.teamId == null);
    expect(priorityOrder(esperando).indexOf(bId)).toBeLessThan(priorityOrder(esperando).indexOf(aId));
    // Quem nunca entrou continua na frente dos dois.
    expect(priorityOrder(esperando)[0]).toBe(cId);
  });

  it('sortear e desfazer, sem partida no meio, é operação nula sobre a fila (SEP-04)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D', 'E', 'F'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    // Uma partida primeiro, pra que exista fila de verdade (números, não só nulls).
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    const antes = activeEvent(state).participants.map((p) => [p.memberId, p.queuePosition] as const);

    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids.slice(2) });
    state = appStateReducer(state, { type: 'UNDO_DRAW', teamId: 'B' });

    const depois = activeEvent(state).participants.map((p) => [p.memberId, p.queuePosition] as const);
    expect(depois).toEqual(antes);
  });

  it('DRAW_TEAMS is a no-op when both teams are already full', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });

    const before = activeEvent(state);
    // both A and B already have someone — a second draw must not touch anything
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    expect(activeEvent(state)).toEqual(before);
  });

  it('DRAW_TEAMS fills only the empty slot when one team already has players', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'C1', 'C2'],
    });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, c1, c2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    // manually seed Team A as already occupied (as if it won a previous match) via a first draw
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });
    expect(activeEvent(state).participants.filter((p) => p.teamId === 'A')).toHaveLength(2);
    expect(activeEvent(state).participants.filter((p) => p.teamId === 'B')).toHaveLength(0);

    // second draw only supplies the challengers for the empty slot (B)
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [c1, c2] });

    const participants = activeEvent(state).participants;
    expect(participants.find((p) => p.memberId === a1)!.teamId).toBe('A'); // untouched
    expect(participants.find((p) => p.memberId === c1)!.teamId).toBe('B');
    expect(participants.find((p) => p.memberId === c2)!.teamId).toBe('B');
  });

  it('DRAW_TEAMS is a no-op when team size was never set', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B'] });
    const before = activeEvent(state);
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: state.members.map((m) => m.id),
    });
    expect(activeEvent(state)).toEqual(before);
  });

  // Mudou em 2026-08-29: antes, o último de cada time era carimbado de goleiro
  // mesmo numa pelada que não usa goleiro. Ninguém tinha combinado isso, e a
  // etiqueta GOLEIRO aparecia em quem só estava jogando.
  it('DRAW_TEAMS não carimba goleiro nenhum numa pelada sem goleiro', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });

    const participants = activeEvent(state).participants;
    expect(participants.every((p) => !p.pinned)).toBe(true);
    // E os times continuam CHEIOS: sem goleiro na pelada não há vaga de gol.
    expect(participants.filter((p) => p.teamId === 'A')).toHaveLength(2);
    expect(participants.filter((p) => p.teamId === 'B')).toHaveLength(2);
  });

  // Decisão do dono, 2026-08-29. O GSF-04 mandava o último do bloco começar no
  // gol quando não havia goleiro, para que falta de goleiro nunca travasse o
  // jogo. Em campo o efeito era outro: o app escolhia alguém e o carimbava de
  // goleiro sem combinar com ninguém. Agora a vaga fica ABERTA, o time entra
  // com um a menos, e quem preenche é gente.
  it('DRAW_TEAMS deixa a vaga do gol ABERTA quando o goleiro marcado não chegou', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D', 'GK'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c, d, gk] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 3 });
    // GK está marcado como goleiro da pelada, mas não entrou na fila do
    // sorteio — é o goleiro que não chegou.
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: [a, b, c, d],
      goalkeeperMemberIds: [gk],
    });

    const participants = activeEvent(state).participants;
    // Cada time entra com 2 de 3: a terceira vaga é do gol e fica aberta.
    expect(participants.filter((p) => p.teamId === 'A')).toHaveLength(2);
    expect(participants.filter((p) => p.teamId === 'B')).toHaveLength(2);
    // E ninguém foi fantasiado de goleiro.
    expect(participants.every((p) => !p.pinned)).toBe(true);
  });

  // GSF-01/GSF-03 — goleiro entra pela mesma fila de todo mundo; ser goleiro
  // só decide de que lado ele cai.
  it('DRAW_TEAMS pins the goalkeeper of each team from the single queue', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D', 'GK1', 'GK2'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c, d, gk1, gk2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: [gk1, a, gk2, b, c, d],
      goalkeeperMemberIds: [gk1, gk2],
    });

    const participants = activeEvent(state).participants;
    const byId = new Map(participants.map((p) => [p.memberId, p]));
    expect(byId.get(gk1)!.teamId).toBe('A');
    expect(byId.get(gk1)!.pinned).toBe(true);
    expect(byId.get(a)!.teamId).toBe('A');
    expect(byId.get(a)!.pinned).toBe(false);
    expect(byId.get(gk2)!.teamId).toBe('B');
    expect(byId.get(gk2)!.pinned).toBe(true);
    expect(byId.get(b)!.teamId).toBe('B');
    expect(byId.get(b)!.pinned).toBe(false);
    // Os times consomem `teamSize` cheio — nada de vaga reservada sobrando.
    expect(byId.get(c)!.teamId).toBeNull();
    expect(byId.get(d)!.teamId).toBeNull();
  });

  // GSF-03 — dois goleiros seguidos na fila nao podem cair no mesmo time: a
  // vaga do gol e' resolvida antes de fatiar, um por lado.
  it('DRAW_TEAMS never puts two goalkeepers on the same side', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['GK1', 'GK2', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    const [gk1, gk2, c, d] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: [gk1, gk2, c, d],
      goalkeeperMemberIds: [gk1, gk2],
    });

    const byId = new Map(activeEvent(state).participants.map((p) => [p.memberId, p]));
    expect(byId.get(gk1)!.teamId).toBe('A');
    expect(byId.get(gk1)!.pinned).toBe(true);
    expect(byId.get(gk2)!.teamId).toBe('B');
    expect(byId.get(gk2)!.pinned).toBe(true);
    // Os de linha seguem a fila: c antes de d.
    expect(byId.get(c)!.teamId).toBe('A');
    expect(byId.get(d)!.teamId).toBe('B');
    expect([gk1, gk2, c, d].every((id) => byId.get(id)!.teamId != null)).toBe(true);
  });

  // Pego em campo, 26/08: tres goleiros na rodada, o sorteio alcancou um so',
  // os outros dois ficaram sentados e um time entrou com jogador de linha no
  // gol. A vaga do gol passa a puxar goleiro de fora do corte da fila.
  it('DRAW_TEAMS pulls a goalkeeper past the queue cut to fill an empty goal', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['L1', 'GK1', 'L2', 'L3', 'GK2'] });
    const ids = state.members.map((m) => m.id);
    const [l1, gk1, l2, l3, gk2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    // Pela fila comum entrariam l1, gk1, l2, l3 — gk2 ficaria de fora e o
    // time B jogaria com um jogador de linha no gol.
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: [l1, gk1, l2, l3, gk2],
      goalkeeperMemberIds: [gk1, gk2],
    });

    const byId = new Map(activeEvent(state).participants.map((p) => [p.memberId, p]));
    // Cada time com um goleiro de verdade no gol.
    expect(byId.get(gk1)!.pinned).toBe(true);
    expect(byId.get(gk2)!.pinned).toBe(true);
    expect(byId.get(gk1)!.teamId).not.toBe(byId.get(gk2)!.teamId);
    // gk2 entrou apesar de ser o ultimo da fila — ele tomou a vaga DELE.
    expect(byId.get(gk2)!.teamId).not.toBeNull();
    // Quem cedeu o lugar foi o ultimo dos de linha a entrar, nao o primeiro.
    expect(byId.get(l1)!.teamId).not.toBeNull();
    expect(byId.get(l3)!.teamId).toBeNull();
  });

  // GSF-04, reescrito em 29/08: "modo goleiro ligado e ninguém marcado" não é
  // pelada com goleiro — é pelada sem goleiro nenhum. Aí não há vaga de gol a
  // guardar, e os times entram cheios como sempre.
  it('DRAW_TEAMS enche os dois times quando não há goleiro marcado nenhum', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: ids,
      goalkeeperMemberIds: [],
    });

    const participants = activeEvent(state).participants;
    expect(participants.filter((p) => p.teamId === 'A')).toHaveLength(2);
    expect(participants.filter((p) => p.teamId === 'B')).toHaveLength(2);
  });

  it('START_MATCH sets match state and increments gamesPlayed for players on court', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D', 'E'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });

    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });

    expect(activeEvent(state).match).toMatchObject({ status: 'running', durationSeconds: 600 });
    const onCourt = activeEvent(state).participants.filter((p) => p.teamId != null);
    onCourt.forEach((p) => expect(p.gamesPlayed).toBe(1));
    const inQueue = activeEvent(state).participants.filter((p) => p.teamId == null);
    inQueue.forEach((p) => expect(p.gamesPlayed ?? 0).toBe(0));
  });

  it('END_MATCH_TIME marks the match as ended', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });

    state = appStateReducer(state, { type: 'END_MATCH_TIME' });
    expect(activeEvent(state).match!.status).toBe('ended');
  });

  describe('ADD_MATCH_TIME', () => {
    function matchInProgress() {
      let state = createPelada(initialAppState);
      state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
      const ids = state.members.map((m) => m.id);
      state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
      state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
      return appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    }

    it('extends the duration while the clock is running', () => {
      const state = appStateReducer(matchInProgress(), { type: 'ADD_MATCH_TIME', seconds: 120 });
      expect(activeEvent(state).match).toMatchObject({ status: 'running', durationSeconds: 720 });
    });

    it('extends both duration and frozen remaining while paused', () => {
      let state = appStateReducer(matchInProgress(), { type: 'PAUSE_MATCH' });
      const frozen = activeEvent(state).match!.pausedRemainingSeconds!;
      state = appStateReducer(state, { type: 'ADD_MATCH_TIME', seconds: 60 });
      expect(activeEvent(state).match).toMatchObject({
        status: 'paused',
        durationSeconds: 660,
        pausedRemainingSeconds: frozen + 60,
      });
    });

    // O pedido do dono: "mais 1 ou 2 minutos" depois que o apito soou, sem
    // ter que escolher vencedor às pressas.
    it('reopens an ended match with only the added time on the clock', () => {
      let state = appStateReducer(matchInProgress(), { type: 'END_MATCH_TIME' });
      expect(activeEvent(state).match!.status).toBe('ended');

      state = appStateReducer(state, { type: 'ADD_MATCH_TIME', seconds: 120 });
      const match = activeEvent(state).match!;
      expect(match.status).toBe('running');
      expect(match.endedRemainingSeconds).toBeUndefined();
      // Encerrada logo após começar: quase nada foi jogado, então a duração
      // nova é ~o próprio acréscimo e o relógio recomeça marcando 2 min.
      const remaining = match.durationSeconds - Math.floor((Date.now() - match.startedAt) / 1000);
      expect(remaining).toBeGreaterThan(115);
      expect(remaining).toBeLessThanOrEqual(120);
    });

    it('keeps time already played when the match was ended early', () => {
      let state = matchInProgress();
      // 10 min de duração, encerrada "agora" — sobra praticamente tudo.
      state = appStateReducer(state, { type: 'END_MATCH_TIME' });
      expect(activeEvent(state).match!.endedRemainingSeconds).toBeGreaterThan(595);

      state = appStateReducer(state, { type: 'ADD_MATCH_TIME', seconds: 60 });
      // Só o que tinha rolado (≈0s) + 1 min de acréscimo — o tempo que sobrou
      // do encerramento antecipado NÃO volta.
      expect(activeEvent(state).match!.durationSeconds).toBeLessThanOrEqual(65);
    });

    it('ignores a non-positive amount', () => {
      const state = appStateReducer(matchInProgress(), { type: 'ADD_MATCH_TIME', seconds: 0 });
      expect(activeEvent(state).match!.durationSeconds).toBe(600);
    });
  });

  it('RECORD_RESULT: winner stays untouched, loser team becomes empty and goes to the back of the queue', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'B1', 'B2', 'Q1'],
    });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2, q1] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: q1 });

    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    const participants = activeEvent(state).participants;
    expect(participants.find((p) => p.memberId === a1)!.teamId).toBe('A');
    expect(participants.find((p) => p.memberId === a2)!.teamId).toBe('A');
    // loser team B is now empty — no auto-fill, organizer must draw again
    expect(participants.filter((p) => p.teamId === 'B')).toHaveLength(0);
    // B1/B2 acabaram de perder e recebem posição de fila. Q1 fez check-in
    // antes da bola rolar, então continua com a prioridade de quem nunca
    // entrou (queuePosition nulo) e entra ANTES deles no próximo sorteio.
    const queueIds = participants
      .filter((p) => p.teamId == null && p.queuePosition != null)
      .map((p) => p.memberId)
      .sort();
    expect(queueIds.sort()).toEqual([b1, b2].sort());
    expect(participants.find((p) => p.memberId === q1)!.queuePosition).toBeNull();
  });

  it('RECORD_TIE sends both teams back to the queue instead of picking a loser', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'B1', 'B2', 'Q1'],
    });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2, q1] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: q1 });

    state = appStateReducer(state, { type: 'RECORD_TIE' });

    const participants = activeEvent(state).participants;
    expect(participants.filter((p) => p.teamId === 'A')).toHaveLength(0);
    expect(participants.filter((p) => p.teamId === 'B')).toHaveLength(0);
    const queueIds = participants
      .filter((p) => p.teamId == null && p.queuePosition != null)
      .map((p) => p.memberId);
    // Os dois times inteiros voltam pra fila. Q1 fez check-in antes da bola
    // rolar, então segue com a prioridade de quem nunca entrou (queuePosition
    // nulo) — ele já estava esperando, não é retardatário.
    expect(queueIds.sort()).toEqual([a1, a2, b1, b2].sort());
    expect(participants.find((p) => p.memberId === q1)!.queuePosition).toBeNull();
    expect(activeEvent(state).matchHistory?.at(-1)?.winnerTeamId).toBeNull();
    // Both teams tied — everyone on either team gets an empate credit, Q1 (never on a team) doesn't.
    for (const id of [a1, a2, b1, b2]) {
      expect(participants.find((p) => p.memberId === id)!.empatesDia).toBe(1);
    }
    expect(participants.find((p) => p.memberId === q1)!.empatesDia ?? 0).toBe(0);
  });

  it('RECORD_RESULT and RECORD_TIE snapshot each side\'s roster onto the match (for grouping "Times do dia" by formation)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'B1', 'B2'] });
    const [a1, a2, b1, b2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });

    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    const firstMatch = activeEvent(state).matchHistory?.at(-1);
    expect(firstMatch?.teamARoster).toEqual([a1, a2].sort());
    expect(firstMatch?.teamBRoster).toEqual([b1, b2].sort());

    // Loser (B) redraws with a fresh challenger; A (winner) keeps its roster.
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['C1', 'C2'] });
    const [c1, c2] = state.members.slice(-2).map((m) => m.id);
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [c1, c2] });
    state = appStateReducer(state, { type: 'RECORD_TIE' });
    const secondMatch = activeEvent(state).matchHistory?.at(-1);
    expect(secondMatch?.teamARoster).toEqual([a1, a2].sort());
    expect(secondMatch?.teamBRoster).toEqual([c1, c2].sort());
  });

  it('RECORD_RESULT credits vitoriasDia to the winning team and derrotasDia to the losing team', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'B1', 'B2'] });
    const [a1, a2, b1, b2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });

    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    const participants = activeEvent(state).participants;
    for (const id of [a1, a2]) {
      expect(participants.find((p) => p.memberId === id)!.vitoriasDia).toBe(1);
      expect(participants.find((p) => p.memberId === id)!.derrotasDia ?? 0).toBe(0);
    }
    for (const id of [b1, b2]) {
      expect(participants.find((p) => p.memberId === id)!.derrotasDia).toBe(1);
      expect(participants.find((p) => p.memberId === id)!.vitoriasDia ?? 0).toBe(0);
    }
  });

  it('UNDO_DRAW clears a team back to the pool (not the back of the queue) pre-match, and is a no-op once the match is running', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2'] });
    const [a1, a2] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });
    expect(activeEvent(state).participants.filter((p) => p.teamId === 'A')).toHaveLength(2);

    state = appStateReducer(state, { type: 'UNDO_DRAW', teamId: 'A' });
    const undone = activeEvent(state).participants;
    expect(undone.filter((p) => p.teamId === 'A')).toHaveLength(0);
    expect(undone.find((p) => p.memberId === a1)!.queuePosition).toBeNull();

    // Redraw and start the match — now undo should be a no-op (roster locked).
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    const beforeUndo = activeEvent(state).participants.filter((p) => p.teamId === 'A').length;
    state = appStateReducer(state, { type: 'UNDO_DRAW', teamId: 'A' });
    expect(activeEvent(state).participants.filter((p) => p.teamId === 'A')).toHaveLength(beforeUndo);
  });

  // PTE-05 — pego em campo: o dono montou a fila, sorteou, e o sorteio levou
  // metade da fila pra quadra. O que sobrava eram times de uma pessoa só, cada
  // um "mantendo" um time que já não existia — e contradizendo a ordem que o
  // motor teria dado.
  it('DRAW_TEAMS discards the hand-built queue when it drafts someone who was in it', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c, d] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a, c], [b, d]] });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a, b] });

    expect(activeEvent(state).proximosTimes).toBeNull();
  });

  // PTE-07 — a tranca vive no reducer, não na tela. Trava de cliente vaza pelo
  // primeiro diálogo novo que alguém escrever (foi assim com a escalação em
  // 30/08), e aqui já são dois caminhos de escrita na mesma fila.
  it('SET_PROXIMOS_TIMES não deixa um lote arrancar ninguém de time trancado', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const [a, b, c, d] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a, b], [c, d]] });
    state = appStateReducer(state, { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros: [a, b] });

    // A tela mandou 'a' pro segundo time: a fila volta como estava.
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[b], [c, d, a]] });
    expect(activeEvent(state).proximosTimes).toEqual([[a, b], [c, d]]);
  });

  it('SET_PROXIMOS_TIMES com null ("voltar pra sugestão") preserva o time trancado', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const [a, b, c, d] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a, b], [c, d]] });
    state = appStateReducer(state, { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros: [a, b] });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: null });

    expect(activeEvent(state).proximosTimes).toEqual([[a, b]]);
    expect(activeEvent(state).proximosTimesTrancados).toEqual([[a, b]]);
  });

  it('ALTERNAR_TRANCA_PROXIMO_TIME destranca com o mesmo gesto e ignora quem não está na fila salva', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const [a, b, c, d] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a, b]] });

    // 'c' e 'd' não estão na fila salva: trancar uma sugestão do motor seria
    // congelar um elenco que muda sozinho no apito seguinte.
    state = appStateReducer(state, { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros: [c, d] });
    expect(activeEvent(state).proximosTimesTrancados ?? null).toBeNull();

    state = appStateReducer(state, { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros: [a, b] });
    expect(activeEvent(state).proximosTimesTrancados).toEqual([[a, b]]);
    state = appStateReducer(state, { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros: [a, b] });
    expect(activeEvent(state).proximosTimesTrancados).toBeNull();
  });

  it('DRAW_TEAMS solta a tranca do time que entrou em quadra', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const [a, b, c, d] = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a], [c]] });
    state = appStateReducer(state, { type: 'ALTERNAR_TRANCA_PROXIMO_TIME', membros: [a] });
    // O sorteio leva 'a' pra quadra: o bloco dele deixa de existir, e a tranca
    // não pode sobreviver ao bloco — ela prenderia esse nome onde ele
    // reaparecesse.
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a, b] });

    expect(activeEvent(state).proximosTimesTrancados).toBeNull();
    expect(activeEvent(state).proximosTimes).toEqual([[c]]);
  });

  it('DRAW_TEAMS keeps the hand-built queue when it drafts nobody from it', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c, d] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    // A fila montada só tem quem o sorteio NÃO vai escalar.
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[c, d]] });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a, b] });

    expect(activeEvent(state).proximosTimes).toEqual([[c, d]]);
  });

  // PTE-05 — a mesma poda, pelo caminho que escapava dela: "Confirmar como
  // desafiante" põe o time em quadra sem passar pelo sorteio. O time que
  // perdeu alguém é desfeito; o de baixo, intacto, continua valendo.
  it('ASSIGN_TEAM_MANUAL prunes only the queued team it fielded someone from', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c, d] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    for (const id of ids) state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a], [b]] });
    state = appStateReducer(state, { type: 'ASSIGN_TEAM_MANUAL', teamId: 'A', memberIds: [a] });

    expect(activeEvent(state).proximosTimes).toEqual([[b]]);
    expect(activeEvent(state).participants.find((p) => p.memberId === a)!.teamId).toBe('A');
    expect(c).not.toBe(d); // ids distintos — guarda contra o helper mudar
  });

  // O caso que motivou a poda: o sorteio leva o time 1 inteiro pra quadra e os
  // times 2 e 3, que ninguém tocou, continuam esperando exatamente como o
  // organizador os montou.
  it('DRAW_TEAMS keeps the untouched teams of the hand-built queue', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D', 'E', 'F'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c, d, e, f] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[a], [b], [c]] });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a, b] });

    expect(activeEvent(state).proximosTimes).toEqual([[c]]);
    expect(e).not.toBe(f); // ids distintos — guarda contra o helper mudar
    expect(d).not.toBe(e);
  });

  it('ASSIGN_TEAM_MANUAL keeps the queue when it fields nobody from it', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C'] });
    const ids = state.members.map((m) => m.id);
    const [a, b, c] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    for (const id of ids) state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[b], [c]] });
    state = appStateReducer(state, { type: 'ASSIGN_TEAM_MANUAL', teamId: 'A', memberIds: [a] });

    expect(activeEvent(state).proximosTimes).toEqual([[b], [c]]);
  });

  // PTE-04 REVOGADO (26/08) — a fila montada é PROPOSTA, não escalação. No
  // apito a vaga fica aberta e a proposta continua lá, esperando o organizador
  // revisar e pôr em quadra.
  it('RECORD_RESULT leaves the free side open and preserves the hand-built queue', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'B1', 'B2', 'N1', 'N2'],
    });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2, n1, n2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: n1 });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: n2 });
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[n1, n2]] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    const byId = new Map(activeEvent(state).participants.map((p) => [p.memberId, p]));
    // O time B perdeu e saiu inteiro. Ninguém entrou no lugar por conta própria.
    expect(byId.get(b1)!.teamId).toBeNull();
    expect(byId.get(b2)!.teamId).toBeNull();
    expect(byId.get(n1)!.teamId).toBeNull();
    expect(byId.get(n2)!.teamId).toBeNull();
    // E a proposta sobrevive ao apito: é agora que ela serve.
    expect(activeEvent(state).proximosTimes).toEqual([[n1, n2]]);
  });

  // PTE-06 — o requisito frágil: entrar pela fila montada não apaga a espera.
  it('RECORD_RESULT keeps queuePosition of whoever comes in from the built queue', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'B1', 'B2', 'N1', 'N2'],
    });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2, n1, n2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    const antes = activeEvent(state).participants.find((p) => p.memberId === n1)!.queuePosition;
    state = appStateReducer(state, { type: 'SET_PROXIMOS_TIMES', teams: [[n1, n2]] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    const depois = activeEvent(state).participants.find((p) => p.memberId === n1)!.queuePosition;
    expect(depois).toBe(antes);
  });

  // PTE-05 — sem fila montada nada muda: continua sortear/confirmar como sempre.
  it('RECORD_RESULT leaves the free side empty when no queue was built', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'B1', 'B2', 'N1'] });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    expect(activeEvent(state).participants.filter((p) => p.teamId === 'B')).toHaveLength(0);
  });

  it("RECORD_RESULT folds this match's logged events into cumulative member stats", () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'B1', 'B2'] });
    const ids = state.members.map((m) => m.id);
    const [a1] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'LOG_MATCH_EVENT', memberId: a1, eventType: 'gol' });
    state = appStateReducer(state, { type: 'LOG_MATCH_EVENT', memberId: a1, eventType: 'gol' });
    state = appStateReducer(state, {
      type: 'LOG_MATCH_EVENT',
      memberId: a1,
      eventType: 'assistencia',
    });
    state = appStateReducer(state, { type: 'END_MATCH_TIME' });

    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });

    const a1Member = state.members.find((m) => m.id === a1)!;
    expect(a1Member.stats).toEqual({ gols: 2, assistencias: 1, faltas: 0, desarmes: 0, defesasDificeis: 0, defesas: 0, dribles: 0 });
  });

  it('RECORD_RESULT clears the match', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'END_MATCH_TIME' });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    expect(activeEvent(state).match).toBeNull();
  });

  it('a full rotation cycle: record result leaves loser slot empty, then DRAW_TEAMS fills it from the queue', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'ADD_PARTICIPANTS',
      names: ['A1', 'A2', 'B1', 'B2', 'Q1', 'Q2'],
    });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2, q1, q2] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, a2, b1, b2] });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: q1 });
    state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: q2 });

    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    expect(activeEvent(state).participants.filter((p) => p.teamId === 'B')).toHaveLength(0);

    // organizer draws again — Q1/Q2 have 0 games (never played), B1/B2 have 1 (just played) —
    // priority order puts Q1/Q2 first, so the caller passes them ahead of B1/B2
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [q1, q2, b1, b2] });

    const teamB = activeEvent(state).participants.filter((p) => p.teamId === 'B');
    expect(teamB.map((p) => p.memberId).sort()).toEqual([q1, q2].sort());
  });

  it('SWAP_PARTICIPANTS exchanges team and goalkeeper slots between two participants', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['GK', 'L1', 'Q'] });
    const ids = state.members.map((m) => m.id);
    const [gkId, , qId] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    // Pelada COM goleiro: o sorteio dá a vaga do gol do Time A ao goleiro de
    // verdade. (Desde 29/08 ninguém mais é pinado por acidente, então o titular
    // do gol deste teste precisa ser um goleiro marcado.)
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: ids,
      goalkeeperMemberIds: [gkId],
    });
    expect(activeEvent(state).participants.find((p) => p.memberId === gkId)!.pinned).toBe(true);

    // GK é o titular (pinado) do Time A; Q está na fila.
    state = appStateReducer(state, { type: 'SWAP_PARTICIPANTS', memberIdA: qId, memberIdB: gkId });

    const participants = activeEvent(state).participants;
    const qParticipant = participants.find((p) => p.memberId === qId)!;
    const gkParticipant = participants.find((p) => p.memberId === gkId)!;
    // Quem entra herda o LUGAR: o time e a vaga do gol junto.
    expect(qParticipant.teamId).toBe('A');
    expect(qParticipant.pinned).toBe(true);
    expect(gkParticipant.teamId).toBeNull();
    // GK nunca entrou em quadra de fato (nenhuma partida rolou), então sair do
    // time não pode transformá-lo em alguém que já esperou a vez — ver o teste
    // abaixo, que é o caso pego em campo.
    expect(gkParticipant.queuePosition).toBeNull();
  });

  // Pego no UAT de 26/08: o Wesley, com ZERO partidas, foi tirado do time na
  // mão e herdou o número de fila do Kaio, que já tinha jogado. Perdeu a
  // prioridade de "nunca entrou em quadra" sem nunca ter entrado.
  it('SWAP_PARTICIPANTS keeps "never played" priority for whoever leaves the court without having played', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'Novato', 'Veterano'] });
    const ids = state.members.map((m) => m.id);
    const [aId, novato, veterano] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [aId, veterano, novato] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    // Veterano jogou e perdeu — vai pra fila com número. Novato nunca entrou.
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [novato] });
    const antesVeterano = activeEvent(state).participants.find((p) => p.memberId === veterano)!;
    expect(antesVeterano.queuePosition).toBe(0);
    expect(activeEvent(state).participants.find((p) => p.memberId === novato)!.queuePosition).toBeNull();

    // A diretoria tira o Novato de quadra e põe o Veterano no lugar.
    state = appStateReducer(state, { type: 'SWAP_PARTICIPANTS', memberIdA: novato, memberIdB: veterano });

    const depois = activeEvent(state).participants;
    // O Novato volta pra espera AINDA como quem nunca entrou: é verdade.
    expect(depois.find((p) => p.memberId === novato)!.queuePosition).toBeNull();
    expect(depois.find((p) => p.memberId === novato)!.teamId).toBeNull();
    // O Veterano entra em quadra sem perder o lugar que tinha (SEP-03).
    expect(depois.find((p) => p.memberId === veterano)!.teamId).toBe('B');
    expect(depois.find((p) => p.memberId === veterano)!.queuePosition).toBe(0);
  });

  // Decisão do dono (26/08): quem JÁ jogou e é tirado na mão herda o lugar de
  // quem entrou — a vaga na fila troca de dono junto com a vaga em quadra.
  it('SWAP_PARTICIPANTS hands the queue spot over when whoever leaves has already played', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'Jogou', 'Espera'] });
    const ids = state.members.map((m) => m.id);
    const [aId, jogou, espera] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [aId, jogou, espera] });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    // 'jogou' está no Time B e disputou a partida; 'espera' nunca entrou.
    // Empata pra ninguém sair, então os dois seguem onde estão.
    const antes = activeEvent(state).participants.find((p) => p.memberId === jogou)!;
    expect(antes.gamesPlayed).toBe(1);
    // Dá um número de fila a 'espera' pra que haja lugar a herdar.
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [jogou] });
    const espera0 = activeEvent(state).participants.find((p) => p.memberId === espera)!;
    expect(espera0.queuePosition).toBeNull();

    state = appStateReducer(state, { type: 'SWAP_PARTICIPANTS', memberIdA: jogou, memberIdB: espera });

    const depois = activeEvent(state).participants;
    // 'espera' entrou; 'jogou' saiu e, tendo jogado, precisa de um lugar de
    // fila — como quem entrou não tinha número, vai pro fim.
    expect(depois.find((p) => p.memberId === espera)!.teamId).toBe('B');
    expect(depois.find((p) => p.memberId === jogou)!.teamId).toBeNull();
    expect(depois.find((p) => p.memberId === jogou)!.queuePosition).not.toBeNull();
  });

  // Trocar dois que estão em quadra não é entrar nem sair da fila.
  it('SWAP_PARTICIPANTS between two on-court players leaves queue positions untouched', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'B1'] });
    const ids = state.members.map((m) => m.id);
    const [a1, b1] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 1 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: [a1, b1] });
    const antes = activeEvent(state).participants.map((p) => [p.memberId, p.queuePosition]);

    state = appStateReducer(state, { type: 'SWAP_PARTICIPANTS', memberIdA: a1, memberIdB: b1 });

    const depois = activeEvent(state).participants;
    expect(depois.find((p) => p.memberId === a1)!.teamId).toBe('B');
    expect(depois.find((p) => p.memberId === b1)!.teamId).toBe('A');
    expect(depois.map((p) => [p.memberId, p.queuePosition])).toEqual(antes);
  });

  it('RESET_GAMES_PLAYED zeroes gamesPlayed for every participant in the active event', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    expect(
      activeEvent(state).participants.filter((p) => p.teamId != null)[0].gamesPlayed
    ).toBe(1);

    state = appStateReducer(state, { type: 'RESET_GAMES_PLAYED' });
    activeEvent(state).participants.forEach((p) => expect(p.gamesPlayed).toBe(0));
  });

  it('FINISH_PELADA archives the round (finalizada) and keeps its data as history — it is no longer the active event', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A', 'B', 'C', 'D'] });
    const ids = state.members.map((m) => m.id);
    const [a1] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 2 });
    state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds: ids });
    state = appStateReducer(state, { type: 'START_MATCH_DAY' });
    state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
    state = appStateReducer(state, { type: 'LOG_MATCH_EVENT', memberId: a1, eventType: 'gol' });
    state = appStateReducer(state, { type: 'END_MATCH_TIME' });
    state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'A' });
    const finishedEventId = activeEvent(state).id;

    state = appStateReducer(state, { type: 'FINISH_PELADA' });

    // archived: excluded from getActiveEvent, but its data survives as history
    expect(getActiveEvent(state)).toBeUndefined();
    const archived = state.events.find((e) => e.id === finishedEventId)!;
    expect(archived.status).toBe('finalizada');
    expect(archived.started).toBe(false);
    expect(archived.match).toBeNull();
    expect(archived.participants).toHaveLength(4); // historical roster preserved
    // members persist with their cumulative stats intact
    expect(state.members).toHaveLength(4);
    expect(state.members.find((m) => m.id === a1)!.stats).toEqual({
      gols: 1,
      assistencias: 0,
      faltas: 0,
      desarmes: 0,
      defesasDificeis: 0,
      defesas: 0,
      dribles: 0,
    });
  });

  it('FINISH_PELADA is a no-op when there is no active pelada', () => {
    const state = appStateReducer(initialAppState, { type: 'FINISH_PELADA' });
    expect(state).toEqual(initialAppState);
  });

  it('OPEN_PELADA updates the current non-finalizada event in place (no new event created)', () => {
    let state = createPelada(initialAppState, 'Pelada dos Amigos', '', '');
    const originalEventId = activeEvent(state).id;

    state = appStateReducer(state, {
      type: 'OPEN_PELADA',
      date: '2026-08-01',
      hora: '19:00',
      local: 'Quadra Nova',
      capacidade: 20,
    });

    expect(state.events).toHaveLength(1);
    expect(activeEvent(state).id).toBe(originalEventId);
    expect(activeEvent(state).status).toBe('aberta');
    expect(activeEvent(state).date).toBe('2026-08-01');
    expect(activeEvent(state).capacidade).toBe(20);
    expect(activeEvent(state).abertaEm).toBeTruthy();
  });

  it('OPEN_PELADA creates a fresh event when the last round was already finalizada', () => {
    let state = createPelada(initialAppState);
    const firstEventId = activeEvent(state).id;
    state = appStateReducer(state, { type: 'FINISH_PELADA' });
    expect(getActiveEvent(state)).toBeUndefined();

    state = appStateReducer(state, {
      type: 'OPEN_PELADA',
      date: '2026-08-08',
      hora: '',
      local: 'Quadra B',
      capacidade: 16,
    });

    expect(state.events).toHaveLength(2);
    expect(activeEvent(state).id).not.toBe(firstEventId);
    expect(activeEvent(state).status).toBe('aberta');
    expect(activeEvent(state).local).toBe('Quadra B');
    // the finalizada one from before is untouched, still in history
    expect(state.events.find((e) => e.id === firstEventId)!.status).toBe('finalizada');
  });

  it('OPEN_PELADA syncs whatever was just marked into the pelada defaults (except date)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'OPEN_PELADA',
      date: '2026-08-08',
      hora: '20:00',
      local: 'Quadra B',
      capacidade: 16,
    });

    const pelada = state.peladas[0];
    expect(pelada.defaultHora).toBe('20:00');
    expect(pelada.defaultLocal).toBe('Quadra B');
    expect(pelada.defaultCapacidade).toBe(16);

    // Finalizar + marcar de novo com outros dados — defaults acompanham,
    // não ficam presos no primeiro valor nem voltam a zero.
    state = appStateReducer(state, { type: 'FINISH_PELADA' });
    state = appStateReducer(state, {
      type: 'OPEN_PELADA',
      date: '2026-08-15',
      hora: '19:00',
      local: 'Quadra C',
      capacidade: 20,
    });

    const updated = state.peladas[0];
    expect(updated.defaultHora).toBe('19:00');
    expect(updated.defaultLocal).toBe('Quadra C');
    expect(updated.defaultCapacidade).toBe(20);
  });

  it('persists every mensalista and goleiro setting before a round is opened', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'UPDATE_PELADA_DEFAULTS',
      mensalistaMode: true,
      mensalistaLimit: 8,
      diaristaLimit: 12,
      goleiroMode: true,
      goleiroLimit: 4,
      goleiroFixo: false,
    });

    expect(state.peladas[0]).toMatchObject({
      mensalistaMode: true,
      mensalistaLimit: 8,
      diaristaLimit: 12,
      goleiroMode: true,
      goleiroLimit: 4,
      goleiroFixo: false,
    });
  });

  it('persists contestarStatsEnabled=false (was silently dropped end-to-end until fixed)', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'UPDATE_PELADA_DEFAULTS', contestarStatsEnabled: false });
    expect(state.peladas[0].contestarStatsEnabled).toBe(false);
  });

  // The reducer used to reject the whole UPDATE_PELADA_DEFAULTS dispatch
  // once a round was open — real complaint: organizer couldn't bump the
  // goleiro limit mid-round without cancelling it first. The reducer now
  // always applies whatever the action carries; only the 4 mensalista/
  // diarista pool fields (live confirmation math for the open round) get
  // preserved, and that's done by the CALLER (AppStateContext's
  // updatePeladaDefaults resolves them to the current value before
  // dispatching) — not something a pure reducer test can exercise, since
  // the reducer trusts the action as given.
  it('applies goleiro (and other non-pool) defaults even once the pelada is open', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, {
      type: 'OPEN_PELADA',
      date: '26/07/2026',
      hora: '19:00',
      local: 'Quadra',
      capacidade: 20,
    });
    state = appStateReducer(state, {
      type: 'UPDATE_PELADA_DEFAULTS',
      goleiroMode: true,
      goleiroLimit: 6,
      goleiroFixo: false,
    });

    expect(state.peladas[0]).toMatchObject({
      goleiroMode: true,
      goleiroLimit: 6,
      goleiroFixo: false,
    });
  });

  // Times fechados (TF-01/TF-05): o empréstimo entre grupos é DEFINITIVO.
  //
  // Antes de 2026-08-21 nenhuma ação movia groupLabel, então o jogador puxado
  // jogava pelo time de destino e voltava pra fila ainda marcado com o grupo de
  // origem — o time que emprestou ficava inteiro de novo e o buraco ficava
  // grudado no mesmo time pra sempre. Este teste falha sem a mudança em
  // APPLY_GROUP_TO_TEAM.
  describe('APPLY_GROUP_TO_TEAM com borrowedMemberIds', () => {
    function stateComGrupos(): AppState {
      const participants = [
        ...Array.from({ length: 3 }, (_, i) => ({
          memberId: `g3-${i}`, status: 'confirmado' as const, presente: true, groupLabel: 3, teamId: null, queuePosition: null,
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
          memberId: `g4-${i}`, status: 'confirmado' as const, presente: true, groupLabel: 4, teamId: null, queuePosition: null,
        })),
      ];
      return {
        ...initialAppState,
        peladas: [{ id: 'p1', name: 'Pelada' }],
        activePeladaId: 'p1',
        members: participants.map((x) => ({ id: x.memberId, peladaId: 'p1', name: x.memberId })),
        events: [{ id: 'e1', peladaId: 'p1', date: '21/08/2026', local: 'Quadra', started: true, teamSize: 5, participants }],
      } as AppState;
    }

    it('quem é puxado MUDA de grupo — o empréstimo não se desfaz sozinho', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: stateComGrupos() });
      state = appStateReducer(state, {
        type: 'APPLY_GROUP_TO_TEAM',
        groupLabel: 3,
        teamId: 'A',
        borrowedMemberIds: ['g4-0', 'g4-1'],
      });

      const emCampo = activeEvent(state).participants.filter((p) => p.teamId === 'A');
      expect(emCampo).toHaveLength(5);
      // Os dois puxados agora SÃO do time 3.
      for (const id of ['g4-0', 'g4-1']) {
        expect(activeEvent(state).participants.find((p) => p.memberId === id)?.groupLabel).toBe(3);
      }
      // E o time 4 ficou com 3.
      expect(activeEvent(state).participants.filter((p) => p.groupLabel === 4)).toHaveLength(3);
    });

    it('depois de perder, os puxados continuam no novo grupo e o buraco fica no antigo', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: stateComGrupos() });
      state = appStateReducer(state, { type: 'APPLY_GROUP_TO_TEAM', groupLabel: 3, teamId: 'A', borrowedMemberIds: ['g4-0', 'g4-1'] });
      state = appStateReducer(state, { type: 'APPLY_GROUP_TO_TEAM', groupLabel: 4, teamId: 'B' });
      state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'B' });

      const time3 = activeEvent(state).participants.filter((p) => p.groupLabel === 3);
      expect(time3).toHaveLength(5);
      expect(time3.map((p) => p.memberId).sort()).toEqual(['g3-0', 'g3-1', 'g3-2', 'g4-0', 'g4-1']);
      // O time 3 perdeu e foi pra fila; o buraco agora e' do time 4.
      expect(time3.every((p) => p.queuePosition != null)).toBe(true);
      expect(activeEvent(state).participants.filter((p) => p.groupLabel === 4)).toHaveLength(3);
    });

    it('não puxa quem já está em quadra nem quem é do próprio grupo', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: stateComGrupos() });
      state = appStateReducer(state, {
        type: 'APPLY_GROUP_TO_TEAM',
        groupLabel: 3,
        teamId: 'A',
        borrowedMemberIds: ['g3-0', 'g4-0', 'g4-1'],
      });
      // g3-0 ja' era do grupo, entao nao conta como puxado: entram os 3 do
      // grupo + 2 do time 4, e nao 3 + 3.
      expect(activeEvent(state).participants.filter((p) => p.teamId === 'A')).toHaveLength(5);
      expect(activeEvent(state).participants.filter((p) => p.groupLabel === 4)).toHaveLength(3);
    });

    it('nunca passa de teamSize, mesmo pedindo mais emprestados que o necessário', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: stateComGrupos() });
      state = appStateReducer(state, {
        type: 'APPLY_GROUP_TO_TEAM',
        groupLabel: 3,
        teamId: 'A',
        borrowedMemberIds: ['g4-0', 'g4-1', 'g4-2', 'g4-3'],
      });
      expect(activeEvent(state).participants.filter((p) => p.teamId === 'A')).toHaveLength(5);
    });
  });

  // TF-11/TF-12: goleiro por espera e empate em bloco.
  describe('times fechados — goleiro e empate', () => {
    function comGoleiros(): AppState {
      const linha = Array.from({ length: 4 }, (_, i) => ({
        memberId: `g1-${i}`, status: 'confirmado' as const, presente: true, groupLabel: 1, teamId: null, queuePosition: null,
      }));
      const goleiros = [
        // Chegou CEDO, mas acabou de sair da quadra.
        { memberId: 'gk-cedo', status: 'confirmado' as const, presente: true, teamId: null, queuePosition: 5, gamesPlayed: 1, chegouEm: '2026-08-21T19:00:00Z' },
        // Chegou tarde e nunca defendeu.
        { memberId: 'gk-novo', status: 'confirmado' as const, presente: true, teamId: null, queuePosition: null, gamesPlayed: 0, chegouEm: '2026-08-21T21:00:00Z' },
      ];
      const participants = [...linha, ...goleiros];
      return {
        ...initialAppState,
        peladas: [{ id: 'p1', name: 'Pelada' }],
        activePeladaId: 'p1',
        members: participants.map((x) => ({ id: x.memberId, peladaId: 'p1', name: x.memberId })),
        events: [{ id: 'e1', peladaId: 'p1', date: '21/08/2026', local: 'Q', started: true, teamSize: 5, participants }],
      } as AppState;
    }

    it('escolhe o goleiro que nunca defendeu, e não o que chegou mais cedo', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: comGoleiros() });
      state = appStateReducer(state, {
        type: 'APPLY_GROUP_TO_TEAM',
        groupLabel: 1,
        teamId: 'A',
        goalkeeperMemberIds: ['gk-cedo', 'gk-novo'],
      });
      const pinned = activeEvent(state).participants.find((p) => p.pinned);
      expect(pinned?.memberId).toBe('gk-novo');
    });

    function empatando(): AppState {
      // Time A já estava em quadra (venceu antes): gamesPlayed maior.
      const a = Array.from({ length: 3 }, (_, i) => ({
        memberId: `a-${i}`, status: 'confirmado' as const, presente: true, teamId: 'A' as const, groupLabel: 1, gamesPlayed: 3,
      }));
      const b = Array.from({ length: 3 }, (_, i) => ({
        memberId: `b-${i}`, status: 'confirmado' as const, presente: true, teamId: 'B' as const, groupLabel: 2, gamesPlayed: 1,
      }));
      const participants = [a[0], b[0], a[1], b[1], a[2], b[2]]; // intercalados de proposito
      return {
        ...initialAppState,
        peladas: [{ id: 'p1', name: 'Pelada' }],
        activePeladaId: 'p1',
        members: participants.map((x) => ({ id: x.memberId, peladaId: 'p1', name: x.memberId })),
        events: [{ id: 'e1', peladaId: 'p1', date: '21/08/2026', local: 'Q', started: true, teamSize: 3, participants }],
      } as AppState;
    }

    it('empate manda os dois times em BLOCO, sem intercalar', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: empatando() });
      state = appStateReducer(state, { type: 'RECORD_TIE' });
      const posicoes = activeEvent(state).participants;
      const posB = posicoes.filter((p) => p.memberId.startsWith('b-')).map((p) => p.queuePosition!);
      const posA = posicoes.filter((p) => p.memberId.startsWith('a-')).map((p) => p.queuePosition!);
      // Time B (jogou menos) volta antes, e cada bloco e' contiguo.
      expect(Math.max(...posB)).toBeLessThan(Math.min(...posA));
    });

    it('empate: quem jogou menos volta antes, mesmo tendo entrado depois', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: empatando() });
      state = appStateReducer(state, { type: 'RECORD_TIE' });
      const primeiro = activeEvent(state).participants
        .slice()
        .sort((x, y) => (x.queuePosition ?? 0) - (y.queuePosition ?? 0))[0];
      expect(primeiro.memberId.startsWith('b-')).toBe(true);
    });

    // TF-13 — reordenar a fila na mao. A fila e' derivada de queuePosition,
    // entao reordenar e' reescrever esses numeros.
    function filaDeTimes(): AppState {
      const participants = [
        // T1 e T2 esperando, T1 saiu antes (posicao menor).
        { memberId: 't1-a', status: 'confirmado' as const, presente: true, teamId: null, groupLabel: 1, queuePosition: 0 },
        { memberId: 't1-b', status: 'confirmado' as const, presente: true, teamId: null, groupLabel: 1, queuePosition: 1 },
        { memberId: 't2-a', status: 'confirmado' as const, presente: true, teamId: null, groupLabel: 2, queuePosition: 2 },
        { memberId: 't2-b', status: 'confirmado' as const, presente: true, teamId: null, groupLabel: 2, queuePosition: 3 },
        // T3 em quadra — nao esta' na fila.
        { memberId: 't3-a', status: 'confirmado' as const, presente: true, teamId: 'A' as const, groupLabel: 3, queuePosition: null },
      ];
      return {
        ...initialAppState,
        peladas: [{ id: 'p1', name: 'Pelada' }],
        activePeladaId: 'p1',
        members: participants.map((x) => ({ id: x.memberId, peladaId: 'p1', name: x.memberId })),
        events: [{ id: 'e1', peladaId: 'p1', date: '21/08/2026', local: 'Q', started: true, teamSize: 2, participants }],
      } as AppState;
    }

    it('REORDER_TEAM_QUEUE inverte a ordem da fila de times', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: filaDeTimes() });
      state = appStateReducer(state, { type: 'REORDER_TEAM_QUEUE', orderedGroupLabels: [2, 1] });
      const participants = activeEvent(state).participants;
      const pos = (id: string) => participants.find((p) => p.memberId === id)!.queuePosition!;
      expect(Math.max(pos('t2-a'), pos('t2-b'))).toBeLessThan(Math.min(pos('t1-a'), pos('t1-b')));
      expect(teamQueueOrder(participants).map((e) => e.groupLabel)).toEqual([2, 1]);
    });

    it('REORDER_TEAM_QUEUE nao toca em time que esta em quadra', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: filaDeTimes() });
      state = appStateReducer(state, { type: 'REORDER_TEAM_QUEUE', orderedGroupLabels: [3, 2, 1] });
      const emQuadra = activeEvent(state).participants.find((p) => p.memberId === 't3-a')!;
      expect(emQuadra.queuePosition).toBeNull();
      expect(emQuadra.teamId).toBe('A');
    });

    // Quem esta jogando ainda vai receber posicao ao perder — e tem que cair
    // ATRAS de quem ja' espera, senao reordenar furaria a fila.
    it('REORDER_TEAM_QUEUE deixa quem perde depois atras da fila reordenada', () => {
      let state = appStateReducer(initialAppState, { type: 'HYDRATE', state: filaDeTimes() });
      state = appStateReducer(state, { type: 'REORDER_TEAM_QUEUE', orderedGroupLabels: [2, 1] });
      const participants = activeEvent(state).participants;
      const maiorDaFila = Math.max(...participants.map((p) => p.queuePosition ?? -1));
      state = appStateReducer(state, { type: 'RECORD_RESULT', winnerTeamId: 'B' });
      const perdedor = activeEvent(state).participants.find((p) => p.memberId === 't3-a')!;
      expect(perdedor.queuePosition!).toBeGreaterThan(maiorDaFila);
    });
  });

  // Ja' houve config sumindo em silencio aqui (contestarStatsEnabled). O modo
  // de times decide qual motor de partida roda, entao perde-lo devolveria a
  // pelada pro sorteio sem ninguem entender por que.
  it('persiste modoTimes = fechados', () => {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'UPDATE_PELADA_DEFAULTS', modoTimes: 'fechados' });
    expect(state.peladas[0].modoTimes).toBe('fechados');
  });

  it('pelada nova nasce em sorteio — TF-02, ninguem muda de comportamento sem pedir', () => {
    const state = createPelada(initialAppState);
    expect(state.peladas[0].modoTimes ?? 'sorteio').toBe('sorteio');
  });
});

/**
 * Rodada cheia, com o reducer de verdade e o mesmo pipeline de ordenação que o
 * app usa (`orderForDraw`).
 *
 * O teste de fogo de 22/08/2026 terminou com 5 jogadores em 4 partidas de 4 e
 * 3 jogadores em zero, com 26 presentes. Esta simulação é o piso que impede
 * aquele desenho de voltar sem ninguém notar.
 *
 * Ver `.specs/features/sorteio-espera-preservada/spec.md`.
 */
describe('simulação — 26 presentes, 12 partidas, classificação ligada', () => {
  it('ninguém encalha: todo mundo joga, e a diferença entre extremos é pequena', () => {
    let state = createPelada(initialAppState);
    const nomes = Array.from({ length: 26 }, (_, i) => `J${i}`);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: nomes });
    const ids = state.members.map((m) => m.id);
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 6 });

    // Notas espalhadas de 1 a 5, como a classificação real da pelada.
    const ratings = new Map(ids.map((id, i) => [id, (i % 5) + 1]));
    // Ordem de chegada distinta pra que a prioridade seja determinística.
    state = appStateReducer(state, { type: 'REORDER_CHEGADA', orderedMemberIds: ids });

    for (let partida = 0; partida < 12; partida += 1) {
      const participantes = activeEvent(state).participants;
      const elegiveis = participantes.filter((p) => p.teamId == null && !p.foraDaRotacao);
      // Mesmo predicado de `AppStateContext.drawTeams`: equilíbrio só quando os
      // dois times são montados juntos.
      const balanceable = !participantes.some((p) => p.teamId != null);
      const orderedMemberIds = orderForDraw(elegiveis, {
        ratings,
        slotsPerTeam: 6,
        balanceable,
      });
      state = appStateReducer(state, { type: 'DRAW_TEAMS', orderedMemberIds });
      state = appStateReducer(state, { type: 'START_MATCH', durationSeconds: 600 });
      // Alterna o vencedor pra que nenhum time se instale na quadra — o que
      // este teste mede é a rotação, não quem ganha.
      state = appStateReducer(state, {
        type: 'RECORD_RESULT',
        winnerTeamId: partida % 2 === 0 ? 'A' : 'B',
      });
    }

    const jogos = activeEvent(state).participants.map((p) => p.gamesPlayed ?? 0);
    const min = Math.min(...jogos);
    const max = Math.max(...jogos);
    // 12 partidas × 12 vagas = 144 vagas para 26 jogadores. Ninguém pode ficar
    // de fora a rodada inteira, e o campeão que fica na quadra pode abrir no
    // máximo uma partida de vantagem sobre quem menos jogou.
    expect(min).toBeGreaterThan(0);
    expect(max - min).toBeLessThanOrEqual(2);
  });
});

// Vaga do gol aberta (decisão do dono, 29/08): quem tapa o buraco pode vir da
// fila OU do outro time em quadra — e o `ASSIGN_PARTICIPANT_TO_TEAM` só aceita
// quem está sem time.
describe('MOVE_PARTICIPANT_TO_TEAM', () => {
  function comVagaDeGol() {
    let state = createPelada(initialAppState);
    state = appStateReducer(state, { type: 'ADD_PARTICIPANTS', names: ['A1', 'A2', 'B1', 'B2', 'GK'] });
    const ids = state.members.map((m) => m.id);
    const [a1, a2, b1, b2, gk] = ids;
    state = appStateReducer(state, { type: 'SET_TEAM_SIZE', teamSize: 3 });
    // Mover exige presença — é gente em quadra, não lista de confirmados.
    for (const id of ids) state = appStateReducer(state, { type: 'TOGGLE_PRESENTE', memberId: id });
    // GK está marcado como goleiro da pelada mas não entra no sorteio: os dois
    // times saem com 2 de 3, e a terceira vaga é a do gol.
    state = appStateReducer(state, {
      type: 'DRAW_TEAMS',
      orderedMemberIds: [a1, a2, b1, b2],
      goalkeeperMemberIds: [gk],
    });
    return { state, a1, a2, b1, b2, gk };
  }

  it('põe alguém da fila na vaga do gol, carimbado como goleiro', () => {
    const { state: inicial, gk } = comVagaDeGol();
    const state = appStateReducer(inicial, {
      type: 'MOVE_PARTICIPANT_TO_TEAM',
      memberId: gk,
      teamId: 'A',
      asGoalkeeper: true,
    });
    const p = activeEvent(state).participants.find((x) => x.memberId === gk)!;
    expect(p.teamId).toBe('A');
    expect(p.pinned).toBe(true);
  });

  it('traz alguém do OUTRO time em quadra — o caso que o assign antigo recusava', () => {
    const { state: inicial, b1 } = comVagaDeGol();
    const state = appStateReducer(inicial, {
      type: 'MOVE_PARTICIPANT_TO_TEAM',
      memberId: b1,
      teamId: 'A',
      asGoalkeeper: true,
    });
    const participants = activeEvent(state).participants;
    expect(participants.find((x) => x.memberId === b1)!.teamId).toBe('A');
    // E o time de origem fica com um a menos, sem ninguém duplicado.
    expect(participants.filter((x) => x.teamId === 'B')).toHaveLength(1);
    expect(participants.filter((x) => x.teamId === 'A')).toHaveLength(3);
  });

  it('recusa quando o time de destino já está cheio', () => {
    const { state: inicial, gk, b1 } = comVagaDeGol();
    // Fecha a vaga do Time A primeiro.
    let state = appStateReducer(inicial, {
      type: 'MOVE_PARTICIPANT_TO_TEAM',
      memberId: gk,
      teamId: 'A',
      asGoalkeeper: true,
    });
    const antes = activeEvent(state);
    state = appStateReducer(state, { type: 'MOVE_PARTICIPANT_TO_TEAM', memberId: b1, teamId: 'A' });
    expect(activeEvent(state)).toEqual(antes);
  });

  it('não carimba um segundo goleiro num time que já tem um', () => {
    const { state: inicial, gk, b1 } = comVagaDeGol();
    let state = appStateReducer(inicial, {
      type: 'MOVE_PARTICIPANT_TO_TEAM',
      memberId: gk,
      teamId: 'B',
      asGoalkeeper: true,
    });
    // O Time B agora tem goleiro e ficou cheio (2 + o gk = 3); tira um pra
    // abrir espaço e tenta pôr outro "de goleiro".
    state = appStateReducer(state, { type: 'MOVE_PARTICIPANT_TO_TEAM', memberId: b1, teamId: 'A' });
    state = appStateReducer(state, {
      type: 'MOVE_PARTICIPANT_TO_TEAM',
      memberId: b1,
      teamId: 'B',
      asGoalkeeper: true,
    });
    const timeB = activeEvent(state).participants.filter((p) => p.teamId === 'B');
    expect(timeB.filter((p) => p.pinned)).toHaveLength(1);
    expect(timeB.find((p) => p.memberId === gk)!.pinned).toBe(true);
  });

  it('não move quem não está presente nem quem saiu da rodada', () => {
    const { state: inicial, gk } = comVagaDeGol();
    // Desmarca a presença do GK — ele deixa de ser gente em quadra.
    let state = appStateReducer(inicial, { type: 'TOGGLE_PRESENTE', memberId: gk });
    const antes = activeEvent(state);
    state = appStateReducer(state, { type: 'MOVE_PARTICIPANT_TO_TEAM', memberId: gk, teamId: 'A' });
    expect(activeEvent(state)).toEqual(antes);
  });
});
