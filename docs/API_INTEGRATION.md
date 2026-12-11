# ZTransit — External API Integration Documentation

This document details every external API integrated into **ZTransit – Public Transport Assistant**, exact endpoints, parameters, data normalization, caching/polling rules, and known upstream limitations.

---

## 1. Reclaim City Transit API (`v1`)

- **Official Documentation:** https://api.reclaim.city/docs/
- **OpenAPI Spec:** https://api.reclaim.city/transit/v1/openapi.json
- **Base URL:** `https://api.reclaim.city/transit/v1`
- **Authentication:** None required (open public-interest API, rate-limited at 120 req/min/IP).
- **Primary Chennai GTFS Identifier:** `mtc` (automatically resolves to Chennai MTC `mapsv2`).

### Endpoints Integrated

| ZTransit Backend Route | Upstream Endpoint | Required / Used Parameters | Cache TTL | Response Fields Used |
|---|---|---|---|---|
| `GET /api/transit/systems` | `GET /transit/v1/systems` | `query` (optional) | 10 min | `id`, `name`, `city`, `state`, `live_buses`, `live_arrivals`, `timetable_tools`, `planner_on_map`, `alerts` |
| `GET /api/transit/stops/search` | `GET /transit/v1/stops` | `system`, `q`, `limit` | 60 sec | `places[]`: `name`, `kind`, `lat`, `lon`, `stop_ids`, `trips_a_day`, `map` |
| `GET /api/transit/stops/nearby` | `GET /transit/v1/stops` | `system`, `lat`, `lon`, `limit` | 30 sec | `near`, `stops[]`: `id`, `name`, `lat`, `lon`, `walk_m`, `walk_min`, `routes`, `routes_count` |
| `GET /api/transit/routes/:route` | `GET /transit/v1/route` | `system`, `route`, `stop`, `limit_stops` | 60 sec | `directions[]`: `towards`, `trips_a_day`, `first`, `last`, `run_min`, `trips_by_hour`, `stops[]` |
| `GET /api/transit/departures` | `GET /transit/v1/departures` | `system`, `stop`, `time`, `window_min`, `route`, `to`, `limit` | 15 sec | `stop`, `time`, `live.buses[]` (`at`, `route`, `delay_min`, `in_min`, `bus`, `service`, `electric`), `timetable.routes[]`, `timetable.departures[]` |
| `GET /api/transit/plan` | `GET /transit/v1/plan` | `system`, `from`, `to`, `time`, `arrive_by`, `max` | 30 sec | `from`, `to`, `time`, `options[]`: `leave`, `arrive`, `total_min`, `walk_min`, `wait_min`, `ride_min`, `changes`, `legs[]` |
| `GET /api/transit/alerts` | `GET /transit/v1/alerts` | `system`, `city`, `kind`, `limit` | 60 sec | GeoJSON `features[]`: `place`, `type`, `text`, `route_ids`, `source_url` |

---

## 2. Chennai MTC Live Bus Tracking (`mapsv2`)

- **Developer Documentation:** https://maps.reclaim.city/mapsv2/developers.html
- **Live Network Identifier:** `mapsv2` (distinct from static GTFS ID `mtc`)
- **Authentication:** None required.
- **CORS Note:** `rt/` sends `Access-Control-Allow-Origin: *`, while `live/` (`now.json`) does not; ZTransit proxies all feeds through the Node.js backend for consistent normalization, caching, and CORS safety.

### Endpoints Integrated

1. **Feed Health Status**
   - Upstream: `GET https://maps.reclaim.city/mapsv2/rt/status.json`
   - Backend: `GET /api/live/status`
   - Fields: `ok`, `generated_iso`, `vehicles`, `on_trip`, `on_route`, `trip_updates`, `stop_time_updates`, `input_age_s`, `newest_fix_age_s`, `static_feed_version`.

2. **Actual GPS Vehicle Positions (GTFS-Realtime)**
   - Upstream: `GET https://maps.reclaim.city/mapsv2/rt/vehicle_positions.pb` (decoded via `gtfs-realtime-bindings`) + `GET https://maps.reclaim.city/mapsv2/rt/vehicles_info.json`
   - Verification Finding: During Phase 1 testing, `rt/vehicle_positions.json` and `rt/trip_updates.json` stalled with 0-byte responses after headers, whereas the official protobuf feeds (`vehicle_positions.pb` and `trip_updates.pb`) consistently respond in ~1 second with full GTFS-Realtime payloads. ZTransit decodes the `.pb` feeds natively on the server and enriches each bus with `vehicles_info.json` (`ac`, `electric`, `low_floor`, `service`, `route`, `working`, `next_stop`, `next_stop_eta`, `depot`).
   - Backend: `GET /api/live/vehicles`

3. **Predicted Stop Arrivals (GTFS-Realtime TripUpdates)**
   - Upstream: `GET https://maps.reclaim.city/mapsv2/rt/trip_updates.pb`
   - Backend: `GET /api/live/trip-updates`
   - Fields: `tripId`, `routeId`, `vehicleId`, `stopTimeUpdate[]` (`stopSequence`, `stopId`, `arrival.delay`, `arrival.time`).

4. **Estimated Positions (Explicitly Labeled)**
   - Upstream: `GET https://maps.reclaim.city/mapsv2/live/now.json`
   - Backend: `GET /api/live/estimated`
   - Distinction Rule: Never presented as GPS. Every record is tagged `isEstimated: true` and `locationLabel: "ESTIMATED LOCATION"`, and only rendered when the user explicitly toggles the estimated overlay on the map.

### Caching, Polling & Freshness Rules

- Backend TTL cache for live feeds: **12 seconds** (`LIVE_CACHE_TTL_MS = 12000`) to stay aligned with upstream 10–15 second updates.
- Frontend live tracking map polls `/api/live/vehicles` every **12 seconds** only while the tab is visible and auto-polling is enabled.
- **Per-Vehicle GPS Freshness Classification:**
  - `fresh`: `fixAgeSeconds <= 180` (within 3 minutes; Chennai MTC GPS refreshes roughly every 1–3 min for moving buses).
  - `aging`: `180 < fixAgeSeconds <= 600` (3–10 minutes; common when a bus stands at a terminus).
  - `stale`: `fixAgeSeconds > 600` (> 10 minutes; hidden by default unless user explicitly opts in, and labeled `STALE`).

---

## 3. Google Gemini API (AI Travel Assistant)

- **Official Documentation:** https://ai.google.dev/
- **SDK:** `@google/genai` (server-side only)
- **Model:** `gemini-4-hydrogen` (with automatic transient-503 fallback to `gemini-3.5-flash-lite`)
- **Configuration:** `GEMINI_API_KEY` read strictly from `process.env.GEMINI_API_KEY` in `server/src/services/geminiService.ts`. Never exposed to client code or committed to Git.
- **Grounding Pipeline:**
  1. Extract structured query intent (`journey_plan`, `stop_departures`, `route_info`, `nearby_stops`, `alerts`) via heuristic matching + Gemini JSON schema (`Type.OBJECT`).
  2. Query Reclaim City Transit API and Chennai MTC feed status for genuine factual data.
  3. Pass retrieved JSON payload to Gemini with strict instructions prohibiting fabricated routes, timings, fares, or live locations.

---

## 4. OpenStreetMap Nominatim & Map Tiles

- **Documentation:** https://nominatim.org/release-docs/latest/api/Overview/
- **Endpoint:** `GET https://nominatim.openstreetmap.org/search?format=jsonv2`
- **Backend Route:** `GET /api/geo/search?q=...`
- **Policy Compliance:** Server-side 1 request/second rate limiter, descriptive `User-Agent` header (`NOMINATIM_USER_AGENT`), 15-minute TTL response cache, no per-keystroke queries, and explicit attribution (`© OpenStreetMap contributors`).

---

## 5. Error Handling & Known Limitations

- All upstream timeouts (10–15s) and HTTP 4xx/5xx responses map to structured JSON errors (`{ success: false, error, provider }`). Failed API calls are **never** replaced with mock data.
- **Timetables:** Reclaim City `/departures` and `/plan` use the static GTFS **weekday** timetable; Sunday/holiday frequencies may be lower.
- **Live GPS Lag:** Underlying Chennai MTC GPS refreshes approximately every 1–3 minutes for moving vehicles and up to 10+ minutes for parked buses; ZTransit always displays per-vehicle `fixAgeSeconds`.
