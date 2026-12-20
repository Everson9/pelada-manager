// `sync.ts` importa o cliente do Supabase no topo, e criá-lo exige as
// variáveis de ambiente que o teste não tem. As funções sob teste aqui são
// puras — não tocam rede —, então o cliente pode ser um boneco.
jest.mock('@/src/lib/supabase', () => ({ supabase: { from: jest.fn() } }));

import { applyProfileDisplayData } from './memberDisplay';
import { linhaDeParticipante, participanteMudou } from './sync';
import type { Member, Participant } from './types';

describe('applyProfileDisplayData', () => {
  it('uses the saved apelido instead of an outdated email-derived member name', () => {
    const members: Member[] = [
      { id: 'member-1', peladaId: 'pelada-1', userId: 'user-1', name: 'joaosilva87' },
    ];

    applyProfileDisplayData(members, [
      { id: 'user-1', apelido: 'João', foto_url: 'https://example.test/joao.jpg', foto_carta_url: null, carta_cosmetico: null },
    ]);

    expect(members[0]).toMatchObject({ name: 'João', fotoUrl: 'https://example.test/joao.jpg' });
  });

  it('keeps the per-pelada name for guests and accounts without an apelido', () => {
    const members: Member[] = [
      { id: 'guest-1', peladaId: 'pelada-1', name: 'Convidado', isGuest: true },
      { id: 'member-2', peladaId: 'pelada-1', userId: 'user-2', name: 'Nome legado' },
    ];

    applyProfileDisplayData(members, [
      { id: 'user-2', apelido: '   ', foto_url: null, foto_carta_url: null, carta_cosmetico: null },
    ]);

    expect(members.map((member) => member.name)).toEqual(['Convidado', 'Nome legado']);
  });
});

describe('participanteMudou — o filtro que evita reescrever 26 linhas por check-in', () => {
  const base: Participant = { memberId: 'm1', status: 'confirmado' };

  it('diz que mudou quando não há baseline (primeiro sync deste aparelho)', () => {
    expect(participanteMudou('e1', undefined, base)).toBe(true);
  });

  it('diz que NÃO mudou para um objeto novo com os mesmos valores', () => {
    // É o caso que custava caro: o reducer devolve participante novo a cada
    // alteração da rodada, então comparar por referência marcava todo mundo.
    expect(participanteMudou('e1', base, { ...base })).toBe(false);
  });

  it('enxerga a chegada de quem fez check-in', () => {
    const chegou = { ...base, presente: true, chegouEm: '2026-08-29T20:00:00Z' };
    expect(participanteMudou('e1', base, chegou)).toBe(true);
  });

  it('trata ausente e o padrão da coluna como a mesma coisa', () => {
    // `presente: undefined` e `presente: false` viram a MESMA linha no servidor.
    // Sem isto, a linha vinda do banco (false) pareceria diferente da local
    // (undefined) e todo mundo voltaria a ser reenviado a cada push.
    expect(participanteMudou('e1', base, { ...base, presente: false, golsDia: 0 })).toBe(false);
  });

  it('enxerga um gol do dia, que é o que muda no fim da partida', () => {
    expect(participanteMudou('e1', base, { ...base, golsDia: 1 })).toBe(true);
  });

  it('monta a linha sem `updated_at` — o carimbo faria toda linha parecer nova', () => {
    expect(Object.keys(linhaDeParticipante('e1', base))).not.toContain('updated_at');
    expect(linhaDeParticipante('e1', base)).toMatchObject({ event_id: 'e1', member_id: 'm1', status: 'confirmado' });
  });
});
