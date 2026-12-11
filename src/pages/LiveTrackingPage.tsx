import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertCircle, Clock, Pause, Play, Radio, RefreshCw, Search } from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import { TransitMap } from '../components/TransitMap';
import type { FeedStatusSummary, LiveBusVehicle, TripUpdateItem } from '../types/transit';

const POLL_INTERVAL_MS = 12000;

function formatAge(sec: number | null): string {
  if (sec === null) return 'Unknown';
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m ${s}s ago`;
}

export function LiveTrackingPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { systemId, userGeo } = useTransit();

  const [routeFilter, setRouteFilter] = useState(searchParams.get('route') || '');
  const [vehicleSearch, setVehicleSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState('all');
  const [includeStale, setIncludeStale] = useState(false);
  const [showEstimated, setShowEstimated] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);

  const [feedStatus, setFeedStatus] = useState<FeedStatusSummary | null>(null);
  const [actualVehicles, setActualVehicles] = useState<LiveBusVehicle[]>([]);
  const [estimatedVehicles, setEstimatedVehicles] = useState<LiveBusVehicle[]>([]);
  const [counts, setCounts] = useState({ total: 0, fresh: 0, aging: 0, stale: 0 });
  const [feedTsIso, setFeedTsIso] = useState<string | null>(null);

  const [selectedVehicle, setSelectedVehicle] = useState<LiveBusVehicle | null>(null);
  const [tripUpdates, setTripUpdates] = useState<TripUpdateItem[]>([]);
  const [updatesLoading, setUpdatesLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [estimatedLoading, setEstimatedLoading] = useState(false);
  const [estimatedNotice, setEstimatedNotice] = useState<string | null>(null);
  const [lastPolledAt, setLastPolledAt] = useState<string | null>(null);

  const isChennaiMtc = systemId === 'mtc' || systemId === 'mapsv2';

  const fetchActualLive = useCallback(async () => {
    setError(null);
    try {
      const [statusRes, vehiclesRes] = await Promise.all([
        isChennaiMtc ? transitApi.getLiveStatus().catch(() => null) : Promise.resolve(null),
        transitApi.getLiveVehicles({
          system: systemId,
          route: routeFilter.trim() || undefined,
          vehicle: vehicleSearch.trim() || undefined,
          includeStale,
          service: serviceFilter,
          limit: routeFilter.trim() || vehicleSearch.trim() ? 300 : 250,
        }),
      ]);

      if (statusRes) setFeedStatus(statusRes);

      if (vehiclesRes.isMultiSystemFallback && Array.isArray(vehiclesRes.buses)) {
        const mapped: LiveBusVehicle[] = vehiclesRes.buses.map((b) => ({
          vehicleId: String(b.bus ?? ''),
          label: String(b.bus ?? ''),
          lat: Number(b.lat),
          lon: Number(b.lon),
          bearing: typeof b.bearing === 'number' ? b.bearing : null,
          speedMps: null,
          routeId: typeof b.route_id === 'string' ? b.route_id : null,
          routeNumber: typeof b.route === 'string' ? b.route : null,
          tripId: typeof b.trip_id === 'string' ? b.trip_id : null,
          workingId: null,
          currentStatus: typeof b.status === 'string' ? b.status : null,
          currentStopSequence: null,
          stopId: null,
          fixTimestamp: null,
          fixTimestampIso: null,
          fixAgeSeconds: typeof b.fix_age_s === 'number' ? b.fix_age_s : null,
          freshness:
            typeof b.fix_age_s === 'number'
              ? b.fix_age_s <= 180
                ? 'fresh'
                : b.fix_age_s <= 600
                  ? 'aging'
                  : 'stale'
              : 'unknown',
          isEstimated: false,
          locationLabel: 'ACTUAL GPS',
          serviceClass: typeof b.service === 'string' ? b.service : null,
          ac: Boolean(b.ac),
          electric: Boolean(b.electric),
          lowFloor: Boolean(b.low_floor),
          depot: null,
          operator: null,
          vehicleStatus: null,
          nextStop: null,
          nextStopEtaSeconds: null,
          nextStopAt: null,
          tripState: null,
        }));
        setActualVehicles(mapped);
        setCounts({ total: mapped.length, fresh: mapped.length, aging: 0, stale: 0 });
      } else {
        setActualVehicles(vehiclesRes.vehicles || []);
        setCounts({
          total: vehiclesRes.totalFeedVehicles ?? 0,
          fresh: vehiclesRes.freshCount ?? 0,
          aging: vehiclesRes.agingCount ?? 0,
          stale: vehiclesRes.staleCount ?? 0,
        });
        setFeedTsIso(vehiclesRes.feedTimestampIso || null);
      }

      setLastPolledAt(new Date().toLocaleTimeString());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch live vehicle telemetry');
    } finally {
      setLoading(false);
    }
  }, [isChennaiMtc, systemId, routeFilter, vehicleSearch, includeStale, serviceFilter]);

  const fetchEstimatedOverlay = useCallback(async () => {
    if (!isChennaiMtc || !showEstimated) {
      setEstimatedVehicles([]);
      setEstimatedNotice(null);
      setEstimatedLoading(false);
      return;
    }

    setEstimatedLoading(true);
    setEstimatedNotice(null);
    const res = await transitApi.getEstimatedVehicles({
      route: routeFilter.trim() || undefined,
      limit: 200,
    });

    if (res.available) {
      setEstimatedVehicles(res.vehicles);
      setEstimatedNotice(null);
    } else {
      setEstimatedVehicles([]);
      setEstimatedNotice(
        res.unavailableReason ||
          'Estimated location feed (now.json) is temporarily unavailable. Actual GPS positions continue normally.'
      );
    }
    setEstimatedLoading(false);
  }, [isChennaiMtc, showEstimated, routeFilter]);

  useEffect(() => {
    setLoading(true);
    fetchActualLive();
  }, [fetchActualLive]);

  // Fetch optional estimated overlay only when toggled on or route filter changes (never on 12s poll)
  useEffect(() => {
    fetchEstimatedOverlay();
  }, [fetchEstimatedOverlay]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchActualLive();
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchActualLive]);

  const handleSelectVehicle = async (vehicle: LiveBusVehicle) => {
    setSelectedVehicle(vehicle);
    if (!isChennaiMtc) return;
    setUpdatesLoading(true);
    try {
      const res = await transitApi.getTripUpdates({
        vehicle: vehicle.vehicleId,
        limit: 5,
      });
      setTripUpdates(res.updates || []);
    } catch {
      setTripUpdates([]);
    } finally {
      setUpdatesLoading(false);
    }
  };

  const displayedVehicles = useMemo(() => {
    if (showEstimated && isChennaiMtc) {
      return [...actualVehicles, ...estimatedVehicles];
    }
    return actualVehicles;
  }, [actualVehicles, estimatedVehicles, showEstimated, isChennaiMtc]);

  const fitPoints = useMemo(() => {
    if (routeFilter.trim() && actualVehicles.length > 0) {
      return actualVehicles.slice(0, 40).map((v) => [v.lat, v.lon] as [number, number]);
    }
    return undefined;
  }, [routeFilter, actualVehicles]);

  const handleApplyFilter = (e: React.FormEvent) => {
    e.preventDefault();
    if (routeFilter.trim()) {
      setSearchParams({ route: routeFilter.trim().toUpperCase() });
    } else {
      setSearchParams({});
    }
    fetchActualLive();
  };

  return (
    <div className="space-y-5">
      {/* Feed Health Status Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {isChennaiMtc ? 'Chennai MTC Live GTFS-Realtime (mapsv2)' : `Live Buses (${systemId})`}
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              {feedStatus
                ? `Feed ${feedStatus.healthy ? 'Healthy' : 'Degraded'} · ${feedStatus.vehiclesCount} vehicles · ${feedStatus.onRouteCount} on active route · Newest fix ${feedStatus.newestFixAgeSeconds ?? '?'}s`
                : 'Loading feed health...'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="font-mono text-slate-500 dark:text-slate-400">
            {lastPolledAt ? `Polled ${lastPolledAt}` : ''}
          </span>
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium whitespace-nowrap shrink-0 ${
              autoRefresh
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            {autoRefresh ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{autoRefresh ? 'Auto-Poll 12s' : 'Paused'}</span>
          </button>
          <button
            type="button"
            onClick={() => fetchActualLive()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {/* Filters Toolbar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <form onSubmit={handleApplyFilter} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <input
            type="text"
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
            placeholder="Filter route (e.g. 21G, 570)"
            aria-label="Filter by route number"
            className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <input
            type="text"
            value={vehicleSearch}
            onChange={(e) => setVehicleSearch(e.target.value)}
            placeholder="Bus reg (e.g. K0483)"
            aria-label="Filter by vehicle registration"
            className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
          />
          <select
            value={serviceFilter}
            onChange={(e) => setServiceFilter(e.target.value)}
            aria-label="Filter by service type"
            className="h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
          >
            <option value="all">All Bus Classes</option>
            <option value="ac">AC Buses Only</option>
            <option value="electric">Electric Buses</option>
            <option value="low_floor">Low-Floor Accessible</option>
            <option value="deluxe">Deluxe Service</option>
          </select>

          <button
            type="submit"
            className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Apply Filters</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setRouteFilter('');
              setVehicleSearch('');
              setServiceFilter('all');
              setSearchParams({});
            }}
            className="h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Clear Filters
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={includeStale}
                onChange={(e) => setIncludeStale(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
              />
              <span>Include stale GPS fixes (&gt;10m old)</span>
            </label>

            {isChennaiMtc && (
              <label className="inline-flex items-center gap-2 cursor-pointer text-amber-800 dark:text-amber-300 font-medium">
                <input
                  type="checkbox"
                  checked={showEstimated}
                  onChange={(e) => setShowEstimated(e.target.checked)}
                  className="rounded border-amber-400 text-amber-600 focus:ring-amber-600"
                />
                <span>Overlay ESTIMATED LOCATION (now.json)</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400">● Fresh &le;3m: {counts.fresh}</span>
            <span className="text-amber-700 dark:text-amber-400">● Aging 3–10m: {counts.aging}</span>
            <span className="text-slate-500">● Stale &gt;10m: {counts.stale}</span>
          </div>
        </div>

        {showEstimated && isChennaiMtc && (
          <div className="p-3 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2 flex-1 min-w-[220px]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                {estimatedLoading ? (
                  <span>Loading optional estimated positions from <code className="font-mono">live/now.json</code> (actual GPS remains active)...</span>
                ) : estimatedNotice ? (
                  <span>
                    <strong>Estimated overlay temporarily unavailable:</strong> {estimatedNotice}
                  </span>
                ) : (
                  <span>
                    <strong>ESTIMATED LOCATION active ({estimatedVehicles.length} markers):</strong> Dashed amber markers come from{' '}
                    <code className="font-mono">live/now.json</code> and represent route-interpolated estimates between GPS fixes, not raw GPS positions.
                  </span>
                )}
              </div>
            </div>
            {estimatedNotice && !estimatedLoading && (
              <button
                type="button"
                onClick={() => fetchEstimatedOverlay()}
                className="px-3 py-1.5 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 whitespace-nowrap shrink-0"
              >
                Retry Estimated Overlay
              </button>
            )}
          </div>
        )}
      </section>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Main Map & Inspector Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          {loading && actualVehicles.length === 0 ? (
            <div className="h-[540px] rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ) : (
            <TransitMap
              heightClass="h-[540px]"
              vehicles={displayedVehicles}
              selectedVehicleId={selectedVehicle?.vehicleId || null}
              onSelectVehicle={handleSelectVehicle}
              userLocation={userGeo.lat && userGeo.lon ? { lat: userGeo.lat, lon: userGeo.lon } : null}
              fitPoints={fitPoints}
            />
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            Showing {actualVehicles.length} actual GPS buses
            {showEstimated ? ` + ${estimatedVehicles.length} estimated markers` : ''} (capped at 250–300 markers for map responsiveness; filter by route number to inspect all buses on a route).
          </p>
        </div>

        {/* Selected Vehicle Inspector + List */}
        <div className="lg:col-span-4 space-y-4">
          {selectedVehicle ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span
                    className={`text-[11px] font-mono font-semibold ${
                      selectedVehicle.isEstimated
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {selectedVehicle.locationLabel} · {selectedVehicle.freshness.toUpperCase()}
                  </span>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                    Bus {selectedVehicle.vehicleId} — Route {selectedVehicle.routeNumber || selectedVehicle.routeId || 'N/A'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedVehicle(null)}
                  className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-100 dark:border-slate-800 py-3">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Last GPS Fix</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {formatAge(selectedVehicle.fixAgeSeconds)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Fix Timestamp</span>
                  <span className="font-mono text-slate-900 dark:text-white">
                    {selectedVehicle.fixTimestampIso
                      ? new Date(selectedVehicle.fixTimestampIso).toLocaleTimeString()
                      : '—'}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Service Class</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {[
                      selectedVehicle.serviceClass || 'Standard',
                      selectedVehicle.ac ? 'AC' : null,
                      selectedVehicle.electric ? 'Electric' : null,
                      selectedVehicle.lowFloor ? 'Low-Floor' : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block">Status / Next Stop</span>
                  <span className="font-medium text-slate-900 dark:text-white">
                    {selectedVehicle.nextStop || selectedVehicle.currentStatus || 'In Service'}
                  </span>
                </div>
              </div>

              {selectedVehicle.tripId && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 break-all">
                  Trip ID: {selectedVehicle.tripId}
                </p>
              )}

              {/* Predicted Stop Arrivals from GTFS-RT TripUpdates */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>GTFS-RT Predicted Stop Arrivals</span>
                </h4>
                {updatesLoading ? (
                  <div className="h-20 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
                ) : tripUpdates.length === 0 || tripUpdates[0].stopTimeUpdates.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No active stop-time predictions published for this vehicle right now.
                  </p>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {tripUpdates[0].stopTimeUpdates.slice(0, 10).map((stu, i) => (
                      <div key={i} className="py-2 flex items-center justify-between gap-2">
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          Stop {stu.stopId || `#${stu.stopSequence}`}
                        </span>
                        <div className="font-mono tabular-nums text-right">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {stu.arrivalTimeIso
                              ? new Date(stu.arrivalTimeIso).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : '—'}
                          </span>
                          {stu.arrivalDelaySec !== null && (
                            <span className="text-slate-500 dark:text-slate-400 ml-1.5">
                              ({stu.arrivalDelaySec >= 0 ? '+' : ''}
                              {Math.round(stu.arrivalDelaySec / 60)}m)
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Tracked Vehicles ({actualVehicles.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select any bus marker on the map or below to inspect its GPS fix age and GTFS-RT arrival predictions.
              </p>
              <div className="max-h-[410px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {actualVehicles.slice(0, 40).map((v) => (
                  <button
                    key={v.vehicleId}
                    type="button"
                    onClick={() => handleSelectVehicle(v)}
                    className="w-full py-2.5 px-1 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {v.routeNumber || v.routeId || '—'}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 ml-2 font-mono">{v.vehicleId}</span>
                      {v.electric && <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">EV</span>}
                      {v.ac && <span className="ml-1.5 text-blue-600 dark:text-blue-400">AC</span>}
                    </div>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {formatAge(v.fixAgeSeconds)}
                    </span>
                  </button>
                ))}
                {actualVehicles.length === 0 && !loading && (
                  <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No active buses matched your filter criteria.
                  </p>
                )}
              </div>
            </div>
          )}

          {feedTsIso && (
            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 px-1">
              GTFS-RT Feed Timestamp: {new Date(feedTsIso).toLocaleString()}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
