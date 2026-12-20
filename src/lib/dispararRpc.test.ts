import fs from 'node:fs';
import path from 'node:path';

/**
 * Guarda de código-fonte, e não de comportamento — de propósito.
 *
 * O defeito que este teste impede não aparece em teste de comportamento nenhum:
 * `void supabase.rpc(...)` não dispara requisição, não lança, não loga e não
 * deixa rastro. Foi assim que três chamadas ficaram mortas em produção sem
 * ninguém notar (`registrar_origem_da_conta`, `claim_expo_push_token`,
 * `feedback_mark_prompted`) — a de aquisição por 6 dias, com 0 de 55 contas
 * etiquetadas e a aba Marketing do painel medindo o vazio.
 *
 * A regra: quem chama uma RPC sem esperar a resposta usa `dispararRpc`, que
 * chama `.then` e portanto manda de verdade.
 */

const RAIZ = path.resolve(__dirname, '../..');
const PASTAS = ['src', 'app'];
const EXTENSOES = new Set(['.ts', '.tsx']);

function arquivos(dir: string): string[] {
  const achados: string[] = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name === 'node_modules') continue;
    const caminho = path.join(dir, item.name);
    if (item.isDirectory()) achados.push(...arquivos(caminho));
    else if (EXTENSOES.has(path.extname(item.name))) achados.push(caminho);
  }
  return achados;
}

describe('RPC solta tem que sair de verdade', () => {
  const fontes = PASTAS.flatMap((p) => arquivos(path.join(RAIZ, p)))
    .filter((f) => !f.endsWith('dispararRpc.ts') && !f.endsWith('dispararRpc.test.ts'));

  it('ninguém chama `void supabase.rpc(...)` — isso não dispara requisição', () => {
    const culpados = fontes.filter((f) => /void\s+supabase\s*\.\s*rpc\s*\(/.test(fs.readFileSync(f, 'utf8')));
    expect(culpados.map((f) => path.relative(RAIZ, f))).toEqual([]);
  });

  it('`void supabase.from(...)` só vale com `.then` — senão a query não sai', () => {
    // Mesma armadilha na outra ponta do cliente: o construtor de query do
    // PostgREST é thenable, não Promise. Aqui o `.then` costuma estar na linha
    // seguinte, então a checagem olha o trecho inteiro até o `;`.
    const culpados: string[] = [];
    for (const f of fontes) {
      const texto = fs.readFileSync(f, 'utf8');
      const regex = /void\s+supabase\s*\.\s*from\s*\(/g;
      let achado: RegExpExecArray | null;
      while ((achado = regex.exec(texto))) {
        const fim = texto.indexOf(';', achado.index);
        const trecho = texto.slice(achado.index, fim === -1 ? texto.length : fim);
        if (!trecho.includes('.then')) culpados.push(`${path.relative(RAIZ, f)}: ${trecho.slice(0, 60)}`);
      }
    }
    expect(culpados).toEqual([]);
  });
});
