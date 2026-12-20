import { useEffect, useRef, useState } from 'react';
import { Image as RNImage, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii, spacing } from '@/src/theme/colors';

const VIEWPORT_HEIGHT = 280;
const OUTPUT_HEIGHT = 640;

interface PositionCutoutModalProps {
  visible: boolean;
  /** Already background-removed (transparent PNG/webp) — unlike
   *  CropAvatarModal, this never force-fills the frame; the person just
   *  floats, free to be smaller/larger/off-center, like a FIFA-card photo. */
  imageUri: string | null;
  aspectRatio: number;
  onCancel: () => void;
  onConfirm: (blob: Blob) => void;
}

/** Positions an already-cutout photo inside the card's photo slot. No forced
 *  "cover" crop (that's CropAvatarModal, for the square avatar icon) — the
 *  background is already transparent, so there's no ugly box to hide;
 *  scaling/dragging just decides how much of the person shows and where.
 *  Where the card's panel piece overlaps the photo is fixed by the panel
 *  art's own alpha shape (see PlayerCard.tsx) — nothing to line up here. */
export function PositionCutoutModal({
  visible,
  imageUri,
  aspectRatio,
  onCancel,
  onConfirm,
}: PositionCutoutModalProps) {
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const offsetRef = useRef(offset);
  offsetRef.current = offset;

  useEffect(() => {
    if (!visible || !imageUri) {
      setNaturalSize(null);
      return;
    }
    RNImage.getSize(imageUri, (w, h) => setNaturalSize({ w, h }), () => onCancel());
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, imageUri]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_evt, gesture) => {
        setOffset({ x: offsetRef.current.x + gesture.vx * 3, y: offsetRef.current.y + gesture.vy * 3 });
      },
    })
  ).current;

  async function handleConfirm() {
    if (!imageUri || !naturalSize || saving) return;
    setSaving(true);
    try {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.src = imageUri;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('load failed'));
      });
      const outputWidth = Math.round(OUTPUT_HEIGHT * aspectRatio);
      const canvas = document.createElement('canvas');
      canvas.width = outputWidth;
      canvas.height = OUTPUT_HEIGHT;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no canvas context');
      // Same transform as the on-screen preview, just scaled up from
      // VIEWPORT_HEIGHT to OUTPUT_HEIGHT so the baked image matches 1:1.
      const outputScale = OUTPUT_HEIGHT / VIEWPORT_HEIGHT;
      const baseScale = (VIEWPORT_HEIGHT / naturalSize.h) * outputScale;
      const finalScale = baseScale * zoomRef.current;
      const w = naturalSize.w * finalScale;
      const h = naturalSize.h * finalScale;
      const cx = outputWidth / 2 + offsetRef.current.x * outputScale;
      const cy = OUTPUT_HEIGHT / 2 + offsetRef.current.y * outputScale;
      // Left transparent (not opaque black) — canvas starts transparent by
      // default, toBlob('image/webp') preserves that alpha outside the photo.
      // No fade here — PlayerCard draws its panel piece (own alpha shape) on
      // top of this photo, so wherever the panel is opaque it just covers
      // whatever's underneath cleanly, no gradient needed.
      ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
      if (!blob) throw new Error('toBlob failed');
      onConfirm(blob);
    } catch {
      onCancel();
    } finally {
      setSaving(false);
    }
  }

  if (!visible) return null;

  const viewportWidth = VIEWPORT_HEIGHT * aspectRatio;
  const baseScale = naturalSize ? VIEWPORT_HEIGHT / naturalSize.h : 1;
  const displayScale = baseScale * zoom;
  const imgW = naturalSize ? naturalSize.w * displayScale : viewportWidth;
  const imgH = naturalSize ? naturalSize.h * displayScale : VIEWPORT_HEIGHT;
  const imgLeft = viewportWidth / 2 - imgW / 2 + offset.x;
  const imgTop = VIEWPORT_HEIGHT / 2 - imgH / 2 + offset.y;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>Posicionar foto na carta</Text>
          <Text style={styles.hint}>Arraste a foto pra posicionar e use os botões pra dar zoom.</Text>

          <View style={[styles.viewport, { width: viewportWidth, height: VIEWPORT_HEIGHT }]} {...panResponder.panHandlers}>
            {imageUri && naturalSize && (
              <RNImage
                source={{ uri: imageUri }}
                style={{ position: 'absolute', left: imgLeft, top: imgTop, width: imgW, height: imgH }}
                resizeMode="stretch"
              />
            )}
            <View pointerEvents="none" style={styles.slotGuide} />
          </View>

          <View style={styles.zoomRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Diminuir zoom" style={styles.zoomBtn} onPress={() => setZoom((z) => Math.max(0.3, z / 1.15))} hitSlop={8}>
              <Ionicons name="remove" size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.zoomLabel}>Zoom</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Aumentar zoom" style={styles.zoomBtn} onPress={() => setZoom((z) => Math.min(3, z * 1.15))} hitSlop={8}>
              <Ionicons name="add" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>

          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={styles.cancelBtn} onPress={onCancel} disabled={saving}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.confirmBtn, saving && { opacity: 0.6 }]} onPress={handleConfirm} disabled={saving}>
              <Text style={styles.confirmBtnText}>{saving ? 'Salvando...' : 'Usar posição'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: spacing.lg },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    gap: spacing.sm,
    maxWidth: 360,
    width: '100%',
  },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  hint: { color: colors.textSecondary, fontSize: 12, textAlign: 'center', marginBottom: 4 },
  viewport: {
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.photoBackdrop,
  },
  slotGuide: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: radii.md,
    margin: 4,
  },
  zoomRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.sm },
  zoomBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700', width: 40, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, width: '100%' },
  cancelBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: radii.md, backgroundColor: colors.surfaceRaised },
  cancelBtnText: { color: colors.textSecondary, fontWeight: '700' },
  confirmBtn: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: radii.md, backgroundColor: colors.primary },
  confirmBtnText: { color: colors.bg, fontWeight: '800' },
});
