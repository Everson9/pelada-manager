// Idade a partir da data de nascimento, e a régua dos termos.
//
// Os termos de uso (`app/terms.tsx`, "Quem pode usar") dizem desde 21/08 que
// conta própria é de 18+, que entre 16 e 18 é preciso autorização de quem
// responde pela pessoa, e que menor de 16 não deve ter conta. O cadastro nunca
// checou nada disso — a auditoria LGPD de 27/08 achou o buraco com um menor de
// 18 já na base (gap #1 de `.lgpd/gaps.md`).
//
// A regra vale para o dado NOVO, digitado agora. Conta que já existe não é
// bloqueada retroativamente por este arquivo: o que fazer com ela é decisão do
// dono, prevista nos próprios termos, e não de uma validação de formulário.

export const IDADE_MINIMA_CONTA = 16;
export const IDADE_AUTORIZACAO_RESPONSAVEL = 18;

export const MENSAGEM_MENOR_DE_16 =
  'Os Termos de Uso não permitem conta própria para menores de 16 anos. Um organizador adulto pode incluir a pessoa na pelada.';

export const AVISO_16_A_18 =
  'Entre 16 e 18 anos, é preciso que a pessoa responsável por você conheça e autorize o uso do app.';

/** Idade em anos completos na data de referência (padrão: hoje). */
export function idadeEmAnos(nascimento: Date, hoje: Date = new Date()): number {
  let anos = hoje.getFullYear() - nascimento.getFullYear();
  const aniversarioAindaNaoChegou =
    hoje.getMonth() < nascimento.getMonth() ||
    (hoje.getMonth() === nascimento.getMonth() && hoje.getDate() < nascimento.getDate());
  if (aniversarioAindaNaoChegou) anos -= 1;
  return anos;
}

export type VeredictoIdade =
  | { permitido: true; aviso: string | null }
  | { permitido: false; erro: string };

/** A régua dos termos aplicada a uma data já validada como real e no passado. */
export function avaliaIdade(nascimento: Date, hoje: Date = new Date()): VeredictoIdade {
  const anos = idadeEmAnos(nascimento, hoje);
  if (anos < IDADE_MINIMA_CONTA) return { permitido: false, erro: MENSAGEM_MENOR_DE_16 };
  if (anos < IDADE_AUTORIZACAO_RESPONSAVEL) return { permitido: true, aviso: AVISO_16_A_18 };
  return { permitido: true, aviso: null };
}

/** Insere as barras enquanto a pessoa digita DD/MM/AAAA. */
export function mascaraNascimento(entrada: string): string {
  const digitos = entrada.replace(/\D/g, '').slice(0, 8);
  if (digitos.length > 4) return `${digitos.slice(0, 2)}/${digitos.slice(2, 4)}/${digitos.slice(4)}`;
  if (digitos.length > 2) return `${digitos.slice(0, 2)}/${digitos.slice(2)}`;
  return digitos;
}

export type LeituraNascimento =
  | { ok: true; iso: string; aviso: string | null }
  | { ok: false; erro: string };

/**
 * Lê uma data digitada em DD/MM/AAAA e aplica a régua dos termos de uma vez —
 * é o mesmo caminho no cadastro e no perfil, para as duas telas nunca
 * discordarem sobre quem pode ter conta.
 */
export function lerNascimento(texto: string, hoje: Date = new Date()): LeituraNascimento {
  const m = texto.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return { ok: false, erro: 'Data de nascimento inválida. Use DD/MM/AAAA.' };

  const [, dStr, moStr, yStr] = m;
  const d = Number(dStr);
  const mo = Number(moStr);
  const y = Number(yStr);
  const dataReal = new Date(y, mo - 1, d);
  const ehDataReal =
    dataReal.getFullYear() === y && dataReal.getMonth() === mo - 1 && dataReal.getDate() === d;
  if (!ehDataReal || y < 1900 || y > hoje.getFullYear()) {
    return { ok: false, erro: 'Data de nascimento inválida — confira o dia, mês e ano.' };
  }
  if (dataReal.getTime() > hoje.getTime()) {
    return { ok: false, erro: 'Data de nascimento não pode ser no futuro.' };
  }

  const veredicto = avaliaIdade(dataReal, hoje);
  if (!veredicto.permitido) return { ok: false, erro: veredicto.erro };
  return { ok: true, iso: `${yStr}-${moStr}-${dStr}`, aviso: veredicto.aviso };
}
