import { Link } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes, landingSizes, typography } from '@/src/theme/typography';
import { WebAnalyticsBeacon } from '@/src/components/WebAnalyticsBeacon';

/** Preencher somente quando a página oficial da loja estiver publicada. */
const LOJA_PLAY: string | null = null;

interface Depoimento { texto: string; autor: string; }

// Fica vazio até haver frases reais, com autorização de quem as escreveu.
// Inventar depoimento para preencher layout é propaganda enganosa.
const DEPOIMENTOS: Depoimento[] = [];

const PASSOS = [
  ['01', 'Crie a rodada', 'Escolha dia, hora, local e quantas vagas existem.'],
  ['02', 'Chame a turma', 'Convide pelo e-mail ou mande o código no grupo. Quem entrar já cai na lista.'],
  ['03', 'Toque a pelada', 'No dia, faça o check-in, monte os times e registre o que aconteceu no jogo.'],
] as const;

// Uma tela do app para cada afirmação. A versão anterior falava de convite e de
// mural sem mostrar nenhum dos dois — e prometia "convite por link", que NÃO existe:
// o app convida por e-mail (o aviso chega dentro do app) ou por um código que a
// pessoa digita. Texto que promete o que a tela não faz é o defeito mais caro de uma
// landing, porque ele só aparece depois que a pessoa já criou conta.
const BLOCOS = [
  ['Chamar a galera', 'Manda o link no grupo e pronto', 'Copie o link da sua pelada e cole no grupo do WhatsApp: quem tocar já abre o app com o convite na tela e entra confirmando — ninguém entra sem querer. Também dá para convidar por e-mail, ou mandar só o código para quem preferir digitar.', '/telas/convite.jpg', 'Tela de convite com link, código e e-mail'],
  ['Antes de sair de casa', 'Todo mundo sabe se ainda tem vaga', 'A lista mostra quantos confirmaram, quantas vagas sobraram e quem entrou na fila de espera. Goleiro tem vaga separada, então ninguém toma a vaga de linha por engano.', '/telas/lista.jpg', 'Lista da próxima rodada com confirmados, vagas e goleiros'],
  ['Na hora de montar', 'Os times saem equilibrados e ninguém fica esperando para saber com quem joga', 'Você escolhe quantos por time, se o goleiro entra na conta, e sorteia. Quem quiser montar na mão monta antes; e trocar um jogador de lado é um toque.', '/telas/sorteio.jpg', 'Configuração do sorteio de times'],
  ['Nível de cada um', 'Dá uma nota de 1 a 5 estrelas e o app monta os times com ela', 'A classificação técnica é só sua e da diretoria, se você quiser. Ela não muda a ordem da fila nem do check-in: serve para uma coisa só, que é dividir a força entre os times em vez de empilhar os melhores de um lado.', '/telas/classificacao.jpg', 'Lista de jogadores com nota de 1 a 5 estrelas'],
  ['Times prontos', 'Antes da bola rolar você vê se ficou parelho', 'Time A e Time B lado a lado, com a média de estrelas de cada lado e o veredito: equilibrado, leve vantagem ou desbalanceado. Se não ficou bom, trocar um jogador de lado é um toque — e a média muda na hora.', '/telas/equilibrio.jpg', 'Dois times lado a lado com a média de estrelas e o aviso de equilíbrio'],
  ['Com a bola rolando', 'O jogo fica registrado enquanto acontece', 'Faça o check-in, ligue o cronômetro e anote gol, assistência, desarme, defesa difícil, drible, falta e substituição. A fila dos próximos times também fica à mão.', '/telas/partida.jpg', 'Tela de partida com cronômetro e times'],
  ['Caixinha', 'Você sabe o que entrou, o que saiu e o que sobrou', 'Registre mensalista, diarista e despesas da caixinha. Saldo e extrato ficam claros; só dono e diretoria veem quem está devendo.', '/telas/financeiro.jpg', 'Financeiro da pelada com saldo e extrato'],
  ['Recado do grupo', 'O aviso chega a todo mundo, sem se perder no meio da conversa', 'Quadra mudou, alguém leva a bola, a caixinha fechou o mês: o mural guarda o recado e a notificação avisa a turma na hora.', '/telas/mural.jpg', 'Mural da pelada com recados'],
  ['Depois do apito', 'A carta de cada jogador cresce com a pelada', 'As ações do jogo viram XP, nível e estatísticas. Também tem ranking, artilharia por temporada e o tribunal para a galera dar nota depois da rodada.', '/telas/carta.jpg', 'Carta de jogador com nível, XP e estatísticas'],
] as const;

// Trios de telas do mesmo contexto, lado a lado (grade no desktop, arrasta no
// celular). Cobre o que ficava de fora do app antes: menu, configuração,
// notificação, marcar/adiar. Três telas reais por bloco, não uma imagem só —
// assim continuam telas de verdade, e não uma arte estática que desatualiza
// no primeiro ajuste de UI.
const TRIOS = [
  {
    etiqueta: 'Central de comando',
    titulo: 'Tudo da pelada num menu só',
    texto: 'Ranking, financeiro, mural, tribunal, convite — tudo num menu só. Configurações do jeito do seu grupo, com temporada pra separar o ano em ciclos. E notificação pra ninguém perder confirmação, aviso ou resultado.',
    telas: [
      { fonte: '/telas/menu.png', alt: 'Menu da pelada com todos os atalhos' },
      { fonte: '/telas/temporada.png', alt: 'Configuração de temporada da pelada' },
      { fonte: '/telas/notificacoes.png', alt: 'Lista de notificações da pelada' },
    ],
  },
  {
    etiqueta: 'Sem trocar figurinha no grupo',
    titulo: 'Marca ou adia em dois toques',
    texto: 'Chove, faltou gente, trocou a quadra: adia sem cancelar. Confirmação, times e tudo mais continuam do jeito que estavam, e a turma recebe o aviso na hora — sem ninguém digitar "pelada adiada" pela décima vez.',
    telas: [
      { fonte: '/telas/marcar.png', alt: 'Tela de marcar a próxima pelada' },
      { fonte: '/telas/adiar.png', alt: 'Tela de adiar a pelada sem cancelar' },
    ],
  },
] as const;

// Altura real do conteúdo de cada print, em proporção à largura do aparelho —
// a maioria enche a tela (844/390, a proporção do device), mas convite.jpg e
// financeiro.jpg têm conteúdo curto e foram cortados; sem isso o "cover"
// zoom nas imagens cortadas e corta o conteúdo pelas bordas.
const PROPORCAO_APARELHO: Record<string, number> = {
  '/telas/convite.jpg': 800 / 585,
  '/telas/financeiro.jpg': 830 / 585,
};
const PROPORCAO_PADRAO = 844 / 390;

const MAIS_RECURSOS = [
  ['Convidado avulso', 'Alguém que não usa o app? O organizador cadastra pelo nome e a pessoa entra na rodada mesmo assim.'],
  ['Aniversário e histórico', 'O grupo vê os aniversariantes do mês, e as rodadas antigas ficam guardadas com placar e estatística.'],
  ['Abre onde você estiver', 'Funciona no navegador do celular e do computador, e dá para instalar na tela de início como app.'],
] as const;

const PERGUNTAS = [
  ['Dá para usar de graça?', 'Dá, e sem cartão. Lista, times, jogo e caixinha funcionam de graça. O plano Pro é opcional e você só encontra ele dentro do app, se quiser.'],
  ['A galera precisa instalar?', 'Não. Abre no navegador do celular ou computador. No celular, também dá para instalar na tela de início e usar como app.'],
  ['Como alguém entra na minha pelada?', 'Você convida pelo e-mail dela (o convite aparece quando ela entra no app) ou manda um código para ela digitar. Quem não usa o app pode ser cadastrado por você como convidado avulso.'],
  ['Quem vê quem está devendo?', 'Apenas dono e diretoria. Para o restante do grupo, a lista fala de presença e vagas, não de dinheiro.'],
  ['O que acontece com meus dados?', 'A política de privacidade explica o que é guardado, por quanto tempo e como pedir acesso ou exclusão da conta.'],
] as const;

export function LandingScreenContent() {
  const { width } = useWindowDimensions();
  const largo = width >= 900;
  return <View style={styles.raiz}><WebAnalyticsBeacon /><ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
    <Cabecalho /><Hero largo={largo} /><ComoFunciona largo={largo} /><Recursos largo={largo} />
    <Download largo={largo} /><Preco /><Perguntas /><Depoimentos /><Rodape />
  </ScrollView><BarraFixa /></View>;
}

function Tela({ fonte, alt, largura }: { fonte: string; alt: string; largura: number }) {
  const proporcao = PROPORCAO_APARELHO[fonte] ?? PROPORCAO_PADRAO;
  return <View style={[styles.aparelho, { width: largura, height: Math.round(largura * proporcao) }]}>
    <Image source={{ uri: fonte }} style={styles.aparelhoImagem} resizeMode="cover" accessibilityLabel={alt} />
  </View>;
}

// Carrossel de telas do mesmo contexto: no celular arrasta (ScrollView
// horizontal com snap), no desktop cabe tudo lado a lado sem precisar arrastar.
function Carrossel({ telas, largo }: { telas: ReadonlyArray<{ fonte: string; alt: string }>; largo: boolean }) {
  const largura = largo ? 200 : 190;
  if (largo) {
    return <View style={styles.carrosselLargo}>{telas.map((tela) => <Tela key={tela.fonte} {...tela} largura={largura} />)}</View>;
  }
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={largura + 16} decelerationRate="fast"
    contentContainerStyle={styles.carrosselMobile}>
    {telas.map((tela) => <Tela key={tela.fonte} {...tela} largura={largura} />)}
  </ScrollView>;
}

function Cabecalho() {
  return <View style={styles.cabecalho}><View style={styles.marca}>
    <Image source={{ uri: '/logo192.png' }} style={styles.logo} accessibilityLabel="Logo do Pelada Manager" />
    <Text style={styles.marcaNome}>Pelada Manager</Text>
  </View><Link href="/login" asChild><Pressable accessibilityRole="link" style={styles.botaoContorno}><Text style={styles.botaoContornoTexto}>Entrar</Text></Pressable></Link></View>;
}

function Hero({ largo }: { largo: boolean }) {
  return <View style={[styles.secao, styles.hero, largo && styles.heroLargo]}><View style={[styles.heroTexto, largo && styles.heroTextoLargo]}>
    <Text style={styles.olho}>Para quem organiza futebol toda semana</Text>
    <Text accessibilityRole="header" style={[styles.h1, largo && styles.h1Largo]}>A pelada para de depender do grupo</Text>
    <Text style={[styles.subtitulo, largo && styles.subtituloLargo]}>Presença, times, jogo e caixinha no mesmo lugar. Você manda o convite, a turma confirma e, no dia, sabe exatamente quem chegou e quem vai jogar.</Text>
    <View style={[styles.ctas, largo && styles.ctasLargo]}><Link href="/login" asChild><Pressable accessibilityRole="link" style={styles.botaoPrimario}><Text style={styles.botaoPrimarioTexto}>Criar uma pelada</Text></Pressable></Link><Link href="/login" asChild><Pressable accessibilityRole="link" style={styles.botaoSecundario}><Text style={styles.botaoSecundarioTexto}>Fui convidado</Text></Pressable></Link></View>
    <Text style={styles.ajuda}>Grátis para começar. Sem cartão.</Text>
  </View><Tela fonte="/telas/lista.jpg" alt="Lista de presença da próxima rodada" largura={largo ? 304 : 266} /></View>;
}

function ComoFunciona({ largo }: { largo: boolean }) {
  return <View style={styles.secao}><Text accessibilityRole="header" style={styles.h2}>Começa assim</Text><View style={[styles.grade, largo && styles.gradeLarga]}>{PASSOS.map(([numero, titulo, texto]) => <View key={numero} style={[styles.passo, largo && styles.colunaTerco]}><Text style={styles.passoNumero}>{numero}</Text><Text style={styles.cardTitulo}>{titulo}</Text><Text style={styles.cardTexto}>{texto}</Text></View>)}</View></View>;
}

function Recursos({ largo }: { largo: boolean }) {
  return <View style={styles.secao}><Text accessibilityRole="header" style={styles.h2}>Do convite ao pós-jogo</Text>{BLOCOS.map(([etiqueta, titulo, texto, tela, alt], indice) => <View key={etiqueta} style={[styles.bloco, largo && styles.blocoLargo, largo && indice % 2 === 1 && styles.blocoInvertido]}><View style={styles.blocoTexto}><Text style={styles.olho}>{etiqueta}</Text><Text accessibilityRole="header" style={styles.h3}>{titulo}</Text><Text style={styles.cardTexto}>{texto}</Text></View><Tela fonte={tela} alt={alt} largura={largo ? 230 : 244} /></View>)}
    {TRIOS.map((trio) => <View key={trio.etiqueta} style={styles.blocoTrio}><View style={styles.blocoTrioTexto}><Text style={styles.olho}>{trio.etiqueta}</Text><Text accessibilityRole="header" style={styles.h3}>{trio.titulo}</Text><Text style={styles.cardTexto}>{trio.texto}</Text></View><Carrossel telas={trio.telas} largo={largo} /></View>)}
    <View style={[styles.grade, largo && styles.gradeLarga]}>{MAIS_RECURSOS.map(([titulo, texto]) => <View key={titulo} style={[styles.card, largo && styles.colunaTerco]}><View style={styles.marcador} /><Text style={styles.cardTitulo}>{titulo}</Text><Text style={styles.cardTexto}>{texto}</Text></View>)}</View></View>;
}

function Download({ largo }: { largo: boolean }) {
  // O valor vem de configuração e só é usado quando existe; o Router não consegue
  // inferir uma URL externa a partir de `string | null`.
  return <View style={styles.secao}><View style={[styles.download, largo && styles.downloadLargo]}><View style={styles.downloadTexto}><Text style={styles.olho}>Use do seu jeito</Text><Text accessibilityRole="header" style={styles.h2}>Cria em menos de um minuto</Text><Text style={styles.cardTexto}>Nome, data e local — só isso pra abrir a confirmação pra galera. Sem instalar nada: abre no navegador do celular ou do computador, e no celular dá pra adicionar à tela de início pra abrir como app.</Text><View style={styles.downloadAcoes}><Link href="/login" asChild><Pressable accessibilityRole="link" style={styles.botaoPrimario}><Text style={styles.botaoPrimarioTexto}>Usar no navegador</Text></Pressable></Link>{LOJA_PLAY ? <Link href={LOJA_PLAY as never} asChild><Pressable accessibilityRole="link" style={styles.botaoContorno}><Text style={styles.botaoContornoTexto}>Baixar na Play Store</Text></Pressable></Link> : <Text style={styles.ajuda}>A versão Android pela Play Store chega em breve.</Text>}</View></View><Tela fonte="/telas/criar-pelada.png" alt="Formulário de criar uma nova pelada" largura={largo ? 220 : 210} /></View></View>;
}

function Preco() {
  return <View style={styles.secao}><View style={styles.preco}><Text style={styles.olho}>Sem pegadinha</Text><Text accessibilityRole="header" style={styles.h2}>Comece de graça</Text><Text style={styles.cardTexto}>Você cria a pelada, chama a turma e joga sem pagar nada. Quem quiser mais — mural, histórico completo e automações — tem o plano Pro, que aparece dentro do app quando fizer sentido para o seu grupo.</Text><Link href="/login" asChild><Pressable accessibilityRole="link" style={styles.botaoPrimario}><Text style={styles.botaoPrimarioTexto}>Começar agora</Text></Pressable></Link></View></View>;
}

function Perguntas() {
  const [aberta, setAberta] = useState<number | null>(0);
  return <View style={styles.secao}><Text accessibilityRole="header" style={styles.h2}>Perguntas frequentes</Text><View style={styles.faq}>{PERGUNTAS.map(([pergunta, resposta], indice) => { const estaAberta = aberta === indice; return <Pressable key={pergunta} accessibilityRole="button" accessibilityLabel={pergunta} onPress={() => setAberta(estaAberta ? null : indice)} style={styles.faqItem}><View style={styles.faqLinha}><Text style={styles.faqPergunta}>{pergunta}</Text><Text style={styles.faqSinal}>{estaAberta ? '−' : '+'}</Text></View>{estaAberta && <Text style={styles.faqResposta}>{resposta}</Text>}</Pressable>; })}</View></View>;
}

function Depoimentos() {
  if (!DEPOIMENTOS.length) return null;
  return <View style={styles.secao}><Text accessibilityRole="header" style={styles.h2}>Quem já usa</Text><View style={styles.grade}>{DEPOIMENTOS.map((depoimento) => <View key={depoimento.autor} style={styles.card}><Text style={styles.cardTexto}>“{depoimento.texto}”</Text><Text style={styles.cardTitulo}>{depoimento.autor}</Text></View>)}</View></View>;
}

function Rodape() {
  return <View style={styles.rodape}><Text style={styles.rodapeMarca}>Pelada Manager</Text><View style={styles.rodapeLinks}><Link href="/privacy" style={styles.rodapeLink}>Privacidade</Link><Link href="/terms" style={styles.rodapeLink}>Termos de uso</Link><Link href="/login" style={styles.rodapeLink}>Entrar</Link></View><Text style={styles.rodapeNota}>exemplo.com</Text></View>;
}

// No telefone, o convite para começar continua visível sem obrigar a voltar ao topo.
function BarraFixa() {
  const { width } = useWindowDimensions();
  if (width >= 900) return null;
  return <View style={styles.barraFixa}><Link href="/login" asChild><Pressable accessibilityRole="link" style={styles.botaoPrimario}><Text style={styles.botaoPrimarioTexto}>Criar uma pelada</Text></Pressable></Link></View>;
}

const styles = StyleSheet.create({
  raiz: { flex: 1, backgroundColor: colors.bg }, scroll: { paddingBottom: 104 },
  cabecalho: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border }, marca: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, logo: { width: 32, height: 32, borderRadius: radii.sm }, marcaNome: { fontFamily: typography.displayBold, fontSize: 19, color: colors.textPrimary, textTransform: 'uppercase', letterSpacing: 0.8 },
  secao: { width: '100%', maxWidth: 1080, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.xl, gap: spacing.lg }, hero: { alignItems: 'center', paddingTop: 40 }, heroLargo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 48 }, heroTexto: { width: '100%', alignItems: 'center', gap: spacing.md }, heroTextoLargo: { flex: 1, maxWidth: 610, alignItems: 'flex-start' },
  olho: { color: colors.primary, fontSize: 12, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase' }, h1: { fontFamily: typography.display, fontSize: landingSizes.hero, lineHeight: 47, color: colors.textPrimary, textAlign: 'center', textTransform: 'uppercase' }, h1Largo: { fontSize: landingSizes.heroWide, lineHeight: 64, textAlign: 'left' }, h2: { fontFamily: typography.displayBold, fontSize: 29, lineHeight: 30, color: colors.textPrimary, textTransform: 'uppercase', letterSpacing: 0.3 }, h3: { fontFamily: typography.displayBold, fontSize: 25, lineHeight: 26, color: colors.textPrimary, textTransform: 'uppercase' }, subtitulo: { maxWidth: 620, color: colors.textSecondary, fontSize: 16, lineHeight: 24, textAlign: 'center' }, subtituloLargo: { fontSize: fontSizes.heading, lineHeight: 27, textAlign: 'left' }, ajuda: { color: colors.textMuted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  ctas: { width: '100%', maxWidth: 440, gap: spacing.sm }, ctasLargo: { flexDirection: 'row', maxWidth: 490 }, botaoPrimario: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radii.md, paddingHorizontal: spacing.lg, paddingVertical: 14 }, botaoPrimarioTexto: { color: colors.bg, fontSize: fontSizes.body, fontWeight: '800' }, botaoSecundario: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong, paddingHorizontal: spacing.lg, paddingVertical: 14 }, botaoSecundarioTexto: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' }, botaoContorno: { alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong, paddingHorizontal: spacing.lg, paddingVertical: 10 }, botaoContornoTexto: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  aparelho: { borderRadius: 28, borderWidth: 6, borderColor: colors.surfaceRaised, backgroundColor: colors.surfaceRaised, overflow: 'hidden', shadowColor: colors.shadow, shadowOpacity: 0.42, shadowRadius: 28, shadowOffset: { width: 0, height: 16 }, elevation: 10 }, aparelhoImagem: { width: '100%', height: '100%' }, grade: { gap: spacing.md }, gradeLarga: { flexDirection: 'row', flexWrap: 'wrap' }, colunaTerco: { flexBasis: '31%', flexGrow: 1 }, passo: { minHeight: 166, gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg }, passoNumero: { color: colors.primary, fontFamily: typography.display, fontSize: 32 },
  bloco: { alignItems: 'center', gap: spacing.lg, padding: spacing.lg, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border }, blocoLargo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.xl, paddingHorizontal: spacing.xl }, blocoInvertido: { flexDirection: 'row-reverse' }, blocoTexto: { flex: 1, maxWidth: 570, gap: spacing.sm }, card: { flexGrow: 1, gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.lg }, marcador: { width: 30, height: 5, borderRadius: radii.pill, backgroundColor: colors.primary }, cardTitulo: { color: colors.textPrimary, fontSize: 16, fontWeight: '800' }, cardTexto: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  blocoTrio: { alignItems: 'center', gap: spacing.lg, padding: spacing.lg, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border }, blocoTrioTexto: { width: '100%', maxWidth: 620, alignItems: 'center', gap: spacing.sm }, carrosselLargo: { flexDirection: 'row', justifyContent: 'center', gap: spacing.lg, flexWrap: 'wrap' }, carrosselMobile: { gap: spacing.md, paddingHorizontal: spacing.xs, paddingVertical: spacing.xs },
  download: { alignItems: 'flex-start', gap: spacing.md, backgroundColor: colors.surfaceRaised, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.borderStrong, padding: spacing.xl }, downloadLargo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xl }, downloadTexto: { flex: 1, gap: spacing.md }, downloadAcoes: { width: '100%', gap: spacing.sm, alignItems: 'flex-start' }, preco: { alignItems: 'flex-start', gap: spacing.md, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.xl }, faq: { gap: spacing.sm }, faqItem: { gap: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md }, faqLinha: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }, faqPergunta: { flex: 1, color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '800' }, faqSinal: { color: colors.primary, fontSize: fontSizes.title, lineHeight: 24, fontWeight: '700' }, faqResposta: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
  rodape: { alignItems: 'center', gap: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.lg, paddingVertical: spacing.xl }, rodapeMarca: { color: colors.textPrimary, fontFamily: typography.displayBold, fontSize: fontSizes.heading, textTransform: 'uppercase', letterSpacing: 0.7 }, rodapeLinks: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.lg }, rodapeLink: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' }, rodapeNota: { color: colors.textMuted, fontSize: 12 }, barraFixa: { position: 'absolute', right: 0, bottom: 0, left: 0, backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.border, padding: spacing.md },
});
