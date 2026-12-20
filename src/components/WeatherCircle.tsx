import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '@/src/theme/colors';
import { getEventWeather, ioniconNameFor, type EventWeather } from '@/src/lib/weather';
import { fontSizes } from '@/src/theme/typography';

interface WeatherCircleProps {
  date: string;
  hora?: string;
  lat?: number;
  lon?: number;
}

// Open-Meteo only forecasts ~16 days out and the date field is freeform text,
// so this silently renders a neutral placeholder whenever the lookup can't
// resolve — no error message for a nice-to-have.
export function WeatherCircle({ date, hora, lat, lon }: WeatherCircleProps) {
  const [weather, setWeather] = useState<EventWeather | null | undefined>(undefined);
  const coords = lat != null && lon != null ? { lat, lon } : undefined;

  useEffect(() => {
    let cancelled = false;
    setWeather(undefined);
    getEventWeather(date, hora, coords).then((result) => {
      if (!cancelled) setWeather(result);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date, hora, lat, lon]);

  return (
    <View style={styles.wrap}>
      <View style={styles.circle}>
        {weather ? (
          <>
            <Ionicons name={ioniconNameFor(weather.icon) as any} size={40} color={colors.primary} />
            <Text style={styles.temp}>{weather.temp}°C</Text>
          </>
        ) : (
          <Ionicons name="partly-sunny-outline" size={40} color={colors.textMuted} />
        )}
      </View>
      <Text style={styles.caption}>
        {weather
          ? `Previsão para ${date}${hora ? ` às ${hora}` : ''}`
          : 'Previsão indisponível para essa data'}
      </Text>
      {weather && (
        <Text style={styles.detail}>
          {weather.label}
          {weather.precipProbability > 20 ? ` · ${weather.precipProbability}% chance de chuva` : ''}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 6, paddingVertical: 12 },
  circle: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  temp: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  caption: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 4, textAlign: 'center' },
  detail: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },
});
