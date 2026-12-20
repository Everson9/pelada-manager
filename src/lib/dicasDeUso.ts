import type { PapelInicial } from '@/src/state/ProfileContext';

/**
 * O guia de primeiro uso deste app, em forma de lista.
 *
 * Duas decisões moram aqui, e são elas que separam isto de um tutorial:
 *
 * 1. **A dica nasce do ESTADO, não do papel.** Só a primeira dica de cada fila
 *    olha o que a pessoa respondeu no começo ("vou organizar" / "só vou jogar").
 *    Todas as outras perguntam o que é verdade agora: já tem pelada? é dono de
 *    alguma? tem rodada aberta? É por isso que quem entrou dizendo "só vou
 *    jogar" e um dia cria a própria pelada recebe o caminho do organizador na
 *    hora, sem mexer em nada no perfil — o gatilho é o ato, não o rótulo.
 *
 * 2. **A dica mora na tela onde a ação mora.** Nada de carrossel de cinco telas
 *    no cadastro: ninguém lê, e ainda gasta o único momento em que a pessoa
 *    estava com pressa pra ver o app. Cada dica só aparece na rota onde o botão
 *    que ela descreve existe.
 *
 * Regras de convivência: uma dica por vez, sempre dispensável num toque, e
 * dispensada é para sempre (a chave vai pro perfil, no servidor — ver
 * `profiles.dicas_vistas`). Quem faz a ação antes da dica aparecer nunca vê a
 * dica, porque a condição deixa de valer.
 *
 * A dica aparece em modal, no meio da tela. O primeiro desenho era um cartão
 * discreto no rodapé e o dono derrubou pelo motivo certo: aviso que não interrompe
 * é aviso que não é lido — a pessoa passa por cima dele e o guia não existe. O
 * preço disso é que cada dica precisa valer a interrupção, e é por isso que são
 * nove e não trinta.
 */

export interface ContextoDoGuia {
  /** Rota atual (`usePathname`). */
  rota: string;
  /** O que a pessoa respondeu no primeiro uso. Só a 1ª dica de cada fila usa. */
  papel: PapelInicial | null;
  /** Já participa de pelo menos uma pelada, de quem quer que seja. */
  temPelada: boolean;
  /** É dono ou diretoria de alguma pelada — quem vê botão de gestão. */
  ehOrganizador: boolean;
  /** Existe rodada marcada na pelada ativa. */
  temRodadaAberta: boolean;
  /** A rodada ativa já começou (bola rolando). */
  rodadaComecou: boolean;
  /** A pelada ativa é Pro. */
  peladaPro: boolean;
}

/**
 * O botão que leva à ação de que a dica fala.
 *
 * Existe porque dica sem porta é enfeite: "o dinheiro fica no Financeiro" obriga a
 * pessoa a fechar o aviso, procurar o menu e lembrar o nome da tela. Dica com botão
 * é uma frase e um caminho.
 *
 * Fica de fora de propósito quando a ação mora na tela em que a dica já apareceu
 * (confirmar presença, entrar com código): mandar a pessoa para onde ela já está é
 * pior que não ter botão.
 */
export interface AcaoDaDica {
  rotulo: string;
  rota: string;
}

export interface DicaDeUso {
  /** Chave gravada em `profiles.dicas_vistas`. Nunca reaproveitar uma chave:
   *  quem já dispensou a antiga não veria a nova. */
  chave: string;
  titulo: string;
  texto: string;
  /** Ícone Ionicons. */
  icone: string;
  /** Botão que leva ao lugar da ação. Ausente = a ação está nesta mesma tela. */
  acao?: AcaoDaDica;
  quando: (c: ContextoDoGuia) => boolean;
}

const emPeladas = (c: ContextoDoGuia) => c.rota === '/peladas';
const naLista = (c: ContextoDoGuia) => c.rota === '/roster';
const naRodada = (c: ContextoDoGuia) => c.rota === '/matchday';

/**
 * Ordem = prioridade. O guia mostra a PRIMEIRA dica ainda não dispensada cuja
 * condição vale agora, e só ela.
 */
export const DICAS: DicaDeUso[] = [
  // ---- porta de entrada: as duas únicas que olham o papel escolhido ----
  {
    chave: 'organizador-criar-pelada',
    acao: { rotulo: 'Criar minha pelada', rota: '/create-event' },
    titulo: 'Comece criando sua pelada',
    texto: 'Nome, dia e local levam menos de um minuto — e dá pra mudar tudo depois. Nada aqui é definitivo.',
    icone: 'add-circle-outline',
    quando: (c) => emPeladas(c) && c.papel === 'organizador' && !c.temPelada,
  },
  {
    chave: 'jogador-entrar-pelada',
    titulo: 'Entre na pelada da sua turma',
    texto: 'Peça o link de convite pra quem organiza: abrindo o link, é só confirmar. Também dá pra ser convidado pelo seu e-mail (o convite aparece aqui) ou digitar o código em "Entrar com código".',
    icone: 'enter-outline',
    quando: (c) => emPeladas(c) && c.papel === 'jogador' && !c.temPelada,
  },

  // ---- daqui pra baixo, só o estado da conta decide ----
  {
    chave: 'organizador-convidar',
    acao: { rotulo: 'Abrir convites', rota: '/invite' },
    titulo: 'Chame a galera',
    texto: 'Gere o código e mande o LINK no grupo: quem tocar abre o app já com o convite e só confirma. Convidar pelo e-mail da pessoa também funciona — ela vê o convite ao entrar.',
    icone: 'share-social-outline',
    quando: (c) => (emPeladas(c) || naLista(c)) && c.ehOrganizador && c.temPelada,
  },
  {
    chave: 'organizador-marcar-dia',
    acao: { rotulo: 'Marcar a próxima', rota: '/roster' },
    titulo: 'Marque o dia da próxima',
    texto: 'Enquanto não houver rodada aberta ninguém consegue confirmar presença. Abra o dia, a hora e o local.',
    icone: 'calendar-outline',
    quando: (c) => (emPeladas(c) || naLista(c)) && c.ehOrganizador && c.temPelada && !c.temRodadaAberta,
  },
  {
    chave: 'organizador-financeiro',
    acao: { rotulo: 'Abrir o Financeiro', rota: '/financeiro' },
    titulo: 'O dinheiro fica no Financeiro',
    texto: 'Mensalidade, diária e caixinha do grupo ficam lá — e só você e a diretoria enxergam quem pagou e quem deve.',
    icone: 'cash-outline',
    quando: (c) => naLista(c) && c.ehOrganizador && c.temRodadaAberta,
  },
  {
    chave: 'organizador-configuracoes',
    acao: { rotulo: 'Abrir as configurações', rota: '/roster?abrir=configuracoes' },
    titulo: 'A pelada é do seu jeito',
    texto: 'Capacidade, valor, mensalista ou diarista, quem entra sozinho e quem passa pela diretoria — tudo num lugar só.',
    icone: 'options-outline',
    quando: (c) => naLista(c) && c.ehOrganizador && c.temRodadaAberta,
  },
  {
    chave: 'jogador-confirmar-presenca',
    titulo: 'Confirme sua presença',
    texto: 'Toque no seu nome na lista pra dizer que vai. Quem confirma primeiro garante a vaga quando a pelada lota.',
    icone: 'checkmark-circle-outline',
    quando: (c) => naLista(c) && !c.ehOrganizador && c.temRodadaAberta,
  },
  {
    chave: 'jogador-minha-carta',
    acao: { rotulo: 'Ver minha carta', rota: '/minha-carta' },
    titulo: 'Sua carta evolui',
    texto: 'Gol, assistência e vitória mudam a sua carta de jogador. Veja como ela está agora.',
    icone: 'id-card-outline',
    quando: (c) => (emPeladas(c) || naLista(c)) && c.temPelada,
  },

  // ---- Pro: só depois de a pessoa já ter visto o app funcionando ----
  {
    chave: 'organizador-o-que-muda-no-pro',
    titulo: 'O que muda no Pro',
    texto: 'A pelada funciona inteira de graça. O Pro abre o mural, o histórico completo e as automações — dá pra ver antes de decidir.',
    icone: 'sparkles-outline',
    // Na rodada, não na lista: começar a rodada leva a pessoa para /matchday no
    // mesmo instante em que `rodadaComecou` vira verdade. Com `naLista` a dica
    // nascia e morria no meio da navegação — o dono viu o modal piscar e sumir
    // antes de dar para ler (02/09). Não ficava marcada como vista, então
    // voltava sempre, e sempre sumia igual: uma dica que não existia.
    quando: (c) => naRodada(c) && c.ehOrganizador && c.rodadaComecou && !c.peladaPro,
  },
];

/**
 * Chave especial gravada por "Não mostrar dicas". Precisa ser uma chave própria, e
 * não a lista inteira do catálogo: marcar todas as dicas de hoje desliga o guia
 * hoje, mas a primeira dica nova de uma versão futura voltaria a aparecer para
 * quem já tinha pedido para não ver dica nenhuma. O botão promete "nunca mais", e
 * "nunca" inclui o que ainda não foi escrito.
 */
export const GUIA_DESLIGADO = 'guia-desligado';

/** A primeira dica válida que a pessoa ainda não dispensou, ou null. */
export function proximaDica(contexto: ContextoDoGuia, vistas: string[]): DicaDeUso | null {
  const jaViu = new Set(vistas);
  if (jaViu.has(GUIA_DESLIGADO)) return null;
  return DICAS.find((d) => !jaViu.has(d.chave) && d.quando(contexto)) ?? null;
}
