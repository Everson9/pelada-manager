import { useEffect, useRef, useState } from 'react';
import { Image as RNImage, Modal, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors, radii, spacing } from '@/src/theme/colors';

const VIEWPORT_HEIGHT = 280;
const OUTPUT_HEIGHT = 640;
const MIN_CROP_FRACTION = 0.2; // how far the user can zoom in, relative to the shorter image side

interface CropAvatarModalProps {
  visible: boolean;
  imageUri: string | null;
  onCancel: () => void;
  onConfirm: (blob: Blob) => void;
  /** width/height of the crop window and output image. Default 1 (square) —
   *  the profile-icon avatar this modal was originally built for. */
  aspectRatio?: number;
  /** 'rect' for anything that isn't shown as a circular icon — the
   *  evolutionary card's photo slot is a rounded rectangle, not a circle;
   *  a round guide there was actively misleading about what'd survive. */
  maskShape?: 'circle' | 'rect';
  /** Fraction of the largest crop that fits the source image to start
   *  zoomed to. 1 = fit the whole image (old default) — too zoomed OUT for
   *  a face/torso portrait, where most of the frame ends up background.
   *  Lower values start more zoomed in; the user can still zoom back out. */
  initialZoomFraction?: number;
}

/** Web-only crop step (native's launchImageLibraryAsync already has its own
 *  allowsEditing crop UI — this fills the gap since expo-image-picker's
 *  allowsEditing has no web support). Drag to reposition, +/- to zoom;
 *  avoids pinch-gesture (react-native-gesture-handler isn't wired at the
 *  app root yet) in favor of PanResponder, already in RN core. */
export function CropAvatarModal({
  visible,
  imageUri,
  onCancel,
  onConfirm,
  aspectRatio = 1,
  maskShape = 'circle',
  initialZoomFraction = 1,
}: CropAvatarModalProps) {
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  // Crop window in SOURCE image pixel space: (cx, cy) center, height = crop
  // height (width is always height * aspectRatio — the shape never changes,
  // only its size/position).
  const [crop, setCrop] = useState({ cx: 0, cy: 0, height: 0 });
  const [saving, setSaving] = useState(false);
  const cropRef = useRef(crop);
  cropRef.current = crop;
  // Mesmo motivo do `cropRef`: o handler do PanResponder nasce uma vez só.
  const naturalSizeRef = useRef(naturalSize);
  naturalSizeRef.current = naturalSize;
  const maxCropHeightRef = useRef(0);

  useEffect(() => {
    if (!visible || !imageUri) {
      setNaturalSize(null);
      return;
    }
    RNImage.getSize(
      imageUri,
      (w, h) => {
        const maxHeight = Math.min(h, w / aspectRatio);
        maxCropHeightRef.current = maxHeight;
        setNaturalSize({ w, h });
        setCrop({ cx: w / 2, cy: h / 2, height: maxHeight * Math.min(1, Math.max(0.1, initialZoomFraction)) });
      },
      () => onCancel()
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, imageUri, aspectRatio, initialZoomFraction]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderMove: (_evt, gesture) => {
        // Lê do REF, não do estado. O `PanResponder` é criado uma vez, dentro
        // de `useRef`, então o closure é o do PRIMEIRO render — quando
        // `naturalSize` ainda é null e este `return` matava todo arrasto. O
        // componente fica montado o tempo todo (o modal só alterna `visible`),
        // então o valor nunca deixava de ser null: arrastar a foto de perfil
        // simplesmente não fazia nada, só o zoom funcionava.
        const natural = naturalSizeRef.current;
        if (!natural) return;
        const { height } = cropRef.current;
        const scale = height / VIEWPORT_HEIGHT; // screen px -> source px, at current zoom
        setCrop((prev) => clampCrop(natural, {
          ...prev,
          cx: prev.cx - gesture.vx * scale * 2,
          cy: prev.cy - gesture.vy * scale * 2,
        }));
      },
    })
  ).current;

  function clampCrop(natural: { w: number; h: number }, next: { cx: number; cy: number; height: number }) {
    const halfH = next.height / 2;
    const halfW = (next.height * aspectRatio) / 2;
    return {
      height: next.height,
      cx: Math.min(natural.w - halfW, Math.max(halfW, next.cx)),
      cy: Math.min(natural.h - halfH, Math.max(halfH, next.cy)),
    };
  }

  function zoom(factor: number) {
    if (!naturalSize) return;
    const minHeight = Math.min(naturalSize.w, naturalSize.h) * MIN_CROP_FRACTION;
    const maxHeight = maxCropHeightRef.current;
    setCrop((prev) => clampCrop(naturalSize, { ...prev, height: Math.min(maxHeight, Math.max(minHeight, prev.height * factor)) }));
  }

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
      const { cx, cy, height } = cropRef.current;
      const width = height * aspectRatio;
      ctx.drawImage(img, cx - width / 2, cy - height / 2, width, height, 0, 0, outputWidth, OUTPUT_HEIGHT);
      const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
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
  const displayScale = naturalSize ? VIEWPORT_HEIGHT / crop.height : 1;
  const imgW = naturalSize ? naturalSize.w * displayScale : viewportWidth;
  const imgH = naturalSize ? naturalSize.h * displayScale : VIEWPORT_HEIGHT;
  const imgLeft = naturalSize ? viewportWidth / 2 - crop.cx * displayScale : 0;
  const imgTop = naturalSize ? VIEWPORT_HEIGHT / 2 - crop.cy * displayScale : 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.title}>Ajustar foto</Text>
          <Text style={styles.hint}>Arraste pra reposicionar, use os botões pra dar zoom.</Text>

          <View style={[styles.viewport, { width: viewportWidth, height: VIEWPORT_HEIGHT }]} {...panResponder.panHandlers}>
            {imageUri && naturalSize && (
              <RNImage
                source={{ uri: imageUri }}
                style={{ position: 'absolute', left: imgLeft, top: imgTop, width: imgW, height: imgH }}
                resizeMode="cover"
              />
            )}
            <View
              pointerEvents="none"
              style={[
                styles.mask,
                maskShape === 'circle'
                  ? { borderRadius: Math.min(viewportWidth, VIEWPORT_HEIGHT) / 2 }
                  : { borderRadius: radii.md },
              ]}
            />
          </View>

          <View style={styles.zoomRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Diminuir zoom" style={styles.zoomBtn} onPress={() => zoom(1.2)} hitSlop={8}>
              <Ionicons name="remove" size={20} color={colors.textPrimary} />
            </Pressable>
            <Text style={styles.zoomLabel}>Zoom</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Aumentar zoom" style={styles.zoomBtn} onPress={() => zoom(1 / 1.2)} hitSlop={8}>
              <Ionicons name="add" size={20} color={colors.textPrimary} />
            </Pressable>
          </View>

          <View style={styles.actions}>
            <Pressable accessibilityRole="button" style={styles.cancelBtn} onPress={onCancel} disabled={saving}>
              <Text style={styles.cancelBtnText}>Cancelar</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={[styles.confirmBtn, saving && { opacity: 0.6 }]} onPress={handleConfirm} disabled={saving}>
              <Text style={styles.confirmBtnText}>{saving ? 'Salvando...' : 'Usar foto'}</Text>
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
    backgroundColor: colors.bg,
  },
  mask: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: 2,
    borderColor: colors.primary,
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
