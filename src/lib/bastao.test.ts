import { ehRecusaDoBastao, fraseDaRecusa, ofertaDeComandoEmDupla } from './bastao';

const RECUSA = 'Bruno assumiu o comando às 20:41. Toque em Assumir para voltar.';

describe('ehRecusaDoBastao', () => {
  it('reconhece a frase do servidor', () => {
    expect(ehRecusaDoBastao(RECUSA)).toBe(true);
  });

  it('reconhece mesmo embrulhada por outro caminho de erro', () => {
    expect(ehRecusaDoBastao(`Não foi salvo. ${RECUSA}`)).toBe(true);
  });

  it('não confunde com outros erros de escrita', () => {
    expect(ehRecusaDoBastao('new row violates row-level security policy')).toBe(false);
    expect(ehRecusaDoBastao('Falha de conexão')).toBe(false);
    expect(ehRecusaDoBastao(null)).toBe(false);
    expect(ehRecusaDoBastao(undefined)).toBe(false);
  });

  it('exige a hora — "assumiu o comando" solto em outra frase não dispara', () => {
    expect(ehRecusaDoBastao('o usuário assumiu o comando da pelada')).toBe(false);
  });
});

describe('fraseDaRecusa', () => {
  it('tira o embrulho e devolve só a frase', () => {
    expect(fraseDaRecusa(`O gol não foi registrado. ${RECUSA}`)).toBe(
      'Bruno assumiu o comando às 20:41.'
    );
  });

  it('devolve o erro inteiro se o recorte não casar', () => {
    expect(fraseDaRecusa('outro erro qualquer')).toBe('outro erro qualquer');
  });
});

describe('ofertaDeComandoEmDupla', () => {
  const base = { trocas: 3, podeGerenciar: true, peladaEhPro: false, resumoDaUltimaRodada: true };

  it('oferece a partir da terceira troca, com o número na frase', () => {
    expect(ofertaDeComandoEmDupla(base)).toBe(
      'O comando trocou de mão 3 vezes nesta rodada. No Pro, vocês gerenciam juntos.'
    );
    expect(ofertaDeComandoEmDupla({ ...base, trocas: 7 })).toContain('7 vezes');
  });

  it('não fala em "hoje" — a última rodada encerrada pode ser de semanas atrás', () => {
    expect(ofertaDeComandoEmDupla(base)).not.toContain('hoje');
  });

  it('cala numa rodada antiga aberta pelo Histórico', () => {
    // Senão a oferta vira banner permanente: a mesma tela serve o fim da
    // rodada e qualquer rodada do passado.
    expect(ofertaDeComandoEmDupla({ ...base, resumoDaUltimaRodada: false })).toBeNull();
  });

  it('cala em revezamento que não houve', () => {
    // Uma troca só é celular descarregado, não duas pessoas gerenciando.
    expect(ofertaDeComandoEmDupla({ ...base, trocas: 2 })).toBeNull();
    expect(ofertaDeComandoEmDupla({ ...base, trocas: 0 })).toBeNull();
    expect(ofertaDeComandoEmDupla({ ...base, trocas: undefined })).toBeNull();
  });

  it('cala pra membro comum (AD-002) e pra quem já é Pro', () => {
    expect(ofertaDeComandoEmDupla({ ...base, podeGerenciar: false })).toBeNull();
    expect(ofertaDeComandoEmDupla({ ...base, peladaEhPro: true })).toBeNull();
  });
});
