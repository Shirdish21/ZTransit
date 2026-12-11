import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bus, Clock, MapPin, Radio, Search } from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import { TransitMap, type MapPolylinePath, type MapStopPoint } from '../components/TransitMap';
import type { LiveBusVehicle, RouteDetailsResponse } from '../types/transit';

const SAMPLE_ROUTES = ['21G', '570', '18A', '47A', '102', '29C', '5C', 'M70'];

export function BusRoutesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { systemId } = useTransit();

  const [routeInput, setRouteInput] = useState(searchParams.get('route') || '21G');
  const [routeData, setRouteData] = useState<RouteDetailsResponse | null>(null);
  const [liveVehicles, setLiveVehicles] = useState<LiveBusVehicle[]>([]);
  const [activeDirIdx, setActiveDirIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRoute = async (routeNumber: string) => {
    const clean = routeNumber.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError(null);

    try {
      const [details, liveRes] = await Promise.all([
        transitApi.getRouteDetails(systemId, clean),
        systemId === 'mtc' || systemId === 'mapsv2'
          ? transitApi.getLiveVehicles({ system: systemId, route: clean, limit: 100 }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setRouteData(details);
      setActiveDirIdx(0);
      setLiveVehicles(liveRes?.vehicles || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch route details');
      setRouteData(null);
      setLiveVehicles([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const paramRoute = searchParams.get('route') || '21G';
    setRouteInput(paramRoute);
    loadRoute(paramRoute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!routeInput.trim()) return;
    setSearchParams({ route: routeInput.trim().toUpperCase() });
    loadRoute(routeInput);
  };

  const activeDir = routeData?.directions?.[activeDirIdx] ?? null;

  const mapConfig = useMemo(() => {
    if (!activeDir || activeDir.stops.length === 0) {
      return { stops: [] as MapStopPoint[], polylines: [] as MapPolylinePath[], fitPoints: [] as Array<[number, number]> };
    }
    const coords: Array<[number, number]> = activeDir.stops
      .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon))
      .map((s) => [s.lat, s.lon]);

    const stops: MapStopPoint[] = activeDir.stops.map((s, idx) => ({
      id: s.id,
      name: s.name,
      lat: s.lat,
      lon: s.lon,
      isHighlighted: idx === 0 || idx === activeDir.stops.length - 1,
      subtitle: `Stop #${idx + 1} · +${s.minFromStart} min from origin`,
      onClick: () => navigate(`/stops?stop=${encodeURIComponent(s.id)}&name=${encodeURIComponent(s.name)}`),
    }));

    const polylines: MapPolylinePath[] = [
      {
        id: `route-${routeData?.route}-${activeDirIdx}`,
        positions: coords,
        color: '#2563eb',
        weight: 4,
      },
    ];

    return { stops, polylines, fitPoints: coords };
  }, [activeDir, activeDirIdx, routeData?.route, navigate]);

  const hourlyEntries = useMemo(() => {
    if (!activeDir?.tripsByHour) return [];
    return Object.entries(activeDir.tripsByHour)
      .map(([h, count]) => ({ hour: Number(h), count: Number(count) }))
      .sort((a, b) => a.hour - b.hour);
  }, [activeDir]);

  const maxHourlyTrips = useMemo(
    () => Math.max(1, ...hourlyEntries.map((e) => e.count)),
    [hourlyEntries]
  );

  return (
    <div className="space-y-6">
      {/* Search Bar */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <label htmlFor="route-search-input" className="sr-only">
              Bus Route Number
            </label>
            <input
              id="route-search-input"
              type="text"
              value={routeInput}
              onChange={(e) => setRouteInput(e.target.value)}
              placeholder="Enter bus route number (e.g. 21G, 570, 18A, 102)"
              className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !routeInput.trim()}
            className="h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
            <span>{loading ? 'Searching...' : 'Search Route'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Quick Routes:</span>
          {SAMPLE_ROUTES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => {
                setRouteInput(r);
                setSearchParams({ route: r });
                loadRoute(r);
              }}
              className={`px-2.5 py-1 rounded-md border font-mono font-semibold transition-colors ${
                routeData?.route?.toUpperCase() === r
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && <div className="h-96 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />}

      {!loading && routeData && (
        <div className="space-y-6">
          {/* Route Overview Header & Direction Selector */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-11 px-3.5 rounded-lg bg-blue-600 text-white font-mono font-bold text-lg flex items-center justify-center">
                  {routeData.route}
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Route {routeData.route} Timetable &amp; Stop Sequence
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {routeData.directions.length} service direction{routeData.directions.length === 1 ? '' : 's'} ·{' '}
                    {liveVehicles.length} live GPS bus{liveVehicles.length === 1 ? '' : 'es'} currently tracked
                  </p>
                </div>
              </div>

              {liveVehicles.length > 0 && (
                <button
                  type="button"
                  onClick={() => navigate(`/live?route=${encodeURIComponent(routeData.route)}`)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Track {liveVehicles.length} Live Buses</span>
                </button>
              )}
            </div>

            {routeData.directions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {routeData.directions.map((dir, idx) => (
                  <button
                    key={`${dir.towards}-${idx}`}
                    type="button"
                    onClick={() => setActiveDirIdx(idx)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors text-left ${
                      idx === activeDirIdx
                        ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 border-slate-900 dark:border-slate-100'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    Towards {dir.towards} ({dir.stopsCount} stops)
                  </button>
                ))}
              </div>
            )}

            {activeDir && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Origin &rarr; Terminus</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white mt-0.5 truncate">
                    {activeDir.stops[0]?.name || '—'} &rarr; {activeDir.towards}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">First / Last Bus</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {activeDir.firstBus} – {activeDir.lastBus}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Scheduled Run Time</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {activeDir.runMinutes} min
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Trips Per Weekday</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {activeDir.tripsADay} trips
                  </p>
                </div>
              </div>
            )}
          </section>

          {/* Route Map + Stops Table */}
          {activeDir && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Ordered Stops ({activeDir.stops.length})
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Click stop for departures</span>
                </div>

                <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                  {activeDir.stops.map((stop, idx) => (
                    <button
                      key={`${stop.id}-${idx}`}
                      type="button"
                      onClick={() =>
                        navigate(`/stops?stop=${encodeURIComponent(stop.id)}&name=${encodeURIComponent(stop.name)}`)
                      }
                      className="w-full py-2.5 px-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-md flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-full bg-slate-100 dark:bg-slate-800 text-xs font-mono font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                            {stop.name}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{stop.id}</p>
                        </div>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                        +{stop.minFromStart}m
                      </span>
                    </button>
                  ))}
                </div>

                {hourlyEntries.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Trips by Hour of Day (Weekday)
                    </p>
                    <div className="flex items-end gap-1 h-20 pt-2">
                      {hourlyEntries.map((item) => (
                        <div key={item.hour} className="flex-1 flex flex-col items-center gap-1 group">
                          <div
                            title={`${item.hour}:00 — ${item.count} trips`}
                            style={{ height: `${Math.max(12, Math.round((item.count / maxHourlyTrips) * 56))}px` }}
                            className="w-full rounded-t bg-blue-600/85 dark:bg-blue-500/85"
                          />
                          <span className="text-[9px] font-mono text-slate-500 dark:text-slate-400">
                            {item.hour}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 space-y-3">
                <TransitMap
                  heightClass="h-[520px]"
                  stops={mapConfig.stops}
                  polylines={mapConfig.polylines}
                  vehicles={liveVehicles}
                  fitPoints={mapConfig.fitPoints}
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 px-1">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                    Polyline connects official GTFS stops in sequence
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Bus className="w-3.5 h-3.5" aria-hidden="true" />
                    Live GPS markers overlaid when buses are active on route {routeData.route}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
