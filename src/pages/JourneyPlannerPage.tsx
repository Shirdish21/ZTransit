import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bus, Clock, Footprints, Navigation, Radio } from 'lucide-react';
import { transitApi } from '../services/api';
import { useTransit } from '../context/TransitContext';
import { TransitMap, type MapPolylinePath, type MapStopPoint } from '../components/TransitMap';
import type {
  JourneyLeg,
  JourneyOption,
  JourneyPlanResponse,
  TrackedJourneyContext,
} from '../types/transit';

export function JourneyPlannerPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { systemId, userGeo } = useTransit();

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planResult, setPlanResult] = useState<JourneyPlanResponse | null>(null);
  const [selectedOptionIdx, setSelectedOptionIdx] = useState(0);

  const qFrom = searchParams.get('from');
  const qTo = searchParams.get('to');
  const qTime = searchParams.get('time') || undefined;
  const qArriveBy = searchParams.get('arrive_by') === 'true';

  useEffect(() => {
    if (!qFrom || !qTo) {
      setPlanResult(null);
      return;
    }

    let active = true;
    const loadPlan = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await transitApi.planJourney(systemId, qFrom.trim(), qTo.trim(), {
          time: qTime,
          arriveBy: qArriveBy,
          max: 5,
        });
        if (active) {
          setPlanResult(res);
          setSelectedOptionIdx(0);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to plan journey');
          setPlanResult(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    loadPlan();
    return () => {
      active = false;
    };
  }, [systemId, qFrom, qTo, qTime, qArriveBy]);

  const selectedOption: JourneyOption | null = planResult?.options?.[selectedOptionIdx] ?? null;

  const handleTrackBusLeg = (opt: JourneyOption, busLegs: JourneyLeg[], busLegIndex: number) => {
    const leg = busLegs[busLegIndex];
    if (!leg?.bus || !planResult) return;

    const trackedContext: TrackedJourneyContext = {
      systemId: planResult.system || systemId,
      fromName: planResult.from.name,
      toName: planResult.to.name,
      optionLabel: opt.label,
      optionLeave: opt.leave,
      optionArrive: opt.arrive,
      totalMinutes: opt.totalMinutes,
      changes: opt.changes,
      busLegs,
      activeBusLegIndex: busLegIndex,
      backSearchParams: searchParams.toString(),
    };

    const params = new URLSearchParams();
    params.set('system', planResult.system || systemId);
    params.set('route', leg.bus);
    if (leg.towards) params.set('towards', leg.towards);
    if (leg.boardStop) params.set('boardStop', leg.boardStop);
    if (leg.boardStopId) params.set('boardStopId', leg.boardStopId);
    if (leg.boardAt) params.set('boardAt', leg.boardAt);
    if (leg.alightStop) params.set('alightStop', leg.alightStop);
    if (leg.alightStopId) params.set('alightStopId', leg.alightStopId);
    if (leg.arriveAt) params.set('arriveAt', leg.arriveAt);
    if (leg.stopsCount !== undefined) params.set('stopsCount', String(leg.stopsCount));

    navigate(`/plan/track?${params.toString()}`, {
      state: { trackedContext },
    });
  };

  const mapData = useMemo(() => {
    if (!planResult) {
      return { stops: [] as MapStopPoint[], polylines: [] as MapPolylinePath[], fitPoints: [] as Array<[number, number]> };
    }
    const stops: MapStopPoint[] = [
      {
        name: `Origin: ${planResult.from.name}`,
        lat: planResult.from.lat,
        lon: planResult.from.lon,
        isHighlighted: true,
        subtitle: 'Journey start point',
      },
      {
        name: `Destination: ${planResult.to.name}`,
        lat: planResult.to.lat,
        lon: planResult.to.lon,
        isHighlighted: true,
        subtitle: 'Journey end point',
      },
    ];
    const fitPoints: Array<[number, number]> = [
      [planResult.from.lat, planResult.from.lon],
      [planResult.to.lat, planResult.to.lon],
    ];
    const polylines: MapPolylinePath[] = [
      {
        id: 'journey-corridor',
        positions: [
          [planResult.from.lat, planResult.from.lon],
          [planResult.to.lat, planResult.to.lon],
        ],
        color: '#2563eb',
        weight: 3,
        dashArray: '6 6',
      },
    ];
    return { stops, polylines, fitPoints };
  }, [planResult]);

  return (
    <div className="space-y-6">
      {!loading && !error && !planResult && (!qFrom || !qTo) && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            No journey selected yet.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Enter your origin and destination on the Home Dashboard to view bus journeys and track buses live.
          </p>
          <div>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Go to Home Dashboard</span>
            </Link>
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-3">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
          <div className="lg:col-span-6 h-[440px] rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        </div>
      )}

      {!loading && planResult && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Options List */}
          <div className="lg:col-span-6 space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                {planResult.from.name} &rarr; {planResult.to.name}
              </span>
              <span className="font-mono">{planResult.timeInfo.timezone}</span>
            </div>

            {planResult.options.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center space-y-2">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  No direct or transfer journeys found for this query.
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {planResult.note || 'Try adjusting the departure time or searching nearby major bus termini.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {planResult.options.map((opt, idx) => {
                  const isSelected = idx === selectedOptionIdx;
                  return (
                    <div
                      key={idx}
                      className={`bg-white dark:bg-slate-900 border rounded-xl p-4 transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 ring-1 ring-blue-600'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                      onClick={() => setSelectedOptionIdx(idx)}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono font-bold text-base text-slate-900 dark:text-white tabular-nums">
                            {opt.leave} – {opt.arrive}
                          </span>
                          {opt.label && (
                            <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                              · {opt.label}
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                          {opt.totalMinutes} min total · {opt.changes === 0 ? 'Direct' : `${opt.changes} transfer${opt.changes > 1 ? 's' : ''}`}
                        </div>
                      </div>

                      <div className="mt-3 space-y-2.5">
                        {(() => {
                          const busLegs = opt.legs.filter((l): l is JourneyLeg & { bus: string } => Boolean(l.bus));
                          let busCursor = -1;

                          return opt.legs.map((leg, lIdx) => {
                            if (leg.bus) {
                              busCursor += 1;
                              const currentBusLegIdx = busCursor;
                              return (
                                <div
                                  key={lIdx}
                                  className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 space-y-2"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                                      <Bus className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                                      <span className="font-mono font-bold text-sm text-slate-900 dark:text-white">
                                        Bus {leg.bus}
                                      </span>
                                      {busLegs.length > 1 && (
                                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                          · Leg {currentBusLegIdx + 1} of {busLegs.length}
                                        </span>
                                      )}
                                      {leg.towards && (
                                        <span className="text-xs text-slate-600 dark:text-slate-300 truncate">
                                          towards {leg.towards}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2.5 shrink-0">
                                      {leg.everyMin && (
                                        <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                          Every {leg.everyMin} min
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setSelectedOptionIdx(idx);
                                          handleTrackBusLeg(opt, busLegs, currentBusLegIdx);
                                        }}
                                        className="h-7 px-2.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                        <span>Track This Bus</span>
                                      </button>
                                    </div>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300 pt-0.5">
                                    <div>
                                      <span className="text-slate-500 dark:text-slate-400">Board:</span>{' '}
                                      <span className="font-medium">{leg.boardStop}</span>{' '}
                                      {leg.boardAt && <span className="font-mono tabular-nums">({leg.boardAt})</span>}
                                    </div>
                                    <div>
                                      <span className="text-slate-500 dark:text-slate-400">Alight:</span>{' '}
                                      <span className="font-medium">{leg.alightStop}</span>{' '}
                                      {leg.arriveAt && <span className="font-mono tabular-nums">({leg.arriveAt})</span>}
                                    </div>
                                  </div>

                                  {(leg.stopsCount !== undefined || (leg.otherRoutesSameStretch && leg.otherRoutesSameStretch.length > 0)) && (
                                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                                      {leg.stopsCount !== undefined && (
                                        <span className="font-mono tabular-nums">{leg.stopsCount} stops</span>
                                      )}
                                      {leg.otherRoutesSameStretch && leg.otherRoutesSameStretch.length > 0 && (
                                        <span>
                                          Alternative routes on same stretch:{' '}
                                          <span className="font-mono">{leg.otherRoutesSameStretch.join(', ')}</span>
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            return (
                              <div
                                key={lIdx}
                                className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 px-1"
                              >
                                <Footprints className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  Walk {leg.walkMin ?? 0} min ({leg.walkMeters ?? 0} m) — {leg.role}
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>

                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          Ride {opt.rideMinutes}m
                        </span>
                        <span>Walk {opt.walkMinutes}m</span>
                        <span>Wait {opt.waitMinutes}m</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Interactive Map */}
          <div className="lg:col-span-6 space-y-3 lg:sticky lg:top-20">
            <TransitMap
              heightClass="h-[460px]"
              stops={mapData.stops}
              polylines={mapData.polylines}
              fitPoints={mapData.fitPoints}
              userLocation={userGeo.lat && userGeo.lon ? { lat: userGeo.lat, lon: userGeo.lon } : null}
            />
            {selectedOption && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Selected Journey: <strong className="text-slate-900 dark:text-white">{selectedOption.leave} – {selectedOption.arrive}</strong> ({selectedOption.totalMinutes} min)
                </span>
                {planResult.mapUrl && (
                  <a
                    href={planResult.mapUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open on Reclaim Chennai Map</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
