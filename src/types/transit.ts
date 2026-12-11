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

export interface StopPlace {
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

export interface DepartureItem {
  time: string;
  route: string;
  towards: string;
  routeId?: string;
  stopId?: string;
  delayMin?: number | null;
  inMin?: number | null;
  busId?: string | null;
  service?: string | null;
  ac?: boolean;
  electric?: boolean;
  lowFloor?: boolean;
  isLivePrediction: boolean;
  arrives?: string;
  rideMin?: number;
  mapUrl?: string;
}

export interface DeparturesResponse {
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
  liveDepartures: DepartureItem[];
  scheduledRoutesSummary: Array<{
    route: string;
    towards: string;
    departuresCount: number;
    everyMin?: number;
  }>;
  scheduledDepartures: DepartureItem[];
}

export interface RouteStop {
  id: string;
  name: string;
  lat: number;
  lon: number;
  minFromStart: number;
}

export interface RouteDirection {
  towards: string;
  tripsADay: number;
  firstBus: string;
  lastBus: string;
  runMinutes: number;
  stopsCount: number;
  tripsByHour: Record<string, number>;
  stops: RouteStop[];
}

export interface RouteDetailsResponse {
  system: string;
  route: string;
  mapUrl?: string;
  directions: RouteDirection[];
}

export interface JourneyLeg {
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

export interface JourneyOption {
  label?: string;
  leave: string;
  arrive: string;
  totalMinutes: number;
  walkMinutes: number;
  waitMinutes: number;
  rideMinutes: number;
  changes: number;
  legs: JourneyLeg[];
}

export interface JourneyPlanResponse {
  system: string;
  mapUrl?: string;
  from: { name: string; lat: number; lon: number; alsoMatched: string[] };
  to: { name: string; lat: number; lon: number; alsoMatched: string[] };
  timeInfo: { leaveAfter?: string; arriveBy?: string; timezone: string };
  options: JourneyOption[];
  note?: string;
}

export type FixFreshness = 'fresh' | 'aging' | 'stale' | 'unknown';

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

export interface TripUpdateItem {
  id: string;
  vehicleId: string | null;
  tripId: string | null;
  routeId: string | null;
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

export interface AlertFeature {
  type: 'Feature';
  geometry?: { type: string; coordinates: number[] } | null;
  properties: {
    id?: string;
    city?: string;
    agency?: string;
    type?: string;
    kind?: string;
    severity?: number;
    status?: string;
    place?: string;
    direction?: string;
    text?: string;
    source_url?: string;
    route_ids?: string[];
  };
}

export interface GeocodeResult {
  displayName: string;
  shortName: string;
  lat: number;
  lon: number;
  type: string;
  importance: number;
  attribution: string;
}

export interface AiAssistantResponse {
  answer: string;
  intent: {
    intent: string;
    system: string;
    from?: string;
    to?: string;
    stop?: string;
    route?: string;
  };
  dataSources: string[];
  retrievedDataSummary: Record<string, unknown>;
}

export type JourneyMatchTier = 'exact_trip' | 'route_direction' | 'none';
export type DirectionAlignment = 'aligned' | 'opposite' | 'unknown';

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

export interface JourneyLegTrackParams {
  system: string;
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
    boardStopMatched: RouteStop | null;
    alightStopMatched: RouteStop | null;
    stops: RouteStop[];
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

export interface TrackedJourneyContext {
  systemId: string;
  fromName: string;
  toName: string;
  optionLabel?: string;
  optionLeave: string;
  optionArrive: string;
  totalMinutes: number;
  changes: number;
  busLegs: JourneyLeg[];
  activeBusLegIndex: number;
  backSearchParams?: string;
}

