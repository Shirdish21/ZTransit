import { Request, Response, NextFunction } from 'express';
import { liveTrackingService } from '../services/liveTrackingService.ts';
import { transitService } from '../services/transitService.ts';

export async function getLiveStatus(_req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const status = await liveTrackingService.getFeedStatus();
    res.json({ success: true, ...status });
  } catch (err) {
    next(err);
  }
}

export async function getLiveVehicles(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system.trim() : 'mtc';
    const route = typeof req.query.route === 'string' ? req.query.route.trim() : undefined;
    const vehicleId = typeof req.query.vehicle === 'string' ? req.query.vehicle.trim() : undefined;
    const includeStale = req.query.include_stale === 'true';
    const serviceFilter = typeof req.query.service === 'string' ? req.query.service : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 350;

    // For non-MTC systems (e.g. bmtc, delhi, pmpml), delegate to Reclaim City Transit API /buses
    if (system !== 'mtc' && system !== 'mapsv2') {
      const apiBuses = await transitService.getBusesOnTransitApi(system, {
        route,
        bus: vehicleId,
        limit: Math.min(limit, 100),
      });
      res.json({
        success: true,
        source: 'https://api.reclaim.city/transit/v1/buses',
        liveNetworkId: system,
        isMultiSystemFallback: true,
        ...apiBuses,
      });
      return;
    }

    const data = await liveTrackingService.getActualVehicles({
      route,
      vehicleId,
      includeStale,
      serviceFilter,
      limit,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function getEstimatedVehicles(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const route = typeof req.query.route === 'string' ? req.query.route.trim() : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 250;

    const data = await liveTrackingService.getEstimatedPositions({ route, limit });
    res.json({ success: true, ...data });
  } catch (err) {
    const status = (err as { statusCode?: number })?.statusCode;
    if (status === 502 || status === 503 || status === 504) {
      res.setHeader('Retry-After', '60');
      res.status(200).json({
        success: true,
        available: false,
        upstreamStatus: status,
        isEstimated: true,
        error: err instanceof Error ? err.message : 'Estimated positions temporarily unavailable',
        vehicles: [],
      });
      return;
    }
    next(err);
  }
}

export async function getTripUpdates(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const route = typeof req.query.route === 'string' ? req.query.route.trim() : undefined;
    const stopId = typeof req.query.stop_id === 'string' ? req.query.stop_id.trim() : undefined;
    const vehicleId = typeof req.query.vehicle === 'string' ? req.query.vehicle.trim() : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 50;

    const data = await liveTrackingService.getTripUpdates({ route, stopId, vehicleId, limit });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}
