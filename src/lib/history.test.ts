import { computeStatTitles, computeTitles, computeTribunalScore, semEstatisticas } from './history';
import type { HistoryParticipant, VetoCount, VoteAverage } from '@/src/state/types';

const participant = (memberId: string, name: string): HistoryParticipant => ({
  memberId,
  name,
  golsDia: 0,
  assistenciasDia: 0,
  faltasDia: 0,
  desarmesDia: 0,
  defesasDificeisDia: 0,
  vitoriasDia: 0,
  empatesDia: 0,
  derrotasDia: 0,
});

const average = (rateeMemberId: string, avgStars: number, voteCount: number): VoteAverage => ({
  historyId: 'h1',
  rateeMemberId,
  avgStars,
  voteCount,
});

const veto = (rateeMemberId: string, vetoCount: number): VetoCount => ({
  historyId: 'h1',
  rateeMemberId,
  vetoCount,
});

describe('computeTribunalScore', () => {
  it('weighs vitória=3, empate=1, gol=2, and assistência/desarme/defesa difícil=1 each', () => {
    expect(
      computeTribunalScore({
        ...participant('a', 'A'),
        vitoriasDia: 2,
        empatesDia: 1,
        golsDia: 3,
        assistenciasDia: 2,
        desarmesDia: 1,
        defesasDificeisDia: 1,
      })
    ).toBe(2 * 3 + 1 * 1 + 3 * 2 + 2 * 1 + 1 * 1 + 1 * 1);
  });

  it('is 0 for someone with no wins/draws/stats', () => {
    expect(computeTribunalScore(participant('a', 'A'))).toBe(0);
  });
});

describe('computeTitles', () => {
  it('melhorVotado exige MIN_VOTES_FOR_TITLE, mas pereba se contenta com menos', () => {
    const result = computeTitles(
      [participant('a', 'A'), participant('b', 'B')],
      [average('a', 5, 2), average('b', 1, 1)]
    );
    expect(result.melhorVotado).toBeNull();
    // Pereba não exige MIN_VOTES_FOR_TITLE — só 1 voto já é suficiente pra
    // ele entrar na conta, então aqui ele NÃO fica nulo, diferente dos outros
    // dois títulos.
    expect(result.pereba?.memberId).toBe('b');
  });

  it('picks the highest rated eligible player, and o pior da votação é o pereba', () => {
    const result = computeTitles(
      [participant('a', 'A'), participant('b', 'B'), participant('c', 'C')],
      [average('a', 4.5, 3), average('b', 2.0, 4), average('c', 1.0, 3)]
    );
    expect(result.melhorVotado?.memberId).toBe('a');
    expect(result.pereba?.memberId).toBe('c');
  });

  it('não coroa e enterra a mesma pessoa quando ela é a única avaliada', () => {
    const result = computeTitles([participant('only', 'Only')], [average('only', 3, 3)]);
    expect(result.melhorVotado?.memberId).toBe('only');
    // Com uma pessoa só não há "pior": ela apareceria como MVP e Pereba no
    // mesmo cartão, lado a lado.
    expect(result.pereba).toBeNull();
  });

  it('quem é MVP não é Pereba na mesma rodada, mesmo com pouca gente votando', () => {
    // A tem 3 votos (vira MVP); B tem 1 voto e nota pior. Sem a guarda, o A
    // poderia liderar os dois lados quando o B nem entrasse na conta.
    const result = computeTitles(
      [participant('a', 'A'), participant('b', 'B')],
      [average('a', 5, 3), average('b', 1, 1)]
    );
    expect(result.melhorVotado?.memberId).toBe('a');
    expect(result.pereba?.memberId).toBe('b');
  });

  it('excludes below-threshold players from titles even with a strong average', () => {
    const result = computeTitles(
      [participant('a', 'A'), participant('b', 'B')],
      [average('a', 5, 3), average('b', 5, 2)]
    );
    expect(result.melhorVotado?.memberId).toBe('a');
  });

  it('pereba soma nota baixa + veto — e o veto desempata quem tem a mesma nota', () => {
    const result = computeTitles(
      [participant('a', 'A'), participant('b', 'B'), participant('c', 'C')],
      [average('a', 3, 3), average('b', 3, 3), average('c', 3, 3)],
      [veto('b', 2)]
    );
    expect(result.pereba?.memberId).toBe('b');
  });

  it('pereba NÃO olha o que aconteceu em campo (07/09: um título ruim por lado)', () => {
    // A fez 3 gols e B nenhum, mas os dois têm a mesma nota e nenhum veto:
    // pelo lado da VOTAÇÃO eles estão empatados, então ninguém é pereba. Quem
    // cobra o campo é o Bola Murcha, do outro lado.
    const result = computeTitles(
      [
        { ...participant('a', 'A'), golsDia: 3 },
        { ...participant('b', 'B'), golsDia: 0 },
      ],
      [average('a', 3, 3), average('b', 3, 3)]
    );
    expect(result.pereba).toBeNull();
  });

  it('pereba exige pelo menos 1 voto — veto sozinho não basta', () => {
    const result = computeTitles([participant('a', 'A'), participant('b', 'B')], [], [veto('a', 5)]);
    expect(result.pereba).toBeNull();
  });

  it('pereba aceita 1 único voto, piso bem mais baixo que melhorVotado/bagre', () => {
    const result = computeTitles(
      [participant('a', 'A'), participant('b', 'B')],
      [average('a', 5, 1), average('b', 1, 1)]
    );
    expect(result.pereba?.memberId).toBe('b');
    // melhorVotado não existe aqui — precisa de MIN_VOTES_FOR_TITLE.
    expect(result.melhorVotado).toBeNull();
  });
});

describe('empate na média', () => {
  it('o MVP é o primeiro da lista — mesmo desempate por nome', () => {
    // Pego em campo em 27/08: todos empatados em 8,26; a lista mostrava
    // "1 Baiano" e a estrela de MVP caía no Kaio, quatro linhas abaixo.
    const participantes = [
      { memberId: 'zzz-uuid', name: 'Baiano' },
      { memberId: 'aaa-uuid', name: 'Kaio' },
      { memberId: 'mmm-uuid', name: 'Wesley' },
    ] as Parameters<typeof computeTitles>[0];
    const medias = participantes.map((p) => ({
      rateeMemberId: p.memberId,
      avgStars: 4.13,
      voteCount: 8,
    })) as Parameters<typeof computeTitles>[1];

    const { melhorVotado } = computeTitles(participantes, medias);
    // Mesma ordenação da lista do Resumo: média, depois nome.
    const primeiroDaLista = [...participantes].sort((a, b) => a.name.localeCompare(b.name))[0];
    expect(melhorVotado?.name).toBe(primeiroDaLista.name);
  });
});

describe('computeStatTitles', () => {
  const comNumeros = (memberId: string, name: string, n: Partial<HistoryParticipant>): HistoryParticipant => ({
    ...participant(memberId, name),
    ...n,
  });

  it('separa o campeão de PONTOS do melhor votado — são contas diferentes', () => {
    const jogadores = [
      comNumeros('a', 'A', { golsDia: 3, vitoriasDia: 2 }),
      comNumeros('b', 'B', { golsDia: 0 }),
    ];
    // B é o mais votado; A é quem pontuou. Os dois títulos NÃO se encostam.
    const votacao = computeTitles(jogadores, [average('a', 2, 3), average('b', 5, 3)]);
    const stats = computeStatTitles(jogadores);
    expect(votacao.melhorVotado?.memberId).toBe('b');
    expect(stats.campeao?.participant.memberId).toBe('a');
    expect(stats.campeao?.count).toBe(3 * 2 + 2 * 3);
  });

  it('dá cada título a quem tem o número, e mostra o número certo', () => {
    const stats = computeStatTitles([
      comNumeros('a', 'A', { golsDia: 2 }),
      comNumeros('b', 'B', { assistenciasDia: 3 }),
      comNumeros('c', 'C', { desarmesDia: 4 }),
      comNumeros('d', 'D', { driblesDia: 5 }),
    ]);
    expect(stats.artilheiro?.participant.memberId).toBe('a');
    expect(stats.artilheiro?.count).toBe(2);
    expect(stats.garcom?.participant.memberId).toBe('b');
    expect(stats.xerife?.participant.memberId).toBe('c');
    expect(stats.bruxo?.participant.memberId).toBe('d');
  });

  it('Paredão escolhe pela defesa difícil valendo 2, mas mostra o total de defesas', () => {
    const stats = computeStatTitles([
      // A fez mais defesas no total; B fez menos, porém difíceis.
      comNumeros('a', 'A', { defesasDia: 5, defesasDificeisDia: 0 }),
      comNumeros('b', 'B', { defesasDia: 2, defesasDificeisDia: 3 }),
    ]);
    expect(stats.paredao?.participant.memberId).toBe('b');
    expect(stats.paredao?.count).toBe(5); // 2 normais + 3 difíceis, o que ele sentiu ter feito
  });

  it('sem número nenhum, não inventa título', () => {
    const stats = computeStatTitles([participant('a', 'A'), participant('b', 'B')]);
    expect(stats.campeao).toBeNull();
    expect(stats.artilheiro).toBeNull();
    expect(stats.bolaMurcha).toBeNull();
    expect(semEstatisticas(stats)).toBe(true);
  });

  it('ninguém é lanterna quando todo mundo empatou em pontos', () => {
    const stats = computeStatTitles([
      comNumeros('a', 'A', { golsDia: 1 }),
      comNumeros('b', 'B', { golsDia: 1 }),
    ]);
    expect(stats.campeao?.participant.memberId).toBe('a');
    expect(stats.bolaMurcha).toBeNull();
  });

  it('empate no número desempata por nome, igual ao resto do Tribunal', () => {
    const stats = computeStatTitles([
      comNumeros('zzz', 'Baiano', { golsDia: 2 }),
      comNumeros('aaa', 'Kaio', { golsDia: 2 }),
    ]);
    expect(stats.artilheiro?.participant.name).toBe('Baiano');
  });
});

describe('um título ruim por lado (07/09/2026)', () => {
  it('Pereba é da votação e Bola Murcha é das estatísticas — podem ser pessoas diferentes', () => {
    const jogadores = [
      { ...participant('a', 'A'), golsDia: 3, vitoriasDia: 1 },
      { ...participant('b', 'B'), golsDia: 0 },
    ];
    // A joga bem e é mal avaliado; B não faz nada em campo e é bem avaliado.
    const votacao = computeTitles(jogadores, [average('a', 1, 3), average('b', 5, 3)]);
    const stats = computeStatTitles(jogadores);
    expect(votacao.pereba?.memberId).toBe('a');
    expect(stats.bolaMurcha?.participant.memberId).toBe('b');
  });
});
