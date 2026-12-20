import {
  brToISO,
  currentSeason,
  isoToBR,
  findConflicts,
  futureSeasons,
  pastSeasons,
  periodCutRange,
  plural,
  proposeSeasons,
  seasonErrorMessage,
  validateDrafts,
  type Season,
} from './seasonCalendar';

const season = (id: string, startsOn: string, endsOn: string | null, name = id): Season => ({
  id,
  peladaId: 'p1',
  name,
  startsOn,
  endsOn,
  status: 'active',
  endedAt: null,
  summary: null,
});

describe('proposeSeasons', () => {
  it('divide o ano em duas metades sem buraco entre elas', () => {
    const drafts = proposeSeasons(2, '2026-01-01');
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({ startsOn: '2026-01-01', endsOn: '2026-06-30' });
    expect(drafts[1]).toMatchObject({ startsOn: '2026-07-01', endsOn: '2026-12-31' });
    expect(drafts[0].name).toBe('1º semestre 2026');
  });

  it('divide em três quadrimestres', () => {
    const drafts = proposeSeasons(3, '2026-01-01');
    expect(drafts.map((d) => d.startsOn)).toEqual(['2026-01-01', '2026-05-01', '2026-09-01']);
    expect(drafts[2].endsOn).toBe('2026-12-31');
    expect(drafts[1].name).toBe('2º quadrimestre 2026');
  });

  it('distribui a sobra quando 12 não divide por igual', () => {
    const drafts = proposeSeasons(5, '2026-01-01');
    expect(drafts).toHaveLength(5);
    // Nenhuma temporada pode ficar sem dono do período: a última fecha o ciclo.
    expect(drafts[0].startsOn).toBe('2026-01-01');
    expect(drafts[4].endsOn).toBe('2026-12-31');
    for (let i = 1; i < drafts.length; i += 1) {
      const previousEnd = new Date(`${drafts[i - 1].endsOn}T00:00:00.000Z`);
      const currentStart = new Date(`${drafts[i].startsOn}T00:00:00.000Z`);
      expect(currentStart.getTime() - previousEnd.getTime()).toBe(86400000);
    }
  });

  it('começa no meio do mês sem vazar pro mês seguinte', () => {
    const drafts = proposeSeasons(2, '2026-01-31');
    // 31/01 + 6 meses cai em 31/07; a primeira precisa fechar em 30/07.
    expect(drafts[0]).toMatchObject({ startsOn: '2026-01-31', endsOn: '2026-07-30' });
    expect(drafts[1].startsOn).toBe('2026-07-31');
  });

  it('encurta pro último dia do mês quando o dia não existe no destino', () => {
    // 31/12 + 2 meses não é 31/02. Vazar pra 02/03 ou 03/03 abriria buraco no
    // calendário; o certo é grudar no último dia de fevereiro.
    const drafts = proposeSeasons(6, '2025-12-31');
    expect(drafts[1].startsOn).toBe('2026-02-28');
    expect(drafts[0].endsOn).toBe('2026-02-27');
  });

  it('atravessa o fim do ano', () => {
    const drafts = proposeSeasons(2, '2026-09-01');
    expect(drafts[1]).toMatchObject({ startsOn: '2027-03-01', endsOn: '2027-08-31' });
  });

  it('cobre 29 de fevereiro em ano bissexto', () => {
    const drafts = proposeSeasons(4, '2024-02-29');
    expect(drafts[0].startsOn).toBe('2024-02-29');
    expect(drafts[3].endsOn).toBe('2025-02-27');
  });

  it('recusa quantidade fora da faixa', () => {
    expect(() => proposeSeasons(1, '2026-01-01')).toThrow();
    expect(() => proposeSeasons(7, '2026-01-01')).toThrow();
  });
});

describe('findConflicts', () => {
  it('acusa sobreposição com temporada existente', () => {
    const conflicts = findConflicts(proposeSeasons(2, '2026-01-01'), [
      season('s1', '2026-05-01', '2026-08-31', 'Meio de 2026'),
    ]);
    expect(conflicts).toHaveLength(2);
    expect(conflicts[0].existingName).toBe('Meio de 2026');
  });

  it('trata temporada legada sem data de fim como aberta pra sempre', () => {
    const conflicts = findConflicts(proposeSeasons(2, '2026-01-01'), [
      season('legacy', '2025-01-01', null, 'Temporada atual'),
    ]);
    expect(conflicts).toHaveLength(2);
  });

  it('não acusa nada quando os períodos não se tocam', () => {
    expect(findConflicts(proposeSeasons(2, '2026-01-01'), [season('s1', '2025-01-01', '2025-12-31')])).toEqual([]);
  });
});

describe('validateDrafts', () => {
  it('aprova a proposta do assistente', () => {
    expect(validateDrafts(proposeSeasons(3, '2026-01-01'))).toBeNull();
  });

  it('recusa nome vazio, período invertido e nome repetido', () => {
    expect(validateDrafts([{ name: '  ', startsOn: '2026-01-01', endsOn: '2026-06-30' }])).toMatch(/nome/i);
    expect(validateDrafts([{ name: 'T1', startsOn: '2026-06-30', endsOn: '2026-01-01' }])).toMatch(/antes de começar/);
    expect(
      validateDrafts([
        { name: 'T1', startsOn: '2026-01-01', endsOn: '2026-06-30' },
        { name: 't1', startsOn: '2026-07-01', endsOn: '2026-12-31' },
      ])
    ).toMatch(/mesmo nome/);
  });

  it('recusa duas temporadas pegando os mesmos dias', () => {
    expect(
      validateDrafts([
        { name: 'T1', startsOn: '2026-01-01', endsOn: '2026-07-31' },
        { name: 'T2', startsOn: '2026-07-01', endsOn: '2026-12-31' },
      ])
    ).toMatch(/mesmos dias/);
  });
});

describe('recortes derivados da data', () => {
  const calendario = [
    season('s1', '2026-01-01', '2026-04-30'),
    season('s2', '2026-05-01', '2026-08-31'),
    season('s3', '2026-09-01', '2026-12-31'),
  ];

  it('acha a corrente pela data de hoje, sem olhar status', () => {
    expect(currentSeason(calendario, '2026-06-15')?.id).toBe('s2');
    expect(currentSeason(calendario, '2026-05-01')?.id).toBe('s2');
    expect(currentSeason(calendario, '2026-04-30')?.id).toBe('s1');
  });

  it('devolve null quando hoje está fora do calendário', () => {
    expect(currentSeason(calendario, '2027-01-01')).toBeNull();
    expect(currentSeason([], '2026-06-15')).toBeNull();
  });

  it('considera corrente a temporada legada sem data de fim', () => {
    expect(currentSeason([season('legacy', '2025-01-01', null)], '2026-06-15')?.id).toBe('legacy');
  });

  it('separa passadas e futuras', () => {
    expect(pastSeasons(calendario, '2026-06-15').map((s) => s.id)).toEqual(['s1']);
    expect(futureSeasons(calendario, '2026-06-15').map((s) => s.id)).toEqual(['s3']);
  });

  it('temporada encerrada nunca é a corrente, mesmo cobrindo hoje', () => {
    // Acontece quando a diretoria encerra antes da data: o fim vira hoje, e
    // hoje continua dentro dela até virar a meia-noite. Congelada não pode
    // receber rodada nova nem aparecer como "a de agora".
    const encerradaHoje = { ...season('s4', '2026-08-16', '2026-08-16'), status: 'finished' as const };
    expect(currentSeason([encerradaHoje], '2026-08-16')).toBeNull();
    expect(pastSeasons([encerradaHoje], '2026-08-16').map((s) => s.id)).toEqual(['s4']);
    expect(futureSeasons([encerradaHoje], '2026-08-16')).toEqual([]);
  });
});

describe('periodCutRange', () => {
  const corrente = season('atual', '2026-06-01', null);
  const passada = season('p1', '2026-01-01', '2026-04-30');

  it('temporada inteira não recorta nada — deixa a RPC usar só o season_id', () => {
    expect(periodCutRange(corrente, 'all', '2026-08-16')).toEqual({});
  });

  it('corta a partir de hoje numa temporada corrente', () => {
    expect(periodCutRange(corrente, 'week', '2026-08-16')).toEqual({ since: '2026-08-09', until: '2026-08-16' });
  });

  it('corta a partir do FIM da temporada, não de hoje, numa passada', () => {
    expect(periodCutRange(passada, 'month', '2026-08-16')).toEqual({ since: '2026-03-30', until: '2026-04-30' });
  });

  it('trava no início da temporada quando o corte passaria antes dela começar', () => {
    const curta = season('curta', '2026-04-01', '2026-04-30');
    expect(periodCutRange(curta, 'threeMonths', '2026-08-16')).toEqual({ since: '2026-04-01', until: '2026-04-30' });
  });
});

describe('plural', () => {
  it('não escreve "1 gols"', () => {
    expect(plural(1, 'gol', 'gols')).toBe('1 gol');
    expect(plural(0, 'gol', 'gols')).toBe('0 gols');
    expect(plural(3, 'rodada', 'rodadas')).toBe('3 rodadas');
  });
});

describe('conversão de data digitada', () => {
  it('vai e volta entre DD/MM/AAAA e ISO', () => {
    expect(brToISO('01/03/2026')).toBe('2026-03-01');
    expect(isoToBR('2026-03-01')).toBe('01/03/2026');
  });

  it('recusa data que não existe em vez de rolar pro mês seguinte', () => {
    expect(brToISO('31/02/2026')).toBeNull();
    expect(brToISO('29/02/2025')).toBeNull();
    expect(brToISO('29/02/2024')).toBe('2024-02-29');
  });

  it('recusa formato incompleto', () => {
    expect(brToISO('1/3/2026')).toBeNull();
    expect(brToISO('2026-03-01')).toBeNull();
    expect(brToISO('')).toBeNull();
  });
});

describe('seasonErrorMessage', () => {
  it('traduz nome duplicado', () => {
    expect(seasonErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint' })).toMatch(
      /Já existe uma temporada com esse nome/
    );
  });

  it('repassa a mensagem do trigger, que já nomeia a temporada conflitante', () => {
    const message = 'O período escolhido se sobrepõe à temporada "1º semestre 2026".';
    expect(seasonErrorMessage({ message })).toBe(message);
  });

  it('não mascara erro desconhecido', () => {
    expect(seasonErrorMessage({ message: 'fetch failed' })).toBe('fetch failed');
    expect(seasonErrorMessage(null)).toBeNull();
  });
});
