import { quemPodeReceberNota } from './tribunalNotas';

const jogou = { memberId: 'a', gamesPlayed: 3 };
const soChegou = { memberId: 'b', gamesPlayed: 0 };
const semRegistro = { memberId: 'c', gamesPlayed: undefined };

describe('quemPodeReceberNota', () => {
  it('tira da lista quem fez check-in e não entrou em quadra', () => {
    expect(quemPodeReceberNota([jogou, soChegou])).toEqual([jogou]);
  });

  it('trata "sem registro" como zero quando a rodada tem partidas', () => {
    expect(quemPodeReceberNota([jogou, semRegistro])).toEqual([jogou]);
  });

  it('não esvazia rodada antiga, em que ninguém teve partida gravada', () => {
    // Antes de `games_played` existir, o histórico chega com zero para todos.
    // Filtrar aqui faria uma rodada de verdade parecer uma em que ninguém jogou.
    const antiga = [{ memberId: 'a', gamesPlayed: undefined }, { memberId: 'b', gamesPlayed: undefined }];
    expect(quemPodeReceberNota(antiga)).toEqual(antiga);

    const antigaComZeros = [{ memberId: 'a', gamesPlayed: 0 }, { memberId: 'b', gamesPlayed: 0 }];
    expect(quemPodeReceberNota(antigaComZeros)).toEqual(antigaComZeros);
  });

  it('não mexe em rodada onde todo mundo jogou', () => {
    const todos = [jogou, { memberId: 'd', gamesPlayed: 1 }];
    expect(quemPodeReceberNota(todos)).toEqual(todos);
  });

  it('lista vazia continua vazia', () => {
    expect(quemPodeReceberNota([])).toEqual([]);
  });
});
