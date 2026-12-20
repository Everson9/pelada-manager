import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { AddressSearchInput } from '@/src/components/AddressSearchInput';
import { useAddressNumberCoords } from '@/src/components/useAddressNumberCoords';
import { isPastDate, isValidHora, isValidRoundDate, maskDate, maskHora, parseIntField } from '@/src/lib/validators';
import { calculaCortePagamento, cortePagamentoJaVencido } from '@/src/lib/cortePagamento';
import { colors, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { insetBarraInferior } from '@/src/theme/insets';
import type { AddressResult } from '@/src/lib/geocode';
import { fontSizes } from '@/src/theme/typography';

interface OpenPeladaModalProps {
  visible: boolean;
  /** True when there's already an open/rascunho round (editing) vs starting a fresh one. */
  isReopen: boolean;
  initialDate?: string;
  initialHora?: string;
  initialHoraFim?: string;
  initialLocal?: string;
  initialCapacidade?: number;
  initialCapacidadeGoleiros?: number;
  /** Só mostra o campo de gol quando a pelada usa modo goleiro. */
  goleiroMode?: boolean;
  onClose: () => void;
  onCancel?: () => void;
  onPostpone?: (date: string, hora?: string) => Promise<string | null>;
  onOpen: (
    date: string,
    hora: string,
    local: string,
    capacidade: number | undefined,
    cortePagamento: string | undefined,
    lat?: number,
    lon?: number,
    horaFim?: string,
    capacidadeGoleiros?: number
  ) => Promise<string | null>;
}

/** Diretoria "marca a pelada" for the week: date/hora/local/capacidade +
 *  an optional payment-priority cutoff. This is what actually opens confirmations
 *  for the group (M2.6a) — creating a pelada alone no longer schedules anything. */
export function OpenPeladaModal({
  visible,
  isReopen,
  initialDate,
  initialHora,
  initialHoraFim,
  initialLocal,
  initialCapacidade,
  initialCapacidadeGoleiros,
  goleiroMode,
  onClose,
  onCancel,
  onPostpone,
  onOpen,
}: OpenPeladaModalProps) {
  const [date, setDate] = useState('');
  const [hora, setHora] = useState('');
  const [horaFim, setHoraFim] = useState('');
  const [local, setLocal] = useState('');
  const [streetPlace, setStreetPlace] = useState<AddressResult | null>(null);
  const [numero, setNumero] = useState('');
  const coords = useAddressNumberCoords(streetPlace, numero);
  const [capacidade, setCapacidade] = useState('');
  const [capacidadeGol, setCapacidadeGol] = useState('');
  // O total e' o numero que o organizador combina com a quadra — sem ele na
  // tela, dois campos separados viram uma conta de cabeca toda semana.
  const totalDeVagas = (() => {
    const linha = Number.parseInt(capacidade, 10);
    if (!Number.isFinite(linha)) return null;
    const gol = Number.parseInt(capacidadeGol, 10);
    return linha + (Number.isFinite(gol) ? gol : 0);
  })();
  const [prazoHora, setPrazoHora] = useState('19:00');
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<'dados' | 'adiar'>('dados');
  const [postponeDate, setPostponeDate] = useState('');
  const [postponeHora, setPostponeHora] = useState('');
  const [postponeError, setPostponeError] = useState<string | null>(null);
  const [postponeSaving, setPostponeSaving] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setDate(initialDate ?? '');
    setHora(initialHora ?? '');
    setHoraFim(initialHoraFim ?? '');
    // initialLocal comes back as the combined "rua, número" string this same
    // modal produced on the last save (see finalLocal in handleSubmit) — split
    // it back on the last comma so "Número" prefills instead of always
    // resetting empty and risking a duplicated number if re-typed.
    const commaIdx = (initialLocal ?? '').lastIndexOf(',');
    if (commaIdx !== -1) {
      setLocal(initialLocal!.slice(0, commaIdx).trim());
      setNumero(initialLocal!.slice(commaIdx + 1).trim());
    } else {
      setLocal(initialLocal ?? '');
      setNumero('');
    }
    setCapacidade(initialCapacidade ? String(initialCapacidade) : '');
    // `!= null`, nao truthiness: zero e' um valor LEGITIMO aqui — significa
    // "sem separacao de cota". Com `?`, o campo vinha em branco, o save mandava
    // undefined, o banco gravava null e a tela caia de volta pro `goleiroLimit`,
    // religando sozinha a separacao que o dono tinha acabado de desligar.
    setCapacidadeGol(initialCapacidadeGoleiros != null ? String(initialCapacidadeGoleiros) : '');
    setPrazoHora('19:00');
    setStreetPlace(null);
    setError(null);
    setSection('dados');
    setPostponeDate(initialDate ?? '');
    setPostponeHora(initialHora ?? '');
    setPostponeError(null);
    setPostponeSaving(false);
  }, [visible, initialDate, initialHora, initialHoraFim, initialLocal, initialCapacidade, initialCapacidadeGoleiros]);

  async function handleSubmit() {
    if (saving) return;
    if (!date.trim() || !local.trim()) {
      setError('Preencha ao menos a data e o local.');
      return;
    }
    if (!isValidRoundDate(date)) {
      setError('Digite a data completa da rodada no formato DD/MM/AAAA.');
      return;
    }
    // Data no passado nao e' so' um numero feio: o `corte_pagamento` e'
    // derivado dela, entao a rodada nasce com o prazo JA' vencido e o diarista
    // que confirmar nao reserva vaga. `isPastDate` e' exclusivo de hoje —
    // marcar a pelada no proprio dia do jogo continua sendo o caso comum, e
    // desde 2026-08-27 esse caso tem prazo proprio (ver `cortePagamento.ts`).
    if (isPastDate(date)) {
      setError('A data já passou — escolha hoje ou uma data futura.');
      return;
    }
    if (!isValidHora(hora) || !isValidHora(prazoHora) || !isValidHora(horaFim)) {
      setError('Horário inválido — use HH:MM (ex: 19:00).');
      return;
    }
    const parsedCapacidade = parseIntField(capacidade, { min: 1 });
    if (parsedCapacidade.error) {
      setError(parsedCapacidade.error);
      return;
    }
    const parsedCapacidadeGol = parseIntField(capacidadeGol, { min: 0 });
    if (parsedCapacidadeGol.error) {
      setError(parsedCapacidadeGol.error);
      return;
    }
    setError(null);
    const finalLocal = numero.trim() ? `${local.trim()}, ${numero.trim()}` : local.trim();
    const deadline = calculaCortePagamento(date, prazoHora);
    setSaving(true);
    // Wait for the caller's local dispatch AND its follow-up refresh to land
    // before resetting/closing — closing right after the (synchronous) local
    // dispatch, before a fresh pull confirms it, is what let a stale
    // in-flight pull clobber it right after ("marco a pelada e some").
    const saveError = await onOpen(
      date.trim(),
      hora.trim(),
      finalLocal,
      parsedCapacidade.value,
      deadline?.toISOString(),
      coords?.lat,
      coords?.lon,
      horaFim.trim() || undefined,
      parsedCapacidadeGol.value
    );
    setSaving(false);
    if (saveError) {
      setError(saveError);
      return;
    }
    setDate('');
    setHora('');
    setHoraFim('');
    setLocal('');
    setStreetPlace(null);
    setNumero('');
    setCapacidade('');
    setPrazoHora('19:00');
    onClose();
  }

  async function handlePostpone() {
    if (!onPostpone) return;
    if (!isValidRoundDate(postponeDate)) {
      setPostponeError('Data inválida — use DD/MM/AAAA.');
      return;
    }
    // Adiar pra tras nao existe. Mesmo furo do handleSubmit acima.
    if (isPastDate(postponeDate)) {
      setPostponeError('A data já passou — escolha hoje ou uma data futura.');
      return;
    }
    if (postponeHora.trim() && !isValidHora(postponeHora)) {
      setPostponeError('Horário inválido — use HH:MM.');
      return;
    }
    setPostponeSaving(true);
    setPostponeError(null);
    const message = await onPostpone(postponeDate.trim(), postponeHora.trim() || undefined);
    setPostponeSaving(false);
    if (message) {
      setPostponeError(message);
      return;
    }
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={TECLADO_EM_MODAL}
      >
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.title}>{isReopen ? 'Marcar próxima pelada' : 'Marcar pelada'}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </Pressable>
          </View>
          <Text style={styles.hint}>
            Define o dia e abre a confirmação pra galera. Os dados cadastrados na organização
            aparecem aqui como padrão e podem ser ajustados.
          </Text>
          {isReopen && onPostpone && (
            <View style={styles.tabs}>
              <Pressable accessibilityRole="button" style={[styles.tab, section === 'dados' && styles.tabActive]} onPress={() => setSection('dados')}>
                <Text style={[styles.tabText, section === 'dados' && styles.tabTextActive]}>Dados</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.tab, section === 'adiar' && styles.tabActive]} onPress={() => setSection('adiar')}>
                <Text style={[styles.tabText, section === 'adiar' && styles.tabTextActive]}>Adiar</Text>
              </Pressable>
            </View>
          )}

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {section === 'adiar' ? (
              <View>
                <Text accessibilityRole="header" style={styles.sectionTitle}>Adiar pelada</Text>
                <Text style={styles.hint}>Muda a data/horário desta rodada sem cancelar. Confirmações, times e tudo mais continuam como estão, e todos recebem um aviso.</Text>
                <Text style={styles.label}>Nova data (DD/MM/AAAA)</Text>
                <TextInput
                  style={styles.input}
                  value={postponeDate}
                  onChangeText={(text) => setPostponeDate(maskDate(text))}
                  placeholder="ex: 05/08/2026"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                  maxLength={10}
                />
                <Text style={styles.label}>Novo horário (opcional)</Text>
                <TextInput style={styles.input} value={postponeHora} onChangeText={(text) => setPostponeHora(maskHora(text))} placeholder="ex: 19:00" placeholderTextColor={colors.textMuted} keyboardType="numeric" maxLength={5} />
                {postponeError && <View style={styles.errorRow}><Ionicons name="alert-circle" size={16} color={colors.danger} /><Text style={styles.error}>{postponeError}</Text></View>}
                <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={handlePostpone} disabled={postponeSaving}>
                  <Text style={styles.saveBtnText}>{postponeSaving ? 'Salvando...' : 'Confirmar adiamento'}</Text>
                </Pressable>
              </View>
            ) : (
              <>
            <Text style={styles.label}>Data da rodada *</Text>
            <TextInput
              style={styles.input}
              value={date}
              onChangeText={(text) => setDate(maskDate(text))}
              placeholder="ex: 26/07/2026"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              maxLength={10}
            />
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
            <Text style={styles.label}>Horário de término (opcional)</Text>
            <Text style={styles.hint}>
              Só usado se &quot;Encerramento automático&quot; estiver ligado nas Configurações — a
              pelada se finaliza sozinha nesse horário caso ainda esteja rolando.
            </Text>
            <TextInput
              style={styles.input}
              value={horaFim}
              onChangeText={(text) => setHoraFim(maskHora(text))}
              placeholder="ex: 21:00"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              maxLength={5}
            />
            <Text style={styles.label}>Prazo para confirmar</Text>
            <Text style={styles.hint}>
              A confirmação fecha no dia anterior à rodada — ou no próprio dia, se a rodada for hoje. Até esse horário, mensalistas têm prioridade; depois entram na fila normal.
            </Text>
            {/* O aviso deixou de acender por a rodada ser hoje e passou a
                acender quando o prazo calculado JÁ passou de verdade — que
                agora só acontece se o organizador marcar a pelada depois do
                horário que ele mesmo escolheu. */}
            {cortePagamentoJaVencido(calculaCortePagamento(date, prazoHora)) && (
              <Text style={styles.aviso}>
                Esse horário já passou: a lista abre direto no modo pós-prazo, com
                quem já pagou na frente de quem confirmou primeiro.
              </Text>
            )}
            <TextInput
              style={styles.input}
              value={prazoHora}
              onChangeText={(text) => setPrazoHora(maskHora(text))}
              placeholder="ex: 19:00"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              maxLength={5}
            />
            <Text style={styles.label}>Local *</Text>
            <AddressSearchInput
              inputStyle={styles.input}
              value={local}
              onChangeText={(text) => {
                setLocal(text);
                setStreetPlace(null);
              }}
              onSelectPlace={setStreetPlace}
              placeholder="Rua, CEP ou nome do local"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={styles.label}>Número</Text>
            <TextInput
              style={styles.input}
              value={numero}
              onChangeText={setNumero}
              placeholder="ex: 28"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
            />
            <Text style={styles.label}>{goleiroMode ? 'Vagas de linha' : 'Capacidade (vagas)'}</Text>
            <Text style={styles.hint}>
              Todos podem confirmar. Até o corte vale a ordem de confirmação; depois,
              as vagas ficam com os primeiros pagos marcados pela diretoria.
            </Text>
            <TextInput
              style={styles.input}
              value={capacidade}
              onChangeText={setCapacidade}
              placeholder="ex: 20"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
            />

            {/* CAP-05: com dois números, a tela tem que dizer qual é qual e
                quanto dá no total — senão troca um problema de conta por um de
                interpretação, que é justamente o que o dono já vivia ao somar
                goleiro dentro da capacidade. */}
            {goleiroMode && (
              <>
                <Text style={styles.label}>Vagas de goleiro</Text>
                <Text style={styles.hint}>
                  Contadas à parte: goleiro não ocupa vaga de linha. Quem passar dessa
                  cota confirma como jogador de linha.
                  {totalDeVagas != null ? ` Total: ${totalDeVagas} pessoas.` : ''}
                </Text>
                <TextInput
                  style={styles.input}
                  value={capacidadeGol}
                  onChangeText={setCapacidadeGol}
                  placeholder="ex: 3"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
              </>
            )}

            {error && (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.error}>{error}</Text>
              </View>
            )}

            <Pressable accessibilityRole="button" style={styles.saveBtn} onPress={handleSubmit} disabled={saving}>
              {saving ? (
                <ActivityIndicator size="small" color={colors.bg} />
              ) : (
                <Text style={styles.saveBtnText}>{isReopen ? 'Salvar alterações' : 'Abrir pelada'}</Text>
              )}
            </Pressable>
            {isReopen && onCancel && (
              <Pressable accessibilityRole="button" style={styles.cancelPeladaButton} onPress={onCancel} disabled={saving}>
                <Text style={styles.cancelPeladaText}>Cancelar pelada marcada</Text>
              </Pressable>
            )}
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    padding: spacing.lg,
    paddingBottom: spacing.lg + insetBarraInferior,
    maxHeight: '92%',
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800' },
  aviso: { color: colors.gold, fontSize: 12, lineHeight: 17 },
  hint: { color: colors.textSecondary, fontSize: fontSizes.label, marginBottom: spacing.md, lineHeight: 18 },
  tabs: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radii.md, backgroundColor: colors.bg },
  tabActive: { backgroundColor: colors.primary },
  tabText: { color: colors.textSecondary, fontWeight: '700' },
  tabTextActive: { color: colors.bg },
  sectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '800', marginTop: spacing.sm },
  label: { color: colors.textSecondary, fontSize: 14, marginTop: spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  error: { color: colors.danger, fontSize: fontSizes.label, flex: 1 },
  saveBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  saveBtnText: { color: colors.bg, fontWeight: '800', fontSize: fontSizes.body },
  cancelPeladaButton: { alignItems: 'center', paddingVertical: spacing.md, marginBottom: spacing.sm },
  cancelPeladaText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
});
