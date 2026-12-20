import { useEffect, useState } from 'react';

import { supabase } from '@/src/lib/supabase';
import { deveTrancar, type MigracaoEmailLegado } from '@/src/lib/emailLegado';

export type EstadoDaTrava = 'carregando' | 'trancado' | 'livre';

/** Quantas vezes insistir quando a leitura falha, e o intervalo entre elas. */
const TENTATIVAS = 3;
const ESPERA_MS = 3000;

/**
 * Esta conta está presa na tela de confirmar o e-mail legado?
 *
 * Existe porque a trava do e-mail legado é de CLIENTE: o servidor não recusa
 * nada de quem não confirmou, quem prende é um `Modal` sem botão de fechar
 * (`LegacyEmailExpiryGate`). Então qualquer outro diálogo que suba por cima
 * dele não é só um empilhamento feio — é uma saída da trava, com um botão que
 * funciona. Foi exatamente isso que a revisão do Codex achou no
 * `ConviteLinkGate` em 02/09: conta trancada entrava numa pelada pelo link.
 *
 * **Três estados, não dois, e a resposta anda junto do dono dela.** As duas
 * primeiras versões caíram na mesma armadilha por caminhos diferentes: a que
 * devolvia `boolean` começando em `false` dizia "livre" enquanto não sabia; e a
 * que já tinha 'carregando' guardava a resposta num estado solto, então numa
 * troca de sessão o 'livre' do usuário ANTERIOR valia por um render para o
 * novo. Por isso o estado carrega o `userId` a que ele responde: pergunta de
 * outro usuário não tem resposta ainda, e ponto.
 *
 * **Falha de rede não vira "livre".** Insiste três vezes; se nem assim, fica em
 * 'carregando' para sempre, e isso é deliberado. Quem depende disto esconde a
 * própria tela enquanto não sabe — o custo é um convite que não é oferecido (a
 * pessoa ainda pode digitar o código em "Entrar com código"), e o custo do
 * outro lado seria destrancar uma conta trancada.
 *
 * A REGRA continua morando num lugar só (`deveTrancar`); o que se repete aqui é
 * a leitura da linha, e a repetição é deliberada. `LegacyEmailExpiryGate` lê o
 * mesmo dado com relógio de 10s e escuta de primeiro plano, porque ele precisa
 * DESTRANCAR sozinho quando a pessoa confirma noutro aparelho. Quem só quer
 * saber se deve sumir da tela não precisa disso, e reescrever aquele gate — a
 * única coisa entre 32 contas reais e o app delas a partir de 10/09 — para
 * economizar quatro linhas seria trocar risco por elegância.
 */
export function useEmailLegadoTrancado(userId: string | undefined): EstadoDaTrava {
  // A resposta guarda de QUEM ela é. Sem isso, o render em que o `userId` muda
  // ainda enxerga a conclusão da conta anterior.
  const [resposta, setResposta] = useState<{ de: string | undefined; estado: EstadoDaTrava }>({
    de: undefined,
    estado: 'carregando',
  });

  useEffect(() => {
    if (!userId) {
      setResposta({ de: undefined, estado: 'livre' });
      return;
    }
    let vivo = true;
    let relogio: ReturnType<typeof setTimeout> | null = null;

    async function tentar(restantes: number) {
      const { data, error } = await supabase
        .from('legacy_email_migrations')
        .select('status,grace_ends_at')
        .eq('user_id', userId!)
        .maybeSingle();
      if (!vivo) return;
      if (error) {
        if (restantes > 0) relogio = setTimeout(() => void tentar(restantes - 1), ESPERA_MS);
        return; // sem resposta, segue 'carregando' — nunca 'livre'
      }
      const trancado = deveTrancar((data as MigracaoEmailLegado | null) ?? null, Date.now());
      setResposta({ de: userId, estado: trancado ? 'trancado' : 'livre' });
    }

    void tentar(TENTATIVAS - 1);
    return () => {
      vivo = false;
      if (relogio) clearTimeout(relogio);
    };
  }, [userId]);

  return resposta.de === userId ? resposta.estado : 'carregando';
}
