import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import {
  MAX_SEASONS_PER_CYCLE,
  MIN_SEASONS_PER_CYCLE,
  brToISO,
  findConflicts,
  isoToBR,
  proposeSeasons,
  validateDrafts,
  type Season,
  type SeasonDraft,
} from '@/src/lib/seasonCalendar';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

const COUNT_OPTIONS = Array.from(
  { length: MAX_SEASONS_PER_CYCLE - MIN_SEASONS_PER_CYCLE + 1 },
  (_, index) => MIN_SEASONS_PER_CYCLE + index
);

interface Props {
  existing: Season[];
  today: string;
  onCancel: () => void;
  onConfirm: (drafts: SeasonDraft[]) => Promise<string | null>;
}

/** Assistente "quantas temporadas o ano tem".
 *
 *  A proposta é sempre editável antes de gravar: o app divide o ciclo, o dono
 *  ajusta nome e datas. Conflito com o que já existe é apontado AQUI (mesma
 *  regra do trigger do banco), pra que o erro apareça enquanto ainda dá pra
 *  corrigir na tela, e não como recusa na hora de salvar. */
export function SeasonWizard({ existing, today, onCancel, onConfirm }: Props) {
  const [count, setCount] = useState(3);
  const [cycleStart, setCycleStart] = useState(isoToBR(today));
  const [drafts, setDrafts] = useState<SeasonDraft[] | null>(null);
  // O texto DIGITADO das datas vive aqui, separado do rascunho em ISO.
  // Controlando o campo por `isoToBR(draft.startsOn)` e só gravando quando a
  // data já estivesse completa, todo estado intermediário da digitação era
  // descartado: corrigir "01/01/2026" para "15/01/2026" era impossível, cada
  // tecla revertia o campo. Mesma solução que a aba de temporada já usa.
  const [textoDatas, setTextoDatas] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function generate() {
    const iso = brToISO(cycleStart);
    if (!iso) {
      setError('Data inválida — use DD/MM/AAAA.');
      return;
    }
    setError(null);
    setTextoDatas({});
    setDrafts(proposeSeasons(count, iso));
  }

  function patchDraft(index: number, patch: Partial<SeasonDraft>) {
    setDrafts((current) => current && current.map((draft, i) => (i === index ? { ...draft, ...patch } : draft)));
  }

  /** Guarda o que foi digitado e, quando a data já está completa e válida,
   *  reflete no rascunho em ISO. */
  function digitarData(index: number, campo: 'startsOn' | 'endsOn', valor: string) {
    setTextoDatas((atual) => ({ ...atual, [`${index}:${campo}`]: valor }));
    const iso = brToISO(valor);
    if (iso) patchDraft(index, { [campo]: iso });
  }

  function valorDoCampo(index: number, campo: 'startsOn' | 'endsOn', iso: string) {
    const digitado = textoDatas[`${index}:${campo}`];
    return digitado !== undefined ? digitado : isoToBR(iso);
  }

  async function confirm() {
    if (!drafts || saving) return;
    // Data digitada pela metade não vira temporada calada: sem esta checagem,
    // o rascunho guardaria a última data VÁLIDA e salvaria um período que a
    // pessoa achava ter mudado.
    const incompleta = Object.entries(textoDatas).find(([, valor]) => valor.trim() !== '' && !brToISO(valor));
    if (incompleta) {
      setError('Tem data incompleta ou inválida — use DD/MM/AAAA.');
      return;
    }
    const invalid = validateDrafts(drafts);
    if (invalid) {
      setError(invalid);
      return;
    }
    const conflicts = findConflicts(drafts, existing);
    if (conflicts.length > 0) {
      const first = conflicts[0];
      setError(
        `"${first.draftName}" pega os mesmos dias da temporada "${first.existingName}", que já existe. Ajuste as datas ou encerre a antiga antes.`
      );
      return;
    }
    setSaving(true);
    const saveError = await onConfirm(drafts);
    setSaving(false);
    if (saveError) {
      setError(saveError);
      return;
    }
    setTextoDatas({});
    setDrafts(null);
  }

  return (
    <View style={styles.wrap}>
      <Text accessibilityRole="header" style={styles.title}>Montar calendário</Text>
      <Text style={styles.hint}>
        Escolha em quantas temporadas o ano se divide e quando o ciclo começa. O app propõe os períodos e você ajusta o
        que quiser antes de confirmar.
      </Text>

      <Text style={styles.label}>Quantas temporadas</Text>
      <View style={styles.countRow}>
        {COUNT_OPTIONS.map((option) => (
          <Pressable accessibilityRole="button"
            key={option}
            style={[styles.countChip, count === option && styles.countChipActive]}
            onPress={() => {
              setCount(option);
              setDrafts(null);
            }}
          >
            <Text style={[styles.countText, count === option && styles.countTextActive]}>{option}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>Começando em</Text>
      <TextInput
        style={styles.input}
        value={cycleStart}
        onChangeText={(value) => {
          setCycleStart(value);
          setDrafts(null);
        }}
        placeholder="DD/MM/AAAA"
        placeholderTextColor={colors.textMuted}
        keyboardType="numbers-and-punctuation"
      />

      {!drafts ? (
        <Pressable accessibilityRole="button" style={styles.primaryButton} onPress={generate}>
          <Text style={styles.primaryButtonText}>Propor calendário</Text>
        </Pressable>
      ) : (
        <>
          {drafts.map((draft, index) => (
            <View key={index} style={styles.draftCard}>
              <TextInput
                style={styles.draftName}
                value={draft.name}
                onChangeText={(value) => patchDraft(index, { name: value })}
                placeholder="Nome da temporada"
                placeholderTextColor={colors.textMuted}
              />
              <View style={styles.draftDates}>
                <TextInput
                  style={styles.draftDate}
                  value={valorDoCampo(index, 'startsOn', draft.startsOn)}
                  onChangeText={(value) => digitarData(index, 'startsOn', value)}
                  placeholder="Início"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                />
                <Ionicons name="arrow-forward" size={14} color={colors.textMuted} />
                <TextInput
                  style={styles.draftDate}
                  value={valorDoCampo(index, 'endsOn', draft.endsOn)}
                  onChangeText={(value) => digitarData(index, 'endsOn', value)}
                  placeholder="Fim"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numbers-and-punctuation"
                />
              </View>
            </View>
          ))}
          <Pressable accessibilityRole="button" style={[styles.primaryButton, saving && styles.primaryButtonDisabled]} onPress={confirm} disabled={saving}>
            {saving ? (
              <ActivityIndicator size="small" color={colors.bg} />
            ) : (
              <Text style={styles.primaryButtonText}>Confirmar {drafts.length} temporadas</Text>
            )}
          </Pressable>
        </>
      )}

      {!!error && (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <Pressable accessibilityRole="button" style={styles.cancelButton} onPress={onCancel}>
        <Text style={styles.cancelText}>Cancelar</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: spacing.md,
    gap: spacing.sm,
  },
  title: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900' },
  hint: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  label: { color: colors.textMuted, fontSize: fontSizes.overline, fontWeight: '800', textTransform: 'uppercase', marginTop: spacing.xs },
  countRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  countChip: {
    minWidth: 44,
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  countChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  countText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '800' },
  countTextActive: { color: colors.bg },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: colors.textPrimary,
    fontSize: 14,
  },
  draftCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    gap: 6,
  },
  draftName: { color: colors.textPrimary, fontSize: 14, fontWeight: '800', paddingVertical: 4 },
  draftDates: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  draftDate: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: colors.textSecondary,
    fontSize: fontSizes.label,
  },
  primaryButton: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  primaryButtonDisabled: { opacity: 0.6 },
  primaryButtonText: { color: colors.bg, fontSize: 14, fontWeight: '900' },
  cancelButton: { alignItems: 'center', paddingVertical: 10 },
  cancelText: { color: colors.textSecondary, fontSize: fontSizes.label, fontWeight: '700' },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  errorText: { color: colors.danger, fontSize: 12, flex: 1, lineHeight: 17 },
});
