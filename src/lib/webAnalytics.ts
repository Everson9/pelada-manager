// Regras da medição de audiência (Cloudflare Web Analytics), separadas do
// componente de propósito: o componente puxa o AuthContext, que puxa o cliente
// Supabase, que exige URL de ambiente e derruba a suíte inteira antes do
// primeiro teste rodar. Regra que se testa mora onde nada de infraestrutura
// mora junto.

// Público por natureza: viaja no HTML de todo visitante e identifica o site,
// não a pessoa. A medição não usa cookie nem identificador de visitante.
export const CF_BEACON_TOKEN = '1d469a8592c24d58b6c95a459d29e137';

// O beacon lê a URL da página SOZINHO, e manda inteira. Por isso a guarda não
// pode ser só "esta é uma página pública": a volta do login com Google cai com
// `?code=<uuid>` na barra, e a recuperação de senha carrega token na URL.
// Mandar isso para um terceiro é entregar credencial, não contar visita.
const PARAMETRO_SENSIVEL = /(^|[?&])(code|token|access_token|refresh_token)=/i;

export function podeMedir(search: string, jaInjetado: boolean): boolean {
  if (jaInjetado) return false;
  return !PARAMETRO_SENSIVEL.test(search);
}

// O beacon monitora navegação de SPA por padrão: ele troca o history.pushState
// e escuta popstate, então continua reportando DEPOIS que a pessoa entra — a
// sessão começa sem recarregar a página, e as telas de dentro do app iriam
// embora com o beacon já carregado. Não adianta remover a tag: quem reporta é o
// código já em execução, não o elemento. `spa: false` é o desligamento oficial
// (o próprio beacon mapeia "false" para SpaMonitoringType.None), e sobra o que a
// política promete: a contagem da visita que abriu a página pública.
export const CF_BEACON_CONFIG = { token: CF_BEACON_TOKEN, spa: false };
