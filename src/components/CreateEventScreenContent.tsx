import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';

import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { AnimatedButton } from '@/src/components/AnimatedButton';
import { AddressSearchInput } from '@/src/components/AddressSearchInput';
import { useAddressNumberCoords } from '@/src/components/useAddressNumberCoords';
import { colors, radii, spacing } from '@/src/theme/colors';
import { DIAS_SEMANA, isPastDate, isValidHora, isValidRoundDate, maskDate, maskHora, nextDateForWeekday } from '@/src/lib/validators';
import type { AddressResult } from '@/src/lib/geocode';
import { fontSizes } from '@/src/theme/typography';

export default function CreateEventScreenContent() {
  const { session, loaded: authLoaded } = useAuth();
  const { activeEvent, createPelada } = useAppState();
  const [peladaName, setPeladaName] = useState('');
  const [date, setDate] = useState('');
  const [hora, setHora] = useState('');
  const [local, setLocal] = useState('');
  const [streetPlace, setStreetPlace] = useState<AddressResult | null>(null);
  const [numero, setNumero] = useState('');
  const coords = useAddressNumberCoords(streetPlace, numero);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Reactive navigation: fires only once the context actually reflects the new event,
  // avoiding a race between dispatch and an imperative router.replace call.
  useEffect(() => {
    if (submitted && activeEvent) router.replace('/roster');
  }, [submitted, activeEvent]);

  if (authLoaded && !session) {
    return <Redirect href="/login" />;
  }

  async function handleSubmit() {
    if (submitting) return;
    if (!peladaName.trim()) {
      setError('Dê um nome à pelada para continuar.');
      return;
    }
    // Data VAZIA e' legitima aqui — a rodada nasce `rascunho` e o campo diz
    // "opcional, defina ao abrir a pelada". So' a data passada e' recusada.
    if (date.trim() && !isValidRoundDate(date)) {
      setError('Data inválida — use DD/MM/AAAA.');
      return;
    }
    if (date.trim() && isPastDate(date)) {
      setError('A data já passou — escolha hoje ou uma data futura.');
      return;
    }
    if (!isValidHora(hora)) {
      setError('Horário inválido — use HH:MM.');
      return;
    }
    setError(null);
    setSubmitting(true);
    const finalLocal = numero.trim() ? `${local.trim()}, ${numero.trim()}` : local.trim();
    const createError = await createPelada(
      peladaName.trim(),
      date.trim(),
      hora.trim(),
      finalLocal,
      coords?.lat,
      coords?.lon
    );
    if (createError) {
      setSubmitting(false);
      setError(createError);
      return;
    }
    setSubmitted(true);
    // submitting stays true — button stays locked until the `submitted && activeEvent`
    // effect navigates away, so there's no window to double-tap after success either.
  }

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {router.canGoBack() && (
            <Pressable accessibilityRole="button" style={styles.backBtn} onPress={() => (router.canGoBack() ? router.back() : router.push('/roster'))} hitSlop={10}>
              <Ionicons name="chevron-back" size={22} color={colors.textSecondary} />
              <Text style={styles.backBtnText}>Voltar</Text>
            </Pressable>
          )}
          <View style={styles.badge}>
            <Ionicons name="add-circle-outline" size={32} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" style={styles.title}>Nova Pelada</Text>

          <Text style={styles.label}>Nome da Pelada</Text>
          <TextInput
            style={styles.input}
            value={peladaName}
            onChangeText={setPeladaName}
            placeholder="ex: Pelada dos Amigos"
            placeholderTextColor={colors.textMuted}
          />

          <Text style={styles.label}>Data (opcional — defina ao abrir a pelada)</Text>
          <View style={styles.diaSemanaRow}>
            {DIAS_SEMANA.map((label, i) => (
              <Pressable accessibilityRole="button"
                key={label}
                style={[styles.diaChip, date === nextDateForWeekday(i) && styles.diaChipActive]}
                onPress={() => setDate(nextDateForWeekday(i))}
              >
                <Text style={[styles.diaChipText, date === nextDateForWeekday(i) && styles.diaChipTextActive]}>
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.input}
            value={date}
            onChangeText={(text) => setDate(maskDate(text))}
            placeholder="DD/MM/AAAA"
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
            maxLength={10}
          />
          <Text style={styles.label}>Horário (opcional)</Text>
          <TextInput
            style={styles.input}
            value={hora}
            onChangeText={(text) => setHora(maskHora(text))}
            placeholder="HH:MM"
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
            maxLength={5}
          />
          <Text style={styles.label}>Local (rua/bairro)</Text>
          <AddressSearchInput
            inputStyle={styles.input}
            value={local}
            onChangeText={(text) => {
              setLocal(text);
              setStreetPlace(null);
            }}
            onSelectPlace={setStreetPlace}
            placeholder="Rua, CEP ou nome do local (ex: Praça Central)"
            placeholderTextColor={colors.textMuted}
          />
          <Text style={styles.label}>Número (opcional)</Text>
          <TextInput
            style={styles.input}
            value={numero}
            onChangeText={setNumero}
            placeholder="ex: 100"
            placeholderTextColor={colors.textMuted}
            keyboardType="numeric"
          />
          {error && (
            <View style={styles.errorRow}>
              <Ionicons name="alert-circle" size={16} color={colors.danger} />
              <Text style={styles.error}>{error}</Text>
            </View>
          )}
          <AnimatedButton
            label="Criar Pelada"
            onPress={handleSubmit}
            loading={submitting}
            style={{ marginTop: spacing.xl }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  flex: { flex: 1 },
  scrollContent: { padding: spacing.xl, paddingBottom: 48, gap: 4 },
  badge: {
    alignSelf: 'center',
    width: 64,
    height: 64,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: spacing.lg,
    textAlign: 'center',
  },
  label: { fontSize: 14, color: colors.textSecondary, marginTop: spacing.md, marginBottom: 6 },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  error: { color: colors.danger, fontSize: fontSizes.label },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start' },
  backBtnText: { color: colors.textSecondary, fontSize: fontSizes.body },
  diaSemanaRow: { flexDirection: 'row', gap: 4, marginBottom: 8 },
  diaChip: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  diaChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  diaChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  diaChipTextActive: { color: colors.bg },
});
