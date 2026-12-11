import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Bus, Clock, Crosshair, MapPin, RefreshCw, Search } from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import { TransitMap } from '../components/TransitMap';
import type { DeparturesResponse, StopPlace } from '../types/transit';

export function BusStopsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { systemId, requestUserLocation } = useTransit();

  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<StopPlace[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedStop, setSelectedStop] = useState<string>(searchParams.get('stop') || 'Tambaram');
  const [departures, setDepartures] = useState<DeparturesResponse | null>(null);
  const [depLoading, setDepLoading] = useState(false);
  const [depError, setDepError] = useState<string | null>(null);
  const [routeFilter, setRouteFilter] = useState('');

  const loadDepartures = async (stopKey: string, filterRoute?: string) => {
    if (!stopKey.trim()) return;
    setDepLoading(true);
    setDepError(null);
    try {
      const res = await transitApi.getDepartures(systemId, stopKey.trim(), {
        route: filterRoute?.trim() || undefined,
        windowMin: 90,
        limit: 30,
      });
      setDepartures(res);
    } catch (err) {
      setDepError(err instanceof Error ? err.message : 'Unable to load stop departures');
      setDepartures(null);
    } finally {
      setDepLoading(false);
    }
  };

  useEffect(() => {
    const paramStop = searchParams.get('stop') || 'Tambaram';
    setSelectedStop(paramStop);
    loadDepartures(paramStop, routeFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await transitApi.searchStops(systemId, query.trim(), 20);
      setSearchResults(res.places || []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Stop search failed');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleFindNearby = async () => {
    const coords = await requestUserLocation();
    if (!coords) return;
    setSearchLoading(true);
    setSearchError(null);
    try {
      const res = await transitApi.getNearbyStops(systemId, coords.lat, coords.lon, 15);
      setSearchResults(res.stops || []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Nearby stops lookup failed');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSelectStop = (stopKey: string, name?: string) => {
    setSelectedStop(stopKey);
    setSearchParams({ stop: stopKey, ...(name ? { name } : {}) });
    loadDepartures(stopKey, routeFilter);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Search & Results */}
      <div className="lg:col-span-5 space-y-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Find Bus Stops</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Search by stop or landmark name, or locate stops near your GPS
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <label htmlFor="stop-search-input" className="sr-only">
              Bus Stop Name
            </label>
            <input
              id="stop-search-input"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Adyar, Guindy, Koyambedu"
              className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={searchLoading || query.trim().length < 2}
              className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Search</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleFindNearby}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Crosshair className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Nearby Stops (GPS)</span>
            </button>

            <div className="flex gap-2 text-xs">
              {['Tambaram', 'Guindy', 'Koyambedu'].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleSelectStop(preset)}
                  className="text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {searchError && (
            <p className="text-xs text-red-600 dark:text-red-400">{searchError}</p>
          )}

          {searchLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : searchResults.length > 0 ? (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800 pt-2">
              {searchResults.map((place, idx) => {
                const stopKey = place.stopIds[0] || place.name;
                return (
                  <button
                    key={`${stopKey}-${idx}`}
                    type="button"
                    onClick={() => handleSelectStop(stopKey, place.name)}
                    className="w-full py-2.5 px-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-md transition-colors flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {place.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {place.kind}
                        {place.stopIds.length > 0 ? ` · ${place.stopIds.join(', ')}` : ''}
                        {place.walkMeters !== undefined ? ` · ${place.walkMeters}m walk` : ''}
                      </p>
                    </div>
                    {place.tripsADay !== undefined && (
                      <span className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
                        {place.tripsADay}/day
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {/* Right Column: Stop Map + Live & Scheduled Departures */}
      <div className="lg:col-span-7 space-y-5">
        {depError && (
          <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
            {depError}
          </div>
        )}

        {depLoading ? (
          <div className="h-96 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        ) : departures ? (
          <>
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="font-mono">{departures.stop.stopIds.join(', ') || 'Landmark Cluster'}</span>
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1">
                    {departures.stop.name}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Window {departures.timeWindow.from} – {departures.timeWindow.to} ({departures.timeWindow.timezone})
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={routeFilter}
                    onChange={(e) => setRouteFilter(e.target.value)}
                    placeholder="Filter route..."
                    className="h-9 w-28 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => loadDepartures(selectedStop, routeFilter)}
                    className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Refresh</span>
                  </button>
                </div>
              </div>

              {Number.isFinite(departures.stop.lat) && Number.isFinite(departures.stop.lon) && (
                <TransitMap
                  heightClass="h-[240px]"
                  center={[departures.stop.lat, departures.stop.lon]}
                  zoom={15}
                  stops={[
                    {
                      name: departures.stop.name,
                      lat: departures.stop.lat,
                      lon: departures.stop.lon,
                      isHighlighted: true,
                      subtitle: `Stop IDs: ${departures.stop.stopIds.join(', ')}`,
                    },
                  ]}
                  fitPoints={[[departures.stop.lat, departures.stop.lon]]}
                />
              )}

              {/* Serving Routes Summary */}
              {departures.scheduledRoutesSummary.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Routes Serving This Stop
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {departures.scheduledRoutesSummary.slice(0, 18).map((r, i) => (
                      <button
                        key={`${r.route}-${i}`}
                        type="button"
                        onClick={() => navigate(`/routes?route=${encodeURIComponent(r.route)}`)}
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-blue-500 text-xs font-mono font-semibold"
                        title={`Towards ${r.towards}${r.everyMin ? ` (every ~${r.everyMin} min)` : ''}`}
                      >
                        {r.route}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Live Predicted Departures */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Live Predicted Arrivals ({departures.liveDepartures.length})
                </h3>
                {departures.liveFeedAgeSeconds !== null && departures.liveFeedAgeSeconds !== undefined && (
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    Feed age: {departures.liveFeedAgeSeconds}s
                  </span>
                )}
              </div>

              {departures.liveDepartures.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                  No live GTFS-Realtime bus predictions available for this stop right now. See scheduled weekday timetable below.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2 pr-3">Route</th>
                        <th className="py-2 pr-3">Towards</th>
                        <th className="py-2 pr-3">Vehicle</th>
                        <th className="py-2 pr-3 text-right">Predicted</th>
                        <th className="py-2 text-right">Delay</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {departures.liveDepartures.map((d, idx) => (
                        <tr key={`${d.route}-${d.busId}-${idx}`}>
                          <td className="py-2.5 pr-3 font-mono font-bold text-blue-600 dark:text-blue-400">
                            <button
                              type="button"
                              onClick={() => navigate(`/routes?route=${encodeURIComponent(d.route)}`)}
                              className="hover:underline"
                            >
                              {d.route}
                            </button>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-slate-700 dark:text-slate-300">
                            <div>{d.towards}</div>
                            {(d.service || d.electric || d.ac) && (
                              <div className="text-[11px] text-slate-500">
                                {[d.service, d.ac ? 'AC' : null, d.electric ? 'Electric' : null]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-xs text-slate-600 dark:text-slate-400">
                            {d.busId || '—'}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-xs font-semibold">
                            {d.time}
                            {d.inMin !== null && d.inMin !== undefined && (
                              <span className="text-slate-500 dark:text-slate-400">
                                {d.inMin <= 0 ? ' (Due)' : ` (in ${d.inMin}m)`}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-xs">
                            {d.delayMin !== null && d.delayMin !== undefined ? (
                              <span
                                className={
                                  d.delayMin > 3
                                    ? 'text-red-600 dark:text-red-400'
                                    : d.delayMin < 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-600 dark:text-slate-300'
                                }
                              >
                                {d.delayMin > 0 ? `+${d.delayMin}m` : `${d.delayMin}m`}
                              </span>
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Weekday Timetable Departures */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                  <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
                  <span>Scheduled Timetable ({departures.scheduledDepartures.length})</span>
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">Weekday GTFS schedule</span>
              </div>

              {departures.scheduledDepartures.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                  No scheduled departures in this time window.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {departures.scheduledDepartures.slice(0, 16).map((d, idx) => (
                    <div
                      key={`${d.route}-${d.time}-${idx}`}
                      className="p-3 rounded-lg border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Bus className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
                          <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                            {d.route}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          Towards {d.towards}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-sm tabular-nums text-slate-900 dark:text-white shrink-0">
                        {d.time}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
