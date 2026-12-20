import {
  AVISO_16_A_18,
  MENSAGEM_MENOR_DE_16,
  avaliaIdade,
  idadeEmAnos,
  lerNascimento,
  mascaraNascimento,
} from './idade';

const HOJE = new Date(2026, 7, 28); // 28/08/2026

describe('idadeEmAnos', () => {
  it('conta anos completos', () => {
    expect(idadeEmAnos(new Date(2000, 7, 28), HOJE)).toBe(26);
  });

  it('não conta o ano do aniversário que ainda não chegou', () => {
    expect(idadeEmAnos(new Date(2000, 7, 29), HOJE)).toBe(25);
  });

  it('conta o ano quando o aniversário é hoje', () => {
    expect(idadeEmAnos(new Date(2010, 7, 28), HOJE)).toBe(16);
  });
});

describe('avaliaIdade', () => {
  it('recusa menor de 16 com o texto dos termos', () => {
    expect(avaliaIdade(new Date(2011, 0, 1), HOJE)).toEqual({
      permitido: false,
      erro: MENSAGEM_MENOR_DE_16,
    });
  });

  it('deixa passar quem faz 16 hoje, avisando da autorização', () => {
    expect(avaliaIdade(new Date(2010, 7, 28), HOJE)).toEqual({
      permitido: true,
      aviso: AVISO_16_A_18,
    });
  });

  it('avisa da autorização entre 16 e 18', () => {
    expect(avaliaIdade(new Date(2009, 0, 1), HOJE)).toEqual({
      permitido: true,
      aviso: AVISO_16_A_18,
    });
  });

  it('não avisa nada de 18 em diante', () => {
    expect(avaliaIdade(new Date(2008, 7, 28), HOJE)).toEqual({
      permitido: true,
      aviso: null,
    });
  });
});

describe('lerNascimento', () => {
  it('devolve ISO e nenhum aviso para adulto', () => {
    expect(lerNascimento('28/08/1990', HOJE)).toEqual({ ok: true, iso: '1990-08-28', aviso: null });
  });

  it('avisa da autorização entre 16 e 18', () => {
    expect(lerNascimento('01/01/2009', HOJE)).toEqual({ ok: true, iso: '2009-01-01', aviso: AVISO_16_A_18 });
  });

  it('recusa menor de 16', () => {
    expect(lerNascimento('01/01/2011', HOJE)).toEqual({ ok: false, erro: MENSAGEM_MENOR_DE_16 });
  });

  it('recusa data que não existe no calendário', () => {
    expect(lerNascimento('31/02/1990', HOJE)).toEqual({
      ok: false,
      erro: 'Data de nascimento inválida — confira o dia, mês e ano.',
    });
  });

  it('recusa formato incompleto', () => {
    expect(lerNascimento('28/08', HOJE)).toEqual({
      ok: false,
      erro: 'Data de nascimento inválida. Use DD/MM/AAAA.',
    });
  });

  it('recusa data no futuro', () => {
    expect(lerNascimento('29/08/2026', HOJE)).toEqual({
      ok: false,
      erro: 'Data de nascimento não pode ser no futuro.',
    });
  });
});

describe('mascaraNascimento', () => {
  it('põe as barras conforme digita', () => {
    expect(mascaraNascimento('2')).toBe('2');
    expect(mascaraNascimento('2808')).toBe('28/08');
    expect(mascaraNascimento('28081990')).toBe('28/08/1990');
    expect(mascaraNascimento('28/08/199012345')).toBe('28/08/1990');
  });
});
