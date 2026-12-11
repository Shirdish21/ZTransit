import { Request, Response, NextFunction } from 'express';
import { transitService } from '../services/transitService.ts';
import { journeyTrackingService } from '../services/journeyTrackingService.ts';
import { ValidationError } from '../middleware/errorHandler.ts';

export async function getSystems(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const query = typeof req.query.query === 'string' ? req.query.query : undefined;
    const data = await transitService.getSystems(query);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function searchStops(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system : 'mtc';
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const limit = req.query.limit ? Number(req.query.limit) : 20;

    if (!q || q.length < 2) {
      throw new ValidationError('Query parameter "q" must be at least 2 characters long.');
    }

    const data = await transitService.searchStops(system, q, limit);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function getNearbyStops(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system : 'mtc';
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    const limit = req.query.limit ? Number(req.query.limit) : 15;

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      throw new ValidationError('Valid numeric "lat" and "lon" query parameters are required.');
    }

    const data = await transitService.getNearbyStops(system, lat, lon, limit);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function getRouteDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system : 'mtc';
    const routeParam =
      typeof req.params.route === 'string'
        ? req.params.route
        : typeof req.query.route === 'string'
          ? req.query.route
          : '';
    const stop = typeof req.query.stop === 'string' ? req.query.stop : undefined;
    const limitStops = req.query.limit_stops ? Number(req.query.limit_stops) : 250;

    if (!routeParam.trim()) {
      throw new ValidationError('Route number or identifier is required.');
    }

    const data = await transitService.getRouteInfo(system, routeParam.trim(), stop, limitStops);
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function getDepartures(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system : 'mtc';
    const stop = typeof req.query.stop === 'string' ? req.query.stop.trim() : '';
    const time = typeof req.query.time === 'string' ? req.query.time : undefined;
    const windowMin = req.query.window_min ? Number(req.query.window_min) : undefined;
    const route = typeof req.query.route === 'string' ? req.query.route : undefined;
    const to = typeof req.query.to === 'string' ? req.query.to : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 30;

    if (!stop) {
      throw new ValidationError('Query parameter "stop" (stop name, stop_id, or lat,lon) is required.');
    }

    const data = await transitService.getDepartures(system, stop, {
      time,
      windowMin,
      route,
      to,
      limit,
    });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function planJourney(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system : 'mtc';
    const from = typeof req.query.from === 'string' ? req.query.from.trim() : '';
    const to = typeof req.query.to === 'string' ? req.query.to.trim() : '';
    const time = typeof req.query.time === 'string' ? req.query.time : undefined;
    const arriveBy = req.query.arrive_by === 'true';
    const max = req.query.max ? Number(req.query.max) : 5;

    if (!from || !to) {
      throw new ValidationError('Both "from" and "to" parameters are required.');
    }

    const data = await transitService.planJourney(system, from, to, { time, arriveBy, max });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function getAlerts(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const system = typeof req.query.system === 'string' ? req.query.system : 'mtc';
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const kind = typeof req.query.kind === 'string' ? req.query.kind : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 20;

    const data = await transitService.getAlerts(system, { city, kind, limit });
    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}

export async function trackJourneyLeg(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const source = req.method === 'POST' && req.body && typeof req.body === 'object' ? req.body : req.query;
    const str = (key: string): string | undefined => {
      const val = (source as Record<string, unknown>)[key];
      return typeof val === 'string' && val.trim() ? val.trim() : undefined;
    };

    const route = str('route');
    if (!route) {
      throw new ValidationError('Parameter "route" (bus route number) is required.');
    }

    const stopsCountRaw = (source as Record<string, unknown>).stopsCount;
    const stopsCount =
      stopsCountRaw !== undefined && Number.isFinite(Number(stopsCountRaw)) ? Number(stopsCountRaw) : undefined;

    const includeEstRaw = (source as Record<string, unknown>).includeEstimated;
    const includeEstimated = includeEstRaw === true || includeEstRaw === 'true';

    const data = await journeyTrackingService.trackJourneyLeg({
      system: str('system') || 'mtc',
      route,
      towards: str('towards'),
      boardStop: str('boardStop'),
      boardStopId: str('boardStopId'),
      boardAt: str('boardAt'),
      alightStop: str('alightStop'),
      alightStopId: str('alightStopId'),
      arriveAt: str('arriveAt'),
      stopsCount,
      includeEstimated,
    });

    res.json({ success: true, ...data });
  } catch (err) {
    next(err);
  }
}
