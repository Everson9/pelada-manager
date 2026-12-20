import { DICAS, proximaDica, type ContextoDoGuia } from './dicasDeUso';

/**
 * A armadilha que estes testes seguram: uma dica pode ser inalcançável sem que
 * nada quebre. Ela existe no catálogo, a condição é escrita corretamente, a
 * suíte fica verde — e mesmo assim ninguém nunca a lê, porque a rota exigida
 * deixa de valer no mesmo instante em que a outra condição passa a valer.
 *
 * Foi o que aconteceu com "O que muda no Pro" em 02/09: ela pedia `/roster` +
 * rodada começada, e começar a rodada leva a pessoa para `/matchday`. O modal
 * piscava e sumia. Como só é marcada como vista quando alguém a dispensa, ela
 * voltava a cada rodada — e sumia igual todas as vezes.
 */

const base: ContextoDoGuia = {
  rota: '/matchday',
  papel: null,
  temPelada: true,
  ehOrganizador: true,
  temRodadaAberta: true,
  rodadaComecou: true,
  peladaPro: false,
};

const chaveDoPro = 'organizador-o-que-muda-no-pro';

describe('dica "O que muda no Pro"', () => {
  it('aparece na rodada, que é onde o organizador está depois de começar', () => {
    expect(proximaDica(base, [])?.chave).toBe(chaveDoPro);
  });

  it('não aparece na lista: começar a rodada tira a pessoa de lá', () => {
    expect(proximaDica({ ...base, rota: '/roster' }, [])?.chave).not.toBe(chaveDoPro);
  });

  it('não aparece antes de a bola rolar', () => {
    expect(proximaDica({ ...base, rodadaComecou: false }, [])?.chave).not.toBe(chaveDoPro);
  });

  it('não aparece para quem já é Pro', () => {
    expect(proximaDica({ ...base, peladaPro: true }, [])?.chave).not.toBe(chaveDoPro);
  });

  it('some depois de dispensada', () => {
    expect(proximaDica(base, [chaveDoPro])?.chave).not.toBe(chaveDoPro);
  });
});

describe('nenhuma dica espera a rodada começar na lista', () => {
  /**
   * O invariante que o defeito ensinou, e não é "toda dica é satisfazível":
   * `/roster` + `rodadaComecou` É um estado válido no papel, e por isso um
   * teste de satisfazibilidade ficaria verde em cima do bug. O que não existe
   * é esse estado DURAR: começar a rodada navega para `/matchday` no mesmo
   * instante. Então a regra é mais estreita — dica nenhuma pode, estando na
   * lista, depender de a rodada ter começado.
   */
  const booleanos = ['temPelada', 'ehOrganizador', 'temRodadaAberta', 'peladaPro'] as const;
  const papeis: ContextoDoGuia['papel'][] = [null, 'organizador', 'jogador'];

  it('nenhuma dica de /roster muda de resposta por causa de rodadaComecou', () => {
    const culpadas: string[] = [];
    for (let mascara = 0; mascara < 1 << booleanos.length; mascara++) {
      for (const papel of papeis) {
        const contexto: ContextoDoGuia = { ...base, rota: '/roster', papel, rodadaComecou: false };
        booleanos.forEach((campo, i) => {
          (contexto as unknown as Record<string, boolean>)[campo] = !!(mascara & (1 << i));
        });
        for (const dica of DICAS) {
          const semRodada = dica.quando(contexto);
          const comRodada = dica.quando({ ...contexto, rodadaComecou: true });
          if (semRodada !== comRodada) culpadas.push(dica.chave);
        }
      }
    }
    expect([...new Set(culpadas)]).toEqual([]);
  });
});
