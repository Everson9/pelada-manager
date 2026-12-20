import {
  acrescentarNome,
  chaveDoNome,
  passosDaRoleta,
  removerPorIndice,
  removerVariosPorIndice,
  sortearIndice,
  sortearVarios,
} from './sorteioLivre';

describe('acrescentarNome', () => {
  it('acrescenta um nome novo', () => {
    expect(acrescentarNome(['Zeca'], 'Kaio')).toEqual(['Zeca', 'Kaio']);
  });

  it('recusa vazio e devolve a MESMA lista, para a tela saber que nada mudou', () => {
    const lista = ['Zeca'];
    expect(acrescentarNome(lista, '   ')).toBe(lista);
  });

  it('recusa repetido mesmo com espaço, acento ou caixa diferente', () => {
    const lista = ['Cacá'];
    expect(acrescentarNome(lista, ' caca ')).toBe(lista);
    expect(acrescentarNome(lista, 'CACÁ')).toBe(lista);
  });

  it('guarda o nome como foi digitado, não a versão normalizada', () => {
    expect(acrescentarNome([], '  Zé Ninguém ')).toEqual(['Zé Ninguém']);
  });
});

describe('chaveDoNome', () => {
  it('ignora acento, caixa e espaço nas pontas', () => {
    expect(chaveDoNome(' Ubiratã ')).toBe(chaveDoNome('ubirata'));
  });

  it('não junta nomes que são de fato diferentes', () => {
    expect(chaveDoNome('Marcos')).not.toBe(chaveDoNome('Marco'));
  });
});

describe('removerPorIndice', () => {
  it('tira pela POSIÇÃO, não pelo texto — dois homônimos são duas pessoas', () => {
    expect(removerPorIndice(['João', 'Kaio', 'João'], 0)).toEqual(['Kaio', 'João']);
  });

  it('devolve a lista intacta para índice fora do intervalo', () => {
    const lista = ['a', 'b'];
    expect(removerPorIndice(lista, 5)).toBe(lista);
    expect(removerPorIndice(lista, -1)).toBe(lista);
  });
});

describe('sortearIndice', () => {
  it('fica sempre dentro da lista', () => {
    for (let i = 0; i < 200; i++) {
      const n = sortearIndice(5);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(5);
    }
  });

  it('alcança todas as posições — não trava numa só', () => {
    const vistos = new Set<number>();
    for (let i = 0; i < 400; i++) vistos.add(sortearIndice(4));
    expect(vistos.size).toBe(4);
  });
});

describe('passosDaRoleta', () => {
  it('desacelera: cada passo dura mais que o anterior', () => {
    const passos = passosDaRoleta(8);
    for (let i = 1; i < passos.length; i++) {
      expect(passos[i]).toBeGreaterThan(passos[i - 1]);
    }
  });

  it('gira por perto de dois segundos — suspense sem cansaço', () => {
    const total = passosDaRoleta(8).reduce((a, b) => a + b, 0);
    expect(total).toBeGreaterThan(1500);
    expect(total).toBeLessThan(3500);
  });

  it('com um nome só não há giro', () => {
    expect(passosDaRoleta(1)).toEqual([0]);
  });
});

describe('sortearVarios', () => {
  it('devolve a quantidade pedida, sem repetir ninguém', () => {
    for (let i = 0; i < 100; i++) {
      const saiu = sortearVarios(8, 3);
      expect(saiu).toHaveLength(3);
      expect(new Set(saiu).size).toBe(3);
      saiu.forEach((n) => {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThan(8);
      });
    }
  });

  it('pedindo mais do que existe, devolve todo mundo — e uma vez só', () => {
    const saiu = sortearVarios(4, 10);
    expect(saiu).toHaveLength(4);
    expect(new Set(saiu).size).toBe(4);
  });

  it('pedindo zero ou menos, não sorteia ninguém', () => {
    expect(sortearVarios(5, 0)).toEqual([]);
    expect(sortearVarios(5, -2)).toEqual([]);
  });

  it('a ordem do resultado varia — o primeiro sorteado não é sempre o primeiro da lista', () => {
    const primeiros = new Set<number>();
    for (let i = 0; i < 300; i++) primeiros.add(sortearVarios(5, 3)[0]);
    expect(primeiros.size).toBeGreaterThan(1);
  });

  it('alcança todas as posições ao longo de muitos sorteios', () => {
    const vistos = new Set<number>();
    for (let i = 0; i < 400; i++) sortearVarios(6, 2).forEach((n) => vistos.add(n));
    expect(vistos.size).toBe(6);
  });
});

describe('removerVariosPorIndice', () => {
  it('tira todos os índices pedidos de uma vez', () => {
    expect(removerVariosPorIndice(['a', 'b', 'c', 'd'], [0, 2])).toEqual(['b', 'd']);
  });

  it('não se confunde com índices fora de ordem', () => {
    expect(removerVariosPorIndice(['a', 'b', 'c', 'd'], [3, 1])).toEqual(['a', 'c']);
  });

  it('índice inexistente é ignorado', () => {
    expect(removerVariosPorIndice(['a', 'b'], [9])).toEqual(['a', 'b']);
  });
});
