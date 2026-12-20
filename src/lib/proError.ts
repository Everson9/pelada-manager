/** Traduz recusa de RLS numa escrita de feature Pro.
 *
 *  Depois que o gate virou real no banco (RLS exigindo `is_pelada_pro`), toda
 *  escrita numa tabela Pro pode falhar com "new row violates row-level
 *  security policy for table ..." — mensagem de Postgres, escrita pra
 *  desenvolvedor, que não diz ao dono da pelada nem o que aconteceu nem o que
 *  fazer.
 *
 *  Em condições normais o usuário nunca chega aqui: a interface trava antes
 *  (PaywallCard/ProLock). Isso é a rede de segurança pros casos em que os
 *  dois lados divergem — assinatura que venceu entre o carregamento da tela e
 *  o toque no botão, sessão com estado velho em cache, webhook da Stripe
 *  atrasado. */
const RLS_MARKERS = ['row-level security', 'row level security', 'violates row-level'];

export function isProDenied(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === '42501') return true;
  const msg = (error.message ?? '').toLowerCase();
  return RLS_MARKERS.some((marker) => msg.includes(marker));
}

/** Devolve a mensagem pronta pra tela: a de paywall quando a recusa foi de
 *  RLS, senão o erro original (não mascara falha de rede nem bug de verdade
 *  como se fosse cobrança). Retorna null quando não houve erro. */
export function proErrorMessage(
  error: { message?: string; code?: string } | null | undefined,
  scope: 'pelada' | 'member' = 'pelada'
): string | null {
  if (!error) return null;
  if (!isProDenied(error)) return error.message ?? 'Não deu pra salvar agora.';
  return scope === 'pelada'
    ? 'Esse recurso é do plano Pelada Pro. Assine pra liberar — o que já foi salvo continua aí.'
    : 'Esse recurso é do plano Jogador Pro. Assine pra liberar.';
}
