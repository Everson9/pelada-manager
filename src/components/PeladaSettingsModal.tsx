import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import Ionicons from '@expo/vector-icons/Ionicons';
import { confirmAction } from '@/src/lib/confirm';
import { DIAS_SEMANA, isValidHora, maskHora, nextDateForWeekday, parseIntField } from '@/src/lib/validators';
import { uploadPeladaCrest } from '@/src/lib/peladaCrest';
import { supabase } from '@/src/lib/supabase';
import { colors, gradients, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { insetBarraInferior } from '@/src/theme/insets';
import { PaywallCard } from './PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { ProLock } from './pro/ProLock';
import { SeasonTab } from './season/SeasonTab';
import { SubscriptionManageModal } from './SubscriptionManageModal';
import { useAppState } from '@/src/state/AppStateContext';
import { fontSizes } from '@/src/theme/typography';

const MAX_NAME_LENGTH = 60;

/** Texto do campo para um limite numérico opcional. Zero é valor legítimo em
 *  cota de goleiro, vagas e convite ("sem separação", "nenhuma vaga", "ninguém
 *  convida"), então testar por truthiness apagaria o campo e faria o ajuste
 *  parecer nunca configurado (UAT 24/08, B1-01). */
function limitField(value: number | undefined | null): string {
  return value == null ? '' : String(value);
}

const MENSALISTA_CUTOFF_PRESETS = [
  { label: 'No horário', minutesBefore: 0 },
  { label: '5 min antes', minutesBefore: 5 },
  { label: '10 min antes', minutesBefore: 10 },
  { label: '15 min antes', minutesBefore: 15 },
];

/** hora - minutesBefore, wrapping around midnight. Returns null when hora
 *  isn't a valid HH:MM yet (nothing to compute the preset against). */
function subtractMinutes(hora: string, minutesBefore: number): string | null {
  if (!isValidHora(hora)) return null;
  const [hh, mm] = hora.split(':').map(Number);
  const total = (hh * 60 + mm - minutesBefore + 24 * 60) % (24 * 60);
  const outHH = Math.floor(total / 60);
  const outMM = total % 60;
  return `${String(outHH).padStart(2, '0')}:${String(outMM).padStart(2, '0')}`;
}

type SettingsTab = 'geral' | 'vagas' | 'goleiro' | 'automacao' | 'mercado' | 'sorteio' | 'temporada';

const SETTINGS_TABS: { key: SettingsTab; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'geral', label: 'Geral', icon: 'options-outline' },
  { key: 'vagas', label: 'Vagas', icon: 'people-outline' },
  { key: 'goleiro', label: 'Goleiro', icon: 'shield-checkmark-outline' },
  { key: 'sorteio', label: 'Sorteio', icon: 'shuffle-outline' },
  { key: 'automacao', label: 'Automação', icon: 'time-outline' },
  { key: 'mercado', label: 'Tribunal', icon: 'star-outline' },
  { key: 'temporada', label: 'Temporada', icon: 'calendar-outline' },
];

/** A aba Temporada grava direto pelas RPCs, sem passar pelo rascunho do modal
 *  (ADM-08 da spec de temporadas). Fica de fora de tudo que fala de pendência:
 *  ponto na aba, aviso de descartar e rodapé de "não salvo". */
type DraftTab = Exclude<SettingsTab, 'temporada'>;
const DRAFT_TABS = SETTINGS_TABS.filter((tab): tab is { key: DraftTab; label: string; icon: keyof typeof Ionicons.glyphMap } => tab.key !== 'temporada');
const NO_DIRTY_TABS: Record<DraftTab, boolean> = {
  geral: false, vagas: false, goleiro: false, automacao: false, mercado: false, sorteio: false,
};

export interface PeladaDefaults {
  defaultHora?: string;
  defaultHoraFim?: string;
  defaultLocal?: string;
  defaultCapacidade?: number;
  mensalistaMode?: boolean;
  mensalistaLimit?: number;
  diaristaLimit?: number;
  mensalistaLimitEnabled?: boolean;
  goleiroMode?: boolean;
  goleiroLimit?: number;
  modoTimes?: 'sorteio' | 'fechados';
  goleiroFixo?: boolean;
  conviteLimitPorMembro?: number;
  autoAberturaEnabled?: boolean;
  autoAberturaDiaSemana?: number;
  autoAberturaHora?: string;
  autoEncerramentoEnabled?: boolean;
  mercadoVotingWindowHours?: number;
  contestarStatsEnabled?: boolean;
  sorteioMensalistaPrioridade?: boolean;
  sorteioMensalistaCutoffHora?: string;
  defaultTeamSize?: number;
  sorteioOrdemChegadaEnabled?: boolean;
  sorteioRetardatarioEnabled?: boolean;
  sorteioRetardatarioMinutos?: number;
  sorteioClassificacaoEnabled?: boolean;
  estrelasVisiveisParaTodos?: boolean;
  financeiroTransparente?: boolean;
}

interface PeladaSettingsModalProps {
  visible: boolean;
  /** Only gates the mensalista/diarista pool fields (aba Vagas) — those feed
   *  live confirmation math for the round that's already open/rolling
   *  (orderConfirmedWithTiers reads them straight off the pelada), so
   *  changing them mid-round would flip who's "dentro" vs waitlisted for
   *  someone already confirmed. Everything else here only affects the NEXT
   *  round or a not-yet-happened action (sorteio, encerramento, mercado),
   *  so it stays editable even with a round marked — previously the whole
   *  modal was locked, forcing "cancele a rodada" just to bump something
   *  as harmless as the goleiro limit. */
  locked?: boolean;
  peladaId: string;
  peladaName: string;
  defaults: PeladaDefaults;
  /** Pelada Pro branding — upload gated on this being true; otherwise a
   *  PaywallCard replaces the upload control. */
  isPeladaPro: boolean;
  crestUrl?: string | null;
  /** Crest upload writes straight to `peladas.crest_url` (instant, like the
   *  profile photo elsewhere) instead of going through onSave's defaults
   *  payload — called afterward so the caller can refresh local state. */
  onCrestChanged?: () => void;
  /** Only passed for the dono — deleting the whole pelada is owner-only. */
  onDelete?: () => Promise<string | null>;
  /** Dono OU diretoria. A aba Temporada mostra as ações só pra quem o servidor
   *  deixaria executá-las (`is_pelada_organizer`), em vez de oferecer botão que
   *  só devolve erro. */
  canManageSeasons: boolean;
  onClose: () => void;
  onSave: (peladaName: string, defaults: PeladaDefaults) => Promise<string | null>;
}

/** Renames the pelada + edits the persistent round defaults (hora/local/valor/
 *  capacidade) that "Marcar pelada" (OpenPeladaModal) prefills from — data is
 *  deliberately excluded here since it changes every round and already
 *  prefills from the previous event's literal date. */
export function PeladaSettingsModal({
  visible,
  locked = false,
  peladaId,
  peladaName,
  defaults,
  isPeladaPro,
  crestUrl,
  onCrestChanged,
  onDelete,
  canManageSeasons,
  onClose,
  onSave,
}: PeladaSettingsModalProps) {
  const { state } = useAppState();
  const [manageSubscriptionOpen, setManageSubscriptionOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [crestUploading, setCrestUploading] = useState(false);
  const [crestError, setCrestError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<SettingsTab>('geral');
  const [nameInput, setNameInput] = useState(peladaName);
  const [hora, setHora] = useState('');
  const [horaFim, setHoraFim] = useState('');
  const [local, setLocal] = useState('');
  const [capacidade, setCapacidade] = useState('');
  const [mensalistaMode, setMensalistaMode] = useState(false);
  const [mensalistaLimit, setMensalistaLimit] = useState('');
  const [diaristaLimit, setDiaristaLimit] = useState('');
  const [mensalistaLimitEnabled, setMensalistaLimitEnabled] = useState(true);
  const [modoTimes, setModoTimes] = useState<'sorteio' | 'fechados'>('sorteio');
  const [goleiroMode, setGoleiroMode] = useState(false);
  const [goleiroLimit, setGoleiroLimit] = useState('');
  const [goleiroFixo, setGoleiroFixo] = useState(true);
  const [conviteLimit, setConviteLimit] = useState('');
  const [autoAberturaEnabled, setAutoAberturaEnabled] = useState(false);
  const [autoAberturaDiaSemana, setAutoAberturaDiaSemana] = useState<number | null>(null);
  const [autoAberturaHora, setAutoAberturaHora] = useState('');
  const [autoEncerramentoEnabled, setAutoEncerramentoEnabled] = useState(false);
  const [mercadoVotingWindowHours, setMercadoVotingWindowHours] = useState('5');
  const [contestarStatsEnabled, setContestarStatsEnabled] = useState(true);
  const [sorteioMensalistaPrioridade, setSorteioMensalistaPrioridade] = useState(false);
  const [sorteioMensalistaCutoffHora, setSorteioMensalistaCutoffHora] = useState('');
  const [defaultTeamSize, setDefaultTeamSize] = useState('');
  const [sorteioOrdemChegadaEnabled, setSorteioOrdemChegadaEnabled] = useState(true);
  const [sorteioRetardatarioEnabled, setSorteioRetardatarioEnabled] = useState(true);
  const [sorteioRetardatarioMinutos, setSorteioRetardatarioMinutos] = useState('5');
  const [sorteioClassificacaoEnabled, setSorteioClassificacaoEnabled] = useState(true);
  const [estrelasVisiveisParaTodos, setEstrelasVisiveisParaTodos] = useState(true);
  const [financeiroTransparente, setFinanceiroTransparente] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorTab, setErrorTab] = useState<SettingsTab | null>(null);
  const [dirtyTabs, setDirtyTabs] = useState<Record<DraftTab, boolean>>(NO_DIRTY_TABS);
  const savedDraftRef = useRef<Record<DraftTab, string> | null>(null);

  const draftByTab: Record<DraftTab, string> = {
    // `financeiroTransparente` mora na aba GERAL (o toggle é renderizado lá),
    // e por isso a marca de "não salvo" é dela. Estava contado em `mercado`:
    // ligar a transparência acendia o ponto na aba Tribunal, onde não há nada
    // a salvar.
    geral: JSON.stringify([nameInput, hora, horaFim, local, capacidade, autoAberturaDiaSemana, financeiroTransparente]),
    vagas: JSON.stringify([mensalistaMode, mensalistaLimit, diaristaLimit, mensalistaLimitEnabled, conviteLimit]),
    goleiro: JSON.stringify([goleiroMode, goleiroLimit, goleiroFixo]),
    automacao: JSON.stringify([autoAberturaEnabled, autoAberturaHora, autoEncerramentoEnabled]),
    mercado: JSON.stringify([mercadoVotingWindowHours, contestarStatsEnabled]),
    sorteio: JSON.stringify([modoTimes, sorteioMensalistaPrioridade, sorteioMensalistaCutoffHora, defaultTeamSize, sorteioOrdemChegadaEnabled, sorteioRetardatarioEnabled, sorteioRetardatarioMinutos, sorteioClassificacaoEnabled, estrelasVisiveisParaTodos]),
  };
  const draftSignature = JSON.stringify(draftByTab);
  const hasPendingChanges = Object.values(dirtyTabs).some(Boolean);

  // `defaults` chega como objeto literal montado no render do roster, então sua
  // identidade muda a CADA render do roster — e o roster re-renderiza sozinho a
  // cada sync/realtime, que numa pelada ao vivo é o tempo todo. Com `defaults`
  // nas dependências, o efeito abaixo rodava no meio da digitação: apagava o
  // rascunho e ainda zerava `dirtyTabs`, fazendo o rodapé anunciar "Tudo salvo"
  // logo depois de comer a edição. O rascunho só deve ser reconstruído quando o
  // modal ABRE, então os valores entram por ref e a dependência é só `visible`.
  const latestProps = useRef({ peladaName, defaults });
  latestProps.current = { peladaName, defaults };

  useEffect(() => {
    if (!visible) return;
    const { peladaName, defaults } = latestProps.current;
    setActiveTab('geral');
    setNameInput(peladaName);
    setHora(defaults.defaultHora ?? '');
    setHoraFim(defaults.defaultHoraFim ?? '');
    setLocal(defaults.defaultLocal ?? '');
    setCapacidade(defaults.defaultCapacidade ? String(defaults.defaultCapacidade) : '');
    setMensalistaMode(!!defaults.mensalistaMode);
    setMensalistaLimit(limitField(defaults.mensalistaLimit));
    setDiaristaLimit(limitField(defaults.diaristaLimit));
    setMensalistaLimitEnabled(defaults.mensalistaLimitEnabled ?? true);
    setModoTimes(defaults.modoTimes ?? 'sorteio');
    setGoleiroMode(!!defaults.goleiroMode);
    setGoleiroLimit(limitField(defaults.goleiroLimit));
    setGoleiroFixo(defaults.goleiroFixo ?? true);
    setConviteLimit(limitField(defaults.conviteLimitPorMembro));
    setAutoAberturaEnabled(!!defaults.autoAberturaEnabled);
    setAutoAberturaDiaSemana(defaults.autoAberturaDiaSemana ?? null);
    setAutoAberturaHora(defaults.autoAberturaHora ?? '');
    setAutoEncerramentoEnabled(!!defaults.autoEncerramentoEnabled);
    setMercadoVotingWindowHours(String(defaults.mercadoVotingWindowHours ?? 5));
    setContestarStatsEnabled(defaults.contestarStatsEnabled ?? true);
    setSorteioMensalistaPrioridade(!!defaults.sorteioMensalistaPrioridade);
    setSorteioMensalistaCutoffHora(defaults.sorteioMensalistaCutoffHora ?? '');
    setDefaultTeamSize(defaults.defaultTeamSize ? String(defaults.defaultTeamSize) : '');
    setSorteioOrdemChegadaEnabled(defaults.sorteioOrdemChegadaEnabled ?? true);
    setSorteioRetardatarioEnabled(defaults.sorteioRetardatarioEnabled ?? true);
    setSorteioRetardatarioMinutos(String(defaults.sorteioRetardatarioMinutos ?? 5));
    setSorteioClassificacaoEnabled(defaults.sorteioClassificacaoEnabled ?? true);
    setEstrelasVisiveisParaTodos(defaults.estrelasVisiveisParaTodos ?? true);
    setFinanceiroTransparente(!!defaults.financeiroTransparente);
    setError(null);
    setErrorTab(null);
    setDirtyTabs(NO_DIRTY_TABS);
    savedDraftRef.current = {
      geral: JSON.stringify([peladaName, defaults.defaultHora ?? '', defaults.defaultHoraFim ?? '', defaults.defaultLocal ?? '', defaults.defaultCapacidade ? String(defaults.defaultCapacidade) : '', defaults.autoAberturaDiaSemana ?? null, !!defaults.financeiroTransparente]),
      vagas: JSON.stringify([!!defaults.mensalistaMode, limitField(defaults.mensalistaLimit), limitField(defaults.diaristaLimit), defaults.mensalistaLimitEnabled ?? true, limitField(defaults.conviteLimitPorMembro)]),
      goleiro: JSON.stringify([!!defaults.goleiroMode, limitField(defaults.goleiroLimit), defaults.goleiroFixo ?? true]),
      automacao: JSON.stringify([!!defaults.autoAberturaEnabled, defaults.autoAberturaHora ?? '', !!defaults.autoEncerramentoEnabled]),
      mercado: JSON.stringify([String(defaults.mercadoVotingWindowHours ?? 5), defaults.contestarStatsEnabled ?? true]),
      sorteio: JSON.stringify([defaults.modoTimes ?? 'sorteio', !!defaults.sorteioMensalistaPrioridade, defaults.sorteioMensalistaCutoffHora ?? '', defaults.defaultTeamSize ? String(defaults.defaultTeamSize) : '', defaults.sorteioOrdemChegadaEnabled ?? true, defaults.sorteioRetardatarioEnabled ?? true, String(defaults.sorteioRetardatarioMinutos ?? 5), defaults.sorteioClassificacaoEnabled ?? true, defaults.estrelasVisiveisParaTodos ?? true]),
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !savedDraftRef.current) return;
    const currentDrafts = JSON.parse(draftSignature) as Record<DraftTab, string>;
    setDirtyTabs(Object.fromEntries(DRAFT_TABS.map((tab) => [tab.key, currentDrafts[tab.key] !== savedDraftRef.current![tab.key]])) as Record<DraftTab, boolean>);
  }, [visible, draftSignature]);

  function requestClose() {
    if (!hasPendingChanges) {
      onClose();
      return;
    }
    confirmAction(
      'Descartar alterações?',
      'Você tem mudanças que ainda não foram salvas. Se sair agora, elas serão perdidas.',
      'Descartar',
      onClose,
      true
    );
  }

  async function handleSave() {
    if (saving) return;
    const trimmedName = nameInput.trim();
    if (!trimmedName) {
      setErrorTab('geral');
      setError('O nome da pelada é obrigatório.');
      return;
    }
    if (trimmedName.length > MAX_NAME_LENGTH) {
      setErrorTab('geral');
      setError(`Nome muito longo — máximo ${MAX_NAME_LENGTH} caracteres.`);
      return;
    }
    if (!isValidHora(hora) || !isValidHora(horaFim)) {
      setErrorTab('geral');
      setError('Horário inválido — use HH:MM (ex: 19:00).');
      return;
    }
    const parsedCapacidade = parseIntField(capacidade, { min: 1 });
    if (parsedCapacidade.error) {
      setErrorTab('geral');
      setError(parsedCapacidade.error);
      return;
    }
    const parsedMensalistaLimit = parseIntField(mensalistaLimit, { min: 0 });
    if (parsedMensalistaLimit.error) {
      setErrorTab('vagas');
      setError(parsedMensalistaLimit.error);
      return;
    }
    if (mensalistaMode && mensalistaLimitEnabled && parsedMensalistaLimit.value === undefined) {
      setErrorTab('vagas');
      setError('Defina quantas vagas são reservadas para mensalistas.');
      return;
    }
    const parsedDiaristaLimit = parseIntField(diaristaLimit, { min: 0 });
    if (parsedDiaristaLimit.error) {
      setErrorTab('vagas');
      setError(parsedDiaristaLimit.error);
      return;
    }
    const parsedGoleiroLimit = parseIntField(goleiroLimit, { min: 0 });
    if (parsedGoleiroLimit.error) {
      setErrorTab('goleiro');
      setError(parsedGoleiroLimit.error);
      return;
    }
    const parsedConviteLimit = parseIntField(conviteLimit, { min: 0 });
    if (parsedConviteLimit.error) {
      setErrorTab('vagas');
      setError(parsedConviteLimit.error);
      return;
    }
    if (autoAberturaEnabled && (autoAberturaDiaSemana == null || !isValidHora(autoAberturaHora))) {
      setErrorTab('automacao');
      setError('Escolha o dia da semana (aba Geral) e um horário válido (HH:MM) pra abertura automática.');
      return;
    }
    if (sorteioMensalistaCutoffHora.trim() && !isValidHora(sorteioMensalistaCutoffHora)) {
      setErrorTab('sorteio');
      setError('Horário de corte da prioridade de mensalista inválido — use HH:MM (ex: 18:50).');
      return;
    }
    const parsedVotingHours = parseIntField(mercadoVotingWindowHours, { min: 1, max: 10 });
    if (parsedVotingHours.error || parsedVotingHours.value === undefined) {
      setErrorTab('mercado');
      setError('Duração da votação do Tribunal da Pelada precisa ser de 1 a 10 horas.');
      return;
    }
    const parsedDefaultTeamSize = parseIntField(defaultTeamSize, { min: 1, max: 20 });
    if (parsedDefaultTeamSize.error) {
      setErrorTab('sorteio');
      setError('Tamanho padrão do time precisa ser um número válido.');
      return;
    }
    // `min: 0` de proposito: zero significa "perde a prioridade assim que a
    // bola rola", que e' uma escolha legitima — nao um campo vazio.
    const parsedRetardatarioMinutos = parseIntField(sorteioRetardatarioMinutos, { min: 0, max: 90 });
    if (parsedRetardatarioMinutos.error) {
      setErrorTab('sorteio');
      setError('Minutos do retardatário precisa ser um número de 0 a 90.');
      return;
    }
    setError(null);
    setErrorTab(null);
    setSaving(true);
    const saveError = await onSave(trimmedName, {
      defaultHora: hora.trim() || undefined,
      defaultHoraFim: horaFim.trim() || undefined,
      defaultLocal: local.trim() || undefined,
      defaultCapacidade: parsedCapacidade.value,
      mensalistaMode,
      mensalistaLimitEnabled,
      // Kept even while the toggle is off, so re-enabling it restores the same caps.
      mensalistaLimit: mensalistaMode ? parsedMensalistaLimit.value : undefined,
      diaristaLimit: mensalistaMode ? parsedDiaristaLimit.value : undefined,
      conviteLimitPorMembro: parsedConviteLimit.value ?? 0,
      modoTimes,
      goleiroMode,
      goleiroLimit: goleiroMode ? parsedGoleiroLimit.value : undefined,
      goleiroFixo,
      autoAberturaEnabled,
      // Sempre salvo (não só quando a abertura automática tá ligada) — também
      // serve pra pré-preencher a data de "Marcar pelada" manual.
      autoAberturaDiaSemana: autoAberturaDiaSemana ?? undefined,
      autoAberturaHora: autoAberturaEnabled ? autoAberturaHora.trim() || undefined : undefined,
      autoEncerramentoEnabled,
      mercadoVotingWindowHours: parsedVotingHours.value,
      contestarStatsEnabled,
      sorteioMensalistaPrioridade,
      sorteioMensalistaCutoffHora: sorteioMensalistaCutoffHora.trim() || undefined,
      defaultTeamSize: parsedDefaultTeamSize.value,
      sorteioOrdemChegadaEnabled,
      sorteioRetardatarioEnabled,
      // Campo vazio cai no padrao de sempre, nunca em undefined: a coluna e'
      // not null e o reducer trataria a ausencia como 5 mesmo assim.
      sorteioRetardatarioMinutos: parsedRetardatarioMinutos.value ?? 5,
      sorteioClassificacaoEnabled,
      estrelasVisiveisParaTodos,
      financeiroTransparente,
    });
    setSaving(false);
    if (saveError) {
      setError(saveError);
      return;
    }
    // Stays open on success (was auto-closing) — user has to reopen Config
    // to check the value actually persisted otherwise, which is exactly the
    // "did it save or not" uncertainty this is meant to remove.
    setJustSaved(true);
    savedDraftRef.current = draftByTab;
    setDirtyTabs(NO_DIRTY_TABS);
    setTimeout(() => setJustSaved(false), 2500);
  }

  function handleDelete() {
    if (!onDelete || deleting) return;
    confirmAction(
      'Excluir pelada',
      `Isso apaga "${peladaName}" pra sempre — membros, histórico, rodadas, tudo. Não tem como desfazer. Confirma?`,
      'Excluir',
      async () => {
        setDeleting(true);
        const err = await onDelete();
        setDeleting(false);
        if (err) {
          setError(err);
          return;
        }
        onClose();
      },
      true
    );
  }

  async function handleUploadCrest() {
    if (crestUploading || !isPeladaPro) return;
    const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (picked.canceled) return;
    // Alguns navegadores devolvem `canceled: false` com `assets` vazio — ler
    // `[0].uri` direto ali é crash.
    const uriEscolhida = picked.assets?.[0]?.uri;
    if (!uriEscolhida) return;
    setCrestError(null);
    setCrestUploading(true);
    const result = await uploadPeladaCrest(peladaId, uriEscolhida);
    if (!result.url) {
      setCrestError(result.error ?? 'Não foi possível enviar o brasão.');
    } else {
      const { error: saveError } = await supabase.from('peladas').update({ crest_url: result.url }).eq('id', peladaId);
      if (saveError) setCrestError('Não foi possível salvar o brasão.');
      else onCrestChanged?.();
    }
    setCrestUploading(false);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={requestClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={TECLADO_EM_MODAL}>
        <View style={styles.sheet}>
          <LinearGradient colors={gradients.hero} style={styles.headerHero}>
            <View style={styles.headerRow}>
              <View style={styles.headerCopy}>
                <Text style={styles.headerKicker}>CENTRAL DE COMANDO</Text>
                <Text accessibilityRole="header" style={styles.title}>Configurações</Text>
                <Text style={styles.headerSubtitle}>Sua pelada, do seu jeito.</Text>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" style={styles.closeButton} onPress={requestClose} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textPrimary} />
              </Pressable>
            </View>
          </LinearGradient>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {isPeladaPro && (() => {
              const subscription = state.subscriptions.find((s) => s.scope === 'pelada' && s.scopeId === peladaId);
              // A Play também é assinatura paga: escondendo a linha, o dono
              // que assinou pela loja não tinha por onde chegar ao extrato.
              return subscription?.provider === 'asaas' || subscription?.provider === 'google_play' ? (
                <Pressable accessibilityRole="button" style={styles.manageSubscriptionRow} onPress={() => setManageSubscriptionOpen(true)}>
                  <Ionicons name="card-outline" size={16} color={colors.primary} />
                  <Text style={styles.manageSubscriptionText}>Gerenciar assinatura Pelada Pro</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                </Pressable>
              ) : null;
            })()}
            <View style={styles.sectionHeading}><View style={styles.sectionIcon}><Ionicons name="shield-outline" size={16} color={colors.primary} /></View><View style={{ flex: 1 }}><Text accessibilityRole="header" style={styles.sectionTitle}>Brasão da pelada</Text><Text style={styles.sectionEyebrow}>IDENTIDADE DO TIME</Text></View></View>
            <Text style={styles.hint}>
              Aparece no topo da pelada pra todo mundo e pode ser equipado na carta evolutiva
              (Jogador Pro, em Minha Carta).
            </Text>
            {isPeladaPro ? (
              <View style={styles.crestRow}>
                {!!crestUrl && <Image source={{ uri: crestUrl }} contentFit="contain" style={styles.crestPreview} />}
                <Pressable accessibilityRole="button" style={styles.crestButton} onPress={handleUploadCrest} disabled={crestUploading}>
                  {crestUploading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <>
                      <Ionicons name="shield-outline" size={16} color={colors.primary} />
                      <Text style={styles.crestButtonText}>{crestUrl ? 'Trocar brasão' : 'Adicionar brasão'}</Text>
                    </>
                  )}
                </Pressable>
              </View>
            ) : (
              <PaywallCard
                scope="pelada"
                scopeId={peladaId}
                canPurchase={!!onDelete}
                unlocks={unlocksFor(['brasao'])}
              />
            )}
            {crestError && <Text style={styles.error}>{crestError}</Text>}

            <Text style={[styles.label, { marginTop: spacing.lg }]}>Nome da Pelada</Text>
            <TextInput
              style={styles.input}
              value={nameInput}
              onChangeText={setNameInput}
              placeholderTextColor={colors.textMuted}
            />

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.tabBar}
              contentContainerStyle={styles.tabBarContent}
            >
              {SETTINGS_TABS.map((t) => (
                <Pressable accessibilityRole="button"
                  key={t.key}
                  style={[styles.tabButton, activeTab === t.key && styles.tabButtonActive, errorTab === t.key && styles.tabButtonError]}
                  onPress={() => setActiveTab(t.key)}
                >
                  <Ionicons
                    name={t.icon}
                    size={14}
                    color={activeTab === t.key ? colors.bg : colors.textSecondary}
                  />
                  <Text style={[styles.tabButtonText, activeTab === t.key && styles.tabButtonTextActive]} numberOfLines={1}>
                    {t.label}
                  </Text>
                  {t.key !== 'temporada' && dirtyTabs[t.key] && <View style={styles.dirtyDot} />}
                </Pressable>
              ))}
            </ScrollView>

            {activeTab === 'geral' && (
              <>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Padrão pra &quot;Marcar pelada&quot;</Text>
                <Text style={styles.hint}>
                  Usados como padrão ao marcar a próxima pelada.
                </Text>

                <Text style={styles.label}>Horário</Text>
                <TextInput
                  style={styles.input}
                  value={hora}
                  onChangeText={(text) => setHora(maskHora(text))}
                  placeholder="ex: 19:00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  maxLength={5}
                />
                <Text style={styles.label}>Horário de término</Text>
                <TextInput
                  style={styles.input}
                  value={horaFim}
                  onChangeText={(text) => setHoraFim(maskHora(text))}
                  placeholder="ex: 21:00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  maxLength={5}
                />
                <Text style={styles.label}>Dia da semana</Text>
                <Text style={styles.hint}>
                  Opcional — pra pelada semanal fixa. A data de &quot;Marcar pelada&quot; já vem
                  preenchida com o próximo dia assim, mas sempre dá pra editar na hora. Pelada
                  avulsa/sem dia fixo: deixe sem marcar (toque de novo pra desmarcar) e a data
                  volta a só repetir a última digitada, manual como sempre.
                </Text>
                <View style={styles.diaSemanaRow}>
                  {DIAS_SEMANA.map((label, i) => (
                    <Pressable accessibilityRole="button"
                      key={label}
                      style={[styles.diaChip, autoAberturaDiaSemana === i && styles.diaChipActive]}
                      onPress={() => setAutoAberturaDiaSemana((prev) => (prev === i ? null : i))}
                    >
                      <Text style={[styles.diaChipText, autoAberturaDiaSemana === i && styles.diaChipTextActive]}>
                        {label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                {autoAberturaDiaSemana != null && (
                  <Text style={styles.hint}>
                    Próxima data: {nextDateForWeekday(autoAberturaDiaSemana)}
                  </Text>
                )}
                <Text style={styles.label}>Local</Text>
                <TextInput
                  style={styles.input}
                  value={local}
                  onChangeText={setLocal}
                  placeholder="ex: Quadra do bairro"
                  placeholderTextColor={colors.textMuted}
                />
                <Text style={styles.label}>Capacidade (vagas)</Text>
                <TextInput
                  style={styles.input}
                  value={capacidade}
                  onChangeText={setCapacidade}
                  placeholder="ex: 20"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
                {locked && (
                  <Text style={styles.fieldNote}>
                    Vale também para a rodada já marcada — muda só o número de vagas, ninguém perde
                    confirmação nem pagamento.
                  </Text>
                )}

                <ProLock feature="caixaTransparencia" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setFinanceiroTransparente((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Transparência do Caixa</Text>
                    <Text style={styles.hint}>
                      Desligado (padrão): só dono/diretoria veem o Resumo do Financeiro (saldo,
                      entradas/saídas do mês). Ligado: qualquer membro da pelada também vê esse
                      resumo — sem acesso ao detalhe do Caixa (lançamentos) nem à Gestão de
                      Cobranças, só o total.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, financeiroTransparente && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, financeiroTransparente && styles.switchThumbActive]} />
                  </View>
                </Pressable>
                </ProLock>
              </>
            )}

            {activeTab === 'vagas' && (
              <>
                {locked && (
                  <View style={styles.lockedNotice}>
                    <Ionicons name="lock-closed-outline" size={16} color={colors.gold} />
                    <Text style={styles.lockedNoticeText}>
                      A rodada já está marcada — vagas de mensalista/diarista definem a fila de
                      quem já confirmou, por isso ficam travadas até finalizar ou cancelar a
                      rodada. O resto das configurações pode ser alterado normalmente.
                    </Text>
                  </View>
                )}
                {/* Congelamento (REQ-12 da spec de gating): pelada free que JÁ
                    usava modo mensalista continua com ele ligado e pode
                    desligar — o que não pode é ligar de novo. Por isso o
                    ProLock deixa passar quando `mensalistaMode` está ativo,
                    em vez de travar o grupo inteiro e prender o dono num
                    recurso que ele não consegue mais desativar. */}
                <ProLock
                  feature="mensalista"
                  isPro={isPeladaPro || mensalistaMode}
                  scopeId={peladaId}
                  canPurchase={!!onDelete}
                >
                {!isPeladaPro && mensalistaMode && (
                  <View style={styles.lockedNotice}>
                    <Ionicons name="lock-closed-outline" size={16} color={colors.gold} />
                    <Text style={styles.lockedNoticeText}>
                      Modo mensalista é do plano Pro. Sua pelada continua usando o que já estava
                      ligado, mas os limites e valores ficam congelados — e desligar aqui é
                      definitivo até assinar.
                    </Text>
                  </View>
                )}
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setMensalistaMode((prev) => !prev)}
                  disabled={locked}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Modo mensalista</Text>
                    <Text style={styles.hint}>
                      Separa as vagas em dois grupos independentes — mensalista confirma
                      direto, sem esperar a diretoria marcar como pago.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, mensalistaMode && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, mensalistaMode && styles.switchThumbActive]} />
                  </View>
                </Pressable>

                {mensalistaMode && (
                  <Pressable accessibilityRole="button"
                    style={styles.toggleRow}
                    onPress={() => setMensalistaLimitEnabled((prev) => !prev)}
                    disabled={locked || !isPeladaPro}
                  >
                    <View style={{ flex: 1 }}>
                      <Text accessibilityRole="header" style={styles.sectionTitle}>Limitar vagas por grupo</Text>
                      <Text style={styles.hint}>
                        Ligado: mensalista e diarista disputam pools separados, cada um com seu
                        teto. Desligado: mensalista tem prioridade total dentro da capacidade do
                        evento — diarista fica só com o que sobrar.
                      </Text>
                    </View>
                    <View style={[styles.switchTrack, mensalistaLimitEnabled && styles.switchTrackActive]}>
                      <View style={[styles.switchThumb, mensalistaLimitEnabled && styles.switchThumbActive]} />
                    </View>
                  </Pressable>
                )}

                {mensalistaMode && mensalistaLimitEnabled && (
                  <>
                    <Text style={styles.label}>Limite de vagas mensalista</Text>
                    <TextInput
                      style={styles.input}
                      value={mensalistaLimit}
                      onChangeText={setMensalistaLimit}
                      placeholder="ex: 8"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                      editable={!locked && isPeladaPro}
                    />
                    <Text style={styles.label}>Limite de vagas diarista</Text>
                    <TextInput
                      style={styles.input}
                      value={diaristaLimit}
                      onChangeText={setDiaristaLimit}
                      placeholder="ex: 15"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                      editable={!locked && isPeladaPro}
                    />
                  </>
                )}

                {mensalistaMode && !mensalistaLimitEnabled && (
                  <Text style={styles.hint}>
                    A capacidade total do evento (aba Geral) decide o teto — configure lá quantas
                    vagas a rodada tem.
                  </Text>
                )}
                </ProLock>

                <Text accessibilityRole="header" style={styles.sectionTitle}>Convidados</Text>
                <Text style={styles.hint}>
                  Quantos convidados cada membro pode trazer por rodada. O convidado entra
                  como diarista comum, sem conta — some da lista quando a pelada é finalizada.
                  0 desativa a função.
                </Text>
                <Text style={styles.label}>Convites por membro</Text>
                <TextInput
                  style={styles.input}
                  value={conviteLimit}
                  onChangeText={setConviteLimit}
                  placeholder="0"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
              </>
            )}

            {activeTab === 'goleiro' && (
              <>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setGoleiroMode((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Modo goleiro</Text>
                    <Text style={styles.hint}>
                      No sorteio, quem tem &quot;Goleiro&quot; marcado no perfil vai pro gol de cada
                      time em vez de entrar na linha.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, goleiroMode && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, goleiroMode && styles.switchThumbActive]} />
                  </View>
                </Pressable>

                {goleiroMode && (
                  <>
                    <Text style={styles.label}>Limite de goleiros</Text>
                    <Text style={styles.hint}>
                      Limite de goleiros na rodada. O excedente entra na fila.
                    </Text>
                    <TextInput
                      style={styles.input}
                      value={goleiroLimit}
                      onChangeText={setGoleiroLimit}
                      placeholder="ex: 4"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                    />

                    {/* O antigo toggle "Goleiro fixo" foi removido em
                        2026-08-15: virou regra única, sem opção. O goleiro
                        acompanha o time — fica enquanto o time vence, volta
                        pro rodízio quando o time perde. Trocar fora disso é
                        ação manual (substituição/troca de jogador). */}
                    <Text style={styles.hint}>
                      O goleiro acompanha o time: fica em quadra enquanto o time vencer e volta
                      pro rodízio quando o time sair. Com um goleiro só, ele sempre volta. Dá
                      pra trocar manualmente a qualquer momento pela substituição.
                    </Text>
                  </>
                )}
              </>
            )}

            {activeTab === 'sorteio' && (
              <>
                <Text style={styles.label}>Como os times rodam</Text>
                <View style={styles.modoRow}>
                  <Pressable accessibilityRole="button"
                    style={[styles.modoOption, modoTimes === 'sorteio' && styles.modoOptionActive]}
                    onPress={() => setModoTimes('sorteio')}
                  >
                    <Text style={[styles.modoTitle, modoTimes === 'sorteio' && styles.modoTitleActive]}>Sorteio</Text>
                    <Text style={styles.modoHint}>O app monta os times a cada rodada, com quem está na fila.</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button"
                    style={[styles.modoOption, modoTimes === 'fechados' && styles.modoOptionActive]}
                    onPress={() => setModoTimes('fechados')}
                  >
                    <Text style={[styles.modoTitle, modoTimes === 'fechados' && styles.modoTitleActive]}>Times fechados</Text>
                    <Text style={styles.modoHint}>Os times já vêm prontos e giram numa fila. Quem vence fica.</Text>
                  </Pressable>
                </View>

                {/* O texto anterior aqui dizia "menos jogos têm prioridade", que
                    deixou de ser verdade em 2026-08-21: a ordem passou a ser por
                    tempo de espera, e o número de partidas jogadas não decide
                    mais quem entra. Ver `.specs/features/sorteio-fila-real/`. */}
                <Text style={styles.hint}>
                  {modoTimes === 'fechados'
                    ? 'Neste modo o app não sorteia time: ele controla de quem é a vez. Se o time da vez estiver incompleto, você completa puxando do próximo da fila.'
                    : 'Quem está esperando há mais tempo entra primeiro; quem ainda não jogou vem antes de todos. Ajuste os desempates abaixo.'}
                </Text>

                <Text style={styles.label}>Tamanho padrão do time</Text>
                <Text style={styles.hint}>
                  Pré-preenche o sorteio. Você pode mudar no dia da rodada.
                </Text>
                <TextInput
                  style={styles.input}
                  value={defaultTeamSize}
                  onChangeText={setDefaultTeamSize}
                  placeholder="ex: 5"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  maxLength={2}
                />

                <ProLock feature="sorteioDesempate" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setSorteioOrdemChegadaEnabled((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Ordem de chegada</Text>
                    <Text style={styles.hint}>
                      Em empate de jogos, quem chegou primeiro entra antes.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, sorteioOrdemChegadaEnabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, sorteioOrdemChegadaEnabled && styles.switchThumbActive]} />
                  </View>
                </Pressable>
                </ProLock>

                {/* Não é ProLock, pelo mesmo motivo da migration: a regra do
                    retardatário JÁ roda na pelada free hoje. Travar o ajuste
                    seria manter a regra ligada e cobrar pelo botão de
                    desligar. */}
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setSorteioRetardatarioEnabled((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Quem chega tarde espera</Text>
                    <Text style={styles.hint}>
                      Com a rodada já engrenada, quem faz check-in entra pelo fim da fila
                      em vez de furar quem está esperando desde o começo.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, sorteioRetardatarioEnabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, sorteioRetardatarioEnabled && styles.switchThumbActive]} />
                  </View>
                </Pressable>

                {sorteioRetardatarioEnabled && (
                  <>
                    <Text style={styles.label}>Minutos de tolerância</Text>
                    <Text style={styles.hint}>
                      Chegou com a partida rolando há menos que isso, ainda conta como quem
                      chegou junto. Zero = perde a vez assim que a bola rola.
                    </Text>
                    <TextInput
                      style={styles.input}
                      value={sorteioRetardatarioMinutos}
                      onChangeText={setSorteioRetardatarioMinutos}
                      placeholder="ex: 5"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                      maxLength={2}
                    />
                  </>
                )}

                <ProLock feature="sorteioClassificacao" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setSorteioClassificacaoEnabled((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Classificação</Text>
                    <Text style={styles.hint}>
                      Equilibra os times usando a Classificação técnica.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, sorteioClassificacaoEnabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, sorteioClassificacaoEnabled && styles.switchThumbActive]} />
                  </View>
                </Pressable>
                </ProLock>

                {/* Não é ProLock: controle de privacidade, não recurso pago.
                    Travar aqui deixaria uma pelada que perdeu o Pro sem
                    conseguir desfazer uma exposição que ela não escolheu mais
                    manter. Sem Pro o toggle acima já fecha tudo. */}
                {sorteioClassificacaoEnabled && (
                  <Pressable accessibilityRole="button"
                    style={styles.toggleRow}
                    onPress={() => setEstrelasVisiveisParaTodos((prev) => !prev)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text accessibilityRole="header" style={styles.sectionTitle}>Estrelas visíveis para todos</Text>
                      <Text style={styles.hint}>
                        Todo mundo vê a média de estrelas de cada time e a nota de cada jogador.
                        Desligado, só a diretoria vê. A diretoria vê sempre.
                      </Text>
                    </View>
                    <View style={[styles.switchTrack, estrelasVisiveisParaTodos && styles.switchTrackActive]}>
                      <View style={[styles.switchThumb, estrelasVisiveisParaTodos && styles.switchThumbActive]} />
                    </View>
                  </Pressable>
                )}

                <ProLock feature="sorteioPrioridade" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setSorteioMensalistaPrioridade((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Prioridade de mensalista</Text>
                    <Text style={styles.hint}>
                      Na primeira escalação, mensalistas dentro do horário entram antes.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, sorteioMensalistaPrioridade && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, sorteioMensalistaPrioridade && styles.switchThumbActive]} />
                  </View>
                </Pressable>

                {sorteioMensalistaPrioridade && (
                  <>
                    <Text style={styles.label}>Horário de corte</Text>
                    <Text style={styles.hint}>
                      Opcional — deixe em branco pra usar o horário de início da pelada (aba Geral)
                      como corte, igual antes. Toque num atalho abaixo pra dar uma folga (calculado
                      a partir de {hora || 'horário de início'}), ou digite um horário direto.
                    </Text>
                    <View style={styles.cutoffPresetRow}>
                      {MENSALISTA_CUTOFF_PRESETS.map((preset) => {
                        const computed = subtractMinutes(hora, preset.minutesBefore);
                        const selected = !!computed && sorteioMensalistaCutoffHora === computed;
                        return (
                          <Pressable accessibilityRole="button"
                            key={preset.label}
                            style={[styles.cutoffPresetChip, selected && styles.cutoffPresetChipActive, !computed && styles.cutoffPresetChipDisabled]}
                            disabled={!computed}
                            onPress={() => computed && setSorteioMensalistaCutoffHora(computed)}
                          >
                            <Text style={[styles.cutoffPresetChipText, selected && styles.cutoffPresetChipTextActive]}>{preset.label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                    <TextInput
                      style={styles.input}
                      value={sorteioMensalistaCutoffHora}
                      onChangeText={(text) => setSorteioMensalistaCutoffHora(maskHora(text))}
                      placeholder={hora || 'ex: 18:50'}
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                      maxLength={5}
                    />
                  </>
                )}
                </ProLock>
              </>
            )}

            {activeTab === 'automacao' && (
              <>
                <ProLock feature="autoAbertura" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setAutoAberturaEnabled((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Abertura automática</Text>
                    <Text style={styles.hint}>
                      Abre a rodada no dia da aba Geral e no horário abaixo.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, autoAberturaEnabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, autoAberturaEnabled && styles.switchThumbActive]} />
                  </View>
                </Pressable>

                {autoAberturaEnabled && (
                  <>
                    <Text style={styles.label}>Horário</Text>
                    <TextInput
                      style={styles.input}
                      value={autoAberturaHora}
                      onChangeText={(text) => setAutoAberturaHora(maskHora(text))}
                      placeholder="ex: 08:00"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                      maxLength={5}
                    />
                  </>
                )}
                </ProLock>

                <ProLock feature="autoEncerramento" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setAutoEncerramentoEnabled((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Encerramento automático</Text>
                    <Text style={styles.hint}>
                      Finaliza a rodada ao passar o horário de término da aba Geral.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, autoEncerramentoEnabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, autoEncerramentoEnabled && styles.switchThumbActive]} />
                  </View>
                </Pressable>
                </ProLock>
              </>
            )}

            {activeTab === 'mercado' && (
              <ProLock feature="tribunalConfig" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <Text style={styles.label}>Duração da votação</Text>
                <Text style={styles.hint}>
                  Quantas horas o Tribunal da Pelada fica aberto depois de finalizar a pelada
                  (máximo 10h).
                </Text>
                <TextInput
                  style={styles.input}
                  value={mercadoVotingWindowHours}
                  onChangeText={setMercadoVotingWindowHours}
                  placeholder="ex: 5"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  maxLength={2}
                />

                <Pressable accessibilityRole="button"
                  style={styles.toggleRow}
                  onPress={() => setContestarStatsEnabled((prev) => !prev)}
                >
                  <View style={{ flex: 1 }}>
                    <Text accessibilityRole="header" style={styles.sectionTitle}>Contestar meus dados</Text>
                    <Text style={styles.hint}>
                      Deixa cada jogador propor correção nos próprios números (gols, assistências,
                      faltas, desarmes, defesas difíceis) da rodada — a diretoria aprova ou recusa.
                    </Text>
                  </View>
                  <View style={[styles.switchTrack, contestarStatsEnabled && styles.switchTrackActive]}>
                    <View style={[styles.switchThumb, contestarStatsEnabled && styles.switchThumbActive]} />
                  </View>
                </Pressable>
              </ProLock>
            )}

            {activeTab === 'temporada' && (
              <ProLock feature="temporadas" isPro={isPeladaPro} scopeId={peladaId} canPurchase={!!onDelete}>
                <SeasonTab peladaId={peladaId} canManage={canManageSeasons} />
              </ProLock>
            )}

            {error && (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.error}>{error}</Text>
              </View>
            )}
            {justSaved && !error && (
              <View style={styles.errorRow}>
                <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                <Text style={[styles.error, { color: colors.primary }]}>Configurações salvas.</Text>
              </View>
            )}

            {onDelete && (
              <View style={styles.dangerZone}>
                <Text style={styles.dangerTitle}>Zona de risco</Text>
                <Text style={styles.hint}>
                  Apaga a pelada inteira — membros, rodadas, histórico, tudo. Não tem como
                  desfazer.
                </Text>
                <Pressable accessibilityRole="button" style={styles.deleteButton} onPress={handleDelete} disabled={deleting}>
                  {deleting ? (
                    <ActivityIndicator size="small" color={colors.danger} />
                  ) : (
                    <Text style={styles.deleteButtonText}>Excluir pelada</Text>
                  )}
                </Pressable>
              </View>
            )}
          </ScrollView>
          <View style={styles.fixedFooter}>
            <View style={styles.saveStatus}>
              <Ionicons name={hasPendingChanges ? "cloud-upload-outline" : "checkmark-circle-outline"} size={16} color={hasPendingChanges ? colors.gold : colors.primary} />
              <Text style={[styles.saveStatusText, { color: hasPendingChanges ? colors.gold : colors.textSecondary }]}>
                {hasPendingChanges ? 'Alterações não salvas' : justSaved ? 'Configurações salvas' : 'Tudo salvo'}
              </Text>
            </View>
            <Pressable accessibilityRole="button" style={[styles.primaryButton, saving && styles.primaryButtonDisabled]} onPress={handleSave} disabled={saving || !hasPendingChanges}>
              {saving ? <ActivityIndicator size="small" color={colors.bg} /> : <Text style={styles.primaryButtonText}>Salvar alterações</Text>}
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={requestClose}>
              <Text style={styles.cancelButtonText}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
      <SubscriptionManageModal
        visible={manageSubscriptionOpen}
        onClose={() => setManageSubscriptionOpen(false)}
        scope="pelada"
        scopeId={peladaId}
        planLabel="Pelada Pro"
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    padding: spacing.md,
    paddingBottom: spacing.md + insetBarraInferior,
    maxHeight: '92%',
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  headerHero: { borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.borderStrong, marginBottom: spacing.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerCopy: { flex: 1, gap: 1 },
  headerKicker: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.4 },
  headerSubtitle: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  closeButton: { width: 38, height: 38, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  manageSubscriptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  manageSubscriptionText: { flex: 1, color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '700' },
  sectionIcon: { width: 34, height: 34, borderRadius: radii.md, backgroundColor: colors.primaryMuted, alignItems: 'center', justifyContent: 'center' },
  sectionEyebrow: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1 },
  crestRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm, padding: spacing.sm, backgroundColor: colors.surfaceRaised, borderRadius: radii.md },
  crestPreview: { width: 54, height: 54 },
  crestButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: radii.md,
    backgroundColor: colors.primaryMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  crestButtonText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '700' },
  cutoffPresetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  cutoffPresetChip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cutoffPresetChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  cutoffPresetChipDisabled: { opacity: 0.4 },
  cutoffPresetChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  cutoffPresetChipTextActive: { color: colors.bg },
  tabBar: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabBarContent: {
    flexDirection: 'row',
    padding: 4,
    gap: 4,
  },
  tabButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: radii.sm,
  },
  tabButtonActive: { backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.25, shadowRadius: 8, elevation: 3 },
  tabButtonError: { borderWidth: 1, borderColor: colors.danger },
  tabButtonText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  tabButtonTextActive: { color: colors.bg },
  dirtyDot: { width: 6, height: 6, borderRadius: radii.pill, backgroundColor: colors.gold },
  title: { color: colors.textPrimary, fontSize: 27, fontWeight: '900', letterSpacing: -0.5 },
  sectionTitle: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900', marginTop: spacing.lg },
  hint: { color: colors.textSecondary, fontSize: 12, marginTop: 4, marginBottom: spacing.sm, lineHeight: 17 },
  modoRow: { flexDirection: 'row', gap: 8, marginBottom: 4, marginTop: 4 },
  modoOption: { flex: 1, backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: 10 },
  modoOptionActive: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  modoTitle: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '900' },
  modoTitleActive: { color: colors.primary },
  modoHint: { color: colors.textMuted, fontSize: fontSizes.caption, lineHeight: 15, marginTop: 3 },
  label: { color: colors.textSecondary, fontSize: 14, marginTop: spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.lg,
    padding: spacing.md,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  diaSemanaRow: { flexDirection: 'row', gap: 4 },
  diaChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  diaChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  diaChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  diaChipTextActive: { color: colors.bg },
  switchTrack: {
    width: 44,
    height: 26,
    borderRadius: radii.pill,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 2,
    justifyContent: 'center',
  },
  switchTrackActive: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  switchThumb: {
    width: 20,
    height: 20,
    borderRadius: radii.pill,
    backgroundColor: colors.textMuted,
  },
  switchThumbActive: { backgroundColor: colors.primary, alignSelf: 'flex-end' },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  lockedNotice: {
    flexDirection: 'row',
    gap: spacing.sm,
    alignItems: 'flex-start',
    backgroundColor: colors.goldMuted,
    borderRadius: radii.md,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  lockedNoticeText: { color: colors.gold, fontSize: 12, lineHeight: 17, flex: 1, fontWeight: '600' },
  fieldNote: { color: colors.textMuted, fontSize: 11.5, lineHeight: 16, marginTop: spacing.xs, marginBottom: spacing.sm },
  error: { color: colors.danger, fontSize: fontSizes.label, flex: 1 },
  fixedFooter: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingTop: spacing.md,
  },
  saveStatus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: spacing.xs },
  saveStatusText: { fontSize: 12, fontWeight: '700' },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: spacing.sm,
  },
  primaryButtonText: { color: colors.bg, fontWeight: '800', fontSize: fontSizes.body },
  primaryButtonDisabled: { backgroundColor: colors.surfaceRaised },
  cancelButton: { paddingVertical: spacing.md, alignItems: 'center', marginBottom: spacing.sm },
  cancelButtonText: { color: colors.textMuted, fontSize: 14 },
  dangerZone: {
    marginTop: spacing.xl,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dangerTitle: { color: colors.danger, fontSize: fontSizes.label, fontWeight: '800', textTransform: 'uppercase' },
  deleteButton: {
    borderRadius: radii.md,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: spacing.sm,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  deleteButtonText: { color: colors.danger, fontWeight: '800', fontSize: 14 },
});
