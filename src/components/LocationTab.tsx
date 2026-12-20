import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { FadeInDown, FadeInUp } from 'react-native-reanimated';
import { WeatherCircle } from './WeatherCircle';
import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

// react-native-web has no first-class <iframe>, so this drops to the raw DOM
// tag directly — only meaningful on web, guarded by Platform.OS below.
const WebFrame = 'iframe' as any;

interface LocationTabProps {
  local: string;
  date: string;
  hora?: string;
  lat?: number;
  lon?: number;
  isDiretoria: boolean;
  onEditLocal: () => void;
}

export function LocationTab({
  local,
  date,
  hora,
  lat,
  lon,
  isDiretoria,
  onEditLocal,
}: LocationTabProps) {
  // Maps/Waze/Uber all run their own geocoding that's far better than Photon's free
  // OSM data (which frequently has no building-level point for a Brazilian residential
  // address) — so the raw address text always wins here, letting each app resolve the
  // exact number itself instead of landing on our own approximate street-level pin.
  // Coordinates are only used for weather, where street-level precision doesn't matter.
  const mapQuery = encodeURIComponent(local);
  const hasLocal = local.trim().length > 0;

  return (
    <View>
      <WeatherCircle date={date} hora={hora} lat={lat} lon={lon} />

      <Animated.View entering={FadeInDown.duration(260)} style={styles.localCard}>
        <Ionicons name="location" size={18} color={colors.primary} />
        <Text style={styles.localText} numberOfLines={2}>
          {hasLocal ? local : 'Local ainda não definido'}
        </Text>
        {isDiretoria && (
          <Pressable accessibilityRole="button" accessibilityLabel="Editar local da pelada" onPress={onEditLocal} hitSlop={8} style={styles.editButton}>
            <Ionicons name="pencil-outline" size={16} color={colors.textSecondary} />
          </Pressable>
        )}
      </Animated.View>

      {hasLocal && Platform.OS === 'web' && (
        <Animated.View entering={FadeInDown.delay(90).duration(360)} style={styles.mapWrap}>
          <WebFrame
            src={`https://www.google.com/maps?q=${mapQuery}&output=embed`}
            style={{ width: '100%', height: '100%', border: 0 }}
            loading="lazy"
          />
        </Animated.View>
      )}

      {hasLocal && (
        <Animated.View entering={FadeInUp.delay(180).duration(340)} style={styles.buttonRow}>
          <MapLinkButton icon="map-outline" label="Maps" onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${mapQuery}`)} />
          <MapLinkButton icon="navigate-outline" label="Waze" onPress={() => Linking.openURL(`https://waze.com/ul?q=${mapQuery}&navigate=yes`)} />
          <MapLinkButton icon="car-outline" label="Uber" onPress={() => Linking.openURL(`https://m.uber.com/ul/?action=setPickup&dropoff[formatted_address]=${mapQuery}`)} />
        </Animated.View>
      )}
    </View>
  );
}

function MapLinkButton({
  icon,
  label,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable accessibilityRole="button"
      style={({ pressed }) => [styles.mapButton, pressed && styles.mapButtonActive]}
      onPress={onPress}
    >
      <Ionicons name={icon} size={20} color={colors.primary} />
      <Text style={styles.mapButtonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  localCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginTop: spacing.sm,
  },
  localText: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '600', flex: 1, minWidth: 0 },
  editButton: { padding: 4 },
  mapWrap: {
    height: 224,
    borderRadius: radii.md,
    overflow: 'hidden',
    marginTop: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    shadowColor: colors.shadow,
    shadowOpacity: 0.28,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: spacing.md },
  mapButton: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 14,
    shadowColor: colors.shadow,
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },
  mapButtonActive: { backgroundColor: colors.primaryMuted },
  mapButtonText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
});
