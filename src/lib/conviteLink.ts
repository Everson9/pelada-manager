/**
 * O link de convite: a URL que o organizador manda no WhatsApp.
 *
 * Até aqui o app convidava de duas formas, e nenhuma delas era um link: por
 * e-mail (o aviso aparece dentro do app, nenhum e-mail é enviado) ou por um
 * código que a pessoa digita em "Entrar com código". Quem recebia o código
 * precisava instalar/abrir o app, achar a tela e digitar — três passos antes de
 * ver qualquer coisa. O link resolve isso: abre o produto já com o código na
 * mão, e a pessoa só confirma.
 *
 * O parâmetro é `convite`, e é PRÓPRIO de propósito. `code` é do retorno do
 * login com Google (PKCE, `AuthContext.tsx`), e disputar esse nome com o fluxo
 * de autenticação já produziu dois defeitos documentados em `aquisicao.ts`.
 *
 * O que este módulo NÃO faz: entrar na pelada. Ele lê, valida e guarda o código;
 * quem entra é `ConviteLinkGate`, com o aceite explícito da pessoa — link
 * clicado não é consentimento para virar membro de um grupo.
 */

import { SITE_URL } from './site';

export const PARAM_CONVITE = 'convite';

/**
 * O código pendente sobrevive ao login porque é durante o login que ele se
 * perderia: a pessoa clica no link sem conta, cria a conta, e a essa altura o
 * roteador já reescreveu a barra de endereço.
 */
const CHAVE_PENDENTE = 'pelada-manager:convite-pendente';

/**
 * Formato aceito: 4 a 12 caracteres alfanuméricos maiúsculos.
 *
 * O gerador de hoje (`app/invite.tsx`) produz 6 caracteres de um alfabeto sem
 * ambíguos, mas a faixa é mais larga que ele de propósito: peladas antigas e as
 * de teste têm códigos fora desse formato (`TESTEFREE`), e um link que não
 * funciona para elas seria um defeito silencioso. O papel da validação aqui não
 * é adivinhar o gerador — é recusar lixo antes de gastar uma tentativa do
 * limitador de `join_pelada_by_code`.
 */
const FORMATO = /^[A-Z0-9]{4,12}$/;

/** Normaliza o que veio da barra de endereço: `?convite=kp7xq2` é o mesmo código. */
export function normalizarCodigo(bruto: string | null | undefined): string | null {
  if (!bruto) return null;
  const limpo = bruto.trim().toUpperCase();
  return FORMATO.test(limpo) ? limpo : null;
}

/**
 * Lê o código de uma query string. Puro para poder ser testado sem navegador —
 * quem lê o `window` é `capturarConviteDaUrl`.
 */
export function lerCodigoDaBusca(busca: string): string | null {
  try {
    return normalizarCodigo(new URLSearchParams(busca).get(PARAM_CONVITE));
  } catch {
    return null;
  }
}

/**
 * Monta o link que o organizador copia.
 *
 * A base entra por parâmetro porque ela muda com o lugar: no navegador o certo é
 * a origem atual (em preview e no local o domínio é outro, e um link apontando
 * para produção não testa nada), e no aparelho não existe `window` — sobra o
 * endereço público. Quem decide é `baseDoLink`, logo abaixo; esta função fica
 * pura para o teste poder fixar a base.
 */
export function montarLinkDeConvite(codigo: string, base: string = SITE_URL): string {
  const semBarra = base.replace(/\/+$/, '');
  return `${semBarra}/?${PARAM_CONVITE}=${encodeURIComponent(codigo)}`;
}

export function baseDoLink(ehWeb: boolean): string {
  if (ehWeb && typeof window !== 'undefined' && window.location?.origin) return window.location.origin;
  return SITE_URL;
}

/**
 * Guarda o código que chegou pela URL.
 *
 * Ao contrário da etiqueta de aquisição, aqui o ÚLTIMO vence: origem responde
 * "por onde esta conta entrou" e só acontece uma vez, mas um convite é uma ação
 * — quem clicou em dois links quer entrar no segundo, que é o que tem na tela.
 *
 * Guardar zera o dono: link novo é convite novo, e quem vai ser perguntado é
 * quem clicou nele, não quem foi perguntado da vez passada.
 */
export function guardarConvitePendente(codigo: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CHAVE_PENDENTE, JSON.stringify({ codigo, ofertadoPara: null }));
  } catch {
    // navegador sem storage (janela anônima restrita) perde o convite ao trocar
    // de tela; a pessoa ainda pode digitar o código em "Entrar com código".
  }
}

/**
 * Devolve o convite guardado SE ele for desta pessoa.
 *
 * O convite tem que atravessar o login — é aí que está a razão de ele existir —,
 * mas atravessar o login é diferente de atravessar a TROCA DE CONTA. Achado da
 * revisão externa ao fim da sessão de 02/09: o código ficava solto no
 * `localStorage`, que é do navegador e não da sessão, então quem entrasse depois
 * no mesmo computador recebia o convite de outra pessoa — e podia aceitar,
 * entrando num grupo que nunca o chamou.
 *
 * A regra em uma linha: o PRIMEIRO usuário a ver o convite vira o dono dele.
 * Antes disso o dono é `null`, que é o estado de quem clicou no link sem ter
 * conta ainda; para qualquer outro usuário o convite não existe, e é apagado.
 * Amarrar no dono em vez de limpar no logout é de propósito: cobre também a
 * sessão que morre sem passar por lá (expirou, aba fechada, cofre limpo), e não
 * depende de nenhum evento acontecer na hora certa.
 */
export function lerConvitePendente(userId?: string | null): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const cru = localStorage.getItem(CHAVE_PENDENTE);
    if (!cru) return null;

    // Formato antigo (código puro, sem dono): vale como convite ainda sem dono.
    let codigo: string | null;
    let ofertadoPara: string | null = null;
    if (cru.startsWith('{')) {
      const lido: unknown = JSON.parse(cru);
      if (!lido || typeof lido !== 'object') return null;
      const obj = lido as { codigo?: unknown; ofertadoPara?: unknown };
      codigo = normalizarCodigo(typeof obj.codigo === 'string' ? obj.codigo : null);
      ofertadoPara = typeof obj.ofertadoPara === 'string' ? obj.ofertadoPara : null;
    } else {
      codigo = normalizarCodigo(cru);
    }
    if (!codigo) return null;

    if (ofertadoPara && userId && ofertadoPara !== userId) {
      // Convite de outra conta neste mesmo navegador: some, e some de vez.
      limparConvitePendente();
      return null;
    }
    if (!ofertadoPara && userId) {
      localStorage.setItem(CHAVE_PENDENTE, JSON.stringify({ codigo, ofertadoPara: userId }));
    }
    return codigo;
  } catch {
    return null;
  }
}

/**
 * Só ESPIA: diz se há convite pendente desta pessoa, sem gravar nada.
 *
 * `lerConvitePendente` tem efeito colateral de propósito (carimba o dono, apaga
 * o de outra conta), e quem só quer decidir se sai da frente não pode causar
 * isso — nem ser o primeiro a carimbar. Existe para o `EscolhaDePapelGate`, que
 * já tinha escrito na própria documentação que não atropela um convite: quem
 * clicou num link para entrar numa pelada veio para essa conversa, e perguntar
 * antes se ele é organizador ou jogador é ruído na frente dela.
 */
export function espiarConvitePendente(userId?: string | null): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const cru = localStorage.getItem(CHAVE_PENDENTE);
    if (!cru) return null;
    if (!cru.startsWith('{')) return normalizarCodigo(cru);
    const lido: unknown = JSON.parse(cru);
    if (!lido || typeof lido !== 'object') return null;
    const obj = lido as { codigo?: unknown; ofertadoPara?: unknown };
    const codigo = normalizarCodigo(typeof obj.codigo === 'string' ? obj.codigo : null);
    const dono = typeof obj.ofertadoPara === 'string' ? obj.ofertadoPara : null;
    if (dono && userId && dono !== userId) return null;
    return codigo;
  } catch {
    return null;
  }
}

export function limparConvitePendente(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(CHAVE_PENDENTE);
  } catch {
    // nada a fazer: sem storage não havia o que limpar
  }
}

/**
 * Lê a URL da visita atual e guarda o convite, se houver. Devolve o código para
 * quem quiser reagir na hora.
 */
export function capturarConviteDaUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const codigo = lerCodigoDaBusca(window.location?.search ?? '');
  if (codigo) guardarConvitePendente(codigo);
  return codigo;
}

/**
 * Tira o `?convite=` da barra de endereço depois que a pergunta foi respondida.
 *
 * Sem isto o convite volta a cada recarga: a resposta apaga o código guardado,
 * mas a URL continua com o parâmetro, e a próxima abertura o captura de novo —
 * quem já entrou é perguntado outra vez se quer entrar. `replaceState` em vez de
 * `pushState` de propósito: isto não é uma navegação, e não pode criar um passo
 * a mais no botão "voltar".
 *
 * Só o parâmetro do convite sai; o resto da URL fica intacto, inclusive um
 * `utm_source` que ainda não tenha sido lido pela captura de aquisição.
 */
export function limparParamDaUrl(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(PARAM_CONVITE)) return;
    url.searchParams.delete(PARAM_CONVITE);
    window.history?.replaceState?.(window.history.state, '', url.pathname + url.search + url.hash);
  } catch {
    // navegador sem History API não limpa a barra; o pior efeito é a pergunta
    // reaparecer numa recarga, e ela continua sendo recusável.
  }
}
