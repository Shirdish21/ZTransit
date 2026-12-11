import { sharedCache } from '../utils/cache.ts';
import { fetchJson } from '../utils/httpClient.ts';
import {
  liveTrackingService,
  type FeedStatusSummary,
  type LiveBusVehicle,
  type NormalizedTripUpdate,
} from './liveTrackingService.ts';
import {
  transitService,
  type NormalizedDeparture,
  type NormalizedRouteDirection,
} from './transitService.ts';

const MTC_ROUTES_GEOJSON_URL = 'https://maps.reclaim.city/mapsv2/data/mtc_routes.geojson';
const GEOJSON_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

export type JourneyMatchTier = 'exact_trip' | 'route_direction' | 'none';
export type DirectionAlignment = 'aligned' | 'opposite' | 'unknown';

export interface JourneyLegTrackRequest {
  system?: string;
  route: string;
  towards?: string;
  boardStop?: string;
  boardStopId?: string;
  boardAt?: string;
  alightStop?: string;
  alightStopId?: string;
  arriveAt?: string;
  stopsCount?: number;
  includeEstimated?: boolean;
}

export interface StopArrivalPrediction {
  timeIst: string | null;
  delaySeconds: number | null;
  inMinutes: number | null;
  source: 'trip_updates' | 'departures';
}

export interface MatchedJourneyVehicle extends LiveBusVehicle {
  matchType: 'exact_trip' | 'route_direction' | 'stale_only';
  matchLabel: string;
  matchReason: string;
  directionAlignment: DirectionAlignment;
  progressSummary: string | null;
  nearestRouteStopIndex: number | null;
  distanceToBoardMeters: number | null;
  predictedBoardArrival: StopArrivalPrediction | null;
  predictedAlightArrival: StopArrivalPrediction | null;
}

export interface JourneyLegTrackResponse {
  system: string;
  liveSupported: boolean;
  liveNetworkId: string | null;
  checkedAtIso: string;
  leg: {
    route: string;
    towards: string | null;
    boardStop: string | null;
    boardStopId: string | null;
    boardAt: string | null;
    alightStop: string | null;
    alightStopId: string | null;
    arriveAt: string | null;
    stopsCount: number | null;
  };
  routeData: {
    route: string;
    mapUrl?: string;
    selectedDirectionIndex: number;
    directionTowards: string;
    tripsADay: number;
    firstBus: string;
    lastBus: string;
    runMinutes: number;
    stopsCount: number;
    boardStopIndex: number | null;
    alightStopIndex: number | null;
    boardStopMatched: NormalizedRouteDirection['stops'][number] | null;
    alightStopMatched: NormalizedRouteDirection['stops'][number] | null;
    stops: NormalizedRouteDirection['stops'];
    shapeSource: 'mtc-geojson-snapped' | 'gtfs-stops';
    fullRoutePath: Array<[number, number]>;
    segmentPath: Array<[number, number]>;
  };
  matching: {
    matchTier: JourneyMatchTier;
    statusTitle: string;
    statusMessage: string;
    exactTripSupported: boolean;
    exactTripVehicles: MatchedJourneyVehicle[];
    routeDirectionVehicles: MatchedJourneyVehicle[];
    staleVehicles: MatchedJourneyVehicle[];
    oppositeDirectionCount: number;
    totalLiveOnRoute: number;
  };
  liveFeed: {
    available: boolean;
    error: string | null;
    feedTimestampIso: string | null;
    status: FeedStatusSummary | null;
    tripUpdatesCountOnRoute: number;
  };
  estimatedOverlay?: {
    requested: boolean;
    available: boolean;
    error?: string;
    warning?: string;
    estimatedAtIso?: string | null;
    vehicles: LiveBusVehicle[];
  };
}

interface GeoRouteEntry {
  sn: string;
  coords: Array<[number, number]>;
}

function normalizeText(val?: string | null): string {
  return (val || '')
    .toLowerCase()
    .replace(/\bb\.t\.?\b/g, 'bt')
    .replace(/\bbus stand\b/g, 'busstand')
    .replace(/\bbus terminus\b/g, 'bt')
    .replace(/[^a-z0-9]/g, '');
}

function routeEquals(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function segmentBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

function parseHhMmToMin(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 29 || min < 0 || min > 59) return null;
  return (h % 24) * 60 + min;
}

function minutesDiff(aMin: number, bMin: number): number {
  const raw = Math.abs(aMin - bMin) % 1440;
  return Math.min(raw, 1440 - raw);
}

function unixSecToIstHhMm(unixSec: number): string {
  const ist = new Date((unixSec + 19800) * 1000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function unixSecToIstMin(unixSec: number): number {
  const ist = new Date((unixSec + 19800) * 1000);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

function findStopIndexInDirection(
  stops: NormalizedRouteDirection['stops'],
  stopId?: string | null,
  stopName?: string | null,
  startFrom = 0
): { index: number; score: number } {
  const idClean = stopId?.trim().toLowerCase();
  const nameNorm = normalizeText(stopName);

  // Pass 1: exact ID match (preferring >= startFrom)
  if (idClean) {
    for (let i = Math.max(0, startFrom); i < stops.length; i++) {
      if (stops[i].id.trim().toLowerCase() === idClean) return { index: i, score: 120 };
    }
    for (let i = 0; i < Math.min(startFrom, stops.length); i++) {
      if (stops[i].id.trim().toLowerCase() === idClean) return { index: i, score: 110 };
    }
  }

  // Pass 2: exact normalized name match
  if (nameNorm) {
    for (let i = Math.max(0, startFrom); i < stops.length; i++) {
      if (normalizeText(stops[i].name) === nameNorm) return { index: i, score: 80 };
    }
    for (let i = 0; i < Math.min(startFrom, stops.length); i++) {
      if (normalizeText(stops[i].name) === nameNorm) return { index: i, score: 70 };
    }

    // Pass 3: substring match for names >= 4 chars
    if (nameNorm.length >= 4) {
      for (let i = Math.max(0, startFrom); i < stops.length; i++) {
        const cand = normalizeText(stops[i].name);
        if (cand.length >= 4 && (cand.includes(nameNorm) || nameNorm.includes(cand))) {
          return { index: i, score: 40 };
        }
      }
      for (let i = 0; i < Math.min(startFrom, stops.length); i++) {
        const cand = normalizeText(stops[i].name);
        if (cand.length >= 4 && (cand.includes(nameNorm) || nameNorm.includes(cand))) {
          return { index: i, score: 30 };
        }
      }
    }
  }

  return { index: -1, score: 0 };
}

function selectBestDirection(
  directions: NormalizedRouteDirection[],
  req: JourneyLegTrackRequest
): {
  directionIndex: number;
  direction: NormalizedRouteDirection;
  boardStopIndex: number | null;
  alightStopIndex: number | null;
} {
  let bestIdx = 0;
  let bestScore = -Infinity;
  let bestBoardIdx: number | null = null;
  let bestAlightIdx: number | null = null;

  const towardsNorm = normalizeText(req.towards);

  directions.forEach((dir, idx) => {
    let score = 0;
    const boardMatch = findStopIndexInDirection(dir.stops, req.boardStopId, req.boardStop, 0);
    const searchAlightStart = boardMatch.index >= 0 ? boardMatch.index + 1 : 0;
    const alightMatch = findStopIndexInDirection(dir.stops, req.alightStopId, req.alightStop, searchAlightStart);

    score += boardMatch.score + alightMatch.score;

    const validOrder =
      boardMatch.index !== -1 && alightMatch.index !== -1 && boardMatch.index < alightMatch.index;

    if (validOrder) {
      score += 220;
      if (req.stopsCount && req.stopsCount > 0) {
        const actualDiff = alightMatch.index - boardMatch.index;
        const delta = Math.abs(actualDiff - req.stopsCount);
        score += Math.max(0, 35 - delta * 4);
      }
    } else if (boardMatch.index !== -1 && alightMatch.index !== -1 && boardMatch.index >= alightMatch.index) {
      score -= 150;
    }

    if (towardsNorm) {
      const dirTowardsNorm = normalizeText(dir.towards);
      if (dirTowardsNorm === towardsNorm) score += 90;
      else if (dirTowardsNorm.includes(towardsNorm) || towardsNorm.includes(dirTowardsNorm)) score += 45;
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
      bestBoardIdx = boardMatch.index >= 0 ? boardMatch.index : null;
      bestAlightIdx = alightMatch.index >= 0 ? alightMatch.index : null;
    }
  });

  const chosen = directions[bestIdx];
  return {
    directionIndex: bestIdx,
    direction: chosen,
    boardStopIndex: bestBoardIdx,
    alightStopIndex: bestAlightIdx,
  };
}

function closestPointIndexOnPath(path: Array<[number, number]>, lat: number, lon: number, minIdx = 0): number {
  let bestIdx = minIdx;
  let bestDist = Infinity;
  for (let i = Math.max(0, minIdx); i < path.length; i++) {
    const d = haversineMeters(path[i][0], path[i][1], lat, lon);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export class JourneyTrackingService {
  private inFlightGeojson: Promise<Map<string, GeoRouteEntry[]>> | null = null;

  private async getMtcRoutesGeoIndex(): Promise<Map<string, GeoRouteEntry[]>> {
    const cacheKey = 'mtc:routes_geojson_index';
    const hit = sharedCache.get<Map<string, GeoRouteEntry[]>>(cacheKey);
    if (hit) return hit.value;

    if (!this.inFlightGeojson) {
      this.inFlightGeojson = (async () => {
        try {
          const raw = await fetchJson<{
            features?: Array<{
              properties?: { sn?: string; route_name?: string };
              geometry?: { type?: string; coordinates?: unknown };
            }>;
          }>(MTC_ROUTES_GEOJSON_URL, { timeout: 12000 }, 'Chennai MTC Route Geometry');

          const index = new Map<string, GeoRouteEntry[]>();
          for (const feat of raw.features ?? []) {
            const sn = typeof feat.properties?.sn === 'string' ? feat.properties.sn.trim() : '';
            if (!sn || feat.geometry?.type !== 'LineString' || !Array.isArray(feat.geometry.coordinates)) continue;

            const coords: Array<[number, number]> = [];
            for (const pt of feat.geometry.coordinates) {
              if (Array.isArray(pt) && pt.length >= 2) {
                const lon = Number(pt[0]);
                const lat = Number(pt[1]);
                if (Number.isFinite(lat) && Number.isFinite(lon)) {
                  coords.push([lat, lon]);
                }
              }
            }
            if (coords.length < 2) continue;

            const key = sn.toLowerCase();
            const list = index.get(key) ?? [];
            list.push({ sn, coords });
            index.set(key, list);
          }

          sharedCache.set(cacheKey, index, GEOJSON_CACHE_TTL_MS);
          return index;
        } finally {
          this.inFlightGeojson = null;
        }
      })();
    }

    return this.inFlightGeojson;
  }

  private resolveRoutePaths(
    route: string,
    direction: NormalizedRouteDirection,
    boardIdx: number | null,
    alightIdx: number | null,
    geoIndex: Map<string, GeoRouteEntry[]> | null
  ): {
    shapeSource: 'mtc-geojson-snapped' | 'gtfs-stops';
    fullRoutePath: Array<[number, number]>;
    segmentPath: Array<[number, number]>;
  } {
    const stopCoords: Array<[number, number]> = direction.stops
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
      .map((s) => [s.lat, s.lon]);

    let fullRoutePath = stopCoords;
    let shapeSource: 'mtc-geojson-snapped' | 'gtfs-stops' = 'gtfs-stops';

    if (geoIndex && direction.stops.length >= 2) {
      const candidates = geoIndex.get(route.trim().toLowerCase()) ?? [];
      const firstStop = direction.stops[0];
      const lastStop = direction.stops[direction.stops.length - 1];

      let bestCoords: Array<[number, number]> | null = null;
      let bestError = Infinity;

      for (const entry of candidates) {
        const startPt = entry.coords[0];
        const endPt = entry.coords[entry.coords.length - 1];
        const forwardErr =
          haversineMeters(startPt[0], startPt[1], firstStop.lat, firstStop.lon) +
          haversineMeters(endPt[0], endPt[1], lastStop.lat, lastStop.lon);

        if (forwardErr < bestError) {
          bestError = forwardErr;
          bestCoords = entry.coords;
        }

        const reverseErr =
          haversineMeters(endPt[0], endPt[1], firstStop.lat, firstStop.lon) +
          haversineMeters(startPt[0], startPt[1], lastStop.lat, lastStop.lon);

        if (reverseErr < bestError) {
          bestError = reverseErr;
          bestCoords = [...entry.coords].reverse();
        }
      }

      if (bestCoords && bestError <= 4500 && bestCoords.length >= 2) {
        fullRoutePath = bestCoords;
        shapeSource = 'mtc-geojson-snapped';
      }
    }

    let segmentPath: Array<[number, number]> = [];
    if (boardIdx !== null && alightIdx !== null && boardIdx < alightIdx && fullRoutePath.length >= 2) {
      const bStop = direction.stops[boardIdx];
      const aStop = direction.stops[alightIdx];
      if (shapeSource === 'gtfs-stops') {
        segmentPath = direction.stops.slice(boardIdx, alightIdx + 1).map((s) => [s.lat, s.lon]);
      } else {
        const pStart = closestPointIndexOnPath(fullRoutePath, bStop.lat, bStop.lon, 0);
        const pEnd = closestPointIndexOnPath(fullRoutePath, aStop.lat, aStop.lon, pStart);
        if (pEnd > pStart) {
          segmentPath = fullRoutePath.slice(pStart, pEnd + 1);
        } else {
          segmentPath = direction.stops.slice(boardIdx, alightIdx + 1).map((s) => [s.lat, s.lon]);
        }
      }
    }

    return { shapeSource, fullRoutePath, segmentPath };
  }

  private scoreStopListMatch(
    stops: NormalizedRouteDirection['stops'],
    stopIdsToCheck: string[],
    vehicleStopId: string | null,
    nextStopName: string | null
  ): number {
    if (stops.length === 0) return 0;
    const stopIndexById = new Map<string, number>();
    stops.forEach((s, i) => stopIndexById.set(s.id.toLowerCase(), i));

    let hits = 0;
    let orderedHits = 0;
    let prevIdx = -1;

    for (const sid of stopIdsToCheck) {
      const idx = stopIndexById.get(sid.toLowerCase());
      if (idx !== undefined) {
        hits += 1;
        if (idx > prevIdx) {
          orderedHits += 1;
          prevIdx = idx;
        }
      }
    }

    if (vehicleStopId && stopIndexById.has(vehicleStopId.toLowerCase())) {
      hits += 1.5;
    }
    if (nextStopName) {
      const nsNorm = normalizeText(nextStopName);
      if (nsNorm && stops.some((s) => normalizeText(s.name) === nsNorm)) {
        hits += 1.5;
      }
    }

    return hits + orderedHits * 1.5;
  }

  private extractTripPolarity(tripId?: string | null): 'UP' | 'DOWN' | null {
    if (!tripId || tripId.startsWith('new-')) return null;
    if (/-UP-/i.test(tripId)) return 'UP';
    if (/-DOWN-/i.test(tripId)) return 'DOWN';
    return null;
  }

  async trackJourneyLeg(req: JourneyLegTrackRequest): Promise<JourneyLegTrackResponse> {
    const rawSystem = (req.system || 'mtc').trim();
    const staticSystem = rawSystem === 'mapsv2' ? 'mtc' : rawSystem || 'mtc';
    const liveSupported = staticSystem === 'mtc';
    const route = req.route.trim();

    // Fetch static route details (required for route shape + stop sequence)
    const routeInfo = await transitService.getRouteInfo(staticSystem, route, req.boardStopId || req.boardStop, 250);
    if (!routeInfo.directions || routeInfo.directions.length === 0) {
      throw new Error(`No static GTFS directions found for route ${route} on system ${staticSystem}.`);
    }

    const { directionIndex, direction, boardStopIndex, alightStopIndex } = selectBestDirection(
      routeInfo.directions,
      req
    );

    const routeStops = [...direction.stops];
    let resolvedBoardIdx = boardStopIndex;
    let resolvedAlightIdx = alightStopIndex;

    const resolveExternalStop = async (
      stopId?: string | null,
      stopName?: string | null
    ): Promise<NormalizedRouteDirection['stops'][number] | null> => {
      const query = stopId || stopName;
      if (!query) return null;
      try {
        const depLookup = await transitService.getDepartures(staticSystem, query, { limit: 1 });
        if (depLookup?.stop && Number.isFinite(depLookup.stop.lat) && Number.isFinite(depLookup.stop.lon)) {
          return {
            id: stopId || depLookup.stop.stopIds?.[0] || query,
            name: stopName || depLookup.stop.name || query,
            lat: depLookup.stop.lat,
            lon: depLookup.stop.lon,
            minFromStart: 0,
          };
        }
      } catch {
        // Ignore fallback lookup errors
      }
      return null;
    };

    if (resolvedBoardIdx === null && (req.boardStopId || req.boardStop)) {
      const extBoard = await resolveExternalStop(req.boardStopId, req.boardStop);
      if (extBoard && routeStops.length > 0) {
        let bestIdx = 0;
        let bestDist = Infinity;
        routeStops.forEach((s, i) => {
          const d = haversineMeters(s.lat, s.lon, extBoard.lat, extBoard.lon);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        });
        if (bestDist <= 3000) {
          extBoard.minFromStart = routeStops[bestIdx].minFromStart;
          routeStops.splice(bestIdx, 0, extBoard);
          resolvedBoardIdx = bestIdx;
          if (resolvedAlightIdx !== null && resolvedAlightIdx >= bestIdx) {
            resolvedAlightIdx += 1;
          }
        }
      }
    }

    if (resolvedAlightIdx === null && (req.alightStopId || req.alightStop)) {
      const extAlight = await resolveExternalStop(req.alightStopId, req.alightStop);
      if (extAlight && routeStops.length > 0) {
        const minSearch = resolvedBoardIdx !== null ? resolvedBoardIdx : 0;
        let bestIdx = minSearch;
        let bestDist = Infinity;
        for (let i = minSearch; i < routeStops.length; i++) {
          const d = haversineMeters(routeStops[i].lat, routeStops[i].lon, extAlight.lat, extAlight.lon);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        if (bestDist <= 3000) {
          // Place after boardStopIdx if it's closest to boardStop, otherwise at bestIdx
          const insertIdx =
            resolvedBoardIdx !== null && bestIdx <= resolvedBoardIdx
              ? Math.min(routeStops.length, resolvedBoardIdx + 1)
              : bestIdx;
          const refPrev = routeStops[Math.max(0, insertIdx - 1)];
          extAlight.minFromStart = refPrev ? refPrev.minFromStart : 0;
          routeStops.splice(insertIdx, 0, extAlight);
          resolvedAlightIdx = insertIdx;
        }
      }
    }

    const workingDirection: NormalizedRouteDirection = {
      ...direction,
      stops: routeStops,
    };

    const boardStopMatched = resolvedBoardIdx !== null ? workingDirection.stops[resolvedBoardIdx] : null;
    const alightStopMatched = resolvedAlightIdx !== null ? workingDirection.stops[resolvedAlightIdx] : null;

    // Gather optional GeoJSON shape, departures correlation, and live GTFS-RT feeds gracefully in parallel
    const boardStopQuery = req.boardStopId || boardStopMatched?.id || req.boardStop;

    const [geoRes, depRes, vpRes, tuRes, statusRes, estRes] = await Promise.allSettled([
      liveSupported ? this.getMtcRoutesGeoIndex() : Promise.resolve(null),
      boardStopQuery
        ? transitService.getDepartures(staticSystem, boardStopQuery, {
            route,
            time: req.boardAt,
            limit: 30,
          })
        : Promise.resolve(null),
      liveSupported ? liveTrackingService.getActualVehicles({ includeStale: true, limit: 2500 }) : Promise.resolve(null),
      liveSupported ? liveTrackingService.getTripUpdates({ limit: 2500 }) : Promise.resolve(null),
      liveSupported ? liveTrackingService.getFeedStatus() : Promise.resolve(null),
      liveSupported && req.includeEstimated
        ? liveTrackingService.getEstimatedPositions({ route, limit: 100 })
        : Promise.resolve(null),
    ]);

    const geoIndex = geoRes.status === 'fulfilled' ? geoRes.value : null;
    const { shapeSource, fullRoutePath, segmentPath } = this.resolveRoutePaths(
      route,
      workingDirection,
      resolvedBoardIdx,
      resolvedAlightIdx,
      geoIndex
    );

    const departuresData = depRes.status === 'fulfilled' ? depRes.value : null;
    const liveDeparturesOnRoute: NormalizedDeparture[] = (departuresData?.liveDepartures ?? []).filter((d) =>
      routeEquals(d.route, route)
    );

    // Check live feed status & errors
    let liveFeedAvailable = liveSupported;
    let liveFeedError: string | null = null;
    let feedTimestampIso: string | null = null;
    let liveFeedStatus: FeedStatusSummary | null = null;

    if (!liveSupported) {
      liveFeedAvailable = false;
      liveFeedError = `Live GTFS-Realtime protobuf tracking is configured for Chennai MTC (mtc/mapsv2), not ${staticSystem}.`;
    } else {
      if (statusRes.status === 'fulfilled' && statusRes.value) {
        liveFeedStatus = statusRes.value;
      }
      if (vpRes.status === 'rejected') {
        liveFeedAvailable = false;
        liveFeedError =
          vpRes.reason instanceof Error
            ? vpRes.reason.message
            : 'Chennai MTC live GTFS-RT vehicle feed is currently unreachable.';
      }
    }

    const allRouteVehicles: LiveBusVehicle[] =
      vpRes.status === 'fulfilled' && vpRes.value
        ? vpRes.value.vehicles.filter((v) => routeEquals(v.routeNumber, route) || routeEquals(v.routeId, route))
        : [];
    if (vpRes.status === 'fulfilled' && vpRes.value) {
      feedTimestampIso = vpRes.value.feedTimestampIso;
    }

    const allRouteTripUpdates: NormalizedTripUpdate[] =
      tuRes.status === 'fulfilled' && tuRes.value
        ? tuRes.value.updates.filter((u) => routeEquals(u.routeId, route))
        : [];

    const tuByTripId = new Map<string, NormalizedTripUpdate>();
    const tuByVehicleId = new Map<string, NormalizedTripUpdate>();
    for (const tu of allRouteTripUpdates) {
      if (tu.tripId) tuByTripId.set(tu.tripId, tu);
      if (tu.vehicleId) tuByVehicleId.set(tu.vehicleId, tu);
    }

    const depByBusId = new Map<string, NormalizedDeparture>();
    for (const dep of liveDeparturesOnRoute) {
      if (dep.busId) depByBusId.set(dep.busId, dep);
    }

    // Build known stop ID / name sets for boarding & alighting (supporting multi-bay stop aliases!)
    const boardStopIds = new Set<string>();
    if (req.boardStopId) boardStopIds.add(req.boardStopId.toLowerCase());
    if (boardStopMatched?.id) boardStopIds.add(boardStopMatched.id.toLowerCase());
    const boardStopNorm = normalizeText(boardStopMatched?.name || req.boardStop);

    const alightStopIds = new Set<string>();
    if (req.alightStopId) alightStopIds.add(req.alightStopId.toLowerCase());
    if (alightStopMatched?.id) alightStopIds.add(alightStopMatched.id.toLowerCase());
    const alightStopNorm = normalizeText(alightStopMatched?.name || req.alightStop);

    const routeStopNameById = new Map<string, string>();
    for (const d of routeInfo.directions) {
      for (const s of d.stops) {
        routeStopNameById.set(s.id.toLowerCase(), normalizeText(s.name));
      }
    }

    const isMatchingStop = (candidateId: string | null | undefined, idSet: Set<string>, normName: string): boolean => {
      if (!candidateId) return false;
      const lower = candidateId.toLowerCase();
      if (idSet.has(lower)) return true;
      if (normName && routeStopNameById.get(lower) === normName) return true;
      return false;
    };

    // First pass: infer UP/DOWN polarity mapping for selectedDirection from sibling vehicles with TripUpdates
    const otherDirections = routeInfo.directions.filter((_, i) => i !== directionIndex);
    let selectedDirectionPolarity: 'UP' | 'DOWN' | null = null;

    for (const v of allRouteVehicles) {
      const polarity = this.extractTripPolarity(v.tripId);
      if (!polarity) continue;
      const tu = (v.tripId && tuByTripId.get(v.tripId)) || tuByVehicleId.get(v.vehicleId);
      const stuIds = (tu?.stopTimeUpdates ?? []).map((s) => s.stopId).filter((x): x is string => Boolean(x));
      if (stuIds.length < 2) continue;

      const selScore = this.scoreStopListMatch(workingDirection.stops, stuIds, v.stopId, v.nextStop);
      const maxOtherScore = otherDirections.reduce(
        (max, d) => Math.max(max, this.scoreStopListMatch(d.stops, stuIds, v.stopId, v.nextStop)),
        0
      );
      if (selScore > maxOtherScore + 1) {
        selectedDirectionPolarity = polarity;
        break;
      }
    }

    const reqBoardAtMin = parseHhMmToMin(req.boardAt);

    const exactTripVehicles: MatchedJourneyVehicle[] = [];
    const routeDirectionVehicles: MatchedJourneyVehicle[] = [];
    const staleVehicles: MatchedJourneyVehicle[] = [];
    let oppositeDirectionCount = 0;

    for (const v of allRouteVehicles) {
      const tu = (v.tripId && tuByTripId.get(v.tripId)) || tuByVehicleId.get(v.vehicleId) || null;
      const dep = depByBusId.get(v.vehicleId) || null;
      const stuIds = (tu?.stopTimeUpdates ?? []).map((s) => s.stopId).filter((x): x is string => Boolean(x));

      // 1. Direction Alignment
      let directionAlignment: DirectionAlignment = 'unknown';

      // 1a. Check if TripUpdate visits boarding stop before alighting stop
      const boardStuIdx = (tu?.stopTimeUpdates ?? []).findIndex((s) =>
        isMatchingStop(s.stopId, boardStopIds, boardStopNorm)
      );
      const alightStuIdx = (tu?.stopTimeUpdates ?? []).findIndex((s) =>
        isMatchingStop(s.stopId, alightStopIds, alightStopNorm)
      );

      if (boardStuIdx !== -1 && alightStuIdx !== -1) {
        directionAlignment = boardStuIdx < alightStuIdx ? 'aligned' : 'opposite';
      } else {
        // 1b. Compare stop overlap score between selectedDirection and opposite directions
        const selScore = this.scoreStopListMatch(workingDirection.stops, stuIds, v.stopId, v.nextStop);
        const maxOtherScore = otherDirections.reduce(
          (max, d) => Math.max(max, this.scoreStopListMatch(d.stops, stuIds, v.stopId, v.nextStop)),
          0
        );

        if (selScore > maxOtherScore && selScore >= 1.5) {
          directionAlignment = 'aligned';
        } else if (maxOtherScore > selScore && maxOtherScore >= 1.5) {
          directionAlignment = 'opposite';
        } else {
          // 1c. Polarity check from confirmed sibling trips
          const pol = this.extractTripPolarity(v.tripId);
          if (pol && selectedDirectionPolarity) {
            directionAlignment = pol === selectedDirectionPolarity ? 'aligned' : 'opposite';
          } else if (v.bearing !== null && workingDirection.stops.length >= 2) {
            // 1d. Spatial bearing comparison against nearest route stop tangent
            let nearestIdx = 0;
            let nearestDist = Infinity;
            workingDirection.stops.forEach((st, idx) => {
              const dist = haversineMeters(v.lat, v.lon, st.lat, st.lon);
              if (dist < nearestDist) {
                nearestDist = dist;
                nearestIdx = idx;
              }
            });
            if (nearestDist <= 1200) {
              const p1 = workingDirection.stops[Math.max(0, nearestIdx - 1)];
              const p2 = workingDirection.stops[Math.min(workingDirection.stops.length - 1, nearestIdx + 1)];
              if (p1 && p2 && (p1.lat !== p2.lat || p1.lon !== p2.lon)) {
                const routeBrg = segmentBearingDeg(p1.lat, p1.lon, p2.lat, p2.lon);
                const diff = angleDiffDeg(v.bearing, routeBrg);
                if (diff <= 65) directionAlignment = 'aligned';
                else if (diff >= 115) directionAlignment = 'opposite';
              }
            }
          }
        }
      }

      // If departure prediction for this route/stop matched our bus & direction matches
      if (directionAlignment === 'unknown' && dep && normalizeText(dep.towards) === normalizeText(direction.towards)) {
        directionAlignment = 'aligned';
      }

      if (directionAlignment === 'opposite') {
        oppositeDirectionCount += 1;
        continue;
      }

      // 2. Nearest stop index & progress relative to boarding stop
      let nearestRouteStopIndex: number | null = null;
      if (v.stopId) {
        const idxById = workingDirection.stops.findIndex((s) => s.id.toLowerCase() === v.stopId!.toLowerCase());
        if (idxById !== -1) nearestRouteStopIndex = idxById;
      }
      if (nearestRouteStopIndex === null && v.nextStop) {
        const nextNorm = normalizeText(v.nextStop);
        const idxByNext = workingDirection.stops.findIndex((s) => normalizeText(s.name) === nextNorm);
        if (idxByNext !== -1) nearestRouteStopIndex = idxByNext;
      }
      if (nearestRouteStopIndex === null && workingDirection.stops.length > 0) {
        let minDist = Infinity;
        let idxByGeo = -1;
        workingDirection.stops.forEach((s, idx) => {
          const d = haversineMeters(v.lat, v.lon, s.lat, s.lon);
          if (d < minDist) {
            minDist = d;
            idxByGeo = idx;
          }
        });
        if (minDist <= 800 && idxByGeo !== -1) nearestRouteStopIndex = idxByGeo;
      }

      const distanceToBoardMeters = boardStopMatched
        ? Math.round(haversineMeters(v.lat, v.lon, boardStopMatched.lat, boardStopMatched.lon))
        : null;

      let progressSummary: string | null = null;
      if (nearestRouteStopIndex !== null && resolvedBoardIdx !== null) {
        if (nearestRouteStopIndex < resolvedBoardIdx) {
          const away = resolvedBoardIdx - nearestRouteStopIndex;
          progressSummary = `Approaching boarding stop (${away} stop${away === 1 ? '' : 's'} away)`;
        } else if (nearestRouteStopIndex === resolvedBoardIdx) {
          progressSummary =
            v.currentStatus === 'STOPPED_AT' ? 'Stopped at boarding stop' : 'Arriving at boarding stop';
        } else if (resolvedAlightIdx !== null && nearestRouteStopIndex < resolvedAlightIdx) {
          const toAlight = resolvedAlightIdx - nearestRouteStopIndex;
          progressSummary = `In transit between boarding & alighting (${toAlight} stop${toAlight === 1 ? '' : 's'} to alight)`;
        } else if (resolvedAlightIdx !== null && nearestRouteStopIndex >= resolvedAlightIdx) {
          progressSummary = 'At or past alighting stop';
        }
      } else if (directionAlignment === 'aligned') {
        progressSummary = `Operating towards ${direction.towards}`;
      }

      // 3. Predicted arrivals from TripUpdates or Departures
      let predictedBoardArrival: StopArrivalPrediction | null = null;
      let predictedAlightArrival: StopArrivalPrediction | null = null;

      if (boardStuIdx !== -1 && tu) {
        const stu = tu.stopTimeUpdates[boardStuIdx];
        const ts = stu.arrivalTime ?? stu.departureTime;
        const delay = stu.arrivalDelaySec ?? stu.departureDelaySec ?? null;
        predictedBoardArrival = {
          timeIst: ts ? unixSecToIstHhMm(ts) : null,
          delaySeconds: delay,
          inMinutes: ts ? Math.round((ts - Date.now() / 1000) / 60) : null,
          source: 'trip_updates',
        };
      } else if (dep) {
        predictedBoardArrival = {
          timeIst: dep.time || null,
          delaySeconds: typeof dep.delayMin === 'number' ? dep.delayMin * 60 : null,
          inMinutes: typeof dep.inMin === 'number' ? dep.inMin : null,
          source: 'departures',
        };
      }

      if (alightStuIdx !== -1 && tu) {
        const stu = tu.stopTimeUpdates[alightStuIdx];
        const ts = stu.arrivalTime ?? stu.departureTime;
        const delay = stu.arrivalDelaySec ?? stu.departureDelaySec ?? null;
        predictedAlightArrival = {
          timeIst: ts ? unixSecToIstHhMm(ts) : null,
          delaySeconds: delay,
          inMinutes: ts ? Math.round((ts - Date.now() / 1000) / 60) : null,
          source: 'trip_updates',
        };
      }

      // 4. Exact Trip vs Route-Direction evaluation
      let isExactTrip = false;
      let exactReason = '';

      if (dep && dep.tripType === 'timetabled' && reqBoardAtMin !== null) {
        const depMin = parseHhMmToMin(dep.time);
        if (depMin !== null && minutesDiff(depMin, reqBoardAtMin) <= 2) {
          isExactTrip = true;
          exactReason = `Matched scheduled ${dep.time} departure at ${req.boardStop || boardStopMatched?.name || 'boarding stop'} via live departures`;
        }
      }

      if (!isExactTrip && tu && v.tripId && !v.tripId.startsWith('new-') && reqBoardAtMin !== null && boardStuIdx !== -1) {
        const stu = tu.stopTimeUpdates[boardStuIdx];
        const ts = stu.arrivalTime ?? stu.departureTime;
        const delay = stu.arrivalDelaySec ?? stu.departureDelaySec ?? 0;
        if (ts) {
          const schedMin = unixSecToIstMin(ts - delay);
          if (minutesDiff(schedMin, reqBoardAtMin) <= 4) {
            isExactTrip = true;
            exactReason = `Confirmed GTFS-RT scheduled trip ${v.tripId} calling at boarding stop around ${req.boardAt}`;
          }
        }
      }

      if (
        !isExactTrip &&
        v.tripId &&
        !v.tripId.startsWith('new-') &&
        v.tripStartTime &&
        v.scheduleRelationship === 'SCHEDULED' &&
        directionAlignment === 'aligned' &&
        reqBoardAtMin !== null &&
        boardStopMatched
      ) {
        const startMin = parseHhMmToMin(v.tripStartTime);
        if (startMin !== null) {
          const estBoardSchedMin = (startMin + (boardStopMatched.minFromStart || 0)) % 1440;
          if (minutesDiff(estBoardSchedMin, reqBoardAtMin) <= 3) {
            isExactTrip = true;
            exactReason = `Confirmed GTFS-RT scheduled trip ${v.tripId} (${v.tripStartTime} start) matching ${req.boardAt} boarding`;
          }
        }
      }

      const isStale = v.freshness === 'stale' || v.freshness === 'unknown';
      if (isStale) {
        staleVehicles.push({
          ...v,
          matchType: 'stale_only',
          matchLabel: 'Stale GPS fix (not treated as current)',
          matchReason: isExactTrip
            ? `${exactReason}, but GPS fix is ${v.fixAgeSeconds !== null ? `${Math.round(v.fixAgeSeconds / 60)}m` : ''} old`
            : `Assigned to Route ${route}, but GPS fix is stale`,
          directionAlignment,
          progressSummary,
          nearestRouteStopIndex,
          distanceToBoardMeters,
          predictedBoardArrival,
          predictedAlightArrival,
        });
        continue;
      }

      if (isExactTrip) {
        exactTripVehicles.push({
          ...v,
          matchType: 'exact_trip',
          matchLabel: 'Live bus for this journey',
          matchReason: exactReason,
          directionAlignment,
          progressSummary,
          nearestRouteStopIndex,
          distanceToBoardMeters,
          predictedBoardArrival,
          predictedAlightArrival,
        });
      } else {
        // Include confirmed same-direction vehicles (or unopposed single-direction / terminus waiting vehicles)
        if (directionAlignment === 'aligned' || directionAlignment === 'unknown') {
          const reason =
            directionAlignment === 'aligned'
              ? `Confirmed on Route ${route} towards ${direction.towards} (exact departure ${req.boardAt || 'trip'} binding not confirmed in feed)`
              : `Active GPS on Route ${route} (direction telemetry unavailable from feed; may be in either direction)`;

          routeDirectionVehicles.push({
            ...v,
            matchType: 'route_direction',
            matchLabel: 'Live vehicle on this route',
            matchReason: reason,
            directionAlignment,
            progressSummary,
            nearestRouteStopIndex,
            distanceToBoardMeters,
            predictedBoardArrival,
            predictedAlightArrival,
          });
        }
      }
    }

    // Sort route-direction vehicles: aligned first, approaching boarding stop first, then freshest
    routeDirectionVehicles.sort((a, b) => {
      if (a.directionAlignment !== b.directionAlignment) {
        return a.directionAlignment === 'aligned' ? -1 : 1;
      }
      const aApproaching =
        a.nearestRouteStopIndex !== null && resolvedBoardIdx !== null && a.nearestRouteStopIndex <= resolvedBoardIdx ? 0 : 1;
      const bApproaching =
        b.nearestRouteStopIndex !== null && resolvedBoardIdx !== null && b.nearestRouteStopIndex <= resolvedBoardIdx ? 0 : 1;
      if (aApproaching !== bApproaching) return aApproaching - bApproaching;
      return (a.fixAgeSeconds ?? 9999) - (b.fixAgeSeconds ?? 9999);
    });

    let matchTier: JourneyMatchTier = 'none';
    let statusTitle = 'No matching live bus available';
    let statusMessage = 'No matching live bus is currently available. You can still view the scheduled route and stops.';

    if (!liveSupported) {
      statusTitle = 'Live GTFS-RT unavailable for this network';
      statusMessage = `Live GPS tracking is available for Chennai MTC (mtc). Viewing static scheduled route and stops for ${staticSystem}.`;
    } else if (!liveFeedAvailable) {
      statusTitle = 'Live GPS feed temporarily unavailable';
      statusMessage = `${liveFeedError || 'Unable to reach live GTFS-RT vehicle feed.'} Showing scheduled route and stops.`;
    } else if (exactTripVehicles.length > 0) {
      matchTier = 'exact_trip';
      statusTitle = 'Live bus for this journey';
      statusMessage = `${exactTripVehicles.length} live vehicle matched directly to your scheduled ${req.boardAt || ''} departure on Route ${route}.`;
    } else if (routeDirectionVehicles.length > 0) {
      matchTier = 'route_direction';
      statusTitle = 'Live vehicle on this route';
      statusMessage = `Exact trip binding for ${req.boardAt || 'this departure'} could not be confirmed from the live feed, so ${routeDirectionVehicles.length} active vehicle${routeDirectionVehicles.length === 1 ? '' : 's'} on Route ${route} ${routeDirectionVehicles.some((v) => v.directionAlignment === 'aligned') ? `towards ${direction.towards}` : ''} ${routeDirectionVehicles.length === 1 ? 'is' : 'are'} shown instead.`;
    } else if (staleVehicles.length > 0) {
      statusMessage = `No matching live bus is currently available with fresh GPS (${staleVehicles.length} vehicle${staleVehicles.length === 1 ? ' has' : 's have'} stale GPS >10 min old and ${staleVehicles.length === 1 ? 'is' : 'are'} excluded from current tracking). You can still view the scheduled route and stops.`;
    }

    // Optional estimated overlay (never affects actual GPS tracking)
    let estimatedOverlay: JourneyLegTrackResponse['estimatedOverlay'];
    if (req.includeEstimated) {
      if (!liveSupported) {
        estimatedOverlay = {
          requested: true,
          available: false,
          error: 'Estimated positions (now.json) are only supported for Chennai MTC.',
          vehicles: [],
        };
      } else if (estRes.status === 'fulfilled' && estRes.value) {
        const estVehicles = estRes.value.vehicles.filter(
          (v) => routeEquals(v.routeNumber, route) || routeEquals(v.routeId, route)
        );
        estimatedOverlay = {
          requested: true,
          available: true,
          warning: estRes.value.warning,
          estimatedAtIso: estRes.value.estimatedAtIso,
          vehicles: estVehicles,
        };
      } else {
        estimatedOverlay = {
          requested: true,
          available: false,
          error:
            estRes.status === 'rejected' && estRes.reason instanceof Error
              ? estRes.reason.message
              : 'Optional estimated feed (now.json) unavailable.',
          vehicles: [],
        };
      }
    }

    return {
      system: staticSystem,
      liveSupported,
      liveNetworkId: liveSupported ? 'mapsv2' : null,
      checkedAtIso: new Date().toISOString(),
      leg: {
        route,
        towards: req.towards || direction.towards || null,
        boardStop: req.boardStop || boardStopMatched?.name || null,
        boardStopId: req.boardStopId || boardStopMatched?.id || null,
        boardAt: req.boardAt || null,
        alightStop: req.alightStop || alightStopMatched?.name || null,
        alightStopId: req.alightStopId || alightStopMatched?.id || null,
        arriveAt: req.arriveAt || null,
        stopsCount: req.stopsCount ?? (resolvedBoardIdx !== null && resolvedAlightIdx !== null ? resolvedAlightIdx - resolvedBoardIdx : null),
      },
      routeData: {
        route: routeInfo.route,
        mapUrl: routeInfo.mapUrl,
        selectedDirectionIndex: directionIndex,
        directionTowards: direction.towards,
        tripsADay: direction.tripsADay,
        firstBus: direction.firstBus,
        lastBus: direction.lastBus,
        runMinutes: direction.runMinutes,
        stopsCount: workingDirection.stops.length,
        boardStopIndex: resolvedBoardIdx,
        alightStopIndex: resolvedAlightIdx,
        boardStopMatched,
        alightStopMatched,
        stops: workingDirection.stops,
        shapeSource,
        fullRoutePath,
        segmentPath,
      },
      matching: {
        matchTier,
        statusTitle,
        statusMessage,
        exactTripSupported: true,
        exactTripVehicles,
        routeDirectionVehicles,
        staleVehicles,
        oppositeDirectionCount,
        totalLiveOnRoute: allRouteVehicles.length,
      },
      liveFeed: {
        available: liveFeedAvailable,
        error: liveFeedError,
        feedTimestampIso,
        status: liveFeedStatus,
        tripUpdatesCountOnRoute: allRouteTripUpdates.length,
      },
      ...(estimatedOverlay ? { estimatedOverlay } : {}),
    };
  }
}

export const journeyTrackingService = new JourneyTrackingService();
