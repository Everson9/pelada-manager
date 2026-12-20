import { teamBalance, levelFor } from './teamBalance';

const notas = (entries: [string, number][]) => new Map(entries);
const time = (prefixo: string, n: number) => Array.from({ length: n }, (_, i) => `${prefixo}${i}`);

describe('teamBalance', () => {
  it('times iguais dão empate exato, sem favorecido', () => {
    const ratings = notas([
      ['a0', 4], ['a1', 3], ['a2', 2],
      ['b0', 4], ['b1', 3], ['b2', 2],
    ]);
    const r = teamBalance(time('a', 3), time('b', 3), ratings)!;
    expect(r.difference).toBe(0);
    expect(r.level).toBe('equilibrado');
    expect(r.favors).toBeNull();
  });

  it('diz de quem é a vantagem', () => {
    const ratings = notas([
      ['a0', 5], ['a1', 5],
      ['b0', 1], ['b1', 1],
    ]);
    const r = teamBalance(time('a', 2), time('b', 2), ratings)!;
    expect(r.favors).toBe('A');
    expect(r.level).toBe('desbalanceado');
  });

  // O motivo de a conta ser por MÉDIA e não por soma: a mesma troca pesa
  // diferente conforme o tamanho do time.
  it('a mesma troca de 5★ por 3★ é mais grave num 3x3 do que num 7x7', () => {
    const montar = (n: number) => {
      const entries: [string, number][] = [];
      for (let i = 0; i < n; i += 1) entries.push([`a${i}`, i === 0 ? 5 : 3]);
      for (let i = 0; i < n; i += 1) entries.push([`b${i}`, 3]);
      return notas(entries);
    };
    const pequeno = teamBalance(time('a', 3), time('b', 3), montar(3))!;
    const grande = teamBalance(time('a', 7), time('b', 7), montar(7))!;
    expect(pequeno.difference).toBeGreaterThan(grande.difference);
    expect(pequeno.level).toBe('leve');
    expect(grande.level).toBe('equilibrado');
  });

  it('ninguém com nota não produz veredito nenhum', () => {
    expect(teamBalance(time('a', 5), time('b', 5), new Map())).toBeNull();
  });

  it('conta quantos estão sem nota em vez de escondê-los na média', () => {
    const ratings = notas([['a0', 5], ['a1', 4], ['b0', 1], ['b1', 2], ['b2', 3]]);
    const r = teamBalance(['a0', 'a1', 'a2'], ['b0', 'b1', 'b2'], ratings)!;
    expect(r.unrated).toBe(1);
    // a2 entra como 3, igual `balanceOrder` faz — o número é honesto, o que
    // não pode faltar é o aviso de que ele foi presumido.
    expect(r.averageA).toBe(4);
    expect(r.averageB).toBe(2);
    expect(r.level).toBe('desbalanceado');
  });

  // O caso que o dono levantou: e se quase ninguém tiver sido classificado?
  it('classificação rala não mostra nada — nem as médias', () => {
    // Sem o piso, isto sairia como "Equilibrado" em verde sobre doze pessoas
    // das quais onze ninguém conferiu. E as médias cruas também não salvam:
    // seriam quase todas o `NOTA_PADRAO`, invenção com cara de medida.
    expect(teamBalance(time('a', 6), time('b', 6), notas([['a0', 5]]))).toBeNull();
  });

  // Achado da revisão pré-deploy: `media([])` devolve 0, então o time que
  // venceu e ficou sozinho em quadra estampava "3,6 ★ vs 0,0 ★" contra ninguém.
  it('um lado vazio não é comparação — não renderiza', () => {
    const ratings = notas([['a0', 4], ['a1', 4], ['a2', 3]]);
    expect(teamBalance(time('a', 3), [], ratings)).toBeNull();
    expect(teamBalance([], time('a', 3), ratings)).toBeNull();
  });

  it('passando da metade classificada, o veredito volta', () => {
    const ratings = notas([
      ['a0', 5], ['a1', 5], ['a2', 5], ['a3', 5],
      ['b0', 1], ['b1', 1], ['b2', 1],
    ]);
    const r = teamBalance(time('a', 5), time('b', 5), ratings)!;
    expect(r.unrated).toBe(3);
    expect(r.level).toBe('desbalanceado');
    expect(r.favors).toBe('A');
  });

  it('times de tamanhos diferentes mostram média mas não vereditam', () => {
    const ratings = notas([['a0', 5], ['a1', 5], ['b0', 1]]);
    const r = teamBalance(['a0', 'a1'], ['b0'], ratings)!;
    expect(r.averageA).toBe(5);
    expect(r.averageB).toBe(1);
    expect(r.level).toBeNull();
    expect(r.favors).toBeNull();
  });

  it('lista vazia dos dois lados não quebra', () => {
    expect(teamBalance([], [], notas([['x', 3]]))).toBeNull();
  });
});

describe('levelFor — as faixas', () => {
  it('as bordas caem no lado documentado', () => {
    expect(levelFor(0)).toBe('equilibrado');
    expect(levelFor(0.34)).toBe('equilibrado');
    expect(levelFor(0.35)).toBe('leve');
    expect(levelFor(0.84)).toBe('leve');
    expect(levelFor(0.85)).toBe('desbalanceado');
    expect(levelFor(4)).toBe('desbalanceado');
  });
});
