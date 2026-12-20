import { decidirPull, eventosTocados, type Resumo } from './syncIncremental';

const base = (): Resumo => ({
  agora: '2026-08-27T23:00:00+00:00',
  peladas: { n: 2, m: '2026-08-27T10:00:00+00:00' },
  members: { n: 46, m: '2026-08-27T10:00:00+00:00' },
  events: { n: 3, m: '2026-08-27T10:00:00+00:00' },
  event_participants: { n: 41, m: '2026-08-27T10:00:00+00:00' },
  pelada_history: { n: 2, m: '2026-08-27T10:00:00+00:00' },
  pelada_history_participants: { n: 35, m: '2026-08-27T10:00:00+00:00' },
  subscriptions: { n: 4, m: '2026-08-07T21:50:42+00:00' },
  votos: { n: 9, s: 38.5 },
  vetos: { n: 1 },
  progresso: { n: 1 },
  conclusoes: { n: 1, t: 17 },
});

describe('decidirPull', () => {
  it('sem resumo anterior é releitura completa (primeiro pull da sessão)', () => {
    expect(decidirPull(null, base())).toEqual({ tipo: 'completo' });
  });

  it('sem resumo atual é releitura completa (RPC indisponível, offline)', () => {
    expect(decidirPull(base(), null)).toEqual({ tipo: 'completo' });
  });

  it('resumos iguais → nada, mesmo com o relógio andando', () => {
    const atual = { ...base(), agora: '2026-08-27T23:05:00+00:00' };
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'nada' });
  });

  it('check-in (participante + evento mudaram) → parcial só nas duas', () => {
    const atual = {
      ...base(),
      events: { n: 3, m: '2026-08-27T23:04:00+00:00' },
      event_participants: { n: 42, m: '2026-08-27T23:04:00+00:00' },
    };
    const d = decidirPull(base(), atual);
    expect(d.tipo).toBe('parcial');
    if (d.tipo === 'parcial') expect([...d.tabelas].sort()).toEqual(['event_participants', 'events']);
  });

  it('delete puro de participante (contagem caiu, evento carimbado) → parcial', () => {
    const atual = {
      ...base(),
      events: { n: 3, m: '2026-08-27T23:04:00+00:00' },
      event_participants: { n: 40, m: base().event_participants ? (base().event_participants as { m: string }).m : '' },
    };
    const d = decidirPull(base(), atual);
    expect(d.tipo).toBe('parcial');
  });

  it('voto novo → completo (votação passa pelas views, não pela busca parcial)', () => {
    const atual = { ...base(), votos: { n: 10, s: 42.5 } };
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'completo' });
  });

  it('re-voto com a mesma contagem mas média diferente → completo', () => {
    const atual = { ...base(), votos: { n: 9, s: 39.0 } };
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'completo' });
  });

  it('rodada arquivada → completo', () => {
    const atual = { ...base(), pelada_history: { n: 3, m: '2026-08-27T23:04:00+00:00' } };
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'completo' });
  });

  it('mistura de tabela quente com fria → completo, não parcial pela metade', () => {
    const atual = {
      ...base(),
      event_participants: { n: 42, m: '2026-08-27T23:04:00+00:00' },
      subscriptions: { n: 5, m: '2026-08-27T23:04:00+00:00' },
    };
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'completo' });
  });

  it('chave que este cliente não conhece (servidor mais novo) → completo', () => {
    const atual = { ...base(), tabela_nova: { n: 1 } };
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'completo' });
  });

  it('chave que sumiu do resumo → completo', () => {
    const atual = base();
    delete (atual as Record<string, unknown>).vetos;
    expect(decidirPull(base(), atual)).toEqual({ tipo: 'completo' });
  });
});

describe('eventosTocados', () => {
  const desde = '2026-08-27T23:00:00.000+00:00';

  it('junta eventos das linhas mudadas com eventos carimbados', () => {
    const tocados = eventosTocados(
      [{ event_id: 'e1' }, { event_id: 'e1' }, { event_id: 'e2' }],
      [
        { id: 'e3', updated_at: '2026-08-27T23:01:00+00:00' },
        { id: 'e4', updated_at: '2026-08-27T22:00:00+00:00' },
      ],
      desde
    );
    expect([...tocados].sort()).toEqual(['e1', 'e2', 'e3']);
  });

  it('evento sem updated_at não entra por si só', () => {
    const tocados = eventosTocados([], [{ id: 'e1', updated_at: null }, { id: 'e2' }], desde);
    expect(tocados.size).toBe(0);
  });

  it('mesmo milissegundo do corte entra (>= erra pro lado de reler a mais)', () => {
    const tocados = eventosTocados([], [{ id: 'e1', updated_at: '2026-08-27T23:00:00.000123+00:00' }], desde);
    expect(tocados.has('e1')).toBe(true);
  });
});
