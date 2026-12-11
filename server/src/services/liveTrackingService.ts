import gtfsRealtimeBindings from 'gtfs-realtime-bindings';
import { UpstreamApiError, fetchBuffer, fetchJson } from '../utils/httpClient.ts';
import { sharedCache } from '../utils/cache.ts';

const MAPSV2_BASE = 'https://maps.reclaim.city/mapsv2';
const LIVE_CACHE_TTL_MS = 12 * 1000; // Respect ~10-15s upstream cadence
const ESTIMATED_CACHE_TTL_MS = 20 * 1000; // Cache successful now.json briefly to limit upstream load
const ESTIMATED_COOLDOWN_MS = 60 * 1000; // Cooldown after upstream timeout/failure to avoid repeated slow hits
const STALE_FIX_THRESHOLD_SEC = 600; // >10 min old is stale
const AGING_FIX_THRESHOLD_SEC = 180; // >3 min old is aging (MTC GPS refresh cycle ~3 min)

export type FixFreshness = 'fresh' | 'aging' | 'stale' | 'unknown';

export interface FeedStatusSummary {
  network: string;
  liveNetworkId: string;
  staticFeedId: string;
  ok: boolean;
  healthy: boolean;
  error: string | null;
  generated: number | null;
  generatedIso: string | null;
  inputAgeSeconds: number | null;
  newestFixAgeSeconds: number | null;
  vehiclesCount: number;
  onTripCount: number;
  onRouteCount: number;
  tripUpdatesCount: number;
  stopTimeUpdatesCount: number;
  staticFeedVersion: string | null;
  checkedAtIso: string;
}

export interface LiveBusVehicle {
  vehicleId: string;
  label: string;
  lat: number;
  lon: number;
  bearing: number | null;
  speedMps: number | null;
  routeId: string | null;
  routeNumber: string | null;
  tripId: string | null;
  tripStartDate?: string | null;
  tripStartTime?: string | null;
  directionId?: number | null;
  scheduleRelationship?: string | null;
  workingId: string | null;
  currentStatus: string | null;
  currentStopSequence: number | null;
  stopId: string | null;
  fixTimestamp: number | null;
  fixTimestampIso: string | null;
  fixAgeSeconds: number | null;
  freshness: FixFreshness;
  isEstimated: boolean;
  locationLabel: 'ACTUAL GPS' | 'ESTIMATED LOCATION';
  estimationKind?: 'r' | 'f';
  serviceClass: string | null;
  ac: boolean;
  electric: boolean;
  lowFloor: boolean;
  depot: string | null;
  operator: string | null;
  vehicleStatus: string | null;
  nextStop: string | null;
  nextStopEtaSeconds: number | null;
  nextStopAt: string | null;
  tripState: string | null;
}

export interface NormalizedTripUpdate {
  id: string;
  vehicleId: string | null;
  tripId: string | null;
  routeId: string | null;
  startDate?: string | null;
  startTime?: string | null;
  directionId?: number | null;
  scheduleRelationship: string | null;
  timestamp: number | null;
  timestampIso: string | null;
  stopTimeUpdates: Array<{
    stopSequence: number | null;
    stopId: string | null;
    arrivalDelaySec: number | null;
    arrivalTime: number | null;
    arrivalTimeIso: string | null;
    departureDelaySec: number | null;
    departureTime: number | null;
    departureTimeIso: string | null;
  }>;
}

interface VehicleInfoEntry {
  ac?: boolean;
  electric?: boolean;
  low_floor?: boolean;
  service?: string;
  operator?: string;
  depot?: string;
  status?: string;
  route?: string;
  working?: string;
  next_stop?: string;
  next_stop_eta?: number;
  next_stop_at?: string;
  trip?: string;
}

function toNumber(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof val === 'object' && 'toNumber' in (val as Record<string, unknown>)) {
    const n = (val as { toNumber: () => number }).toNumber();
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function classifyFreshness(fixAgeSeconds: number | null): FixFreshness {
  if (fixAgeSeconds === null || fixAgeSeconds < 0) return 'unknown';
  if (fixAgeSeconds <= AGING_FIX_THRESHOLD_SEC) return 'fresh';
  if (fixAgeSeconds <= STALE_FIX_THRESHOLD_SEC) return 'aging';
  return 'stale';
}

export class LiveTrackingService {
  private lastSuccessfulUpdateIso: string | null = null;
  private estimatedCooldownUntil = 0;
  private estimatedCooldownReason: string | null = null;
  private estimatedCooldownStatus = 504;
  private inFlightEstimatedFetch: Promise<{
    t: number;
    step: number;
    vehicles: LiveBusVehicle[];
  }> | null = null;

  getLastSuccessfulUpdateIso(): string | null {
    return this.lastSuccessfulUpdateIso;
  }

  async getFeedStatus(): Promise<FeedStatusSummary & { cached: boolean }> {
    const cacheKey = 'live:mapsv2:status';
    const hit = sharedCache.get<FeedStatusSummary>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<Record<string, unknown>>(
      `${MAPSV2_BASE}/rt/status.json`,
      { timeout: 10000 },
      'Chennai MTC Live Feed Status'
    );

    const inputAge = typeof raw.input_age_s === 'number' ? raw.input_age_s : null;
    const ok = Boolean(raw.ok);
    const healthy = ok && (inputAge === null || inputAge < 180);

    const summary: FeedStatusSummary = {
      network: String(raw.network ?? 'mtc'),
      liveNetworkId: 'mapsv2',
      staticFeedId: 'mtc',
      ok,
      healthy,
      error: typeof raw.error === 'string' ? raw.error : null,
      generated: typeof raw.generated === 'number' ? raw.generated : null,
      generatedIso: typeof raw.generated_iso === 'string' ? raw.generated_iso : null,
      inputAgeSeconds: inputAge,
      newestFixAgeSeconds: typeof raw.newest_fix_age_s === 'number' ? raw.newest_fix_age_s : null,
      vehiclesCount: Number(raw.vehicles ?? 0),
      onTripCount: Number(raw.on_trip ?? 0),
      onRouteCount: Number(raw.on_route ?? 0),
      tripUpdatesCount: Number(raw.trip_updates ?? 0),
      stopTimeUpdatesCount: Number(raw.stop_time_updates ?? 0),
      staticFeedVersion: typeof raw.static_feed_version === 'string' ? raw.static_feed_version : null,
      checkedAtIso: new Date().toISOString(),
    };

    if (ok) {
      this.lastSuccessfulUpdateIso = summary.checkedAtIso;
    }

    sharedCache.set(cacheKey, summary, LIVE_CACHE_TTL_MS);
    return { ...summary, cached: false };
  }

  private async getVehiclesInfoMap(): Promise<{
    timestamp: number | null;
    vehicles: Record<string, VehicleInfoEntry>;
  }> {
    const cacheKey = 'live:mapsv2:vehicles_info';
    const hit = sharedCache.get<{ timestamp: number | null; vehicles: Record<string, VehicleInfoEntry> }>(cacheKey);
    if (hit) return hit.value;

    const raw = await fetchJson<{ t?: number; v?: Record<string, VehicleInfoEntry> }>(
      `${MAPSV2_BASE}/rt/vehicles_info.json`,
      { timeout: 10000 },
      'Chennai MTC Vehicles Info'
    );

    const data = {
      timestamp: typeof raw.t === 'number' ? raw.t : null,
      vehicles: raw.v ?? {},
    };
    sharedCache.set(cacheKey, data, LIVE_CACHE_TTL_MS);
    return data;
  }

  async getActualVehicles(options: {
    route?: string;
    vehicleId?: string;
    includeStale?: boolean;
    limit?: number;
    serviceFilter?: string;
  } = {}): Promise<{
    source: string;
    liveNetworkId: string;
    feedTimestamp: number | null;
    feedTimestampIso: string | null;
    totalFeedVehicles: number;
    freshCount: number;
    agingCount: number;
    staleCount: number;
    returnedCount: number;
    vehicles: LiveBusVehicle[];
    note: string;
    cached: boolean;
  }> {
    const cacheKey = 'live:mapsv2:decoded_vp';
    let decoded = sharedCache.get<{
      feedTimestamp: number | null;
      vehicles: LiveBusVehicle[];
    }>(cacheKey)?.value;
    let fromCache = Boolean(decoded);

    if (!decoded) {
      // Note: upstream /rt/vehicle_positions.json frequently hangs with 0 bytes, whereas
      // /rt/vehicle_positions.pb returns the official GTFS-Realtime protobuf payload in ~0.9s.
      const [pbBuffer, vehiclesInfo] = await Promise.all([
        fetchBuffer(`${MAPSV2_BASE}/rt/vehicle_positions.pb`, 15000, 'Chennai MTC GTFS-RT VehiclePositions'),
        this.getVehiclesInfoMap().catch(() => ({ timestamp: null, vehicles: {} as Record<string, VehicleInfoEntry> })),
      ]);

      const feedMessage = gtfsRealtimeBindings.transit_realtime.FeedMessage.decode(pbBuffer);
      const feedObj = gtfsRealtimeBindings.transit_realtime.FeedMessage.toObject(feedMessage, {
        enums: String,
        longs: String,
      }) as {
        header?: { timestamp?: string | number };
        entity?: Array<{
          id?: string;
          vehicle?: {
            trip?: {
              tripId?: string;
              routeId?: string;
              directionId?: number;
              startTime?: string;
              startDate?: string;
              scheduleRelationship?: string;
            };
            position?: { latitude?: number; longitude?: number; bearing?: number; speed?: number };
            currentStopSequence?: number;
            currentStatus?: string;
            timestamp?: string | number;
            stopId?: string;
            vehicle?: { id?: string; label?: string; licensePlate?: string };
          };
        }>;
      };

      const feedTs = toNumber(feedObj.header?.timestamp);
      const refNowSec = feedTs ?? Math.floor(Date.now() / 1000);

      const vehicles: LiveBusVehicle[] = [];
      for (const entity of feedObj.entity ?? []) {
        const v = entity.vehicle;
        if (!v?.position?.latitude || !v?.position?.longitude) continue;

        const vid = v.vehicle?.id || entity.id || '';
        const info = vehiclesInfo.vehicles[vid] || {};
        const fixTs = toNumber(v.timestamp);
        const fixAgeSeconds = fixTs !== null ? Math.max(0, refNowSec - fixTs) : null;
        const freshness = classifyFreshness(fixAgeSeconds);

        const routeNumber = info.route || v.trip?.routeId || null;

        vehicles.push({
          vehicleId: vid,
          label: v.vehicle?.label || vid,
          lat: Number(v.position.latitude),
          lon: Number(v.position.longitude),
          bearing: typeof v.position.bearing === 'number' ? v.position.bearing : null,
          speedMps: typeof v.position.speed === 'number' ? v.position.speed : null,
          routeId: v.trip?.routeId || null,
          routeNumber,
          tripId: v.trip?.tripId || null,
          tripStartDate: v.trip?.startDate || null,
          tripStartTime: v.trip?.startTime || null,
          directionId: typeof v.trip?.directionId === 'number' ? v.trip.directionId : null,
          scheduleRelationship: v.trip?.scheduleRelationship || null,
          workingId: info.working || null,
          currentStatus: v.currentStatus || null,
          currentStopSequence: typeof v.currentStopSequence === 'number' ? v.currentStopSequence : null,
          stopId: v.stopId || null,
          fixTimestamp: fixTs,
          fixTimestampIso: fixTs ? new Date(fixTs * 1000).toISOString() : null,
          fixAgeSeconds,
          freshness,
          isEstimated: false,
          locationLabel: 'ACTUAL GPS',
          serviceClass: info.service || null,
          ac: Boolean(info.ac),
          electric: Boolean(info.electric),
          lowFloor: Boolean(info.low_floor),
          depot: info.depot || null,
          operator: info.operator || null,
          vehicleStatus: info.status || null,
          nextStop: info.next_stop || null,
          nextStopEtaSeconds: typeof info.next_stop_eta === 'number' ? info.next_stop_eta : null,
          nextStopAt: info.next_stop_at || null,
          tripState: info.trip || null,
        });
      }

      decoded = { feedTimestamp: feedTs, vehicles };
      sharedCache.set(cacheKey, decoded, LIVE_CACHE_TTL_MS);
      this.lastSuccessfulUpdateIso = new Date().toISOString();
    }

    let filtered = decoded.vehicles;

    const freshCount = filtered.filter((v) => v.freshness === 'fresh').length;
    const agingCount = filtered.filter((v) => v.freshness === 'aging').length;
    const staleCount = filtered.filter((v) => v.freshness === 'stale' || v.freshness === 'unknown').length;

    // By default, exclude stale fixes (>10 min old) unless requested or searching a specific vehicle/route
    if (!options.includeStale && !options.vehicleId) {
      filtered = filtered.filter((v) => v.freshness === 'fresh' || v.freshness === 'aging');
    }

    if (options.route) {
      const q = options.route.trim().toLowerCase();
      filtered = filtered.filter(
        (v) =>
          (v.routeNumber && v.routeNumber.toLowerCase() === q) ||
          (v.routeId && v.routeId.toLowerCase() === q) ||
          (v.routeNumber && v.routeNumber.toLowerCase().includes(q))
      );
    }

    if (options.vehicleId) {
      const q = options.vehicleId.trim().toLowerCase();
      filtered = filtered.filter((v) => v.vehicleId.toLowerCase().includes(q));
    }

    if (options.serviceFilter && options.serviceFilter !== 'all') {
      const sf = options.serviceFilter.toLowerCase();
      if (sf === 'ac') filtered = filtered.filter((v) => v.ac);
      else if (sf === 'electric') filtered = filtered.filter((v) => v.electric);
      else if (sf === 'low_floor') filtered = filtered.filter((v) => v.lowFloor);
      else if (sf === 'deluxe') filtered = filtered.filter((v) => v.serviceClass?.toLowerCase().includes('deluxe'));
    }

    const limit = Math.min(Math.max(options.limit ?? 300, 1), 2500);
    const sliced = filtered.slice(0, limit);

    return {
      source: 'https://maps.reclaim.city/mapsv2/rt/vehicle_positions.pb + vehicles_info.json',
      liveNetworkId: 'mapsv2',
      feedTimestamp: decoded.feedTimestamp,
      feedTimestampIso: decoded.feedTimestamp ? new Date(decoded.feedTimestamp * 1000).toISOString() : null,
      totalFeedVehicles: decoded.vehicles.length,
      freshCount,
      agingCount,
      staleCount,
      returnedCount: sliced.length,
      vehicles: sliced,
      note: 'Positions are actual GPS fixes from GTFS-Realtime VehiclePositions. Chennai MTC GPS fixes refresh roughly every 1–3 minutes for moving buses and longer at depots/termini; always check fixAgeSeconds per vehicle.',
      cached: fromCache,
    };
  }

  async getEstimatedPositions(options: {
    route?: string;
    limit?: number;
  } = {}): Promise<{
    source: string;
    liveNetworkId: string;
    available: true;
    isEstimated: true;
    warning: string;
    estimatedAt: number;
    estimatedAtIso: string;
    stepSeconds: number;
    totalCount: number;
    vehicles: LiveBusVehicle[];
    cached: boolean;
  }> {
    const cacheKey = 'live:mapsv2:now_json';
    let cachedData = sharedCache.get<{
      t: number;
      step: number;
      vehicles: LiveBusVehicle[];
    }>(cacheKey)?.value;
    const fromCache = Boolean(cachedData);

    if (!cachedData) {
      const nowMs = Date.now();
      if (nowMs < this.estimatedCooldownUntil && this.estimatedCooldownReason) {
        const waitSec = Math.max(1, Math.ceil((this.estimatedCooldownUntil - nowMs) / 1000));
        throw new UpstreamApiError(
          `${this.estimatedCooldownReason} (cooling down to protect upstream; retry in ${waitSec}s)`,
          this.estimatedCooldownStatus,
          'Chennai MTC Estimated Positions (now.json)'
        );
      }

      if (!this.inFlightEstimatedFetch) {
        this.inFlightEstimatedFetch = (async () => {
          try {
            const [nowJson, vehiclesInfo] = await Promise.all([
              fetchJson<{
                t?: number;
                step?: number;
                v?: unknown;
              }>(`${MAPSV2_BASE}/live/now.json`, { timeout: 12000 }, 'Chennai MTC Estimated Positions (now.json)'),
              this.getVehiclesInfoMap().catch(() => ({
                timestamp: null,
                vehicles: {} as Record<string, VehicleInfoEntry>,
              })),
            ]);

            if (!nowJson || typeof nowJson !== 'object' || !Array.isArray(nowJson.v)) {
              throw new UpstreamApiError(
                'Chennai MTC estimated feed (now.json) returned an empty or invalid payload.',
                502,
                'Chennai MTC Estimated Positions (now.json)'
              );
            }

            const refNowSec =
              typeof nowJson.t === 'number' && Number.isFinite(nowJson.t)
                ? nowJson.t
                : Math.floor(Date.now() / 1000);

            const vehicles: LiveBusVehicle[] = [];
            for (const row of nowJson.v) {
              if (!Array.isArray(row) || row.length < 8) continue;
              const reg = typeof row[0] === 'string' ? row[0].trim() : '';
              const working = typeof row[1] === 'string' ? row[1].trim() : '';
              const lat = Number(row[2]);
              const lon = Number(row[3]);
              const heading = Number.isFinite(Number(row[4])) ? Number(row[4]) : null;
              const speedMps = Number.isFinite(Number(row[5])) ? Number(row[5]) : null;
              const fixTs = Number.isFinite(Number(row[6])) ? Number(row[6]) : null;
              const kind = row[7] === 'r' || row[7] === 'f' ? row[7] : 'f';

              if (!reg || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;

              const info = vehiclesInfo.vehicles[reg] || {};
              const fixAgeSeconds = fixTs !== null ? Math.max(0, refNowSec - fixTs) : null;
              const routeFromWorking = working.startsWith('c:') ? working.slice(2) : null;

              vehicles.push({
                vehicleId: reg,
                label: reg,
                lat,
                lon,
                bearing: heading,
                speedMps,
                routeId: info.route || routeFromWorking,
                routeNumber: info.route || routeFromWorking,
                tripId: null,
                workingId: working || null,
                currentStatus: kind === 'r' ? 'ESTIMATED_ALONG_ROUTE' : 'AT_LAST_GPS_FIX',
                currentStopSequence: null,
                stopId: null,
                fixTimestamp: fixTs,
                fixTimestampIso: fixTs ? new Date(fixTs * 1000).toISOString() : null,
                fixAgeSeconds,
                freshness: classifyFreshness(fixAgeSeconds),
                isEstimated: true,
                locationLabel: 'ESTIMATED LOCATION',
                estimationKind: kind,
                serviceClass: info.service || null,
                ac: Boolean(info.ac),
                electric: Boolean(info.electric),
                lowFloor: Boolean(info.low_floor),
                depot: info.depot || null,
                operator: info.operator || null,
                vehicleStatus: info.status || null,
                nextStop: info.next_stop || null,
                nextStopEtaSeconds: typeof info.next_stop_eta === 'number' ? info.next_stop_eta : null,
                nextStopAt: info.next_stop_at || null,
                tripState: info.trip || null,
              });
            }

            if (vehicles.length === 0) {
              throw new UpstreamApiError(
                'Chennai MTC estimated feed (now.json) returned zero valid vehicle entries.',
                502,
                'Chennai MTC Estimated Positions (now.json)'
              );
            }

            const result = {
              t: refNowSec,
              step: typeof nowJson.step === 'number' && Number.isFinite(nowJson.step) ? nowJson.step : 5,
              vehicles,
            };
            sharedCache.set(cacheKey, result, ESTIMATED_CACHE_TTL_MS);
            this.estimatedCooldownUntil = 0;
            this.estimatedCooldownReason = null;
            return result;
          } catch (err) {
            const upstreamErr =
              err instanceof UpstreamApiError
                ? err
                : new UpstreamApiError(
                    err instanceof Error ? err.message : 'Estimated location feed unavailable',
                    503,
                    'Chennai MTC Estimated Positions (now.json)'
                  );
            this.estimatedCooldownUntil = Date.now() + ESTIMATED_COOLDOWN_MS;
            this.estimatedCooldownReason = upstreamErr.message;
            this.estimatedCooldownStatus = upstreamErr.statusCode;
            throw upstreamErr;
          } finally {
            this.inFlightEstimatedFetch = null;
          }
        })();
      }

      cachedData = await this.inFlightEstimatedFetch;
    }

    let list = cachedData.vehicles.filter((v) => v.freshness !== 'stale');
    if (options.route) {
      const q = options.route.trim().toLowerCase();
      list = list.filter(
        (v) =>
          (v.routeNumber && v.routeNumber.toLowerCase().includes(q)) ||
          (v.workingId && v.workingId.toLowerCase() === q)
      );
    }

    const limit = Math.min(Math.max(options.limit ?? 250, 1), 1500);
    return {
      source: 'https://maps.reclaim.city/mapsv2/live/now.json',
      liveNetworkId: 'mapsv2',
      available: true,
      isEstimated: true,
      warning: 'ESTIMATED LOCATION — Interpolated along route geometry between GPS fixes. Not raw GPS telemetry.',
      estimatedAt: cachedData.t,
      estimatedAtIso: new Date(cachedData.t * 1000).toISOString(),
      stepSeconds: cachedData.step,
      totalCount: cachedData.vehicles.length,
      vehicles: list.slice(0, limit),
      cached: fromCache,
    };
  }

  async getTripUpdates(options: {
    route?: string;
    stopId?: string;
    vehicleId?: string;
    limit?: number;
  } = {}): Promise<{
    source: string;
    liveNetworkId: string;
    feedTimestamp: number | null;
    feedTimestampIso: string | null;
    totalUpdates: number;
    updates: NormalizedTripUpdate[];
    cached: boolean;
  }> {
    const cacheKey = 'live:mapsv2:decoded_tu';
    let decoded = sharedCache.get<{
      feedTimestamp: number | null;
      updates: NormalizedTripUpdate[];
    }>(cacheKey)?.value;
    const fromCache = Boolean(decoded);

    if (!decoded) {
      const pbBuffer = await fetchBuffer(
        `${MAPSV2_BASE}/rt/trip_updates.pb`,
        15000,
        'Chennai MTC GTFS-RT TripUpdates'
      );
      const feedMessage = gtfsRealtimeBindings.transit_realtime.FeedMessage.decode(pbBuffer);
      const feedObj = gtfsRealtimeBindings.transit_realtime.FeedMessage.toObject(feedMessage, {
        enums: String,
        longs: String,
      }) as {
        header?: { timestamp?: string | number };
        entity?: Array<{
          id?: string;
          tripUpdate?: {
            trip?: {
              tripId?: string;
              routeId?: string;
              directionId?: number;
              startTime?: string;
              startDate?: string;
              scheduleRelationship?: string;
            };
            vehicle?: { id?: string; label?: string };
            timestamp?: string | number;
            stopTimeUpdate?: Array<{
              stopSequence?: number;
              stopId?: string;
              arrival?: { delay?: number; time?: string | number };
              departure?: { delay?: number; time?: string | number };
            }>;
          };
        }>;
      };

      const feedTs = toNumber(feedObj.header?.timestamp);
      const updates: NormalizedTripUpdate[] = [];

      for (const entity of feedObj.entity ?? []) {
        const tu = entity.tripUpdate;
        if (!tu) continue;
        const ts = toNumber(tu.timestamp);

        updates.push({
          id: entity.id || '',
          vehicleId: tu.vehicle?.id || null,
          tripId: tu.trip?.tripId || null,
          routeId: tu.trip?.routeId || null,
          startDate: tu.trip?.startDate || null,
          startTime: tu.trip?.startTime || null,
          directionId: typeof tu.trip?.directionId === 'number' ? tu.trip.directionId : null,
          scheduleRelationship: tu.trip?.scheduleRelationship || null,
          timestamp: ts,
          timestampIso: ts ? new Date(ts * 1000).toISOString() : null,
          stopTimeUpdates: (tu.stopTimeUpdate ?? []).slice(0, 120).map((stu) => {
            const arrTime = toNumber(stu.arrival?.time);
            const depTime = toNumber(stu.departure?.time);
            return {
              stopSequence: typeof stu.stopSequence === 'number' ? stu.stopSequence : null,
              stopId: stu.stopId || null,
              arrivalDelaySec: typeof stu.arrival?.delay === 'number' ? stu.arrival.delay : null,
              arrivalTime: arrTime,
              arrivalTimeIso: arrTime ? new Date(arrTime * 1000).toISOString() : null,
              departureDelaySec: typeof stu.departure?.delay === 'number' ? stu.departure.delay : null,
              departureTime: depTime,
              departureTimeIso: depTime ? new Date(depTime * 1000).toISOString() : null,
            };
          }),
        });
      }

      decoded = { feedTimestamp: feedTs, updates };
      sharedCache.set(cacheKey, decoded, LIVE_CACHE_TTL_MS);
    }

    let list = decoded.updates;
    if (options.route) {
      const q = options.route.trim().toLowerCase();
      list = list.filter((u) => u.routeId && u.routeId.toLowerCase() === q);
    }
    if (options.vehicleId) {
      const q = options.vehicleId.trim().toLowerCase();
      list = list.filter((u) => u.vehicleId && u.vehicleId.toLowerCase().includes(q));
    }
    if (options.stopId) {
      const q = options.stopId.trim().toLowerCase();
      list = list.filter((u) => u.stopTimeUpdates.some((s) => s.stopId?.toLowerCase() === q));
    }

    const limit = Math.min(Math.max(options.limit ?? 50, 1), 250);
    return {
      source: 'https://maps.reclaim.city/mapsv2/rt/trip_updates.pb',
      liveNetworkId: 'mapsv2',
      feedTimestamp: decoded.feedTimestamp,
      feedTimestampIso: decoded.feedTimestamp ? new Date(decoded.feedTimestamp * 1000).toISOString() : null,
      totalUpdates: decoded.updates.length,
      updates: list.slice(0, limit),
      cached: fromCache,
    };
  }
}

export const liveTrackingService = new LiveTrackingService();
