# ZTransit – Public Transport Assistant

A full-stack, real-time public transport web application prioritizing **Chennai MTC** (Metropolitan Transport Corporation) with expandable support for 70+ Indian transit networks via the Reclaim City Transit API, live GTFS-Realtime telemetry, interactive OpenStreetMap/Leaflet maps, and a grounded Google Gemini AI Travel Assistant.

---

## Features

- **Home Dashboard:** Origin/destination journey quick-search, browser GPS location support, nearby bus stops table, live Chennai MTC GTFS-Realtime feed health overview, popular route shortcuts, and active service alerts.
- **Journey Planner:** Door-to-door trip planning using Reclaim City's RAPTOR timetable planner (`mtc`), supporting stop autocomplete, transfer legs, walking times, frequency estimates, alternative options, and interactive map visualization.
- **Bus Route Explorer:** Search any Chennai MTC route (e.g., `21G`, `570`, `18A`, `47A`, `102`), view service directions, first/last bus times, weekday trips-per-hour chart, ordered stop sequence, and live buses overlaid on the route map.
- **Bus Stop Search & Departures:** Search stops or locate nearby stops via GPS, view serving routes, inspect live predicted arrivals (with delays and EV/AC/Low-Floor metadata) alongside weekday scheduled departures.
- **Live Bus Tracking (`mapsv2`):** Interactive Leaflet map displaying real Chennai MTC bus GPS positions decoded from GTFS-Realtime `vehicle_positions.pb` and `trip_updates.pb`, enriched with `vehicles_info.json`. Strictly separates **ACTUAL GPS** fixes (with per-vehicle freshness: Fresh <= 3m, Aging 3–10m, Stale > 10m) from optional **ESTIMATED LOCATION** overlays (`now.json`).
- **AI Travel Assistant:** Conversational assistant powered by Google Gemini (`@google/genai`) on the server. Extracts transit intent, fetches real Reclaim City API data first, and explains routes/journeys strictly from retrieved facts without hallucinating schedules or bus numbers.
- **About & API Status:** Real-time connectivity diagnostics, feed timestamps, active service alerts, and a searchable catalog of supported transit systems.

---

## Technology Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Lucide Icons, Leaflet & React-Leaflet, OpenStreetMap tiles
- **Backend:** Node.js, Express.js, TypeScript (`tsx`), Axios, `gtfs-realtime-bindings`, `@google/genai`
- **External APIs:**
  - Reclaim City Transit API v1 (`https://api.reclaim.city/transit/v1`)
  - Chennai MTC GTFS-Realtime & Live Feeds (`https://maps.reclaim.city/mapsv2`)
  - Google Gemini API (`gemini-4-hydrogen` via `GEMINI_API_KEY`)
  - OpenStreetMap Nominatim Geocoding (`https://nominatim.openstreetmap.org`)

---

## Setup Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure environment variables:**
   Copy `.env.example` to `.env` (or configure secrets in Google AI Studio **Settings > Secrets**):
   ```env
   GEMINI_API_KEY="your_gemini_api_key_here"
   PORT="3000"
   NOMINATIM_USER_AGENT="ZTransit-PublicTransportAssistant/1.0"
   ```
   > **Security:** Never commit `.env` or expose `GEMINI_API_KEY` in client-side code. The key is accessed exclusively on the backend in `server/src/services/geminiService.ts`.

3. **Run the application (full-stack Express + Vite):**
   ```bash
   npm run dev
   ```
   The server runs on `http://localhost:3000`, serving both `/api/*` endpoints and the React SPA.

4. **Type-check & production build:**
   ```bash
   npm run lint
   npm run build
   npm start
   ```

---

## API Endpoints Overview

- `GET /api/health` — Backend and Gemini key configuration status
- `GET /api/transit/systems` — Discover supported transit networks
- `GET /api/transit/stops/search?system=mtc&q=Tambaram` — Search stops & landmarks
- `GET /api/transit/stops/nearby?system=mtc&lat=13.0827&lon=80.2707` — Nearby stops with walk distance
- `GET /api/transit/routes/:route?system=mtc` — Route directions, stops, and hourly timetable stats
- `GET /api/transit/departures?system=mtc&stop=Tambaram` — Live arrivals + weekday timetable
- `GET /api/transit/plan?system=mtc&from=Tambaram&to=Chennai%20Central` — Journey planner
- `GET /api/transit/alerts?system=mtc` — Service and traffic alerts
- `GET /api/live/status` — Chennai MTC `mapsv2` feed health
- `GET /api/live/vehicles?system=mtc&route=21G` — Actual GPS positions (GTFS-RT `.pb`)
- `GET /api/live/estimated?route=21G` — Estimated positions (`now.json`, explicitly labeled)
- `GET /api/live/trip-updates?route=21G` — GTFS-RT predicted stop arrival updates
- `GET /api/geo/search?q=Guindy` — Cached, rate-limited OpenStreetMap Nominatim geocoding
- `POST /api/ai/assistant` — Grounded Gemini AI travel assistant

See [`docs/API_INTEGRATION.md`](docs/API_INTEGRATION.md) for detailed schemas, caching, and attribution, and import `postman/ZTransit.postman_collection.json` into Postman to test all endpoints.

---

## Known Limitations

- Static schedules from Reclaim City represent **weekday** timetables; Sunday/holiday service frequencies may vary.
- Chennai MTC live GPS fixes typically refresh every 1–3 minutes while buses are moving and can remain unchanged for 10+ minutes when parked at termini/depots. ZTransit displays per-vehicle GPS fix age and filters stale vehicles (>10 min) by default.
- Upstream `rt/vehicle_positions.json` and `rt/trip_updates.json` endpoints can stall at 0 bytes; ZTransit uses the official GTFS-Realtime protobuf endpoints (`vehicle_positions.pb` and `trip_updates.pb`), which respond reliably in ~1 second.
