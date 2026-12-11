import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Bus,
  CheckCircle2,
  Clock,
  Compass,
  Info,
  MapPin,
  Navigation,
  Pause,
  Play,
  Radio,
  RefreshCw,
} from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import { TransitMap, type MapPolylinePath, type MapStopPoint } from '../components/TransitMap';
import type {
  JourneyLeg,
  JourneyLegTrackResponse,
  LiveBusVehicle,
  MatchedJourneyVehicle,
  TrackedJourneyContext,
} from '../types/transit';

const POLL_INTERVAL_MS = 12000;

function formatAge(sec: number | null): string {
  if (sec === null) return 'Unknown age';
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s ago`;
}

function formatBearing(deg: number | null): string {
  if (deg === null) return 'N/A';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round(((deg % 360) / 45)) % 8;
  return `${Math.round(deg)}° ${dirs[idx]}`;
}

function formatDelayLabel(delaySec: number | null): string {
  if (delaySec === null) return 'On schedule telemetry';
  const mins = Math.round(delaySec / 60);
  if (mins === 0) return 'On time';
  return mins > 0 ? `+${mins} min late` : `${Math.abs(mins)} min early`;
}

function formatTimestampIst(iso: string | null): string {
  if (!iso) return 'N/A';
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}

export function JourneyBusTrackingPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { systemId, userGeo } = useTransit();

  const initialState = (location.state as { trackedContext?: TrackedJourneyContext } | null)?.trackedContext ?? null;

  const fallbackLeg: JourneyLeg | null = useMemo(() => {
    const qRoute = searchParams.get('route');
    if (!qRoute) return null;
    const sc = searchParams.get('stopsCount');
    return {
      role: 'bus',
      bus: qRoute,
      towards: searchParams.get('towards') || undefined,
      boardStop: searchParams.get('boardStop') || undefined,
      boardStopId: searchParams.get('boardStopId') || undefined,
      boardAt: searchParams.get('boardAt') || undefined,
      alightStop: searchParams.get('alightStop') || undefined,
      alightStopId: searchParams.get('alightStopId') || undefined,
      arriveAt: searchParams.get('arriveAt') || undefined,
      stopsCount: sc !== null && Number.isFinite(Number(sc)) ? Number(sc) : undefined,
    };
  }, [searchParams]);

  const [trackedContext] = useState<TrackedJourneyContext | null>(initialState);
  const [activeLegIdx, setActiveLegIdx] = useState<number>(initialState?.activeBusLegIndex ?? 0);

  const busLegs: JourneyLeg[] = useMemo(() => {
    if (trackedContext && trackedContext.busLegs.length > 0) return trackedContext.busLegs;
    return fallbackLeg ? [fallbackLeg] : [];
  }, [trackedContext, fallbackLeg]);

  const activeLeg: JourneyLeg | null = busLegs[activeLegIdx] ?? busLegs[0] ?? null;
  const activeSystem = trackedContext?.systemId || searchParams.get('system') || systemId || 'mtc';

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<JourneyLegTrackResponse | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);

  const [autoRefresh, setAutoRefresh] = useState(true);
  const [showEstimated, setShowEstimated] = useState(false);

  const activeLegKey = activeLeg
    ? `${activeSystem}|${activeLeg.bus}|${activeLeg.boardStopId || activeLeg.boardStop}|${activeLeg.alightStopId || activeLeg.alightStop}|${activeLeg.boardAt || ''}`
    : 'none';

  const loadTracking = useCallback(
    async (isBackgroundRefresh = false) => {
      if (!activeLeg?.bus) {
        setError('No bus leg selected. Choose a journey leg from the Journey Planner.');
        setLoading(false);
        return;
      }

      if (isBackgroundRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await transitApi.trackJourneyLeg({
          system: activeSystem,
          route: activeLeg.bus,
          towards: activeLeg.towards,
          boardStop: activeLeg.boardStop,
          boardStopId: activeLeg.boardStopId,
          boardAt: activeLeg.boardAt,
          alightStop: activeLeg.alightStop,
          alightStopId: activeLeg.alightStopId,
          arriveAt: activeLeg.arriveAt,
          stopsCount: activeLeg.stopsCount,
          includeEstimated: showEstimated,
        });
        setData(res);

        // Auto-select exact match first, otherwise first route-direction vehicle if none selected yet
        const primary =
          res.matching.exactTripVehicles[0] || res.matching.routeDirectionVehicles[0] || null;
        setSelectedVehicleId((prev) => {
          const allActive = [...res.matching.exactTripVehicles, ...res.matching.routeDirectionVehicles];
          if (prev && allActive.some((v) => v.vehicleId === prev)) return prev;
          return primary?.vehicleId ?? null;
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load route & live tracking data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeLeg, activeSystem, showEstimated]
  );

  // Initial load and reload when leg or estimated toggle changes
  useEffect(() => {
    loadTracking(false);
  }, [loadTracking]);

  // 12s auto-polling when tab is visible
  useEffect(() => {
    if (!autoRefresh || !activeLeg?.bus) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadTracking(true);
      }
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, activeLeg?.bus, loadTracking]);

  const handleSelectTransferLeg = (index: number) => {
    const leg = busLegs[index];
    if (!leg?.bus) return;
    setActiveLegIdx(index);
    setSelectedVehicleId(null);

    const nextParams = new URLSearchParams();
    nextParams.set('system', activeSystem);
    nextParams.set('route', leg.bus);
    if (leg.towards) nextParams.set('towards', leg.towards);
    if (leg.boardStop) nextParams.set('boardStop', leg.boardStop);
    if (leg.boardStopId) nextParams.set('boardStopId', leg.boardStopId);
    if (leg.boardAt) nextParams.set('boardAt', leg.boardAt);
    if (leg.alightStop) nextParams.set('alightStop', leg.alightStop);
    if (leg.alightStopId) nextParams.set('alightStopId', leg.alightStopId);
    if (leg.arriveAt) nextParams.set('arriveAt', leg.arriveAt);
    if (leg.stopsCount !== undefined) nextParams.set('stopsCount', String(leg.stopsCount));
    setSearchParams(nextParams, { replace: true, state: { trackedContext } });
  };

  const activeVehicles: MatchedJourneyVehicle[] = useMemo(() => {
    if (!data) return [];
    return [...data.matching.exactTripVehicles, ...data.matching.routeDirectionVehicles];
  }, [data]);

  const mapVehicles: Array<LiveBusVehicle | MatchedJourneyVehicle> = useMemo(() => {
    const list: Array<LiveBusVehicle | MatchedJourneyVehicle> = [...activeVehicles];
    if (showEstimated && data?.estimatedOverlay?.available && data.estimatedOverlay.vehicles.length > 0) {
      const gpsIds = new Set(activeVehicles.map((v) => v.vehicleId));
      for (const est of data.estimatedOverlay.vehicles) {
        if (!gpsIds.has(est.vehicleId)) {
          list.push(est);
        }
      }
    }
    return list;
  }, [activeVehicles, showEstimated, data?.estimatedOverlay]);

  const mapPayload = useMemo(() => {
    if (!data) {
      return {
        stops: [] as MapStopPoint[],
        polylines: [] as MapPolylinePath[],
        fitPoints: [] as Array<[number, number]>,
      };
    }

    const { routeData } = data;
    const bIdx = routeData.boardStopIndex;
    const aIdx = routeData.alightStopIndex;

    const stops: MapStopPoint[] = routeData.stops.map((st, idx) => {
      const isBoard = bIdx !== null && idx === bIdx;
      const isAlight = aIdx !== null && idx === aIdx;
      const inSegment = bIdx !== null && aIdx !== null && idx > bIdx && idx < aIdx;
      return {
        id: st.id,
        name: st.name,
        lat: st.lat,
        lon: st.lon,
        role: isBoard ? 'board' : isAlight ? 'alight' : inSegment ? 'segment' : 'normal',
        subtitle: isBoard
          ? `Board here${data.leg.boardAt ? ` · Scheduled ${data.leg.boardAt}` : ''} (${st.id})`
          : isAlight
            ? `Alight here${data.leg.arriveAt ? ` · Scheduled ${data.leg.arriveAt}` : ''} (${st.id})`
            : `Stop #${idx + 1} · +${st.minFromStart} min from start (${st.id})`,
      };
    });

    const polylines: MapPolylinePath[] = [];
    if (routeData.fullRoutePath.length >= 2) {
      polylines.push({
        id: 'full-route',
        positions: routeData.fullRoutePath,
        color: '#64748b',
        weight: 3,
        opacity: 0.45,
        dashArray: '6 4',
      });
    }
    if (routeData.segmentPath.length >= 2) {
      polylines.push({
        id: 'leg-segment',
        positions: routeData.segmentPath,
        color: '#2563eb',
        weight: 5,
        opacity: 0.92,
      });
    }

    const fitPoints: Array<[number, number]> = [
      ...routeData.fullRoutePath,
      ...activeVehicles.map((v): [number, number] => [v.lat, v.lon]),
    ];

    return { stops, polylines, fitPoints };
  }, [data, activeVehicles]);

  // Fit map cleanly once route data arrives for a leg (and once if initial vehicles arrive), without snapping on every poll
  const mapFitKey = useMemo(() => {
    if (!data) return activeLegKey;
    const hasLive = activeVehicles.length > 0 ? 'live' : 'routeonly';
    return `${activeLegKey}|${data.routeData.stops.length}|${hasLive}`;
  }, [activeLegKey, data, activeVehicles.length]);

  const backHref = trackedContext?.backSearchParams
    ? `/plan?${trackedContext.backSearchParams}`
    : '/plan';

  if (!activeLeg?.bus) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
        <p className="text-base font-semibold text-slate-900 dark:text-white">
          No journey bus leg was specified.
        </p>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Plan a journey first and click &ldquo;Track This Bus&rdquo; on any bus leg to inspect its route and live vehicles.
        </p>
        <Link
          to="/plan"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Go to Journey Planner</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Bar: Back Link & Journey Summary */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to={backHref}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Journey Results</span>
            </Link>

            {trackedContext && (
              <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {trackedContext.fromName} &rarr; {trackedContext.toName}
                </span>
                <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  · {trackedContext.optionLeave} – {trackedContext.optionArrive} ({trackedContext.totalMinutes} min)
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                autoRefresh
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {autoRefresh ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{autoRefresh ? 'Auto-poll 12s' : 'Paused'}</span>
            </button>

            <button
              type="button"
              onClick={() => loadTracking(true)}
              disabled={refreshing || loading}
              className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Updating...' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        {/* Multi-leg transfer switcher */}
        {busLegs.length > 1 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mr-1">
              Journey Bus Legs:
            </span>
            {busLegs.map((leg, i) => {
              const isActive = i === activeLegIdx;
              return (
                <button
                  key={`${leg.bus}-${i}`}
                  type="button"
                  onClick={() => handleSelectTransferLeg(i)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  <span className="font-mono font-bold">Leg {i + 1} of {busLegs.length}: Bus {leg.bus}</span>
                  {leg.boardAt && <span className="font-mono opacity-85">{leg.boardAt}</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Selected Leg Summary */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-5 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Bus className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
              <span className="font-mono text-xl font-bold text-slate-900 dark:text-white">
                Bus {activeLeg.bus}
              </span>
              {busLegs.length > 1 && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  · Leg {activeLegIdx + 1} of {busLegs.length}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Towards{' '}
              <strong className="text-slate-900 dark:text-white">
                {data?.routeData.directionTowards || activeLeg.towards || 'Route terminus'}
              </strong>
            </p>
            {data?.routeData && (
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Full route: {data.routeData.stopsCount} stops · {data.routeData.firstBus} – {data.routeData.lastBus} ({data.routeData.runMinutes} min run)
              </p>
            )}
          </div>

          <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/20">
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <span>Boarding Stop</span>
                {activeLeg.boardAt && <span className="font-bold tabular-nums">{activeLeg.boardAt}</span>}
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                {activeLeg.boardStop || data?.routeData.boardStopMatched?.name || 'Origin stop'}
              </p>
              {(activeLeg.boardStopId || data?.routeData.boardStopMatched?.id) && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  ID: {activeLeg.boardStopId || data?.routeData.boardStopMatched?.id}
                </p>
              )}
            </div>

            <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/70 bg-rose-50/60 dark:bg-rose-950/20">
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-rose-700 dark:text-rose-400">
                <span>Alighting Stop</span>
                {activeLeg.arriveAt && <span className="font-bold tabular-nums">{activeLeg.arriveAt}</span>}
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                {activeLeg.alightStop || data?.routeData.alightStopMatched?.name || 'Destination stop'}
              </p>
              {(activeLeg.alightStopId || data?.routeData.alightStopMatched?.id) && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  ID: {activeLeg.alightStopId || data?.routeData.alightStopMatched?.id}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && !data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <div className="h-28 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-44 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-56 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
          <div className="lg:col-span-7 h-[540px] rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column: Live Match Status, Vehicles, Route Stops */}
          <div className="lg:col-span-5 space-y-4">
            {/* Live Matching Status Banner */}
            <section
              className={`rounded-xl border p-4 space-y-2 ${
                data.matching.matchTier === 'exact_trip'
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30'
                  : data.matching.matchTier === 'route_direction'
                    ? 'border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30'
                    : !data.liveFeed.available
                      ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {data.matching.matchTier === 'exact_trip' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : data.matching.matchTier === 'route_direction' ? (
                  <Radio className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                ) : !data.liveFeed.available ? (
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      {data.matching.statusTitle}
                    </h2>
                    {data.liveFeed.feedTimestampIso && (
                      <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        Feed {formatTimestampIst(data.liveFeed.feedTimestampIso)} IST
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    {data.matching.statusMessage}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    Active route buses: {activeVehicles.length} matching direction
                    {data.matching.oppositeDirectionCount > 0
                      ? ` · ${data.matching.oppositeDirectionCount} opposite direction excluded`
                      : ''}
                    {data.matching.staleVehicles.length > 0
                      ? ` · ${data.matching.staleVehicles.length} stale GPS (>10m)`
                      : ''}
                  </p>
                </div>
              </div>
            </section>

            {/* Matched Live Vehicles List */}
            {activeVehicles.length > 0 && (
              <section className="space-y-2.5">
                {activeVehicles.map((v) => {
                  const isSelected = selectedVehicleId === v.vehicleId;
                  const isExact = v.matchType === 'exact_trip';
                  return (
                    <div
                      key={v.vehicleId}
                      onClick={() => setSelectedVehicleId(v.vehicleId)}
                      className={`bg-white dark:bg-slate-900 border rounded-xl p-4 space-y-2.5 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 ring-1 ring-blue-600'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                            {v.vehicleId}
                          </span>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                              isExact
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                            }`}
                          >
                            {v.matchLabel}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded ${
                            v.freshness === 'fresh'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          GPS {v.freshness.toUpperCase()} · {formatAge(v.fixAgeSeconds)}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300">{v.matchReason}</p>

                      <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300 pt-1">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-mono tabular-nums">
                            Fix: {formatTimestampIst(v.fixTimestampIso)} IST
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="font-mono tabular-nums">
                            Heading: {formatBearing(v.bearing)}
                          </span>
                        </div>
                      </div>

                      {v.progressSummary && (
                        <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                          {v.progressSummary}
                          {v.distanceToBoardMeters !== null
                            ? ` (${(v.distanceToBoardMeters / 1000).toFixed(1)} km from boarding stop)`
                            : ''}
                        </p>
                      )}

                      {(v.predictedBoardArrival || v.predictedAlightArrival) && (
                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {v.predictedBoardArrival && (
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">Est. at boarding:</span>{' '}
                              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                {v.predictedBoardArrival.timeIst || '--:--'}
                              </span>{' '}
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                ({formatDelayLabel(v.predictedBoardArrival.delaySeconds)})
                              </span>
                            </div>
                          )}
                          {v.predictedAlightArrival && (
                            <div>
                              <span className="text-slate-500 dark:text-slate-400">Est. at alighting:</span>{' '}
                              <span className="font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                                {v.predictedAlightArrival.timeIst || '--:--'}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-3 gap-y-0.5">
                        {v.tripId && <span>Trip: {v.tripId}</span>}
                        {v.nextStop && <span>Next stop: {v.nextStop}</span>}
                        {v.serviceClass && <span>{v.serviceClass}</span>}
                        {v.ac && <span>AC</span>}
                        {v.electric && <span>Electric</span>}
                      </div>
                    </div>
                  );
                })}
              </section>
            )}

            {/* Stale GPS Warning Section (strictly separated, never marked current) */}
            {data.matching.staleVehicles.length > 0 && (
              <section className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>Stale GPS Signals Excluded ({data.matching.staleVehicles.length})</span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  These vehicles are listed on Route {data.leg.route}, but their last GPS fix is older than 10 minutes and is not treated as a current position.
                </p>
                <div className="space-y-1.5">
                  {data.matching.staleVehicles.map((sv) => (
                    <div
                      key={sv.vehicleId}
                      className="text-xs font-mono text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800"
                    >
                      <span>{sv.vehicleId} {sv.tripId ? `· ${sv.tripId}` : ''}</span>
                      <span className="text-amber-700 dark:text-amber-400">
                        STALE · {formatAge(sv.fixAgeSeconds)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Optional Estimated Location Toggle & Info (strictly separated from actual GPS) */}
            {data.liveSupported && (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div className="space-y-0.5">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white block">
                      Optional Estimated Overlay (now.json)
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                      Interpolated between GPS fixes. Kept strictly separate from raw GTFS-RT GPS.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={showEstimated}
                    onChange={(e) => setShowEstimated(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-600 shrink-0"
                  />
                </label>

                {showEstimated && data.estimatedOverlay && (
                  <div
                    className={`mt-2 p-2.5 rounded-lg text-xs border ${
                      data.estimatedOverlay.available
                        ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {data.estimatedOverlay.available ? (
                      <span>
                        ESTIMATED LOCATION: Showing {data.estimatedOverlay.vehicles.length} interpolated vehicle(s) on Route {data.leg.route} (dashed amber markers).
                      </span>
                    ) : (
                      <span>
                        Optional estimated feed unavailable ({data.estimatedOverlay.error}). Actual GTFS-RT GPS tracking remains unaffected.
                      </span>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* Ordered Route Stops List */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Route {data.routeData.route} Stops ({data.routeData.stops.length})
                </h3>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {data.routeData.shapeSource === 'mtc-geojson-snapped' ? 'Road-snapped shape' : 'GTFS stop path'}
                </span>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {data.routeData.stops.map((st, idx) => {
                  const isBoard = data.routeData.boardStopIndex === idx;
                  const isAlight = data.routeData.alightStopIndex === idx;
                  const inSegment =
                    data.routeData.boardStopIndex !== null &&
                    data.routeData.alightStopIndex !== null &&
                    idx > data.routeData.boardStopIndex &&
                    idx < data.routeData.alightStopIndex;

                  return (
                    <div
                      key={`${st.id}-${idx}`}
                      className={`px-4 py-2.5 flex items-center justify-between gap-3 text-xs ${
                        isBoard
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/25'
                          : isAlight
                            ? 'bg-rose-50/70 dark:bg-rose-950/25'
                            : inSegment
                              ? 'bg-blue-50/35 dark:bg-blue-950/15'
                              : ''
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            isBoard
                              ? 'bg-emerald-500 ring-2 ring-emerald-200 dark:ring-emerald-900'
                              : isAlight
                                ? 'bg-rose-500 ring-2 ring-rose-200 dark:ring-rose-900'
                                : inSegment
                                  ? 'bg-blue-500'
                                  : 'bg-slate-300 dark:bg-slate-600'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 dark:text-white truncate">
                            {idx + 1}. {st.name}
                          </p>
                          {(isBoard || isAlight) && (
                            <p
                              className={`text-[10px] font-mono font-bold uppercase ${
                                isBoard
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-rose-700 dark:text-rose-400'
                              }`}
                            >
                              {isBoard
                                ? `Board here${data.leg.boardAt ? ` · ${data.leg.boardAt}` : ''}`
                                : `Alight here${data.leg.arriveAt ? ` · ${data.leg.arriveAt}` : ''}`}
                            </p>
                          )}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                        +{st.minFromStart}m
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Right Column: Interactive Map */}
          <div className="lg:col-span-7 space-y-3 lg:sticky lg:top-20">
            <TransitMap
              heightClass="h-[520px] lg:h-[620px]"
              stops={mapPayload.stops}
              polylines={mapPayload.polylines}
              vehicles={mapVehicles}
              selectedVehicleId={selectedVehicleId}
              onSelectVehicle={(v) => setSelectedVehicleId(v.vehicleId)}
              userLocation={userGeo.lat && userGeo.lon ? { lat: userGeo.lat, lon: userGeo.lon } : null}
              fitPoints={mapPayload.fitPoints}
              fitKey={mapFitKey}
            />

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                  <span>Boarding stop</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" />
                  <span>Alighting stop</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-1 bg-blue-600 inline-block rounded" />
                  <span>Your journey segment</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Exact trip</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-blue-600" />
                  <span>Route vehicle</span>
                </span>
              </div>

              {data.routeData.mapUrl && (
                <a
                  href={data.routeData.mapUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Reclaim Chennai Map</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
