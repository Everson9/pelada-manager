// Open-Meteo: free, no API key. Uses the event's real coordinates when the
// organizer picked an address-search suggestion; falls back to a Recife-wide
// pin otherwise (freeform text like "torre" doesn't geocode reliably on its
// own). Pulls the hourly forecast so it can show conditions at the event's
// actual kickoff time, not just a daily min/max.

import { isValidCalendarDate } from './validators';

const RECIFE = { lat: -8.0476, lon: -34.877 };

export interface EventWeather {
  temp: number;
  precipProbability: number;
  icon: keyof typeof WEATHER_ICONS;
  label: string;
}

const WEATHER_ICONS = {
  sunny: { icon: 'sunny-outline', label: 'Céu limpo' },
  'partly-cloudy': { icon: 'partly-sunny-outline', label: 'Parcialmente nublado' },
  cloudy: { icon: 'cloud-outline', label: 'Nublado' },
  fog: { icon: 'reorder-three-outline', label: 'Neblina' },
  rain: { icon: 'rainy-outline', label: 'Chuva' },
  storm: { icon: 'thunderstorm-outline', label: 'Tempestade' },
} as const;

// WMO weather codes -> our small icon set.
function iconForWeatherCode(code: number): keyof typeof WEATHER_ICONS {
  if (code === 0 || code === 1) return 'sunny';
  if (code === 2) return 'partly-cloudy';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

// "20/07" or "20/07/2026" -> ISO date. No year in the input means "the next
// occurrence" — if that day-of-year already passed by more than a week, it
// must mean next year (peladas get planned across the new year boundary).
export function parseEventDate(raw: string): string | null {
  // `\d{2,4}` aceitava ano de 3 dígitos ("20/07/202"), que virava a data ISO
  // "202-07-20" e a Open-Meteo devolvia 400 — sem clima e sem explicação.
  const match = raw.trim().match(/(?:^|\D)(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?=$|\D)/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);

  const now = new Date();
  let year = match[3] ? Number(match[3]) : now.getFullYear();
  if (match[3] && match[3].length === 2) year += 2000;
  if (!isValidCalendarDate(day, month, year)) return null;

  if (!match[3]) {
    const candidate = new Date(year, month - 1, day);
    const diffDays = (candidate.getTime() - now.getTime()) / 86_400_000;
    if (diffDays < -7) year += 1;
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Formats a stored round date as an unambiguous, human-friendly date. */
export function formatEventDate(raw: string): string | null {
  const iso = parseEventDate(raw);
  if (!iso) return null;
  const [year, month, day] = iso.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  }).format(new Date(year, month - 1, day));
}

// "19:00" or "19h" -> 19. Defaults to 19h (typical pickup-soccer kickoff) when absent/unparseable.
function parseEventHour(raw: string | undefined): number {
  const match = raw?.trim().match(/^(\d{1,2})(?::\d{2})?h?$/);
  const hour = match ? Number(match[1]) : NaN;
  return hour >= 0 && hour <= 23 ? hour : 19;
}

// Cache COM prazo: o app fica aberto dias (PWA/APK) e a previsão de uma
// rodada muda. E falha de rede não entra aqui — antes, uma queda no primeiro
// render gravava `null` e o clima daquela rodada nunca mais aparecia sem
// reiniciar o app.
const CACHE_TTL_MS = 30 * 60 * 1000;
const forecastCache = new Map<string, { valor: EventWeather; em: number }>();

export async function getEventWeather(
  rawDate: string,
  rawHora?: string,
  coords?: { lat: number; lon: number }
): Promise<EventWeather | null> {
  const isoDate = parseEventDate(rawDate);
  if (!isoDate) return null;
  const hour = parseEventHour(rawHora);
  const { lat, lon } = coords ?? RECIFE;

  const cacheKey = `${lat},${lon},${isoDate}T${hour}`;
  const emCache = forecastCache.get(cacheKey);
  if (emCache && Date.now() - emCache.em < CACHE_TTL_MS) return emCache.valor;

  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&hourly=temperature_2m,weathercode,precipitation_probability` +
      `&timezone=auto&start_date=${isoDate}&end_date=${isoDate}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('forecast failed');
    const data = await res.json();
    const times: string[] = data?.hourly?.time ?? [];
    const targetPrefix = `${isoDate}T${String(hour).padStart(2, '0')}:`;
    let idx = times.findIndex((t) => t.startsWith(targetPrefix));
    if (idx < 0) idx = times.length > 0 ? Math.floor(times.length / 2) : -1;
    if (idx < 0) return null;

    // A Open-Meteo pode devolver a hora sem temperatura/código. Sem esta
    // guarda, `Math.round(null)` virava 0 e o card anunciava "0° · Nublado".
    const temp = data.hourly?.temperature_2m?.[idx];
    const code = data.hourly?.weathercode?.[idx];
    if (typeof temp !== 'number' || typeof code !== 'number') return null;

    const iconKey = iconForWeatherCode(code);
    const result: EventWeather = {
      temp: Math.round(temp),
      precipProbability: Math.round(data.hourly.precipitation_probability?.[idx] ?? 0),
      icon: iconKey,
      label: WEATHER_ICONS[iconKey].label,
    };
    forecastCache.set(cacheKey, { valor: result, em: Date.now() });
    return result;
  } catch {
    // Falha transitória não vira "esta rodada não tem clima" pra sempre.
    return null;
  }
}

export function ioniconNameFor(icon: EventWeather['icon']): string {
  return WEATHER_ICONS[icon].icon;
}
