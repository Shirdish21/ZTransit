import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { transitApi } from '../services/api';
import type { TransitSystem } from '../types/transit';

interface GeoState {
  lat: number | null;
  lon: number | null;
  loading: boolean;
  error: string | null;
}

interface TransitContextValue {
  systemId: string;
  setSystemId: (id: string) => void;
  systems: TransitSystem[];
  activeSystem: TransitSystem | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  userGeo: GeoState;
  requestUserLocation: () => Promise<{ lat: number; lon: number } | null>;
}

const TransitContext = createContext<TransitContextValue | null>(null);

export function TransitProvider({ children }: { children: React.ReactNode }) {
  const [systemId, setSystemId] = useState<string>('mtc');
  const [systems, setSystems] = useState<TransitSystem[]>([]);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('ztransit_theme');
      if (saved === 'dark' || saved === 'light') return saved;
    }
    return 'light';
  });

  const [userGeo, setUserGeo] = useState<GeoState>({
    lat: null,
    lon: null,
    loading: false,
    error: null,
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('ztransit_theme', theme);
  }, [theme]);

  useEffect(() => {
    let active = true;
    transitApi
      .getSystems()
      .then((res) => {
        if (active) setSystems(res.systems || []);
      })
      .catch(() => {
        // Keep silent; systems list is optional enrichment beyond Chennai MTC
      });
    return () => {
      active = false;
    };
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const requestUserLocation = useCallback((): Promise<{ lat: number; lon: number } | null> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        setUserGeo({ lat: null, lon: null, loading: false, error: 'Geolocation is not supported in this browser.' });
        resolve(null);
        return;
      }
      setUserGeo((prev) => ({ ...prev, loading: true, error: null }));
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = {
            lat: Number(pos.coords.latitude.toFixed(5)),
            lon: Number(pos.coords.longitude.toFixed(5)),
          };
          setUserGeo({ lat: coords.lat, lon: coords.lon, loading: false, error: null });
          resolve(coords);
        },
        (err) => {
          setUserGeo({
            lat: null,
            lon: null,
            loading: false,
            error: err.message || 'Location permission denied.',
          });
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    });
  }, []);

  const activeSystem =
    systems.find((s) => s.id === systemId || (systemId === 'mtc' && s.id === 'mapsv2')) ?? null;

  return (
    <TransitContext.Provider
      value={{
        systemId,
        setSystemId,
        systems,
        activeSystem,
        theme,
        toggleTheme,
        userGeo,
        requestUserLocation,
      }}
    >
      {children}
    </TransitContext.Provider>
  );
}

export function useTransit() {
  const ctx = useContext(TransitContext);
  if (!ctx) throw new Error('useTransit must be used within TransitProvider');
  return ctx;
}
