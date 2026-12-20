/**
 * O site é publicado com o hash do conteúdo no nome de cada pedaço do bundle.
 * Quem estava com a aba aberta durante um deploy fica com um HTML que aponta
 * para pedaços que não existem mais: a primeira tela carregada por `lazy()`
 * estoura com "Loading module ... failed" e cai no error boundary.
 *
 * Esse caso não se resolve fechando e abrindo o app, que é o que a tela de
 * erro manda fazer — o conserto é buscar o índice novo. Por isso a regra mora
 * aqui, pura e testável: um falso positivo vira laço de recarga em cima de um
 * erro de verdade, e um falso negativo deixa a pessoa presa numa tela que
 * pede o que não adianta.
 */
export function ehPedacoVelho(error: Error): boolean {
  const texto = `${error?.name ?? ''} ${error?.message ?? ''}`;
  return (
    /Loading module .* failed/i.test(texto) ||
    /Loading chunk .* failed/i.test(texto) ||
    /Failed to fetch dynamically imported module/i.test(texto) ||
    /error loading dynamically imported module/i.test(texto) ||
    /Importing a module script failed/i.test(texto)
  );
}
