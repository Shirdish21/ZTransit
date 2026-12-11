import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bus,
  Crosshair,
  MapPin,
  MessageSquare,
  Navigation,
  Radio,
  Search,
} from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import type { AlertFeature, FeedStatusSummary, StopPlace } from '../types/transit';

const QUICK_ROUTES = ['21G', '570', '18A', '47A', '102', '29C'];

export function HomePage() {
  const navigate = useNavigate();
  const { systemId, activeSystem, userGeo, requestUserLocation } = useTransit();

  const [fromQuery, setFromQuery] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [quickRouteQuery, setQuickRouteQuery] = useState('');

  const [liveStatus, setLiveStatus] = useState<FeedStatusSummary | null>(null);
  const [liveStatusError, setLiveStatusError] = useState<string | null>(null);
  const [nearbyStops, setNearbyStops] = useState<StopPlace[]>([]);
  const [nearbyCenterLabel, setNearbyCenterLabel] = useState<string>('M.G.R. Chennai Central (Default)');
  const [nearbyLoading, setNearbyLoading] = useState(true);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<AlertFeature[]>([]);

  useEffect(() => {
    let active = true;
    transitApi
      .getLiveStatus()
      .then((res) => {
        if (active) {
          setLiveStatus(res);
          setLiveStatusError(null);
        }
      })
      .catch((err) => {
        if (active) setLiveStatusError(err instanceof Error ? err.message : 'Unable to fetch live feed status');
      });

    transitApi
      .getAlerts(systemId, 3)
      .then((res) => {
        if (active && Array.isArray(res.features)) {
          setAlerts(res.features.slice(0, 3));
        }
      })
      .catch(() => {
        // Optional alerts preview
      });

    return () => {
      active = false;
    };
  }, [systemId]);

  useEffect(() => {
    let active = true;
    const lat = userGeo.lat ?? 13.0827;
    const lon = userGeo.lon ?? 80.2707;
    setNearbyCenterLabel(
      userGeo.lat !== null ? `Near your GPS (${lat.toFixed(4)}, ${lon.toFixed(4)})` : 'M.G.R. Chennai Central Area'
    );
    setNearbyLoading(true);
    setNearbyError(null);

    transitApi
      .getNearbyStops(systemId, lat, lon, 6)
      .then((res) => {
        if (active) {
          setNearbyStops(res.stops || []);
          if (res.near?.landmark && userGeo.lat === null) {
            setNearbyCenterLabel(`Near ${res.near.landmark}`);
          }
        }
      })
      .catch((err) => {
        if (active) setNearbyError(err instanceof Error ? err.message : 'Unable to load nearby stops');
      })
      .finally(() => {
        if (active) setNearbyLoading(false);
      });

    return () => {
      active = false;
    };
  }, [systemId, userGeo.lat, userGeo.lon]);

  const handleUseCurrentLocation = async () => {
    const coords = await requestUserLocation();
    if (coords) {
      setFromQuery(`${coords.lat},${coords.lon}`);
    }
  };

  const handlePlanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromQuery.trim() || !toQuery.trim()) return;
    navigate(`/plan?from=${encodeURIComponent(fromQuery.trim())}&to=${encodeURIComponent(toQuery.trim())}`);
  };

  const handleQuickRouteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickRouteQuery.trim()) return;
    navigate(`/routes?route=${encodeURIComponent(quickRouteQuery.trim().toUpperCase())}`);
  };

  const systemLabel = activeSystem?.name || (systemId === 'mtc' ? 'Chennai MTC' : systemId.toUpperCase());

  return (
    <div className="space-y-8">
      {/* Primary Journey Search Hero Panel */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <span>{systemLabel}</span>
              <span aria-hidden="true">·</span>
              <span>Real-Time Transit &amp; Timetable Search</span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
              Plan your public bus journey across Chennai
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
              Search live MTC bus routes, inspect stop departures, track real GPS positions on the map, or ask the grounded AI assistant for step-by-step directions.
            </p>
          </div>

          <form onSubmit={handlePlanSubmit} className="mt-6 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="home-from" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Origin
                  </label>
                  <button
                    type="button"
                    onClick={handleUseCurrentLocation}
                    disabled={userGeo.loading}
                    className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{userGeo.loading ? 'Locating...' : 'Use GPS'}</span>
                  </button>
                </div>
                <input
                  id="home-from"
                  type="text"
                  value={fromQuery}
                  onChange={(e) => setFromQuery(e.target.value)}
                  placeholder="e.g. Tambaram or Guindy"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="home-to" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Destination
                </label>
                <input
                  id="home-to"
                  type="text"
                  value={toQuery}
                  onChange={(e) => setToQuery(e.target.value)}
                  placeholder="e.g. Chennai Central or Adyar"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {userGeo.error && (
              <p className="text-xs text-amber-700 dark:text-amber-400">{userGeo.error}</p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={!fromQuery.trim() || !toQuery.trim()}
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Navigation className="w-4 h-4" aria-hidden="true" />
                <span>Find Bus Journeys</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/plan?from=Tambaram&to=Chennai%20Central')}
                className="inline-flex items-center gap-1.5 h-11 px-4 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Sample: Tambaram to Central</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>

        {/* Live Tracking Status & AI Entry Card */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex-1 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Chennai MTC Live Telemetry (mapsv2)
                </p>
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-0.5">
                  GTFS-Realtime Feed Status
                </h3>
              </div>
              {liveStatus ? (
                <span
                  className={`text-xs font-semibold px-2.5 py-1 rounded-md border ${
                    liveStatus.healthy
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                  }`}
                >
                  {liveStatus.healthy ? 'Feed Healthy' : 'Feed Degraded'}
                </span>
              ) : null}
            </div>

            {liveStatusError ? (
              <p className="text-sm text-red-600 dark:text-red-400 my-4">{liveStatusError}</p>
            ) : liveStatus ? (
              <div className="grid grid-cols-3 gap-4 my-5 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Active Vehicles</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {typeof liveStatus.vehiclesCount === 'number' ? liveStatus.vehiclesCount.toLocaleString() : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">On Active Trip</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {typeof liveStatus.onRouteCount === 'number' ? liveStatus.onRouteCount.toLocaleString() : '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Newest GPS Fix</p>
                  <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                    {liveStatus.newestFixAgeSeconds !== null && liveStatus.newestFixAgeSeconds !== undefined
                      ? `${liveStatus.newestFixAgeSeconds}s`
                      : 'N/A'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="my-5 h-16 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
            )}

            <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <span className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                {liveStatus?.generatedIso
                  ? `Updated ${new Date(liveStatus.generatedIso).toLocaleTimeString()}`
                  : 'Checking feed...'}
              </span>
              <button
                type="button"
                onClick={() => navigate('/live')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Open Live Map</span>
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                AI Travel Assistant
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Ask natural-language transit questions grounded in live MTC routes and timetables.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/assistant')}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-4 h-4" aria-hidden="true" />
              <span>Ask Assistant</span>
            </button>
          </div>
        </div>
      </section>

      {/* Quick Route Search + Nearby Stops */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Quick Route Lookup */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Quick Route Search</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Inspect route stops, frequency, and live buses
            </p>
          </div>

          <form onSubmit={handleQuickRouteSubmit} className="flex gap-2">
            <label htmlFor="quick-route-input" className="sr-only">
              Route Number
            </label>
            <input
              id="quick-route-input"
              type="text"
              value={quickRouteQuery}
              onChange={(e) => setQuickRouteQuery(e.target.value)}
              placeholder="Route e.g. 21G, 570"
              className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Lookup</span>
            </button>
          </form>

          <div className="space-y-2 pt-1">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Popular Chennai MTC Routes</p>
            <div className="flex flex-wrap gap-2">
              {QUICK_ROUTES.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => navigate(`/routes?route=${encodeURIComponent(r)}`)}
                  className="px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-blue-500 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200 transition-colors"
                >
                  {r}
                </button>
              ))}
            </div>
          </div>

          {alerts.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                  Active Service Alerts
                </span>
                <button
                  type="button"
                  onClick={() => navigate('/about')}
                  className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
                >
                  View all
                </button>
              </div>
              {alerts.map((alert, i) => (
                <div
                  key={alert.properties?.id || i}
                  className="p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-900/60 text-xs space-y-1"
                >
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {alert.properties?.place || alert.properties?.type || 'Service Notice'}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 line-clamp-2">
                    {alert.properties?.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Nearby Stops Table */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Nearby Bus Stops</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{nearbyCenterLabel}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => requestUserLocation()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Refresh GPS</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/stops')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                <span>All Stops</span>
              </button>
            </div>
          </div>

          {nearbyLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-12 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ))}
            </div>
          ) : nearbyError ? (
            <div className="p-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
              {nearbyError}
            </div>
          ) : nearbyStops.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-6 text-center">
              No nearby stops returned for this coordinate in the selected network.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 pr-4">Stop Name</th>
                    <th className="py-2.5 pr-4">Serving Routes</th>
                    <th className="py-2.5 pr-4 text-right">Walk Distance</th>
                    <th className="py-2.5 text-right">Departures</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {nearbyStops.map((stop, idx) => (
                    <tr
                      key={`${stop.stopIds[0] || stop.name}-${idx}`}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{stop.name}</div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {stop.stopIds.join(', ') || `${stop.lat.toFixed(4)}, ${stop.lon.toFixed(4)}`}
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="text-xs text-slate-600 dark:text-slate-300 max-w-xs truncate">
                          {stop.routes && stop.routes.length > 0
                            ? `${stop.routes.slice(0, 6).join(' · ')}${
                                stop.routesCount && stop.routesCount > 6 ? ` (+${stop.routesCount - 6} more)` : ''
                              }`
                            : 'Click to inspect departures'}
                        </div>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono tabular-nums text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {stop.walkMeters !== undefined ? `${stop.walkMeters} m` : '—'}
                        {stop.walkMinutes !== undefined ? ` · ${stop.walkMinutes} min` : ''}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/stops?stop=${encodeURIComponent(stop.stopIds[0] || stop.name)}&name=${encodeURIComponent(stop.name)}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                        >
                          <Bus className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Timetable</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
