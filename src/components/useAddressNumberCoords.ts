import { useEffect, useState } from 'react';
import { searchAddress, type AddressResult } from '@/src/lib/geocode';

/** Street-level search alone can't pin a specific building — this refines the
 * coordinate once a house number is typed, by re-geocoding "<street>, <número>"
 * (debounced). Falls back to the street's own point while no number is set. */
export function useAddressNumberCoords(
  streetPlace: AddressResult | null,
  numero: string
): { lat: number; lon: number } | null {
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    streetPlace ? { lat: streetPlace.lat, lon: streetPlace.lon } : null
  );

  useEffect(() => {
    if (!streetPlace) {
      setCoords(null);
      return;
    }
    if (!numero.trim()) {
      setCoords({ lat: streetPlace.lat, lon: streetPlace.lon });
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const results = await searchAddress(`${streetPlace.label}, ${numero.trim()}`);
      if (!cancelled && results[0]) {
        setCoords({ lat: results[0].lat, lon: results[0].lon });
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [streetPlace, numero]);

  return coords;
}
