import { parseRosterPaste } from './parseRoster';

describe('parseRosterPaste', () => {
  it('splits plain newline-separated names', () => {
    expect(parseRosterPaste('João\nMaria\nPedro')).toEqual(['João', 'Maria', 'Pedro']);
  });

  it('strips numbered-list prefixes', () => {
    expect(parseRosterPaste('1. João\n2) Maria\n3- Pedro')).toEqual([
      'João',
      'Maria',
      'Pedro',
    ]);
  });

  it('strips bullet prefixes', () => {
    expect(parseRosterPaste('- João\n* Maria\n• Pedro')).toEqual(['João', 'Maria', 'Pedro']);
  });

  it('discards blank and whitespace-only lines', () => {
    expect(parseRosterPaste('João\n\n   \nMaria')).toEqual(['João', 'Maria']);
  });

  it('does not dedupe duplicate names', () => {
    expect(parseRosterPaste('João\nJoão')).toEqual(['João', 'João']);
  });

  it('best-effort strips WhatsApp timestamp/status prefixes and suffixes', () => {
    expect(parseRosterPaste('[10:32] João: eu vou')).toEqual(['João']);
  });

  it('returns empty array for input with no extractable names', () => {
    expect(parseRosterPaste('\n   \n')).toEqual([]);
  });
});
