import { supabase } from '@/src/lib/supabase';

/**
 * Assina os caminhos de foto do bucket privado `avatars`.
 *
 * Desde `20260828180000` o bucket é privado e as colunas `foto_url` /
 * `foto_carta_url` guardam o CAMINHO (`<user_id>/avatar.jpg`), não a URL. A
 * assinatura acontece aqui, na camada de dados, e não na tela: quem desenha
 * (Avatar, PlayerCard) continua recebendo uma string pronta e não precisa saber
 * de nada disso.
 *
 * Valor que já vem como `http...` é devolvido intacto — é URL de outra origem,
 * ou uma linha antiga que a migration não converteu.
 */

const TTL_SEGUNDOS = 60 * 60 * 12;

// Reassina um pouco antes de vencer: URL que expira no meio de uma rolagem de
// lista é foto que some sem motivo aparente.
const MARGEM_MS = 30 * 60 * 1000;

const cache = new Map<string, { url: string; venceEm: number }>();

export function ehCaminhoDeFoto(valor: string | null | undefined): valor is string {
  return !!valor && !valor.startsWith('http');
}

/** Limpa o cache — usado nos testes e ao trocar de conta. */
export function limparCacheDeFotos(): void {
  cache.clear();
}

/**
 * Recebe caminhos (ou URLs prontas) e devolve um mapa caminho -> URL assinada.
 * Uma única chamada à API para todos os caminhos que ainda não estão em cache.
 */
export async function assinarFotos(valores: (string | null | undefined)[]): Promise<Map<string, string>> {
  const agora = Date.now();
  const resultado = new Map<string, string>();
  const faltando: string[] = [];

  for (const valor of valores) {
    if (!ehCaminhoDeFoto(valor)) continue;
    const emCache = cache.get(valor);
    if (emCache && emCache.venceEm - MARGEM_MS > agora) {
      resultado.set(valor, emCache.url);
    } else if (!faltando.includes(valor)) {
      faltando.push(valor);
    }
  }

  if (faltando.length === 0) return resultado;

  try {
    const { data, error } = await supabase.storage
      .from('avatars')
      .createSignedUrls(faltando, TTL_SEGUNDOS);
    if (error || !data) return resultado;

    for (const item of data) {
      // A API devolve `error` por item: foto apagada, ou de alguém que não
      // divide pelada comigo. Cai fora e a tela mostra as iniciais, que é o
      // fallback que o Avatar já tem.
      if (!item.signedUrl || item.error) continue;
      const caminho = item.path ?? '';
      if (!caminho) continue;
      cache.set(caminho, { url: item.signedUrl, venceEm: agora + TTL_SEGUNDOS * 1000 });
      resultado.set(caminho, item.signedUrl);
    }
  } catch {
    // Sem rede: devolve o que já estava em cache. Foto é enfeite; a rodada não
    // pode parar por causa dela.
  }

  return resultado;
}

/** Açúcar para um caminho só. */
export async function assinarFoto(valor: string | null | undefined): Promise<string | null> {
  if (!valor) return null;
  if (!ehCaminhoDeFoto(valor)) return valor;
  const mapa = await assinarFotos([valor]);
  return mapa.get(valor) ?? null;
}

/**
 * Troca, em uma lista de linhas já lida do banco, os caminhos das colunas de
 * foto pelas URLs assinadas. Muta as próprias linhas de propósito: elas são
 * objetos recém-criados pelo `select`, e copiar tudo de novo só para trocar
 * dois campos seria desperdício em lista de 30 pessoas.
 */
export async function assinarFotosDasLinhas<T extends Record<string, unknown>>(
  linhas: T[],
  colunas: string[] = ['foto_url', 'foto_carta_url'],
): Promise<T[]> {
  const valores: (string | null | undefined)[] = [];
  for (const linha of linhas) {
    for (const coluna of colunas) valores.push(linha[coluna] as string | null | undefined);
  }

  const mapa = await assinarFotos(valores);
  if (mapa.size === 0) return linhas;

  for (const linha of linhas) {
    for (const coluna of colunas) {
      const valor = linha[coluna] as string | null | undefined;
      if (ehCaminhoDeFoto(valor)) {
        (linha as Record<string, unknown>)[coluna] = mapa.get(valor) ?? null;
      }
    }
  }
  return linhas;
}
