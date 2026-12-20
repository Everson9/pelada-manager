import { useState } from 'react';
import { Redirect, router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';

import { CARD_COSMETICS, PlayerCard, type CardCosmetic } from '@/src/components/PlayerCard';
import { IconButton } from '@/src/components/IconButton';
import { JogadorProMetrics } from '@/src/components/JogadorProMetrics';
import { PaywallCard } from '@/src/components/PaywallCard';
import { unlocksFor } from '@/src/components/pro/proCatalog';
import { PositionCutoutModal } from '@/src/components/PositionCutoutModal';
import {
  BackgroundRemovalConsentModal,
  BackgroundRemovalProgressOverlay,
  hasAcceptedBackgroundRemovalDownload,
} from '@/src/components/BackgroundRemovalConsentModal';
import { useAuth } from '@/src/state/AuthContext';
import { useAppState } from '@/src/state/AppStateContext';
import { useProfile } from '@/src/state/ProfileContext';
import { buildPlayerProgress } from '@/src/lib/playerProgress';
import {
  isBackgroundRemovalSupported,
  removeBackgroundToWebp,
  type BackgroundRemovalProgress,
} from '@/src/lib/backgroundRemoval';
import { uploadCardPhoto } from '@/src/lib/cardPhoto';
import { supabase } from '@/src/lib/supabase';
import { colors, radii, spacing } from '@/src/theme/colors';
import { usePullRefresh } from '@/src/components/usePullRefresh';
import { fontSizes } from '@/src/theme/typography';

// Matches PlayerCard's cutoutStage slot (76% wide x 73% tall of a 0.68
// aspect-ratio card) — (0.76 * 0.68) / 0.73. Whenever that slot's own %s
// change, this needs to change too, or existing baked photos will look
// cropped wrong until repositioned (see handleReposition).
const CARD_PHOTO_ASPECT_RATIO = 0.71;

// Background removal only runs in a browser (WASM) — see backgroundRemoval.ts.
// Native builds hand off to the web version instead of reimplementing an
// on-device ML pipeline; app/auth-handoff.tsx consumes these tokens to skip
// asking the person to log in again over there.
const WEB_APP_URL = 'https://exemplo.com';

export default function MyCardScreenContent() {
  const pullRefresh = usePullRefresh();
  const { session, loaded: authLoaded } = useAuth();
  const { state, activePelada, loaded, isMemberPro } = useAppState();
  const { profile, updateProfile } = useProfile();
  const [pendingSource, setPendingSource] = useState<Blob | string | null>(null);
  const [consentOpen, setConsentOpen] = useState(false);
  const [cutoutPreviewUri, setCutoutPreviewUri] = useState<string | null>(null);
  const [processingLabel, setProcessingLabel] = useState<string | null>(null);
  const [bgProgress, setBgProgress] = useState<BackgroundRemovalProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openingWebEditor, setOpeningWebEditor] = useState(false);

  if (authLoaded && !session) return <Redirect href="/login" />;
  if (loaded && !activePelada) return <Redirect href="/peladas" />;
  if (!activePelada || !session) return null;

  const member = state.members.find((item) => item.peladaId === activePelada.id && item.userId === session.user.id);
  if (!member) return <Redirect href="/roster" />;
  const progress = buildPlayerProgress(member, state.history, state.voteAverages);
  const percent = Math.min(100, Math.round((progress.xpIntoLevel / progress.xpForNextLevel) * 100));
  const jogadorPro = isMemberPro();
  const peladaMembers = state.members.filter((m) => m.peladaId === activePelada.id);

  async function handlePickCardPhoto() {
    if (processingLabel || !isBackgroundRemovalSupported()) return;
    setError(null);
    if (Platform.OS !== 'web') {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setError('Precisa autorizar acesso às fotos pra trocar a foto da carta.');
        return;
      }
    }
    // No pre-crop step here on purpose — the background gets removed from
    // the WHOLE picked photo first (see afterPick), then the person is
    // positioned freely inside the card slot afterwards (PositionCutoutModal).
    // Cropping tight beforehand risked cutting off the very edges the AI
    // needed to tell person from background.
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (result.canceled || !result.assets[0]) return;
    await afterPick(result.assets[0].uri);
  }

  async function afterPick(uri: string) {
    setPendingSource(uri);
    if (await hasAcceptedBackgroundRemovalDownload()) {
      await runRemoval(uri);
    } else {
      setConsentOpen(true);
    }
  }

  async function runRemoval(source: Blob | string) {
    setProcessingLabel('Preparando...');
    setBgProgress(null);
    try {
      const cutoutBlob = await removeBackgroundToWebp(source, setBgProgress);
      setCutoutPreviewUri(URL.createObjectURL(cutoutBlob));
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setError(`Não foi possível remover o fundo da foto: ${detail}`);
    } finally {
      setProcessingLabel(null);
      setBgProgress(null);
      setPendingSource(null);
    }
  }

  // Skips consent + background removal entirely — profile.fotoCartaUrl is
  // already a cutout (transparent bg baked in from the last time this ran).
  // Needed whenever the card's photo slot shape changes (see
  // CARD_PHOTO_ASPECT_RATIO) and an existing photo ends up framed wrong for
  // the new box without the ~180MB reprocessing step.
  function handleReposition() {
    if (processingLabel || !profile?.fotoCartaUrl) return;
    setError(null);
    setCutoutPreviewUri(profile.fotoCartaUrl);
  }

  async function handleCosmeticPick(key: CardCosmetic) {
    if (!jogadorPro) return;
    const next = profile?.cartaCosmetico === key ? null : key;
    // A card has one signature slot: choosing a preset clears the pelada crest.
    const saveError = await updateProfile({ cartaCosmetico: next, cartaBrasaoPeladaId: null });
    if (saveError) setError(saveError);
  }

  async function handleVisualLevelPick(level: number) {
    if (!jogadorPro || level > progress.level) return;
    const next = profile?.cartaVisualLevel === level ? null : level;
    const saveError = await updateProfile({ cartaVisualLevel: next });
    if (saveError) setError(saveError);
  }

  async function handleCrestPick() {
    const pelada = activePelada;
    if (!jogadorPro || !pelada?.crestUrl) return;
    const next = profile?.cartaBrasaoPeladaId === pelada.id ? null : pelada.id;
    // A card has one signature slot: choosing the pelada crest clears presets.
    const saveError = await updateProfile({ cartaBrasaoPeladaId: next, cartaCosmetico: null });
    if (saveError) setError(saveError);
  }

  async function handleEditPhotoOnWeb() {
    if (openingWebEditor) return;
    setOpeningWebEditor(true);
    setError(null);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      const current = data.session;
      if (sessionError || !current) {
        setError('Sessão expirada — faça login de novo pra usar essa opção.');
        return;
      }
      const url = `${WEB_APP_URL}/auth-handoff?access_token=${encodeURIComponent(current.access_token)}&refresh_token=${encodeURIComponent(current.refresh_token)}&next=${encodeURIComponent('/minha-carta')}`;
      await Linking.openURL(url);
    } finally {
      setOpeningWebEditor(false);
    }
  }

  async function handlePositioned(finalBlob: Blob) {
    setCutoutPreviewUri(null);
    setProcessingLabel('Salvando...');
    try {
      const { path, error: uploadError } = await uploadCardPhoto(session!.user.id, finalBlob);
      if (uploadError || !path) {
        setError(uploadError ?? 'Não foi possível enviar a foto da carta.');
        return;
      }
      // Caminho no banco; a URL assinada vem no próximo refresh do perfil.
      const saveError = await updateProfile({ fotoCartaUrl: path });
      if (saveError) setError(saveError);
    } finally {
      setProcessingLabel(null);
    }
  }

  return <SafeAreaView style={styles.screen} edges={['top']}>
    <View style={styles.header}><IconButton name="arrow-back-outline" onPress={() => router.replace('/roster')} /><View><Text style={styles.eyebrow}>{activePelada.name.toUpperCase()}</Text><Text accessibilityRole="header" style={styles.title}>Minha carta</Text></View></View>
    <ScrollView refreshControl={pullRefresh} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <PlayerCard
        name={member.name}
        progress={progress}
        photoCutoutUrl={profile?.fotoCartaUrl}
        cosmetic={jogadorPro ? profile?.cartaCosmetico : null}
        visualLevel={jogadorPro ? profile?.cartaVisualLevel : null}
        peladaCrestUrl={jogadorPro && profile?.cartaBrasaoPeladaId === activePelada.id ? activePelada.crestUrl : null}
      />
      {isBackgroundRemovalSupported() && (
        <View style={styles.photoBtnRow}>
          <Pressable accessibilityRole="button" style={styles.photoBtn} onPress={handlePickCardPhoto} disabled={!!processingLabel}>
            <Ionicons name="camera-outline" size={16} color={colors.primary} />
            <Text style={styles.photoBtnText}>{profile?.fotoCartaUrl ? 'Trocar foto da carta' : 'Colocar foto na carta'}</Text>
          </Pressable>
          {profile?.fotoCartaUrl && (
            <Pressable accessibilityRole="button" style={styles.photoBtn} onPress={handleReposition} disabled={!!processingLabel}>
              <Ionicons name="move-outline" size={16} color={colors.primary} />
              <Text style={styles.photoBtnText}>Reposicionar foto</Text>
            </Pressable>
          )}
        </View>
      )}
      {!isBackgroundRemovalSupported() && (
        <View style={styles.photoBtnRow}>
          <Pressable accessibilityRole="button" style={styles.photoBtn} onPress={handleEditPhotoOnWeb} disabled={openingWebEditor}>
            <Ionicons name="globe-outline" size={16} color={colors.primary} />
            <Text style={styles.photoBtnText}>{openingWebEditor ? 'Abrindo...' : 'Editar foto no site'}</Text>
          </Pressable>
          <Text style={styles.hint}>Recortar a foto exige o navegador — abre o site já logado.</Text>
        </View>
      )}
      {error && <Text style={styles.errorText}>{error}</Text>}
      <View style={styles.progressPanel}>
        <View style={styles.progressHead}><Text style={styles.progressTitle}>Rumo ao nível {progress.level + 1}</Text><Text style={styles.progressValue}>{progress.xpIntoLevel}/{progress.xpForNextLevel} XP</Text></View>
        <View style={styles.track}><View style={[styles.fill, { width: `${percent}%` }]} /></View>
        <Text style={styles.hint}>XP vem de presença, partidas jogadas, gols, assistências e avaliações da pelada.</Text>
      </View>
      <View style={styles.grid}>
        <Metric icon="calendar-outline" value={progress.participations} label="Rodadas" />
        <Metric icon="football-outline" value={progress.matchesPlayed} label="Partidas" />
        <Metric icon="star-outline" value={progress.averageRating ? progress.averageRating.toFixed(1) : '—'} label={progress.ratingCount ? `${progress.ratingCount} avaliações` : 'Sem avaliações'} />
      </View>
      {jogadorPro ? (
        <View style={styles.proStudio}>
          <View style={styles.proStudioHeader}><Ionicons name="sparkles" size={18} color={colors.primary} /><View><Text style={styles.cosmeticTitle}>Estúdio da carta</Text><Text style={styles.hint}>Seu estilo Pro aparece para toda a pelada.</Text></View></View>
          <Text style={styles.controlLabel}>ASSINATURA</Text>
          {activePelada.crestUrl && <Pressable accessibilityRole="button" onPress={handleCrestPick} style={[styles.crestOption, profile?.cartaBrasaoPeladaId === activePelada.id && styles.crestOptionSelected]}><Image source={{ uri: activePelada.crestUrl }} contentFit="contain" style={styles.crestImage} /><Text style={styles.cosmeticLabel}>Brasão da pelada</Text></Pressable>}
          <View style={styles.cosmeticRow}>
            {(Object.keys(CARD_COSMETICS) as CardCosmetic[]).map((key) => {
              const preset = CARD_COSMETICS[key];
              const selected = profile?.cartaCosmetico === key;
              return (
                <Pressable accessibilityRole="button" key={key} onPress={() => handleCosmeticPick(key)} style={[styles.cosmeticSwatchWrap, selected && styles.cosmeticSwatchWrapSelected]}>
                  <View style={[styles.cosmeticSwatch, { borderColor: selected ? colors.primary : colors.borderStrong }]}><Image source={preset.source} contentFit="contain" style={StyleSheet.absoluteFill} /></View>
                  <Text style={styles.cosmeticLabel}>{preset.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={styles.studioDivider} />
          <Text style={styles.controlLabel}>COLEÇÃO DE MOLDURAS</Text>
          <Text style={styles.hint}>Você pode usar qualquer visual que já conquistou — seus dados continuam reais.</Text>
          <View style={styles.levelPicker}>
            {Array.from({ length: progress.level }, (_, index) => index + 1).map((level) => {
              const selected = profile?.cartaVisualLevel === level;
              return <Pressable accessibilityRole="button" key={level} onPress={() => handleVisualLevelPick(level)} style={[styles.levelPick, selected && styles.levelPickSelected]}><Text style={[styles.levelPickText, selected && styles.levelPickTextSelected]}>N{level}</Text></Pressable>;
            })}
          </View>
          <Text style={styles.hint}>{profile?.cartaVisualLevel ? `Visual equipado: nível ${profile.cartaVisualLevel}. Toque nele de novo para voltar ao visual atual.` : 'Visual atual equipado.'}</Text>
        </View>
      ) : (
        <PaywallCard scope="member" scopeId={session.user.id} unlocks={unlocksFor(['cartaEstudio', 'notasRecebidas'])} />
      )}
      {jogadorPro && (
        <JogadorProMetrics member={member} peladaMembers={peladaMembers} history={state.history} voteAverages={state.voteAverages} />
      )}
      <View style={styles.rules}><Ionicons name="sparkles-outline" size={18} color={colors.gold} /><Text style={styles.rulesText}>Sua carta evolui automaticamente quando a rodada é finalizada.</Text></View>
    </ScrollView>
    <BackgroundRemovalConsentModal
      visible={consentOpen}
      onCancel={() => {
        setConsentOpen(false);
        setPendingSource(null);
      }}
      onAccept={() => {
        setConsentOpen(false);
        if (pendingSource) runRemoval(pendingSource);
      }}
    />
    <BackgroundRemovalProgressOverlay
      visible={!!processingLabel}
      label={
        bgProgress?.phase === 'downloading'
          ? 'Baixando removedor de fundo...'
          : bgProgress?.phase === 'processing'
            ? 'Removendo o fundo da foto...'
            : processingLabel ?? ''
      }
      percent={bgProgress?.percent}
    />
    <PositionCutoutModal
      visible={!!cutoutPreviewUri}
      imageUri={cutoutPreviewUri}
      aspectRatio={CARD_PHOTO_ASPECT_RATIO}
      onCancel={() => setCutoutPreviewUri(null)}
      onConfirm={handlePositioned}
    />
  </SafeAreaView>;
}

function Metric({ icon, value, label }: { icon: keyof typeof Ionicons.glyphMap; value: number | string; label: string }) { return <View style={styles.metric}><Ionicons name={icon} size={18} color={colors.primary} /><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>; }
const styles = StyleSheet.create({
  cosmeticPanel: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.borderStrong, gap: 10 },
  proStudio: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.primary, gap: 12 },
  proStudioHeader: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  controlLabel: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.1 },
  studioDivider: { height: 1, backgroundColor: colors.border },
  cosmeticTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  cosmeticRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  cosmeticSwatchWrap: { alignItems: 'center', gap: 4, padding: 4, borderRadius: radii.md },
  cosmeticSwatchWrapSelected: { backgroundColor: colors.primaryMuted },
  cosmeticSwatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  crestOption: { alignItems: 'center', alignSelf: 'flex-start', gap: 4, padding: 5, borderRadius: radii.md, borderWidth: 1, borderColor: colors.borderStrong },
  crestOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primaryMuted },
  crestImage: { width: 52, height: 52 },
  cosmeticLabel: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '700' },
  levelPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  levelPick: { minWidth: 38, paddingVertical: 8, paddingHorizontal: 8, borderRadius: radii.sm, alignItems: 'center', backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.borderStrong },
  levelPickSelected: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  levelPickText: { color: colors.textSecondary, fontSize: 12, fontWeight: '900' },
  levelPickTextSelected: { color: colors.primary },
  photoBtnRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, flexWrap: 'wrap' }, photoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16, borderRadius: radii.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong }, photoBtnText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '700' }, errorText: { color: colors.danger, fontSize: 12, textAlign: 'center' }, screen: { flex: 1, backgroundColor: colors.bg }, header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }, eyebrow: { color: colors.primary, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.2 }, title: { color: colors.textPrimary, fontSize: 25, fontWeight: '900' }, content: { width: '100%', maxWidth: 420, alignSelf: 'center', padding: spacing.lg, gap: spacing.lg, paddingBottom: 40 }, progressPanel: { backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.borderStrong, gap: 9 }, progressHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 }, progressTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' }, progressValue: { color: colors.primary, fontSize: 12, fontWeight: '800' }, track: { height: 9, borderRadius: 99, backgroundColor: colors.surfaceRaised, overflow: 'hidden' }, fill: { height: '100%', borderRadius: 99, backgroundColor: colors.primary }, hint: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 }, grid: { flexDirection: 'row', gap: spacing.sm }, metric: { flex: 1, minHeight: 100, borderRadius: radii.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 4 }, metricValue: { color: colors.textPrimary, fontSize: 22, fontWeight: '900' }, metricLabel: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '700', textAlign: 'center' }, rules: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: colors.goldMuted, borderRadius: radii.md, padding: spacing.md }, rulesText: { color: colors.gold, flex: 1, fontSize: 12, fontWeight: '700', lineHeight: 17 } });
