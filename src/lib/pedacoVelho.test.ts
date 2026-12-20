import { ehPedacoVelho } from './pedacoVelho';

/** O reconhecimento do pedaço velho decide se a pessoa vê "feche e abra o app"
 *  (que não conserta nada neste caso) ou se a página se recarrega sozinha. Um
 *  falso positivo aqui vira laço de recarga em cima de um erro de verdade. */
describe('ehPedacoVelho', () => {
  const casos = [
    'Loading module https://exemplo.com/_expo/static/js/web/MercadoScreenContent-9a17.js failed.',
    'Loading chunk 42 failed.',
    'Failed to fetch dynamically imported module: https://exemplo.com/x.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
  ];

  it.each(casos)('reconhece: %s', (mensagem) => {
    expect(ehPedacoVelho(new Error(mensagem))).toBe(true);
  });

  it.each([
    'Cannot read properties of undefined (reading \'some\')',
    'undefined is not a function',
    'A network error occurred.',
    'cannot add `postgres_changes` callbacks for realtime:x after `subscribe()`.',
  ])('não confunde com erro de código: %s', (mensagem) => {
    expect(ehPedacoVelho(new Error(mensagem))).toBe(false);
  });

  it('não estoura com erro sem mensagem', () => {
    expect(ehPedacoVelho({} as Error)).toBe(false);
  });
});
