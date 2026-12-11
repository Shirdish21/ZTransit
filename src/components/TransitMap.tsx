import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { CircleMarker, MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import type { LiveBusVehicle, MatchedJourneyVehicle } from '../types/transit';

export interface MapStopPoint {
  id?: string;
  name: string;
  lat: number;
  lon: number;
  subtitle?: string;
  isHighlighted?: boolean;
  role?: 'board' | 'alight' | 'segment' | 'normal';
  onClick?: () => void;
}

export interface MapPolylinePath {
  id: string;
  positions: Array<[number, number]>;
  color: string;
  weight?: number;
  opacity?: number;
  dashArray?: string;
}

interface TransitMapProps {
  center?: [number, number];
  zoom?: number;
  heightClass?: string;
  stops?: MapStopPoint[];
  polylines?: MapPolylinePath[];
  vehicles?: Array<LiveBusVehicle | MatchedJourneyVehicle>;
  selectedVehicleId?: string | null;
  onSelectVehicle?: (vehicle: LiveBusVehicle) => void;
  userLocation?: { lat: number; lon: number } | null;
  fitPoints?: Array<[number, number]>;
  fitKey?: string | number;
}

const CHENNAI_CENTER: [number, number] = [13.0827, 80.2707];

function MapBoundsController({
  fitPoints,
  fitKey,
  center,
  zoom,
}: {
  fitPoints?: Array<[number, number]>;
  fitKey?: string | number;
  center: [number, number];
  zoom: number;
}) {
  const map = useMap();
  const lastFitKeyRef = useRef<string | number | undefined>(undefined);

  useEffect(() => {
    try {
      if (!map || !map.getContainer()) return;
      if (fitKey !== undefined && lastFitKeyRef.current === fitKey) {
        return;
      }
      if (fitPoints && fitPoints.length >= 2) {
        const valid = fitPoints.filter(([lat, lon]) => Number.isFinite(lat) && Number.isFinite(lon));
        if (valid.length >= 2) {
          const bounds = L.latLngBounds(valid);
          map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: false });
          lastFitKeyRef.current = fitKey;
          return;
        }
      }
      if (fitPoints && fitPoints.length === 1) {
        const [lat, lon] = fitPoints[0];
        if (Number.isFinite(lat) && Number.isFinite(lon)) {
          map.setView([lat, lon], 14, { animate: false });
          lastFitKeyRef.current = fitKey;
          return;
        }
      }
    } catch {
      // Ignore transient unmount bounds errors
    }
  }, [fitPoints, fitKey, map]);

  useEffect(() => {
    try {
      if (!map || !map.getContainer()) return;
      if (!fitPoints || fitPoints.length === 0) {
        map.setView(center, zoom, { animate: false });
      }
    } catch {
      // Ignore transient unmount view errors
    }
  }, [center, zoom, fitPoints, map]);

  return null;
}

function createBusDivIcon(vehicle: LiveBusVehicle | MatchedJourneyVehicle, isSelected: boolean): L.DivIcon {
  const bearing = vehicle.bearing ?? 0;
  const matchType = 'matchType' in vehicle ? vehicle.matchType : undefined;
  let bg = '#1d4ed8';
  let border = '#ffffff';
  let dashStyle = 'solid';

  if (vehicle.isEstimated) {
    bg = '#d97706';
    border = '#fef3c7';
    dashStyle = 'dashed';
  } else if (vehicle.freshness === 'stale' || vehicle.freshness === 'unknown') {
    bg = '#64748b';
  } else if (matchType === 'exact_trip') {
    bg = '#059669';
    border = '#ecfdf5';
  } else if (matchType === 'route_direction') {
    bg = '#2563eb';
    border = '#ffffff';
  } else if (vehicle.freshness === 'fresh') {
    bg = '#16a34a';
  } else if (vehicle.freshness === 'aging') {
    bg = '#d97706';
  }

  const size = isSelected || matchType === 'exact_trip' ? 34 : 26;
  const ring =
    matchType === 'exact_trip'
      ? '0 0 0 4px rgba(16,185,129,0.45)'
      : isSelected
        ? '0 0 0 3px rgba(37,99,235,0.45)'
        : '0 1px 4px rgba(0,0,0,0.35)';
  const routeBadge = (vehicle.routeNumber || vehicle.routeId || 'BUS').slice(0, 6);

  const html = `
    <div style="
      display:flex;
      flex-direction:column;
      align-items:center;
      transform:translate(-50%, -50%);
    ">
      <div style="
        min-width:${size}px;
        height:${size}px;
        padding:0 6px;
        border-radius:6px;
        background:${bg};
        color:#ffffff;
        border:2px ${dashStyle} ${border};
        box-shadow:${ring};
        display:flex;
        align-items:center;
        justify-content:center;
        gap:3px;
        font-family:'IBM Plex Mono', monospace;
        font-size:10px;
        font-weight:700;
        line-height:1;
        white-space:nowrap;
      ">
        <span>${routeBadge}</span>
        ${
          vehicle.bearing !== null
            ? `<span style="display:inline-block;transform:rotate(${bearing}deg);font-size:9px;">▲</span>`
            : ''
        }
      </div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'ztransit-bus-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function formatAge(seconds: number | null): string {
  if (seconds === null) return 'Unknown age';
  if (seconds < 60) return `${seconds}s ago`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return `${mins}m ${rem}s ago`;
}

export function TransitMap({
  center = CHENNAI_CENTER,
  zoom = 12,
  heightClass = 'h-[420px]',
  stops = [],
  polylines = [],
  vehicles = [],
  selectedVehicleId = null,
  onSelectVehicle,
  userLocation = null,
  fitPoints,
  fitKey,
}: TransitMapProps) {
  const validStops = useMemo(
    () => stops.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon)),
    [stops]
  );

  const validVehicles = useMemo(
    () => vehicles.filter((v) => Number.isFinite(v.lat) && Number.isFinite(v.lon)),
    [vehicles]
  );

  return (
    <div className={`w-full ${heightClass} rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 relative`}>
      <MapContainer
        center={center}
        zoom={zoom}
        zoomAnimation={false}
        fadeAnimation={false}
        markerZoomAnimation={false}
        className="w-full h-full"
        scrollWheelZoom={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapBoundsController fitPoints={fitPoints} fitKey={fitKey} center={center} zoom={zoom} />

        {polylines.map((line) => (
          <Polyline
            key={line.id}
            positions={line.positions}
            pathOptions={{
              color: line.color,
              weight: line.weight ?? 4,
              opacity: line.opacity ?? 0.85,
              dashArray: line.dashArray,
            }}
          />
        ))}

        {validStops.map((stop, idx) => {
          const isBoard = stop.role === 'board';
          const isAlight = stop.role === 'alight';
          const isSegment = stop.role === 'segment';

          const radius = isBoard || isAlight ? 9 : stop.isHighlighted ? 8 : isSegment ? 5.5 : 4.5;
          const color = isBoard
            ? '#065f46'
            : isAlight
              ? '#9f1239'
              : stop.isHighlighted || isSegment
                ? '#1d4ed8'
                : '#475569';
          const fillColor = isBoard
            ? '#10b981'
            : isAlight
              ? '#f43f5e'
              : stop.isHighlighted
                ? '#3b82f6'
                : isSegment
                  ? '#93c5fd'
                  : '#ffffff';

          return (
            <CircleMarker
              key={`${stop.id || stop.name}-${idx}`}
              center={[stop.lat, stop.lon]}
              radius={radius}
              pathOptions={{
                color,
                fillColor,
                fillOpacity: 1,
                weight: isBoard || isAlight ? 3 : 2,
              }}
              eventHandlers={
                stop.onClick
                  ? {
                      click: () => stop.onClick?.(),
                    }
                  : undefined
              }
            >
              <Popup>
                <div className="text-xs space-y-1 min-w-[175px]">
                  {(isBoard || isAlight) && (
                    <p
                      className={`font-mono font-bold text-[10px] uppercase tracking-wider ${
                        isBoard ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {isBoard ? 'Boarding Stop' : 'Alighting Stop'}
                    </p>
                  )}
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{stop.name}</p>
                  {stop.subtitle && <p className="text-slate-600 dark:text-slate-300">{stop.subtitle}</p>}
                  <p className="font-mono text-[11px] text-slate-500">
                    {stop.lat.toFixed(5)}, {stop.lon.toFixed(5)}
                  </p>
                </div>
              </Popup>
            </CircleMarker>
          );
        })}

        {userLocation && Number.isFinite(userLocation.lat) && Number.isFinite(userLocation.lon) && (
          <CircleMarker
            center={[userLocation.lat, userLocation.lon]}
            radius={9}
            pathOptions={{
              color: '#ffffff',
              fillColor: '#2563eb',
              fillOpacity: 1,
              weight: 3,
            }}
          >
            <Popup>
              <div className="text-xs font-medium">Your Current Location</div>
            </Popup>
          </CircleMarker>
        )}

        {validVehicles.map((vehicle) => {
          const isSelected = selectedVehicleId === vehicle.vehicleId;
          const icon = createBusDivIcon(vehicle, isSelected);
          const matched = 'matchType' in vehicle ? (vehicle as MatchedJourneyVehicle) : null;
          return (
            <Marker
              key={`${vehicle.isEstimated ? 'est' : 'gps'}-${vehicle.vehicleId}`}
              position={[vehicle.lat, vehicle.lon]}
              icon={icon}
              zIndexOffset={matched?.matchType === 'exact_trip' ? 600 : isSelected ? 400 : 100}
              eventHandlers={{
                click: () => onSelectVehicle?.(vehicle),
              }}
            >
              <Popup>
                <div className="text-xs space-y-1.5 min-w-[205px]">
                  {matched?.matchLabel && !vehicle.isEstimated && (
                    <p
                      className={`font-semibold text-[11px] ${
                        matched.matchType === 'exact_trip'
                          ? 'text-emerald-700'
                          : matched.matchType === 'route_direction'
                            ? 'text-blue-700'
                            : 'text-slate-600'
                      }`}
                    >
                      {matched.matchLabel}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-sm">
                      Route {vehicle.routeNumber || vehicle.routeId || 'N/A'}
                    </span>
                    <span
                      className={`font-semibold px-1.5 py-0.5 rounded text-[10px] ${
                        vehicle.isEstimated
                          ? 'bg-amber-100 text-amber-800'
                          : vehicle.freshness === 'fresh'
                            ? 'bg-emerald-100 text-emerald-800'
                            : vehicle.freshness === 'aging'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {vehicle.isEstimated ? 'ESTIMATED LOCATION' : `GPS (${vehicle.freshness.toUpperCase()})`}
                    </span>
                  </div>
                  <p className="font-mono text-slate-600 dark:text-slate-300">
                    Bus: {vehicle.vehicleId}
                    {vehicle.serviceClass ? ` · ${vehicle.serviceClass}` : ''}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Last GPS Fix: <span className="font-mono">{formatAge(vehicle.fixAgeSeconds)}</span>
                  </p>
                  {matched?.progressSummary && (
                    <p className="text-slate-700 dark:text-slate-200 font-medium">{matched.progressSummary}</p>
                  )}
                  {vehicle.nextStop && (
                    <p className="text-slate-600 dark:text-slate-300">Next Stop: {vehicle.nextStop}</p>
                  )}
                  {vehicle.isEstimated && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                      Estimated along route from now.json (not raw GPS).
                    </p>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </div>
  );
}

