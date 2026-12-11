import { fetchJson } from '../utils/httpClient.ts';
import { sharedCache } from '../utils/cache.ts';

const TRANSIT_API_BASE = 'https://api.reclaim.city/transit/v1';

export interface TransitSystem {
  id: string;
  name: string;
  city: string;
  state: string;
  kind: string;
  map: string;
  liveBuses: boolean;
  liveArrivals: boolean;
  timetableTools: boolean;
  plannerOnMap: boolean;
  alerts: boolean;
}

export interface NormalizedStopPlace {
  name: string;
  kind: string;
  lat: number;
  lon: number;
  stopIds: string[];
  tripsADay?: number;
  walkMeters?: number;
  walkMinutes?: number;
  routes?: string[];
  routesCount?: number;
  mapUrl?: string;
}

export interface NormalizedDeparture {
  time: string;
  route: string;
  towards: string;
  routeId?: string;
  stopId?: string;
  delayMin?: number | null;
  inMin?: number | null;
  busId?: string | null;
  tripType?: string | null;
  service?: string | null;
  ac?: boolean;
  electric?: boolean;
  lowFloor?: boolean;
  isLivePrediction: boolean;
  arrives?: string;
  rideMin?: number;
  mapUrl?: string;
}

export interface NormalizedRouteDirection {
  towards: string;
  tripsADay: number;
  firstBus: string;
  lastBus: string;
  runMinutes: number;
  stopsCount: number;
  tripsByHour: Record<string, number>;
  stops: Array<{
    id: string;
    name: string;
    lat: number;
    lon: number;
    minFromStart: number;
  }>;
}

export interface NormalizedJourneyLeg {
  role: 'access' | 'bus' | 'transfer' | 'egress' | string;
  walkMin?: number;
  walkMeters?: number;
  bus?: string;
  towards?: string;
  boardStop?: string;
  boardStopId?: string;
  boardAt?: string;
  alightStop?: string;
  alightStopId?: string;
  arriveAt?: string;
  stopsCount?: number;
  everyMin?: number;
  otherRoutesSameStretch?: string[];
  mapUrl?: string;
}

export interface NormalizedJourneyOption {
  label?: string;
  leave: string;
  arrive: string;
  totalMinutes: number;
  walkMinutes: number;
  waitMinutes: number;
  rideMinutes: number;
  changes: number;
  legs: NormalizedJourneyLeg[];
}

export class TransitService {
  private normalizeSystemId(system?: string): string {
    const trimmed = (system || 'mtc').trim();
    return trimmed || 'mtc';
  }

  async getSystems(query?: string): Promise<{ count: number; systems: TransitSystem[]; cached: boolean }> {
    const cacheKey = `transit:systems:${(query || '').toLowerCase()}`;
    const hit = sharedCache.get<{ count: number; systems: TransitSystem[] }>(cacheKey);
    if (hit) {
      return { ...hit.value, cached: true };
    }

    const raw = await fetchJson<{
      count?: number;
      systems?: Array<Record<string, unknown>>;
    }>(
      `${TRANSIT_API_BASE}/systems`,
      { params: query ? { query } : undefined },
      'Reclaim City Transit API'
    );

    const systems: TransitSystem[] = (raw.systems ?? []).map((s) => ({
      id: String(s.id ?? ''),
      name: String(s.name ?? ''),
      city: String(s.city ?? ''),
      state: String(s.state ?? ''),
      kind: String(s.kind ?? 'city'),
      map: String(s.map ?? ''),
      liveBuses: Boolean(s.live_buses),
      liveArrivals: Boolean(s.live_arrivals),
      timetableTools: Boolean(s.timetable_tools),
      plannerOnMap: Boolean(s.planner_on_map),
      alerts: Boolean(s.alerts),
    }));

    const payload = { count: raw.count ?? systems.length, systems };
    sharedCache.set(cacheKey, payload, 10 * 60 * 1000); // 10 min cache per API docs
    return { ...payload, cached: false };
  }

  async searchStops(
    system: string | undefined,
    query: string,
    limit = 20
  ): Promise<{ system: string; query: string; mapUrl?: string; places: NormalizedStopPlace[]; cached: boolean }> {
    const sys = this.normalizeSystemId(system);
    const cacheKey = `transit:stops:${sys}:q:${query.toLowerCase()}:${limit}`;
    const hit = sharedCache.get<{ system: string; query: string; mapUrl?: string; places: NormalizedStopPlace[] }>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<{
      system?: string;
      map?: string;
      query?: string;
      places?: Array<Record<string, unknown>>;
    }>(
      `${TRANSIT_API_BASE}/stops`,
      { params: { system: sys, q: query, limit } },
      'Reclaim City Transit API'
    );

    const places: NormalizedStopPlace[] = (raw.places ?? []).map((p) => ({
      name: String(p.name ?? 'Unnamed Stop'),
      kind: String(p.kind ?? 'stop'),
      lat: Number(p.lat),
      lon: Number(p.lon),
      stopIds: Array.isArray(p.stop_ids) ? p.stop_ids.map(String) : [],
      tripsADay: typeof p.trips_a_day === 'number' ? p.trips_a_day : undefined,
      mapUrl: typeof p.map === 'string' ? p.map : undefined,
    }));

    const payload = {
      system: raw.system ?? sys,
      query: raw.query ?? query,
      mapUrl: raw.map,
      places,
    };
    sharedCache.set(cacheKey, payload, 60 * 1000);
    return { ...payload, cached: false };
  }

  async getNearbyStops(
    system: string | undefined,
    lat: number,
    lon: number,
    limit = 15
  ): Promise<{
    system: string;
    near: { lat: number; lon: number; landmark?: string };
    mapUrl?: string;
    stops: NormalizedStopPlace[];
    cached: boolean;
  }> {
    const sys = this.normalizeSystemId(system);
    const roundedLat = lat.toFixed(4);
    const roundedLon = lon.toFixed(4);
    const cacheKey = `transit:nearby:${sys}:${roundedLat}:${roundedLon}:${limit}`;
    const hit = sharedCache.get<{
      system: string;
      near: { lat: number; lon: number; landmark?: string };
      mapUrl?: string;
      stops: NormalizedStopPlace[];
    }>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<{
      system?: string;
      map?: string;
      near?: { lat: number; lon: number; landmark?: string };
      stops?: Array<Record<string, unknown>>;
    }>(
      `${TRANSIT_API_BASE}/stops`,
      { params: { system: sys, lat, lon, limit } },
      'Reclaim City Transit API'
    );

    const stops: NormalizedStopPlace[] = (raw.stops ?? []).map((s) => ({
      name: String(s.name ?? 'Unnamed Stop'),
      kind: 'stop',
      lat: Number(s.lat),
      lon: Number(s.lon),
      stopIds: s.id ? [String(s.id)] : [],
      walkMeters: typeof s.walk_m === 'number' ? s.walk_m : undefined,
      walkMinutes: typeof s.walk_min === 'number' ? s.walk_min : undefined,
      routes: Array.isArray(s.routes) ? s.routes.map(String) : [],
      routesCount: typeof s.routes_count === 'number' ? s.routes_count : undefined,
      mapUrl: typeof s.map === 'string' ? s.map : undefined,
    }));

    const payload = {
      system: raw.system ?? sys,
      near: raw.near ?? { lat, lon },
      mapUrl: raw.map,
      stops,
    };
    sharedCache.set(cacheKey, payload, 30 * 1000);
    return { ...payload, cached: false };
  }

  async getRouteInfo(
    system: string | undefined,
    route: string,
    stop?: string,
    limitStops = 250
  ): Promise<{
    system: string;
    route: string;
    mapUrl?: string;
    stopsAt?: unknown;
    directions: NormalizedRouteDirection[];
    liveBusesOnRoute?: Array<Record<string, unknown>>;
    cached: boolean;
  }> {
    const sys = this.normalizeSystemId(system);
    const cacheKey = `transit:route:${sys}:${route.toUpperCase()}:${stop || ''}:${limitStops}`;
    const hit = sharedCache.get<{
      system: string;
      route: string;
      mapUrl?: string;
      stopsAt?: unknown;
      directions: NormalizedRouteDirection[];
      liveBusesOnRoute?: Array<Record<string, unknown>>;
    }>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<Record<string, unknown>>(
      `${TRANSIT_API_BASE}/route`,
      {
        params: {
          system: sys,
          route,
          ...(stop ? { stop } : {}),
          limit_stops: limitStops,
        },
      },
      'Reclaim City Transit API'
    );

    const rawDirs = Array.isArray(raw.directions) ? raw.directions : [];
    const directions: NormalizedRouteDirection[] = rawDirs.map((d: Record<string, unknown>) => ({
      towards: String(d.towards ?? 'Unknown terminus'),
      tripsADay: Number(d.trips_a_day ?? 0),
      firstBus: String(d.first ?? '--:--'),
      lastBus: String(d.last ?? '--:--'),
      runMinutes: Number(d.run_min ?? 0),
      stopsCount: Number(d.stops_count ?? (Array.isArray(d.stops) ? d.stops.length : 0)),
      tripsByHour: (d.trips_by_hour as Record<string, number>) ?? {},
      stops: Array.isArray(d.stops)
        ? d.stops.map((st: Record<string, unknown>) => ({
            id: String(st.id ?? ''),
            name: String(st.name ?? ''),
            lat: Number(st.lat),
            lon: Number(st.lon),
            minFromStart: Number(st.min_from_start ?? 0),
          }))
        : [],
    }));

    const payload = {
      system: String(raw.system ?? sys),
      route: String(raw.route ?? route),
      mapUrl: typeof raw.map === 'string' ? raw.map : undefined,
      stopsAt: raw.stops_at,
      directions,
      liveBusesOnRoute: Array.isArray(raw.buses) ? (raw.buses as Array<Record<string, unknown>>) : undefined,
    };
    sharedCache.set(cacheKey, payload, 60 * 1000);
    return { ...payload, cached: false };
  }

  async getDepartures(
    system: string | undefined,
    stop: string,
    options: { time?: string; windowMin?: number; route?: string; to?: string; limit?: number } = {}
  ): Promise<{
    system: string;
    mapUrl?: string;
    stop: {
      name: string;
      stopIds: string[];
      lat: number;
      lon: number;
      alsoMatched: string[];
      walkFromPointMeters?: number;
      mapUrl?: string;
    };
    timeWindow: {
      from: string;
      to: string;
      timezone: string;
      dayNote?: string;
    };
    liveFeedAgeSeconds?: number | null;
    liveDepartures: NormalizedDeparture[];
    scheduledRoutesSummary: Array<{
      route: string;
      towards: string;
      departuresCount: number;
      everyMin?: number;
    }>;
    scheduledDepartures: NormalizedDeparture[];
    cached: boolean;
  }> {
    const sys = this.normalizeSystemId(system);
    const cacheKey = `transit:dep:${sys}:${stop}:${JSON.stringify(options)}`;
    const hit = sharedCache.get<Awaited<ReturnType<TransitService['getDepartures']>>>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<Record<string, unknown>>(
      `${TRANSIT_API_BASE}/departures`,
      {
        params: {
          system: sys,
          stop,
          ...(options.time ? { time: options.time } : {}),
          ...(options.windowMin ? { window_min: options.windowMin } : {}),
          ...(options.route ? { route: options.route } : {}),
          ...(options.to ? { to: options.to } : {}),
          ...(options.limit ? { limit: options.limit } : {}),
        },
      },
      'Reclaim City Transit API'
    );

    const rawStop = (raw.stop as Record<string, unknown>) ?? {};
    const rawTime = (raw.time as Record<string, unknown>) ?? {};
    const rawLive = (raw.live as Record<string, unknown>) ?? {};
    const rawTimetable = (raw.timetable as Record<string, unknown>) ?? {};

    const liveDepartures: NormalizedDeparture[] = Array.isArray(rawLive.buses)
      ? rawLive.buses.map((b: Record<string, unknown>) => ({
          time: String(b.at ?? ''),
          route: String(b.route ?? ''),
          towards: String(b.towards ?? ''),
          routeId: typeof b.route_id === 'string' ? b.route_id : undefined,
          stopId: typeof b.stop_id === 'string' ? b.stop_id : undefined,
          delayMin: typeof b.delay_min === 'number' ? b.delay_min : null,
          inMin: typeof b.in_min === 'number' ? b.in_min : null,
          busId: typeof b.bus === 'string' ? b.bus : null,
          tripType: typeof b.trip === 'string' ? b.trip : null,
          service: typeof b.service === 'string' ? b.service : null,
          ac: Boolean(b.ac),
          electric: Boolean(b.electric),
          lowFloor: Boolean(b.low_floor),
          isLivePrediction: true,
          arrives: typeof b.arrives === 'string' ? b.arrives : undefined,
          rideMin: typeof b.ride_min === 'number' ? b.ride_min : undefined,
          mapUrl: typeof b.map === 'string' ? b.map : undefined,
        }))
      : [];

    const scheduledDepartures: NormalizedDeparture[] = Array.isArray(rawTimetable.departures)
      ? rawTimetable.departures.map((d: Record<string, unknown>) => ({
          time: String(d.at ?? ''),
          route: String(d.route ?? ''),
          towards: String(d.towards ?? ''),
          stopId: typeof d.stop_id === 'string' ? d.stop_id : undefined,
          isLivePrediction: false,
          arrives: typeof d.arrives === 'string' ? d.arrives : undefined,
          rideMin: typeof d.ride_min === 'number' ? d.ride_min : undefined,
        }))
      : [];

    const scheduledRoutesSummary = Array.isArray(rawTimetable.routes)
      ? rawTimetable.routes.map((r: Record<string, unknown>) => ({
          route: String(r.route ?? ''),
          towards: String(r.towards ?? ''),
          departuresCount: Number(r.departures ?? 0),
          everyMin: typeof r.every_min === 'number' ? r.every_min : undefined,
        }))
      : [];

    const payload = {
      system: String(raw.system ?? sys),
      mapUrl: typeof raw.map === 'string' ? raw.map : undefined,
      stop: {
        name: String(rawStop.name ?? stop),
        stopIds: Array.isArray(rawStop.stop_ids) ? rawStop.stop_ids.map(String) : [],
        lat: Number(rawStop.lat ?? 0),
        lon: Number(rawStop.lon ?? 0),
        alsoMatched: Array.isArray(rawStop.also_matched) ? rawStop.also_matched.map(String) : [],
        walkFromPointMeters: typeof rawStop.walk_from_point_m === 'number' ? rawStop.walk_from_point_m : undefined,
        mapUrl: typeof rawStop.map === 'string' ? rawStop.map : undefined,
      },
      timeWindow: {
        from: String(rawTime.from ?? ''),
        to: String(rawTime.to ?? ''),
        timezone: String(rawTime.timezone ?? 'Asia/Kolkata (IST)'),
        dayNote: typeof rawTime.day_note === 'string' ? rawTime.day_note : undefined,
      },
      liveFeedAgeSeconds: typeof rawLive.feed_age_s === 'number' ? rawLive.feed_age_s : null,
      liveDepartures,
      scheduledRoutesSummary,
      scheduledDepartures,
      cached: false,
    };

    sharedCache.set(cacheKey, payload, 15 * 1000);
    return payload;
  }

  async planJourney(
    system: string | undefined,
    from: string,
    to: string,
    options: { time?: string; arriveBy?: boolean; max?: number } = {}
  ): Promise<{
    system: string;
    mapUrl?: string;
    from: { name: string; lat: number; lon: number; alsoMatched: string[] };
    to: { name: string; lat: number; lon: number; alsoMatched: string[] };
    timeInfo: { leaveAfter?: string; arriveBy?: string; timezone: string };
    options: NormalizedJourneyOption[];
    note?: string;
    cached: boolean;
  }> {
    const sys = this.normalizeSystemId(system);
    const cacheKey = `transit:plan:${sys}:${from}:${to}:${JSON.stringify(options)}`;
    const hit = sharedCache.get<Awaited<ReturnType<TransitService['planJourney']>>>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<Record<string, unknown>>(
      `${TRANSIT_API_BASE}/plan`,
      {
        params: {
          system: sys,
          from,
          to,
          ...(options.time ? { time: options.time } : {}),
          ...(options.arriveBy !== undefined ? { arrive_by: options.arriveBy } : {}),
          ...(options.max ? { max: options.max } : {}),
        },
      },
      'Reclaim City Transit API'
    );

    const rawFrom = (raw.from as Record<string, unknown>) ?? {};
    const rawTo = (raw.to as Record<string, unknown>) ?? {};
    const rawTime = (raw.time as Record<string, unknown>) ?? {};
    const rawOptions = Array.isArray(raw.options) ? raw.options : [];

    const normalizedOptions: NormalizedJourneyOption[] = rawOptions.map((opt: Record<string, unknown>) => ({
      label: typeof opt.label === 'string' ? opt.label : undefined,
      leave: String(opt.leave ?? ''),
      arrive: String(opt.arrive ?? ''),
      totalMinutes: Number(opt.total_min ?? 0),
      walkMinutes: Number(opt.walk_min ?? 0),
      waitMinutes: Number(opt.wait_min ?? 0),
      rideMinutes: Number(opt.ride_min ?? 0),
      changes: Number(opt.changes ?? 0),
      legs: Array.isArray(opt.legs)
        ? opt.legs.map((leg: Record<string, unknown>) => ({
            role: leg.bus ? 'bus' : String(leg.role ?? 'walk'),
            walkMin: typeof leg.walk_min === 'number' ? leg.walk_min : undefined,
            walkMeters: typeof leg.walk_m === 'number' ? leg.walk_m : undefined,
            bus: typeof leg.bus === 'string' ? leg.bus : undefined,
            towards: typeof leg.towards === 'string' ? leg.towards : undefined,
            boardStop: typeof leg.board === 'string' ? leg.board : undefined,
            boardStopId: typeof leg.board_stop_id === 'string' ? leg.board_stop_id : undefined,
            boardAt: typeof leg.board_at === 'string' ? leg.board_at : undefined,
            alightStop: typeof leg.alight === 'string' ? leg.alight : undefined,
            alightStopId: typeof leg.alight_stop_id === 'string' ? leg.alight_stop_id : undefined,
            arriveAt: typeof leg.arrive_at === 'string' ? leg.arrive_at : undefined,
            stopsCount: typeof leg.stops === 'number' ? leg.stops : undefined,
            everyMin: typeof leg.every_min === 'number' ? leg.every_min : undefined,
            otherRoutesSameStretch: Array.isArray(leg.other_routes_same_stretch)
              ? leg.other_routes_same_stretch.map(String)
              : undefined,
            mapUrl: typeof leg.map === 'string' ? leg.map : undefined,
          }))
        : [],
    }));

    const payload = {
      system: String(raw.system ?? sys),
      mapUrl: typeof raw.map === 'string' ? raw.map : undefined,
      from: {
        name: String(rawFrom.name ?? from),
        lat: Number(rawFrom.lat ?? 0),
        lon: Number(rawFrom.lon ?? 0),
        alsoMatched: Array.isArray(rawFrom.also_matched) ? rawFrom.also_matched.map(String) : [],
      },
      to: {
        name: String(rawTo.name ?? to),
        lat: Number(rawTo.lat ?? 0),
        lon: Number(rawTo.lon ?? 0),
        alsoMatched: Array.isArray(rawTo.also_matched) ? rawTo.also_matched.map(String) : [],
      },
      timeInfo: {
        leaveAfter: typeof rawTime.leave_after === 'string' ? rawTime.leave_after : undefined,
        arriveBy: typeof rawTime.arrive_by === 'string' ? rawTime.arrive_by : undefined,
        timezone: String(rawTime.timezone ?? 'Asia/Kolkata (IST)'),
      },
      options: normalizedOptions,
      note: typeof raw.note === 'string' ? raw.note : undefined,
      cached: false,
    };

    sharedCache.set(cacheKey, payload, 30 * 1000);
    return payload;
  }

  async getBusesOnTransitApi(
    system: string | undefined,
    params: { bus?: string; route?: string; lat?: number; lon?: number; radiusM?: number; limit?: number }
  ) {
    const sys = this.normalizeSystemId(system);
    const cacheKey = `transit:buses:${sys}:${JSON.stringify(params)}`;
    const hit = sharedCache.get<Record<string, unknown>>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<Record<string, unknown>>(
      `${TRANSIT_API_BASE}/buses`,
      {
        params: {
          system: sys,
          ...(params.bus ? { bus: params.bus } : {}),
          ...(params.route ? { route: params.route } : {}),
          ...(params.lat !== undefined ? { lat: params.lat } : {}),
          ...(params.lon !== undefined ? { lon: params.lon } : {}),
          ...(params.radiusM ? { radius_m: params.radiusM } : {}),
          ...(params.limit ? { limit: params.limit } : {}),
        },
      },
      'Reclaim City Transit API'
    );

    sharedCache.set(cacheKey, raw, 15 * 1000);
    return { ...raw, cached: false };
  }

  async getAlerts(
    system: string | undefined,
    params: { city?: string; kind?: string; lat?: number; lon?: number; limit?: number } = {}
  ) {
    const sys = this.normalizeSystemId(system);
    const cacheKey = `transit:alerts:${sys}:${JSON.stringify(params)}`;
    const hit = sharedCache.get<Record<string, unknown>>(cacheKey);
    if (hit) return { ...hit.value, cached: true };

    const raw = await fetchJson<Record<string, unknown>>(
      `${TRANSIT_API_BASE}/alerts`,
      {
        params: {
          system: sys,
          ...(params.city ? { city: params.city } : {}),
          ...(params.kind ? { kind: params.kind } : {}),
          ...(params.lat !== undefined ? { lat: params.lat } : {}),
          ...(params.lon !== undefined ? { lon: params.lon } : {}),
          ...(params.limit ? { limit: params.limit } : {}),
        },
      },
      'Reclaim City Transit API'
    );

    sharedCache.set(cacheKey, raw, 60 * 1000);
    return { ...raw, cached: false };
  }
}

export const transitService = new TransitService();
