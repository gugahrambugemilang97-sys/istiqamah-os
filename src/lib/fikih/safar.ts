import type { Coords } from "./prayer-times";

/**
 * Asumsi fikih: ambang safar default 85 km (≈ 2 marhalah / 4 burud, pendapat
 * jumhur menurut sebagian konversi modern). Dapat diubah di pengaturan
 * (`safar_threshold_km`). Ini perhitungan alat bantu, bukan fatwa.
 */
export const DEFAULT_SAFAR_THRESHOLD_KM = 85;

export function haversineKm(a: Coords, b: Coords): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function detectSafar(
  home: Coords,
  current: Coords,
  thresholdKm = DEFAULT_SAFAR_THRESHOLD_KM,
): { isSafar: boolean; distanceKm: number } {
  const distanceKm = haversineKm(home, current);
  return { isSafar: distanceKm >= thresholdKm, distanceKm: Math.round(distanceKm) };
}
