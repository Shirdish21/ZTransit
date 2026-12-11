import { fetchJson } from '../utils/httpClient.ts';
import { sharedCache } from '../utils/cache.ts';

const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';

export interface GeocodedPlace {
  displayName: string;
  shortName: string;
  lat: number;
  lon: number;
  type: string;
  importance: number;
  attribution: string;
}

export class GeocodingService {
  private lastRequestAt = 0;

  private async enforceNominatimRateLimit(): Promise<void> {
    // OpenStreetMap Nominatim policy: max 1 request per second
    const elapsed = Date.now() - this.lastRequestAt;
    if (elapsed < 1050) {
      await new Promise((resolve) => setTimeout(resolve, 1050 - elapsed));
    }
    this.lastRequestAt = Date.now();
  }

  async searchLocation(
    query: string,
    options: { cityBias?: string; limit?: number } = {}
  ): Promise<{ query: string; results: GeocodedPlace[]; attribution: string; cached: boolean }> {
    const trimmed = query.trim();
    const limit = Math.min(Math.max(options.limit ?? 5, 1), 10);
    const cacheKey = `geo:search:${trimmed.toLowerCase()}:${options.cityBias || 'chennai'}:${limit}`;
    const hit = sharedCache.get<{ query: string; results: GeocodedPlace[]; attribution: string }>(cacheKey);
    if (hit) {
      return { ...hit.value, cached: true };
    }

    await this.enforceNominatimRateLimit();

    const fullQuery =
      options.cityBias === 'none'
        ? trimmed
        : trimmed.toLowerCase().includes('chennai') || trimmed.toLowerCase().includes('india')
          ? trimmed
          : `${trimmed}, Chennai, Tamil Nadu, India`;

    const userAgent =
      process.env.NOMINATIM_USER_AGENT || 'ZTransit-PublicTransportAssistant/1.0 (Z3Connect Internship Project)';

    const raw = await fetchJson<Array<Record<string, unknown>>>(
      `${NOMINATIM_BASE}/search`,
      {
        params: {
          q: fullQuery,
          format: 'jsonv2',
          limit,
          addressdetails: 1,
          countrycodes: 'in',
        },
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/json',
        },
        timeout: 10000,
      },
      'OpenStreetMap Nominatim'
    );

    const attribution = '© OpenStreetMap contributors (Nominatim Geocoding)';
    const results: GeocodedPlace[] = (Array.isArray(raw) ? raw : []).map((item) => {
      const displayName = String(item.display_name ?? trimmed);
      return {
        displayName,
        shortName: displayName.split(',')[0]?.trim() || displayName,
        lat: Number(item.lat),
        lon: Number(item.lon),
        type: String(item.type ?? 'place'),
        importance: Number(item.importance ?? 0),
        attribution,
      };
    });

    const payload = { query: trimmed, results, attribution };
    sharedCache.set(cacheKey, payload, 15 * 60 * 1000); // Cache geocoding results 15 mins
    return { ...payload, cached: false };
  }
}

export const geocodingService = new GeocodingService();
