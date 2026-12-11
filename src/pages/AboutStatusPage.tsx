import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import type { AlertFeature, FeedStatusSummary, TransitSystem } from '../types/transit';

export function AboutStatusPage() {
  const { systemId, systems } = useTransit();

  const [health, setHealth] = useState<{
    service: string;
    status: string;
    timestamp: string;
    geminiConfigured: boolean;
    lastLiveUpdateIso: string | null;
  } | null>(null);
  const [liveStatus, setLiveStatus] = useState<FeedStatusSummary | null>(null);
  const [alerts, setAlerts] = useState<AlertFeature[]>([]);
  const [systemFilter, setSystemFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = async () => {
    setLoading(true);
    setError(null);
    const healthPromise = transitApi
      .getHealth()
      .then((h) => setHealth(h))
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load API health status');
      });

    const livePromise = transitApi
      .getLiveStatus()
      .then((ls) => setLiveStatus(ls))
      .catch(() => setLiveStatus(null));

    const alertsPromise = transitApi
      .getAlerts(systemId, 10)
      .then((al) => setAlerts(al?.features || []))
      .catch(() => setAlerts([]));

    await Promise.all([healthPromise, livePromise, alertsPromise]);
    setLoading(false);
  };

  useEffect(() => {
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [systemId]);

  const filteredSystems: TransitSystem[] = systems.filter((s) => {
    if (!systemFilter.trim()) return true;
    const q = systemFilter.toLowerCase();
    return (
      s.name.toLowerCase().includes(q) ||
      s.city.toLowerCase().includes(q) ||
      s.state.toLowerCase().includes(q) ||
      s.id.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Overview + Live Connection Health */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            About ZTransit – Public Transport Assistant
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            ZTransit is a full-stack real-time public transport assistant built for Z3Connect. It prioritizes Chennai Metropolitan Transport Corporation (MTC) operations while supporting expandable city networks across India through Reclaim City&apos;s open GTFS and GTFS-Realtime APIs.
          </p>
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Static GTFS Feed ID:</strong>{' '}
              <code className="font-mono">mtc</code> (Chennai MTC)
            </p>
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Live GTFS-RT Network ID:</strong>{' '}
              <code className="font-mono">mapsv2</code> (Chennai MTC)
            </p>
            <p>
              <strong className="text-slate-800 dark:text-slate-200">Data Attribution:</strong>{' '}
              Reclaim City / Reclaim Chennai (maps.reclaim.city), OpenStreetMap &amp; Nominatim contributors, Google Gemini API.
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              API &amp; Feed Connection Status
            </h3>
            <button
              type="button"
              onClick={loadStatus}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Verify Connections</span>
            </button>
          </div>

          {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-300">ZTransit Backend Server</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {health?.status === 'ok' ? 'Connected' : 'Checking...'}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-300">Reclaim City Transit API v1</span>
              <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {systems.length > 0 ? `Connected (${systems.length} networks)` : 'Checking...'}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-300">Chennai MTC GTFS-RT Feed (mapsv2)</span>
              <span
                className={`font-mono font-semibold ${
                  liveStatus?.healthy
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {liveStatus
                  ? `${liveStatus.healthy ? 'Healthy' : 'Degraded'} · ${liveStatus.vehiclesCount} buses`
                  : 'Unavailable'}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-300">Server-Side Gemini AI Assistant</span>
              <span
                className={`font-mono font-semibold ${
                  health?.geminiConfigured
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {health ? (health.geminiConfigured ? 'API Key Configured' : 'API Key Missing') : 'Checking...'}
              </span>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <span className="text-slate-600 dark:text-slate-300">Last Successful Live Feed Sync</span>
              <span className="font-mono text-slate-700 dark:text-slate-300">
                {liveStatus?.checkedAtIso
                  ? new Date(liveStatus.checkedAtIso).toLocaleString()
                  : health?.lastLiveUpdateIso
                    ? new Date(health.lastLiveUpdateIso).toLocaleString()
                    : '—'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Active Service & Traffic Alerts */}
      {alerts.length > 0 && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Active Service &amp; Traffic Alerts ({alerts.length})
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {alerts.map((a, idx) => (
              <div
                key={a.properties?.id || idx}
                className="p-4 rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 text-xs space-y-1.5"
              >
                <div className="font-semibold text-slate-900 dark:text-white">
                  {a.properties?.place || a.properties?.type || 'Transit Notice'}
                </div>
                <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                  {a.properties?.text}
                </p>
                {a.properties?.route_ids && a.properties.route_ids.length > 0 && (
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Affected routes: {a.properties.route_ids.join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Supported Networks Catalog */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Supported Transport Networks ({filteredSystems.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Discovered live from Reclaim City /transit/v1/systems
            </p>
          </div>
          <input
            type="text"
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value)}
            placeholder="Filter city or operator..."
            aria-label="Filter supported transport networks"
            className="h-9 w-56 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
          />
        </div>

        <div className="overflow-x-auto max-h-96 overflow-y-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-4">System ID</th>
                <th className="py-2 pr-4">Network Name</th>
                <th className="py-2 pr-4">State</th>
                <th className="py-2 pr-4">Live Buses</th>
                <th className="py-2 pr-4">Planner</th>
                <th className="py-2">Timetables</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredSystems.map((s) => (
                <tr key={s.id}>
                  <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900 dark:text-white">
                    {s.id === 'mapsv2' ? 'mtc / mapsv2' : s.id}
                  </td>
                  <td className="py-2.5 pr-4 text-slate-800 dark:text-slate-200">{s.name}</td>
                  <td className="py-2.5 pr-4 text-slate-500 dark:text-slate-400">{s.state || s.city || '—'}</td>
                  <td className="py-2.5 pr-4 font-mono">{s.liveBuses ? 'Yes' : 'No'}</td>
                  <td className="py-2.5 pr-4 font-mono">{s.plannerOnMap ? 'Yes' : 'No'}</td>
                  <td className="py-2.5 font-mono">{s.timetableTools ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
