import { isPastDate, isValidRoundDate, maskDate } from './validators';

describe('maskDate', () => {
  it('keeps only eight digits and inserts the DD/MM/AAAA separators', () => {
    expect(maskDate('1555/08/2026123')).toBe('15/55/0820');
    expect(maskDate('26072026')).toBe('26/07/2026');
  });

  it('leaves calendar validation to the submit step', () => {
    expect(isValidRoundDate(maskDate('31022026'))).toBe(false);
    expect(isValidRoundDate(maskDate('29022028'))).toBe(true);
  });
});

/**
 * A3 (UAT 22/08). `isPastDate` existia só pra não pré-preencher o campo com uma
 * data velha; agora ele decide se o envio passa, em "Marcar pelada", "Adiar" e
 * "Criar pelada". A rodada com data no passado nasce com o `corte_pagamento`
 * derivado dela — ou seja, já vencido — e o diarista que confirma não reserva
 * vaga. Sem teste nenhum até aqui.
 */
describe('isPastDate', () => {
  const hoje = new Date(2026, 7, 22, 15, 0, 0); // 22/08/2026, meio da tarde

  // A fronteira que não pode quebrar: marcar a pelada no PRÓPRIO dia do jogo é
  // o caso mais comum que existe.
  it('hoje não é passado, mesmo já entrada a tarde', () => {
    expect(isPastDate('22/08/2026', hoje)).toBe(false);
  });

  it('ontem é passado', () => {
    expect(isPastDate('21/08/2026', hoje)).toBe(true);
  });

  it('amanhã e o ano que vem não são', () => {
    expect(isPastDate('23/08/2026', hoje)).toBe(false);
    expect(isPastDate('01/01/2027', hoje)).toBe(false);
  });

  it('vira o mês e o ano corretamente', () => {
    expect(isPastDate('31/07/2026', hoje)).toBe(true);
    expect(isPastDate('31/12/2025', hoje)).toBe(true);
    expect(isPastDate('01/09/2026', hoje)).toBe(false);
  });

  // Quem valida formato é `isValidRoundDate`, e ele roda ANTES nas três telas.
  // Texto incompleto não é "passado" — seria recusar com a mensagem errada.
  it('texto que não é data completa não conta como passado', () => {
    expect(isPastDate('', hoje)).toBe(false);
    expect(isPastDate('22/08', hoje)).toBe(false);
    expect(isPastDate('  ', hoje)).toBe(false);
  });

  it('aceita dia e mês sem zero à esquerda, como o campo às vezes entrega', () => {
    expect(isPastDate('1/8/2026', hoje)).toBe(true);
    expect(isPastDate('1/9/2026', hoje)).toBe(false);
  });
});
