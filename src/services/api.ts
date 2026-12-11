import axios from 'axios';
import type {
  AiAssistantResponse,
  AlertFeature,
  DeparturesResponse,
  FeedStatusSummary,
  GeocodeResult,
  JourneyLegTrackParams,
  JourneyLegTrackResponse,
  JourneyPlanResponse,
  LiveBusVehicle,
  RouteDetailsResponse,
  StopPlace,
  TransitSystem,
  TripUpdateItem,
} from '../types/transit';

const apiClient = axios.create({
  baseURL: '/api',
  timeout: 25000,
});

function extractError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { error?: string } | undefined;
    if (data?.error) return data.error;
    if (err.code === 'ECONNABORTED') return 'Request timed out while waiting for transit server.';
    return err.message;
  }
  return err instanceof Error ? err.message : 'Unexpected request error';
}

export const transitApi = {
  async getHealth(): Promise<{
    service: string;
    status: string;
    timestamp: string;
    geminiConfigured: boolean;
    lastLiveUpdateIso: string | null;
  }> {
    try {
      const { data } = await apiClient.get('/health');
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getSystems(query?: string): Promise<{ count: number; systems: TransitSystem[] }> {
    try {
      const { data } = await apiClient.get('/transit/systems', {
        params: query ? { query } : undefined,
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async searchStops(system: string, q: string, limit = 20): Promise<{ places: StopPlace[]; mapUrl?: string }> {
    try {
      const { data } = await apiClient.get('/transit/stops/search', {
        params: { system, q, limit },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getNearbyStops(
    system: string,
    lat: number,
    lon: number,
    limit = 15
  ): Promise<{ near: { lat: number; lon: number; landmark?: string }; stops: StopPlace[] }> {
    try {
      const { data } = await apiClient.get('/transit/stops/nearby', {
        params: { system, lat, lon, limit },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getRouteDetails(system: string, route: string): Promise<RouteDetailsResponse> {
    try {
      const { data } = await apiClient.get(`/transit/routes/${encodeURIComponent(route)}`, {
        params: { system },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getDepartures(
    system: string,
    stop: string,
    options: { time?: string; windowMin?: number; route?: string; to?: string; limit?: number } = {}
  ): Promise<DeparturesResponse> {
    try {
      const { data } = await apiClient.get('/transit/departures', {
        params: {
          system,
          stop,
          ...(options.time ? { time: options.time } : {}),
          ...(options.windowMin ? { window_min: options.windowMin } : {}),
          ...(options.route ? { route: options.route } : {}),
          ...(options.to ? { to: options.to } : {}),
          ...(options.limit ? { limit: options.limit } : {}),
        },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async planJourney(
    system: string,
    from: string,
    to: string,
    options: { time?: string; arriveBy?: boolean; max?: number } = {}
  ): Promise<JourneyPlanResponse> {
    try {
      const { data } = await apiClient.get('/transit/plan', {
        params: {
          system,
          from,
          to,
          ...(options.time ? { time: options.time } : {}),
          ...(options.arriveBy ? { arrive_by: 'true' } : {}),
          ...(options.max ? { max: options.max } : {}),
        },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async trackJourneyLeg(params: JourneyLegTrackParams): Promise<JourneyLegTrackResponse> {
    try {
      const { data } = await apiClient.get('/transit/journey-leg/track', {
        params: {
          system: params.system,
          route: params.route,
          ...(params.towards ? { towards: params.towards } : {}),
          ...(params.boardStop ? { boardStop: params.boardStop } : {}),
          ...(params.boardStopId ? { boardStopId: params.boardStopId } : {}),
          ...(params.boardAt ? { boardAt: params.boardAt } : {}),
          ...(params.alightStop ? { alightStop: params.alightStop } : {}),
          ...(params.alightStopId ? { alightStopId: params.alightStopId } : {}),
          ...(params.arriveAt ? { arriveAt: params.arriveAt } : {}),
          ...(params.stopsCount !== undefined ? { stopsCount: params.stopsCount } : {}),
          ...(params.includeEstimated ? { includeEstimated: 'true' } : {}),
        },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getAlerts(system: string, limit = 15): Promise<{ count?: number; features?: AlertFeature[]; note?: string }> {
    try {
      const { data } = await apiClient.get('/transit/alerts', {
        params: { system, limit },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getLiveStatus(): Promise<FeedStatusSummary> {
    try {
      const { data } = await apiClient.get('/live/status');
      if (!data || typeof data !== 'object' || typeof data.vehiclesCount !== 'number') {
        throw new Error('Live feed status returned an incomplete or unexpected response.');
      }
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getLiveVehicles(params: {
    system?: string;
    route?: string;
    vehicle?: string;
    includeStale?: boolean;
    service?: string;
    limit?: number;
  }): Promise<{
    source: string;
    liveNetworkId: string;
    feedTimestampIso: string | null;
    totalFeedVehicles?: number;
    freshCount?: number;
    agingCount?: number;
    staleCount?: number;
    returnedCount?: number;
    vehicles?: LiveBusVehicle[];
    buses?: Array<Record<string, unknown>>;
    isMultiSystemFallback?: boolean;
    note?: string;
  }> {
    try {
      const { data } = await apiClient.get('/live/vehicles', {
        params: {
          system: params.system || 'mtc',
          ...(params.route ? { route: params.route } : {}),
          ...(params.vehicle ? { vehicle: params.vehicle } : {}),
          ...(params.includeStale ? { include_stale: 'true' } : {}),
          ...(params.service && params.service !== 'all' ? { service: params.service } : {}),
          ...(params.limit ? { limit: params.limit } : {}),
        },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async getEstimatedVehicles(params: {
    route?: string;
    limit?: number;
  }): Promise<{
    available: boolean;
    unavailableReason?: string;
    source: string;
    isEstimated: true;
    warning: string;
    estimatedAtIso: string | null;
    vehicles: LiveBusVehicle[];
  }> {
    try {
      const response = await apiClient.get('/live/estimated', {
        params,
        timeout: 16000,
        validateStatus: (status) => (status >= 200 && status < 300) || status === 502 || status === 503 || status === 504,
      });

      const data = response.data as Record<string, unknown> | undefined;
      if (!data || typeof data !== 'object') {
        return {
          available: false,
          unavailableReason: 'Estimated location feed returned an empty response. Actual GPS tracking remains active.',
          source: 'https://maps.reclaim.city/mapsv2/live/now.json',
          isEstimated: true,
          warning: '',
          estimatedAtIso: null,
          vehicles: [],
        };
      }

      if (response.status >= 500 || data.available === false || !Array.isArray(data.vehicles)) {
        return {
          available: false,
          unavailableReason:
            typeof data.error === 'string'
              ? data.error
              : `Estimated location feed temporarily unavailable (HTTP ${response.status}). Actual GPS tracking remains active.`,
          source: 'https://maps.reclaim.city/mapsv2/live/now.json',
          isEstimated: true,
          warning: '',
          estimatedAtIso: null,
          vehicles: [],
        };
      }

      return {
        available: true,
        source: String(data.source ?? 'https://maps.reclaim.city/mapsv2/live/now.json'),
        isEstimated: true,
        warning: String(data.warning ?? ''),
        estimatedAtIso: typeof data.estimatedAtIso === 'string' ? data.estimatedAtIso : null,
        vehicles: data.vehicles as LiveBusVehicle[],
      };
    } catch (err) {
      return {
        available: false,
        unavailableReason: extractError(err),
        source: 'https://maps.reclaim.city/mapsv2/live/now.json',
        isEstimated: true,
        warning: '',
        estimatedAtIso: null,
        vehicles: [],
      };
    }
  },

  async getTripUpdates(params: {
    route?: string;
    stopId?: string;
    vehicle?: string;
    limit?: number;
  }): Promise<{
    source: string;
    feedTimestampIso: string | null;
    totalUpdates: number;
    updates: TripUpdateItem[];
  }> {
    try {
      const { data } = await apiClient.get('/live/trip-updates', {
        params: {
          ...(params.route ? { route: params.route } : {}),
          ...(params.stopId ? { stop_id: params.stopId } : {}),
          ...(params.vehicle ? { vehicle: params.vehicle } : {}),
          ...(params.limit ? { limit: params.limit } : {}),
        },
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async geocodeLocation(q: string): Promise<{ results: GeocodeResult[]; attribution: string }> {
    try {
      const { data } = await apiClient.get('/geo/search', { params: { q } });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },

  async askAssistant(payload: {
    question: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    system: string;
    userLat?: number;
    userLon?: number;
  }): Promise<AiAssistantResponse> {
    try {
      const { data } = await apiClient.post('/ai/assistant', payload, {
        timeout: 45000,
      });
      return data;
    } catch (err) {
      throw new Error(extractError(err));
    }
  },
};
