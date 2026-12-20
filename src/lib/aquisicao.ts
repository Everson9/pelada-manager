/**
 * Por qual porta a conta entrou.
 *
 * A pergunta que isto responde é a única de marketing que o produto não sabia
 * responder: de onde vêm as contas novas. Sem ela, a aba Marketing do painel
 * fica com `marketing: null` e toda decisão de divulgação é palpite.
 *
 * O que NÃO é: rastreamento. Não há cookie, não há identificador de terceiros,
 * não há pixel. É uma etiqueta por conta, calculada no primeiro carregamento
 * a partir do que o próprio endereço já diz, gravada uma vez (a primeira
 * gravação vence, no servidor) e nunca mais tocada.
 */

import { PARAM_CONVITE, normalizarCodigo } from './conviteLink';

export type OrigemDaConta = 'convite' | 'campanha' | 'indicacao' | 'direto';

export type OrigemCapturada = { origem: OrigemDaConta; detalhe: string | null };

// v2 porque a v1 guarda etiquetas que hoje seriam mentira. A captura acontece na
// PRIMEIRA visita e fica no navegador até a pessoa criar conta — pode ser meses. Todo
// organizador que abriu "Convidar jogadores" antes desta mudança tem `convite` salvo
// ali, e mandaria esse rótulo no próximo login, ressuscitando a métrica removida.
//
// Mas trocar a chave e apagar a v1 jogava fora junto o que ela tinha de legítimo:
// quem chegou por `?utm_source=` ou por um site que indicou, e ainda NÃO criou conta,
// perderia a campanha que trouxe a pessoa — justo o dado que o rastreio existe para
// guardar, e que ninguém consegue recuperar depois. Por isso a v1 é MIGRADA, não
// descartada: campanha, indicação e direto atravessam; só `convite` fica para trás.
const CHAVE = 'pelada-manager:origem:v2';
const CHAVE_ANTIGA = 'pelada-manager:origem:v1';

/** Nosso próprio domínio não é indicação de ninguém. */
function ehHostProprio(host: string): boolean {
  return host === 'exemplo.com' || host.endsWith('.exemplo.com') || host === 'localhost';
}

/**
 * Classifica a chegada. Puro para poder ser testado sem navegador — quem lê o
 * `window` é `capturarOrigem` logo abaixo.
 */
export function classificarOrigem(entrada: {
  params: URLSearchParams;
  pathname: string;
  referrer: string;
}): OrigemCapturada {
  const utm = entrada.params.get('utm_source');
  if (utm) return { origem: 'campanha', detalhe: utm };

  // Convite: só o parâmetro PRÓPRIO conta, e ele vem depois da campanha.
  //
  // Vem depois porque o organizador pode impulsionar o próprio link de convite
  // num anúncio; se ele se deu ao trabalho de escrever o `utm_source`, é a
  // campanha que ele quer medir. Sem utm, o link de convite é a resposta mais
  // concreta que existe para "por onde esta conta entrou".
  //
  // `code` continua fora, e a exclusão é a decisão. `code` é o parâmetro que o
  // Supabase usa no retorno do login com Google (PKCE, `AuthContext.tsx:102`).
  // Duas versões erradas já passaram por aqui, e vale registrar as duas:
  //   1. `/\/invite/.test(pathname)` — `/invite` é a tela do ORGANIZADOR, então
  //      contava como "chegou por convite" quem já era dono da pelada;
  //   2. `params.get('code')` sozinho — etiquetaria todo login social como convite.
  // O espaço de nomes da URL é compartilhado com o fluxo de autenticação, e
  // disputar `code` com ele é garantir a próxima confusão.
  //
  // Uma URL fabricada ainda pode inflar este canal — exatamente como pode inflar
  // `campanha` digitando `?utm_source=`. A diferença que importa é outra: agora
  // existe uma tela que EMITE esse link, então o que se mede acontece de verdade.
  const convite = normalizarCodigo(entrada.params.get(PARAM_CONVITE));
  if (convite) return { origem: 'convite', detalhe: convite };

  if (entrada.referrer) {
    try {
      // `host` inclui a porta ("localhost:8081") e nunca batia com
      // `ehHostProprio`; visita local virava "indicação" de si mesma.
      const host = new URL(entrada.referrer).hostname;
      if (host && !ehHostProprio(host)) return { origem: 'indicacao', detalhe: host };
    } catch {
      // referrer que não é URL válida não diz nada; cai em 'direto'
    }
  }

  return { origem: 'direto', detalhe: null };
}

/**
 * Guarda a classificação da PRIMEIRA visita deste navegador.
 *
 * Precisa ser gravada antes do login porque é no login que ela se perde: a
 * pessoa chega por um link de campanha, cria conta, e a essa altura a barra de
 * endereço já foi reescrita pelo roteador. Quem chega pelo app nativo não passa
 * por aqui e fica sem etiqueta, o que é honesto — não sabemos.
 */
/**
 * Passa o que a v1 tinha de válido para a v2 e apaga a v1.
 *
 * `convite` não atravessa: era etiquetado ao abrir a tela do próprio organizador.
 * Campanha e indicação atravessam porque são a razão de o rastreio existir — a
 * pessoa pode ter chegado por um anúncio semanas antes de criar a conta.
 */
function migrarChaveAntiga(): void {
  const antigo = localStorage.getItem(CHAVE_ANTIGA);
  if (!antigo) return;
  localStorage.removeItem(CHAVE_ANTIGA);
  if (localStorage.getItem(CHAVE)) return;
  try {
    const lido: unknown = JSON.parse(antigo);
    if (!lido || typeof lido !== 'object') return;
    const { origem, detalhe } = lido as Partial<OrigemCapturada>;
    if (origem !== 'campanha' && origem !== 'indicacao' && origem !== 'direto') return;
    localStorage.setItem(
      CHAVE,
      JSON.stringify({ origem, detalhe: typeof detalhe === 'string' ? detalhe : null })
    );
  } catch {
    // v1 corrompida não migra nada, e a visita de hoje etiqueta do zero
  }
}

export function capturarOrigem(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    migrarChaveAntiga();
    if (localStorage.getItem(CHAVE)) return;
    const capturada = classificarOrigem({
      params: new URLSearchParams(window.location.search),
      pathname: window.location.pathname,
      referrer: document.referrer ?? '',
    });
    localStorage.setItem(CHAVE, JSON.stringify(capturada));
  } catch {
    // navegador sem storage (janela anônima restrita) simplesmente não etiqueta
  }
}

export function lerOrigemCapturada(): OrigemCapturada | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const cru = localStorage.getItem(CHAVE);
    if (!cru) return null;
    const lido: unknown = JSON.parse(cru);
    if (!lido || typeof lido !== 'object') return null;
    const { origem, detalhe } = lido as Partial<OrigemCapturada>;
    // `convite` voltou à lista aceita quando o link de convite passou a existir
    // (`conviteLink.ts`). Ler daqui é seguro: nada jamais gravou esse rótulo na v2 —
    // a versão que media canal inexistente escrevia na v1, e a migração a descarta.
    if (origem !== 'convite' && origem !== 'campanha' && origem !== 'indicacao' && origem !== 'direto') return null;
    return { origem, detalhe: typeof detalhe === 'string' ? detalhe : null };
  } catch {
    return null;
  }
}
