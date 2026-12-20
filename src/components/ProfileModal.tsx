import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { Avatar } from '@/src/components/Avatar';
import { useProfile, POSICAO_OPTIONS, type Posicao } from '@/src/state/ProfileContext';
import { isValidCalendarDate } from '@/src/lib/validators';
import { avaliaIdade } from '@/src/lib/idade';
import { uploadAvatar } from '@/src/lib/avatar';
import { CropAvatarModal } from '@/src/components/CropAvatarModal';
import { colors, radii, spacing } from '@/src/theme/colors';
import { TECLADO_EM_MODAL } from '@/src/lib/tecladoEmModal';
import { insetBarraInferior } from '@/src/theme/insets';
import { fontSizes } from '@/src/theme/typography';

const MAX_NAME_LENGTH = 60;
// Matches CropAvatarModal's web output — native picked photos aren't capped
// by anything else (allowsEditing crops to a square but doesn't downscale a
// 12MP+ camera photo), so a full-res upload could easily hit multiple MB
// against the bucket's 5MB limit and eat into the free-tier storage quota.
const AVATAR_MAX_DIMENSION = 640;

interface ProfileModalProps {
  visible: boolean;
  /** First-run setup can't be dismissed without at least an apelido. */
  mandatory?: boolean;
  onClose: () => void;
}

const MAX_POSICOES = 2;

/** Auto-inserts the `/` separators as the user types digits for DD/MM/AAAA. */
function maskNascimento(input: string): string {
  const digits = input.replace(/\D/g, '').slice(0, 8);
  if (digits.length > 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
  if (digits.length > 2) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

/** DD/MM/AAAA (what the user types) <-> ISO YYYY-MM-DD (what the DB stores). */
function toISO(br: string): string | null {
  const m = br.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  return `${y}-${mo}-${d}`;
}
function fromISO(iso: string | null): string {
  if (!iso) return '';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export function ProfileModal({ visible, mandatory = false, onClose }: ProfileModalProps) {
  const { profile, updateProfile } = useProfile();
  const [apelido, setApelido] = useState('');
  const [fullName, setFullName] = useState('');
  const [nascimento, setNascimento] = useState('');

  // Aviso da autorização do responsável (16 a 18): aparece enquanto a data é
  // digitada, não só ao salvar. Menor de 16 é barrado no salvamento, com o
  // texto dos próprios termos.
  const avisoIdade = useMemo(() => {
    const m = nascimento.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return null;
    const [, dStr, moStr, yStr] = m;
    const d = Number(dStr), mo = Number(moStr), y = Number(yStr);
    if (!isValidCalendarDate(d, mo, y)) return null;
    const candidate = new Date(y, mo - 1, d);
    if (candidate.getTime() > Date.now()) return null;
    const veredicto = avaliaIdade(candidate);
    return veredicto.permitido ? veredicto.aviso : veredicto.erro;
  }, [nascimento]);
  const [posicoes, setPosicoes] = useState<Posicao[]>([]);
  const [posicaoOutroLabel, setPosicaoOutroLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [localFotoUri, setLocalFotoUri] = useState<string | null>(null);
  const [cropUri, setCropUri] = useState<string | null>(null);

  async function handlePickPhoto() {
    if (!profile || uploadingPhoto) return;
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError('Precisa autorizar acesso às fotos pra trocar a imagem de perfil.');
        return;
      }
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      // Native has its own crop UI (allowsEditing); web doesn't support it at
      // all, so the picked image goes through CropAvatarModal instead there.
      allowsEditing: Platform.OS !== 'web',
      aspect: [1, 1],
      quality: 0.8,
    });
    if (result.canceled || !result.assets[0]) return;

    if (Platform.OS === 'web') {
      setCropUri(result.assets[0].uri);
      return;
    }

    const context = ImageManipulator.manipulate(result.assets[0].uri);
    context.resize({ width: AVATAR_MAX_DIMENSION, height: AVATAR_MAX_DIMENSION });
    const rendered = await context.renderAsync();
    const resized = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    await finishUpload(resized.uri);
  }

  async function finishUpload(source: string | Blob) {
    if (!profile) return;
    setUploadingPhoto(true);
    // O banco guarda o CAMINHO (bucket privado desde 20260828180000); a URL
    // assinada serve só para a tela mostrar a foto nova na hora.
    const { path, url, error: uploadError } = await uploadAvatar(profile.id, source);
    if (uploadError || !path) {
      setUploadingPhoto(false);
      setError(uploadError ?? 'Não foi possível enviar a foto.');
      return;
    }
    const saveError = await updateProfile({ fotoUrl: path });
    setUploadingPhoto(false);
    if (saveError) {
      setError(saveError);
      return;
    }
    if (url) setLocalFotoUri(url);
  }

  useEffect(() => {
    if (visible && profile) {
      setApelido(profile.apelido ?? '');
      setFullName(profile.fullName ?? '');
      setNascimento(fromISO(profile.nascimento));
      setPosicoes([profile.posicao, profile.posicao2].filter((p): p is Posicao => p != null));
      setPosicaoOutroLabel(profile.posicaoOutroLabel ?? '');
      setLocalFotoUri(null);
      setError(null);
    }
  }, [visible, profile]);

  async function handleSave() {
    const trimmedApelido = apelido.trim();
    if (!trimmedApelido) {
      setError('O apelido é obrigatório — é o nome que aparece pros outros.');
      return;
    }
    if (trimmedApelido.length > MAX_NAME_LENGTH || fullName.trim().length > MAX_NAME_LENGTH) {
      setError(`Nome muito longo — máximo ${MAX_NAME_LENGTH} caracteres.`);
      return;
    }
    let iso: string | null = null;
    if (nascimento.trim()) {
      const m = nascimento.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (!m) {
        setError('Data de nascimento inválida. Use DD/MM/AAAA.');
        return;
      }
      const [, dStr, moStr, yStr] = m;
      const d = Number(dStr);
      const mo = Number(moStr);
      const y = Number(yStr);
      const currentYear = new Date().getFullYear();
      if (!isValidCalendarDate(d, mo, y) || y < 1900 || y > currentYear) {
        setError('Data de nascimento inválida — confira o dia, mês e ano.');
        return;
      }
      const candidate = new Date(y, mo - 1, d);
      if (candidate.getTime() > Date.now()) {
        setError('Data de nascimento não pode ser no futuro.');
        return;
      }
      // A régua dos termos ("Quem pode usar") nunca tinha chegado ao cadastro:
      // menor de 16 não deve ter conta própria, e de 16 a 18 é preciso
      // autorização de quem responde pela pessoa. Vale para o dado digitado
      // agora — conta antiga não é trancada por aqui.
      const veredicto = avaliaIdade(candidate);
      if (!veredicto.permitido) {
        setError(veredicto.erro);
        return;
      }
      iso = toISO(nascimento)!;
    }
    if (posicoes.includes('outro') && !posicaoOutroLabel.trim()) {
      setError('Digite a posição em "Outro", ou desmarque a opção.');
      return;
    }
    setSaving(true);
    const err = await updateProfile({
      apelido: apelido.trim(),
      fullName: fullName.trim() || null,
      nascimento: iso,
      posicao: posicoes[0] ?? null,
      posicao2: posicoes[1] ?? null,
      posicaoOutroLabel: posicoes.includes('outro') ? posicaoOutroLabel.trim() : null,
    });
    setSaving(false);
    if (err) {
      setError(err);
      return;
    }
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={mandatory ? undefined : onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={TECLADO_EM_MODAL}
      >
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.title}>{mandatory ? 'Complete seu perfil' : 'Meu perfil'}</Text>
            {!mandatory && (
              <Pressable accessibilityRole="button" accessibilityLabel="Fechar" onPress={onClose} hitSlop={10}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </Pressable>
            )}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.avatarWrap}>
              <Pressable accessibilityRole="button" accessibilityLabel="Trocar foto do perfil" onPress={handlePickPhoto} disabled={uploadingPhoto}>
                <Avatar name={apelido || fullName || '?'} size={72} uri={localFotoUri ?? profile?.fotoUrl} />
                <View style={styles.avatarBadge}>
                  {uploadingPhoto ? (
                    <ActivityIndicator size="small" color={colors.bg} />
                  ) : (
                    <Ionicons name="camera" size={14} color={colors.bg} />
                  )}
                </View>
              </Pressable>
            </View>

            <Text style={styles.label}>Apelido / nome social *</Text>
            <Text style={styles.hint}>É o que aparece pros outros na pelada.</Text>
            <TextInput
              style={styles.input}
              value={apelido}
              onChangeText={setApelido}
              placeholder="ex: Neném"
              placeholderTextColor={colors.textMuted}
            />

            <Text style={styles.label}>Nome completo</Text>
            <TextInput
              style={styles.input}
              value={fullName}
              onChangeText={setFullName}
              placeholder="ex: João da Silva"
              placeholderTextColor={colors.textMuted}
            />

            <Text style={styles.label}>Data de nascimento</Text>
            {/* O dia e o mês viram push de aniversário pro grupo — quem digita
                precisa saber disso antes de digitar (LGPD Art. 9º), e não só
                na política. */}
            <Text style={styles.hint}>Pra aparecer nos aniversariantes do mês: o grupo vê o dia e é avisado na data.</Text>
            <TextInput
              style={styles.input}
              value={nascimento}
              onChangeText={(t) => setNascimento(maskNascimento(t))}
              placeholder="DD/MM/AAAA"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              maxLength={10}
            />
            {avisoIdade && <Text style={styles.avisoIdade}>{avisoIdade}</Text>}

            <Text style={styles.label}>Onde prefere jogar</Text>
            <Text style={styles.hint}>Escolha até {MAX_POSICOES}.</Text>
            <View style={styles.chipRow}>
              {POSICAO_OPTIONS.map((p) => {
                const active = posicoes.includes(p.key);
                return (
                  <Pressable accessibilityRole="button"
                    key={p.key}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setPosicoes((prev) => {
                        if (prev.includes(p.key)) return prev.filter((k) => k !== p.key);
                        if (prev.length >= MAX_POSICOES) return prev;
                        return [...prev, p.key];
                      });
                    }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {posicoes.includes('outro') && (
              <TextInput
                style={[styles.input, { marginTop: spacing.sm }]}
                value={posicaoOutroLabel}
                onChangeText={setPosicaoOutroLabel}
                placeholder="Qual posição?"
                placeholderTextColor={colors.textMuted}
                maxLength={30}
              />
            )}

            {error && (
              <View style={styles.errorRow}>
                <Ionicons name="alert-circle" size={16} color={colors.danger} />
                <Text style={styles.error}>{error}</Text>
              </View>
            )}

            <Pressable accessibilityRole="button" style={[styles.saveBtn, saving && { opacity: 0.6 }]} onPress={handleSave} disabled={saving}>
              <Text style={styles.saveBtnText}>{saving ? 'Salvando...' : 'Salvar'}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>

      <CropAvatarModal
        visible={!!cropUri}
        imageUri={cropUri}
        onCancel={() => setCropUri(null)}
        onConfirm={(blob) => {
          setCropUri(null);
          finishUpload(blob);
        }}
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
    marginBottom: spacing.md,
  },
  title: { color: colors.textPrimary, fontSize: fontSizes.heading, fontWeight: '800' },
  avatarWrap: { alignItems: 'center', marginBottom: spacing.md },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
  label: { color: colors.textSecondary, fontSize: 14, marginTop: spacing.md, marginBottom: 2 },
  hint: { color: colors.textMuted, fontSize: 12, marginBottom: 6 },
  avisoIdade: { color: colors.warning, fontSize: 12, lineHeight: 17, marginTop: 6 },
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
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: 4 },
  chip: {
    backgroundColor: colors.bg,
    borderRadius: radii.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: 14, fontWeight: '600' },
  chipTextActive: { color: colors.primary },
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
});
