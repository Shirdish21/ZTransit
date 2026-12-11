import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { transitService } from './transitService.ts';
import { liveTrackingService } from './liveTrackingService.ts';

const MODEL_NAME = 'gemini-4-hydrogen';

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface ExtractedTransitQuery {
  intent:
    | 'journey_plan'
    | 'stop_departures'
    | 'route_info'
    | 'nearby_stops'
    | 'live_buses'
    | 'alerts'
    | 'general_transit_question';
  system: string;
  from?: string;
  to?: string;
  stop?: string;
  route?: string;
  useUserLocation?: boolean;
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured in the server environment. Please add your Gemini API key in the Settings > Secrets panel.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function heuristicExtractIntent(question: string): ExtractedTransitQuery {
  const q = question.trim();
  const lower = q.toLowerCase();

  let system = 'mtc';
  if (lower.includes('bengaluru') || lower.includes('bangalore') || lower.includes('bmtc')) system = 'bmtc';
  else if (lower.includes('delhi') || lower.includes('dtc')) system = 'delhi';
  else if (lower.includes('mumbai') || lower.includes('best')) system = 'mumbai';
  else if (lower.includes('pune') || lower.includes('pmpml')) system = 'pmpml';
  else if (lower.includes('hyderabad') || lower.includes('tgsrtc')) system = 'tgsrtc';

  const fromToMatch = q.match(/from\s+([A-Za-z0-9\s.,'-]+?)\s+to\s+([A-Za-z0-9\s.,'-]+?)(?:\?|$|\s+by\s+|\s+at\s+|\s+via\s+)/i);
  const routeMatch = q.match(/\b(?:route|bus)\s+(?:no\.?|number)?\s*([A-Z]{0,3}\d{1,4}[A-Z]{0,4})\b/i);
  const toOnlyMatch = !fromToMatch ? q.match(/(?:reach|go to|to)\s+([A-Za-z0-9\s.,'-]+?)(?:\?|$|\s+by\s+)/i) : null;

  if (fromToMatch) {
    return {
      intent: 'journey_plan',
      system,
      from: fromToMatch[1].trim(),
      to: fromToMatch[2].trim(),
      route: routeMatch?.[1]?.toUpperCase(),
    };
  }
  if (lower.includes('alert') || lower.includes('diversion') || lower.includes('traffic')) {
    return { intent: 'alerts', system, route: routeMatch?.[1]?.toUpperCase() };
  }
  if (lower.includes('nearby') || lower.includes('near me')) {
    return { intent: 'nearby_stops', system, useUserLocation: true };
  }
  if (routeMatch) {
    return { intent: 'route_info', system, route: routeMatch[1].toUpperCase() };
  }
  if (toOnlyMatch) {
    return { intent: 'journey_plan', system, to: toOnlyMatch[1].trim() };
  }
  return { intent: 'general_transit_question', system };
}

export class GeminiTransitAssistantService {
  private async generateWithRetry(
    ai: GoogleGenAI,
    params: Parameters<GoogleGenAI['models']['generateContent']>[0]
  ) {
    const modelsToTry = [MODEL_NAME, 'gemini-3.5-flash-lite'];
    let lastErr: unknown;

    for (const model of modelsToTry) {
      try {
        const mergedConfig = {
          ...(params.config ?? {}),
          ...(model === 'gemini-4-hydrogen'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        };
        return await Promise.race([
          ai.models.generateContent({
            ...params,
            model,
            config: mergedConfig,
          }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Gemini request timed out on ${model}`)), 13000)
          ),
        ]);
      } catch (err: unknown) {
        lastErr = err;
        const status = (err as { status?: number })?.status;
        const msg = err instanceof Error ? err.message : '';
        const isTransient =
          status === 500 ||
          status === 502 ||
          status === 503 ||
          status === 504 ||
          status === 429 ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('INTERNAL') ||
          msg.includes('500') ||
          msg.includes('502') ||
          msg.includes('503') ||
          msg.includes('504') ||
          msg.includes('fetch failed') ||
          msg.includes('ECONNRESET') ||
          msg.includes('timed out');
        if (!isTransient) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    throw lastErr;
  }

  private async extractIntent(
    ai: GoogleGenAI,
    question: string,
    history: ChatHistoryTurn[]
  ): Promise<ExtractedTransitQuery> {
    const heuristic = heuristicExtractIntent(question);
    // If heuristic clearly found a from->to journey or route/alerts, use it immediately or enrich quickly
    if (heuristic.intent === 'journey_plan' && heuristic.from && heuristic.to) {
      return heuristic;
    }

    const recentHistory = history
      .slice(-4)
      .map((h) => `${h.role.toUpperCase()}: ${h.content}`)
      .join('\n');

    const prompt = `
Recent conversation:
${recentHistory || 'None'}

Latest user question:
"${question}"

Extract the structured transit query parameters. Default system is "mtc" (Chennai MTC) unless the user clearly asks about another Indian city (e.g., "bmtc" for Bengaluru, "delhi", "mumbai", "pmpml" for Pune, "hyderabad", "apsrtc").
`;

    try {
      const response = await this.generateWithRetry(ai, {
        model: MODEL_NAME,
        contents: prompt,
        config: {
          systemInstruction:
            'You extract structured public transit query intent from natural language. Do not invent route numbers or stop names not implied by the user.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              intent: {
                type: Type.STRING,
                description:
                  'One of: journey_plan, stop_departures, route_info, nearby_stops, live_buses, alerts, general_transit_question',
              },
              system: {
                type: Type.STRING,
                description: 'Transit system id, default mtc for Chennai',
              },
              from: {
                type: Type.STRING,
                description: 'Origin location or bus stop name if specified',
              },
              to: {
                type: Type.STRING,
                description: 'Destination location or bus stop name if specified',
              },
              stop: {
                type: Type.STRING,
                description: 'Specific bus stop name if asking for departures or stop info',
              },
              route: {
                type: Type.STRING,
                description: 'Bus route number/code if mentioned (e.g., 21G, 570, 18A)',
              },
              useUserLocation: {
                type: Type.BOOLEAN,
                description: 'True if user asks for nearby stops or buses near them',
              },
            },
            required: ['intent', 'system'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Partial<ExtractedTransitQuery>;
      return {
        intent: parsed.intent || 'general_transit_question',
        system: parsed.system || 'mtc',
        from: parsed.from || undefined,
        to: parsed.to || undefined,
        stop: parsed.stop || undefined,
        route: parsed.route || undefined,
        useUserLocation: Boolean(parsed.useUserLocation),
      };
    } catch {
      return {
        intent: 'general_transit_question',
        system: 'mtc',
      };
    }
  }

  async answerTransitQuestion(params: {
    question: string;
    history?: ChatHistoryTurn[];
    system?: string;
    userLat?: number;
    userLon?: number;
  }): Promise<{
    answer: string;
    intent: ExtractedTransitQuery;
    dataSources: string[];
    retrievedDataSummary: Record<string, unknown>;
  }> {
    const ai = getGeminiClient();
    const history = params.history ?? [];
    const extracted = await this.extractIntent(ai, params.question, history);
    const activeSystem = params.system || extracted.system || 'mtc';

    const retrieved: Record<string, unknown> = {
      system: activeSystem,
      currentIstTime: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
    };
    const dataSources: string[] = [];
    const errors: string[] = [];

    // Retrieve genuine data from Reclaim City APIs based on extracted intent
    try {
      if (extracted.intent === 'journey_plan' && (extracted.from || (params.userLat && params.userLon)) && extracted.to) {
        const originQuery =
          extracted.from || (params.userLat && params.userLon ? `${params.userLat},${params.userLon}` : '');
        if (originQuery) {
          const plan = await transitService.planJourney(activeSystem, originQuery, extracted.to);
          retrieved.journeyPlan = {
            from: plan.from,
            to: plan.to,
            timeInfo: plan.timeInfo,
            options: plan.options.slice(0, 4),
            mapUrl: plan.mapUrl,
          };
          dataSources.push('Reclaim City Transit API (/transit/v1/plan)');
        }
      } else if (extracted.to && !extracted.from && params.userLat && params.userLon) {
        const plan = await transitService.planJourney(
          activeSystem,
          `${params.userLat},${params.userLon}`,
          extracted.to
        );
        retrieved.journeyPlan = {
          from: plan.from,
          to: plan.to,
          timeInfo: plan.timeInfo,
          options: plan.options.slice(0, 4),
          mapUrl: plan.mapUrl,
        };
        dataSources.push('Reclaim City Transit API (/transit/v1/plan)');
      } else if (extracted.to && !extracted.from) {
        // User asked "Which buses go to Guindy?" without origin
        const stopSearch = await transitService.searchStops(activeSystem, extracted.to, 6);
        retrieved.destinationStops = stopSearch.places;
        dataSources.push('Reclaim City Transit API (/transit/v1/stops)');
        if (stopSearch.places[0]) {
          const deps = await transitService.getDepartures(activeSystem, extracted.to, { limit: 15 });
          retrieved.departuresAtDestination = {
            stop: deps.stop,
            timeWindow: deps.timeWindow,
            routesServingStop: deps.scheduledRoutesSummary.slice(0, 15),
            liveDepartures: deps.liveDepartures.slice(0, 10),
          };
          dataSources.push('Reclaim City Transit API (/transit/v1/departures)');
        }
      }
    } catch (err) {
      errors.push(`Journey/destination lookup failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }

    try {
      if ((extracted.intent === 'stop_departures' || extracted.stop) && !retrieved.departuresAtDestination) {
        const stopQuery = extracted.stop || extracted.to || extracted.from;
        if (stopQuery) {
          const deps = await transitService.getDepartures(activeSystem, stopQuery, {
            route: extracted.route,
            limit: 15,
          });
          retrieved.stopDepartures = {
            stop: deps.stop,
            timeWindow: deps.timeWindow,
            liveFeedAgeSeconds: deps.liveFeedAgeSeconds,
            liveDepartures: deps.liveDepartures.slice(0, 12),
            scheduledRoutesSummary: deps.scheduledRoutesSummary.slice(0, 15),
            scheduledDepartures: deps.scheduledDepartures.slice(0, 12),
          };
          dataSources.push('Reclaim City Transit API (/transit/v1/departures)');
        }
      }
    } catch (err) {
      errors.push(`Departures lookup failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }

    try {
      if (extracted.route) {
        const routeInfo = await transitService.getRouteInfo(activeSystem, extracted.route);
        retrieved.routeInfo = {
          route: routeInfo.route,
          mapUrl: routeInfo.mapUrl,
          directions: routeInfo.directions.map((d) => ({
            towards: d.towards,
            tripsADay: d.tripsADay,
            firstBus: d.firstBus,
            lastBus: d.lastBus,
            runMinutes: d.runMinutes,
            stopsCount: d.stopsCount,
            firstStops: d.stops.slice(0, 8).map((s) => s.name),
            lastStops: d.stops.slice(-6).map((s) => s.name),
          })),
        };
        dataSources.push('Reclaim City Transit API (/transit/v1/route)');

        const liveBuses = await transitService.getBusesOnTransitApi(activeSystem, {
          route: extracted.route,
          limit: 10,
        });
        retrieved.liveBusesOnRoute = liveBuses;
        dataSources.push('Reclaim City Transit API (/transit/v1/buses)');
      }
    } catch (err) {
      errors.push(`Route/live bus lookup failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }

    try {
      if (
        (extracted.useUserLocation || extracted.intent === 'nearby_stops') &&
        params.userLat !== undefined &&
        params.userLon !== undefined
      ) {
        const nearby = await transitService.getNearbyStops(activeSystem, params.userLat, params.userLon, 8);
        retrieved.nearbyStops = nearby.stops;
        dataSources.push('Reclaim City Transit API (/transit/v1/stops nearby)');
      }
    } catch (err) {
      errors.push(`Nearby stops lookup failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }

    try {
      if (extracted.intent === 'alerts' || extracted.intent === 'live_buses') {
        const alerts = await transitService.getAlerts(activeSystem, { limit: 5 });
        retrieved.alerts = alerts;
        dataSources.push('Reclaim City Transit API (/transit/v1/alerts)');
      }
      if (activeSystem === 'mtc' || activeSystem === 'mapsv2') {
        const feedStatus = await liveTrackingService.getFeedStatus();
        retrieved.mtcLiveFeedStatus = {
          healthy: feedStatus.healthy,
          vehiclesCount: feedStatus.vehiclesCount,
          onTripCount: feedStatus.onTripCount,
          newestFixAgeSeconds: feedStatus.newestFixAgeSeconds,
          generatedIso: feedStatus.generatedIso,
        };
        dataSources.push('Chennai MTC GTFS-RT Feed Status (/mapsv2/rt/status.json)');
      }
    } catch (err) {
      errors.push(`Live status/alerts lookup failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }

    if (errors.length > 0) {
      retrieved.apiErrors = errors;
    }

    const recentHistory = history
      .slice(-6)
      .map((h) => `${h.role === 'user' ? 'User' : 'ZTransit Assistant'}: ${h.content}`)
      .join('\n');

    const groundingPrompt = `
Conversation History:
${recentHistory || 'None'}

User Question:
${params.question}

RETRIEVED_TRANSIT_DATA (Factual API output — the ONLY source of truth):
${JSON.stringify(retrieved, null, 2)}
`;

    const finalResponse = await this.generateWithRetry(ai, {
      model: MODEL_NAME,
      contents: groundingPrompt,
      config: {
        systemInstruction: `You are ZTransit AI Travel Assistant, a helpful, concise, and strictly truthful public transport guide focused on Chennai MTC and Indian transit systems.

CRITICAL RULES:
1. Base EVERY bus route number, stop name, transfer, walk distance, departure time, arrival time, duration, delay, and live bus count strictly on RETRIEVED_TRANSIT_DATA.
2. NEVER invent or guess bus routes, schedules, fares, travel times, stop names, or GPS positions.
3. If RETRIEVED_TRANSIT_DATA lacks the information needed (for example, no origin was given for a journey, or the API returned an error or empty results), honestly state what information is missing and ask the user for the needed detail (e.g., origin stop or GPS location).
4. Explain journeys in clear, commuter-friendly language: state where to walk/board, which route number(s) to take, whether transfers are required, and estimated ride/total times when provided by the planner.
5. Clearly note when departure times come from the weekday timetable vs. live GPS predictions.`,
      },
    });

    const answerText =
      finalResponse.text?.trim() ||
      'I could not generate a response from the retrieved transit data. Please try rephrasing your question.';

    return {
      answer: answerText,
      intent: extracted,
      dataSources: Array.from(new Set(dataSources)),
      retrievedDataSummary: retrieved,
    };
  }
}

export const geminiService = new GeminiTransitAssistantService();
