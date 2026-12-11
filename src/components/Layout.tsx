import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Bus,
  Compass,
  Info,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Navigation,
  Radio,
  Sun,
  X,
} from 'lucide-react';
import { useTransit } from '../context/TransitContext';

const NAV_ITEMS = [
  { to: '/', label: 'Home', icon: Compass },
  { to: '/plan', label: 'Plan Journey', icon: Navigation },
  { to: '/routes', label: 'Bus Routes', icon: Bus },
  { to: '/stops', label: 'Bus Stops', icon: MapPin },
  { to: '/live', label: 'Live Tracking', icon: Radio },
  { to: '/assistant', label: 'AI Assistant', icon: MessageSquare },
  { to: '/about', label: 'About & Status', icon: Info },
];

const ROUTE_TITLES: Record<string, string> = {
  '/': 'Home Dashboard',
  '/plan': 'Journey Planner',
  '/plan/track': 'Track Journey Bus',
  '/routes': 'Bus Route Explorer',
  '/stops': 'Bus Stops & Departures',
  '/live': 'Chennai MTC Live Bus Tracking',
  '/assistant': 'AI Travel Assistant',
  '/about': 'About & API Status',
};

export function Layout({ children }: { children: React.ReactNode }) {
  const { systemId, setSystemId, systems, theme, toggleTheme } = useTransit();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  const currentTitle = ROUTE_TITLES[location.pathname] || 'ZTransit';

  // Ensure Chennai MTC is always first in selector even before systems load
  const selectableSystems =
    systems.length > 0
      ? systems
      : [
          {
            id: 'mapsv2',
            name: 'Chennai MTC',
            city: 'Chennai MTC',
            state: 'Tamil Nadu',
            kind: 'city',
            map: 'https://mtc.reclaimchennai.city/',
            liveBuses: true,
            liveArrivals: true,
            timetableTools: true,
            plannerOnMap: true,
            alerts: true,
          },
        ];

  const handleSystemChange = (val: string) => {
    setSystemId(val === 'mapsv2' ? 'mtc' : val);
  };

  const selectedValue = systemId === 'mtc' ? 'mapsv2' : systemId;

  const navContent = (
    <nav aria-label="Primary navigation" className="flex flex-col gap-1 px-3 py-4">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={() => setMobileMenuOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-white'
              }`
            }
          >
            <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-14 flex items-center px-5 border-b border-slate-200 dark:border-slate-800">
          <NavLink
            to="/"
            className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            ZTransit
          </NavLink>
        </div>

        <div className="flex-1 overflow-y-auto">{navContent}</div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p className="font-medium text-slate-700 dark:text-slate-300">ZTransit Assistant</p>
          <p>Data via Reclaim City &amp; Chennai MTC GTFS-RT</p>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col z-10">
            <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
              <span className="font-display text-lg font-bold text-slate-900 dark:text-white">ZTransit</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">{navContent}</div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-14 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-1 rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <NavLink
              to="/"
              className="lg:hidden font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
            >
              ZTransit
            </NavLink>
            <span className="hidden lg:inline text-sm font-medium text-slate-500 dark:text-slate-400">
              ZTransit
            </span>
            <span className="hidden lg:inline text-slate-300 dark:text-slate-700" aria-hidden="true">
              /
            </span>
            <h1 className="hidden sm:block text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <label htmlFor="transit-network-select" className="sr-only">
              Select Transit Network
            </label>
            <select
              id="transit-network-select"
              value={selectedValue}
              onChange={(e) => handleSystemChange(e.target.value)}
              className="h-9 max-w-[190px] sm:max-w-[230px] px-2.5 text-xs sm:text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              {selectableSystems.map((sys) => (
                <option key={sys.id} value={sys.id}>
                  {sys.name} ({sys.id === 'mapsv2' ? 'mtc' : sys.id})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              className="h-9 w-9 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors shrink-0"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Page Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
