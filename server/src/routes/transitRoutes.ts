import { Router } from 'express';
import * as transitController from '../controllers/transitController.ts';
import * as liveTrackingController from '../controllers/liveTrackingController.ts';
import * as geminiController from '../controllers/geminiController.ts';
import * as geocodingController from '../controllers/geocodingController.ts';
import { createRateLimiter } from '../middleware/rateLimiter.ts';
import { liveTrackingService } from '../services/liveTrackingService.ts';

const router = Router();

const generalLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 120, name: 'API' });
const aiLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 25, name: 'AI Assistant' });
const geoLimiter = createRateLimiter({ windowMs: 60 * 1000, maxRequests: 30, name: 'Geocoding' });

router.use(generalLimiter);

// Health & System Overview
router.get('/health', (_req, res) => {
  res.json({
    success: true,
    service: 'ZTransit Backend API',
    status: 'ok',
    timestamp: new Date().toISOString(),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    lastLiveUpdateIso: liveTrackingService.getLastSuccessfulUpdateIso(),
  });
});

// Reclaim City Transit API Endpoints
router.get('/transit/systems', transitController.getSystems);
router.get('/transit/stops/search', transitController.searchStops);
router.get('/transit/stops/nearby', transitController.getNearbyStops);
router.get('/transit/routes', transitController.getRouteDetails);
router.get('/transit/routes/:route', transitController.getRouteDetails);
router.get('/transit/departures', transitController.getDepartures);
router.get('/transit/plan', transitController.planJourney);
router.get('/transit/journey-leg/track', transitController.trackJourneyLeg);
router.post('/transit/journey-leg/track', transitController.trackJourneyLeg);
router.get('/transit/alerts', transitController.getAlerts);

// Chennai MTC Live Tracking (mapsv2) Endpoints
router.get('/live/status', liveTrackingController.getLiveStatus);
router.get('/live/vehicles', liveTrackingController.getLiveVehicles);
router.get('/live/estimated', liveTrackingController.getEstimatedVehicles);
router.get('/live/trip-updates', liveTrackingController.getTripUpdates);

// OpenStreetMap Nominatim Geocoding
router.get('/geo/search', geoLimiter, geocodingController.geocodeLocation);

// Gemini Grounded AI Travel Assistant
router.post('/ai/assistant', aiLimiter, geminiController.askAssistant);

export default router;
