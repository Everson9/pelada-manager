// Address search-as-you-type for the "Local" field. Both APIs are free, no key:
// - ViaCEP resolves a Brazilian CEP to a street/neighborhood/city (no coordinates).
// - Photon (OSM-based, komoot-hosted) does free-text geocoding with coordinates,
//   biased toward Recife since that's where this pelada plays.

export interface AddressResult {
  label: string;
  lat: number;
  lon: number;
}

const RECIFE_BIAS = { lat: -8.0476, lon: -34.877 };
// Grande Recife metro area — hard-filters results to this box so a same-named
// street elsewhere in Brazil (or the world) never outranks the local one; the
// lat/lon bias alone isn't enough, it only nudges ranking rather than filtering.
const RECIFE_BBOX = '-35.2,-8.3,-34.8,-7.85';

async function photonSearch(query: string): Promise<AddressResult[]> {
  try {
    // "pt" isn't in Photon's supported lang list (default/de/en/fr) — "default" keeps
    // each result's native-language name, which for Brazilian places is already Portuguese.
    const url =
      `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=5&lang=default` +
      `&lat=${RECIFE_BIAS.lat}&lon=${RECIFE_BIAS.lon}&bbox=${RECIFE_BBOX}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    const results = ((data.features ?? []) as any[])
      .map((f) => {
        const p = f.properties ?? {};
        // Photon returns `housenumber` separately from `street` — drop it and every
        // result reads as the whole street, which is exactly the imprecision this fixes.
        const streetPart = p.housenumber && p.street ? `${p.street}, ${p.housenumber}` : p.street;
        const parts = [p.name, streetPart, p.district ?? p.city, p.state].filter(Boolean);
        const label = [...new Set(parts)].join(', ');
        const [lon, lat] = f.geometry?.coordinates ?? [];
        return label && typeof lat === 'number' && typeof lon === 'number'
          ? { label, lat, lon, hasHouseNumber: Boolean(p.housenumber) }
          : null;
      })
      .filter((r): r is AddressResult & { hasHouseNumber: boolean } => r !== null);

    // Prefer exact building-level matches over the general street when both are present.
    results.sort((a, b) => Number(b.hasHouseNumber) - Number(a.hasHouseNumber));
    return results.map(({ hasHouseNumber, ...r }) => r);
  } catch {
    return [];
  }
}

function parseCep(query: string): string | null {
  const match = query.trim().match(/^(\d{5})-?(\d{3})$/);
  return match ? match[1] + match[2] : null;
}

async function cepToAddressText(cep: string): Promise<string | null> {
  try {
    const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.erro) return null;
    return [data.logradouro, data.bairro, data.localidade, data.uf].filter(Boolean).join(', ');
  } catch {
    return null;
  }
}

/** CEP input resolves via ViaCEP then gets geocoded for coordinates; anything else is a direct free-text search. */
export async function searchAddress(query: string): Promise<AddressResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 3) return [];

  const cep = parseCep(trimmed);
  if (cep) {
    const addressText = await cepToAddressText(cep);
    if (!addressText) return [];
    const results = await photonSearch(addressText);
    return results.length > 0 ? [{ ...results[0], label: addressText }] : [];
  }

  return photonSearch(trimmed);
}
