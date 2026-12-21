const config = require('../config');
const { db } = require('../db');
const { scoreLocation } = require('./scoreEngine');
const {
  ROUTE_SAMPLE_INTERVAL_METERS,
  sampleLine,
  scoreRouteSafety,
} = require('./routingRules');

const CACHE_DURATION_MS = 5 * 60 * 1000;
const USER_WINDOW_MS = 60 * 1000;
const USER_REQUEST_LIMIT = 10;
const UPSTREAM_INTERVAL_MS = 1000;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CACHE_SIZE = 500;
const cache = new Map();
const userRequests = new Map();
const inFlight = new Map();
let nextUpstreamRequestAt = 0;
let upstreamQueue = Promise.resolve();

class RoutingError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'RoutingError';
    this.status = status;
  }
}

const enforceUserLimit = (userId, now = Date.now()) => {
  const requests = (userRequests.get(userId) || []).filter((time) => now - time < USER_WINDOW_MS);
  if (requests.length >= USER_REQUEST_LIMIT) {
    userRequests.set(userId, requests);
    throw new RoutingError('Route request limit reached. Please wait a minute before trying again.', 429);
  }
  requests.push(now);
  userRequests.set(userId, requests);
};

const requestUpstream = async (url, fetchImpl = fetch) => {
  const request = upstreamQueue.then(async () => {
    const waitMs = Math.max(0, nextUpstreamRequestAt - Date.now());
    if (waitMs) await new Promise((resolve) => setTimeout(resolve, waitMs));
    nextUpstreamRequestAt = Date.now() + UPSTREAM_INTERVAL_MS;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await fetchImpl(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': config.geocoderUserAgent,
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }
  });
  upstreamQueue = request.catch(() => {});
  return request;
};

const getRouteContext = () => {
  const locations = db.prepare(`
    SELECT id, name, latitude, longitude
    FROM locations
    WHERE status = 'active' AND latitude IS NOT NULL AND longitude IS NOT NULL
  `).all();
  const ratings = db.prepare(`
    SELECT location_id AS locationId, safety, lighting, seating
    FROM ratings
  `).all();
  const safetyReports = db.prepare(`
    SELECT reports.id, locations.latitude, locations.longitude
    FROM reports
    JOIN locations ON locations.id = reports.location_id
    WHERE reports.category = 'Public Safety'
      AND reports.status IN ('pending', 'accepted', 'in_progress')
      AND reports.verified = 1
      AND reports.fake_flagged = 0
      AND locations.status = 'active'
      AND locations.latitude IS NOT NULL AND locations.longitude IS NOT NULL
  `).all();

  const ratingsByLocation = new Map();
  ratings.forEach((rating) => {
    const placeRatings = ratingsByLocation.get(rating.locationId) || [];
    placeRatings.push(rating);
    ratingsByLocation.set(rating.locationId, placeRatings);
  });
  const places = locations.map((location) => {
    const placeRatings = ratingsByLocation.get(location.id) || [];
    const score = scoreLocation({ location, ratings: placeRatings, reports: [] });
    const lightingRatings = placeRatings
      .map((rating) => rating.lighting)
      .filter((value) => value !== null && value !== undefined);
    const lighting = lightingRatings.length
      ? lightingRatings.reduce((sum, value) => sum + value, 0) / lightingRatings.length * 20
      : null;
    return {
      ...location,
      safety: score.scores.safety,
      lighting,
      walkability: score.scores.walkability,
      supportCount: (score.scoreCounts.safety + score.scoreCounts.walkability) / 2,
    };
  });
  return { places, safetyReports };
};

const routeCacheKey = ({ fromLat, fromLng, toLat, toLng }) =>
  [fromLat, fromLng, toLat, toLng].map((coordinate) => coordinate.toFixed(5)).join(',');

const buildRouteUrl = ({ fromLat, fromLng, toLat, toLng }) => {
  const baseUrl = config.routingBaseUrl.replace(/\/+$/, '');
  const coordinates = `${fromLng},${fromLat};${toLng},${toLat}`;
  const url = new URL(`${baseUrl}/route/v1/foot/${coordinates}`);
  url.searchParams.set('alternatives', '3');
  url.searchParams.set('overview', 'full');
  url.searchParams.set('geometries', 'geojson');
  url.searchParams.set('steps', 'false');
  return url;
};

const getSafeRoutes = async ({ userId, fetchImpl = fetch, ...coordinates }) => {
  enforceUserLimit(String(userId));
  const key = routeCacheKey(coordinates);
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.result;
  if (cached) cache.delete(key);
  if (inFlight.has(key)) return inFlight.get(key);

  const routeRequest = (async () => {
    let response;
    try {
      response = await requestUpstream(buildRouteUrl(coordinates), fetchImpl);
    } catch (error) {
      throw new RoutingError(error.name === 'AbortError'
        ? 'Walking routes timed out. Please try again shortly.'
        : 'Walking routes are temporarily unavailable. Please try again later.');
    }
    if (!response.ok) {
      throw new RoutingError('Walking routes are temporarily unavailable. Please try again later.');
    }

    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      throw new RoutingError('The walking route service returned an unreadable response.');
    }
    if (payload.code !== 'Ok' || !Array.isArray(payload.routes) || !payload.routes.length) {
      throw new RoutingError('No walking route was found for these locations. Try nearby points.');
    }

    const { places, safetyReports } = getRouteContext();
    const routes = payload.routes.slice(0, 3).map((route, index) => {
      const routeCoordinates = route.geometry?.coordinates;
      if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2
        || !Number.isFinite(route.distance) || !Number.isFinite(route.duration)) {
        throw new RoutingError('The walking route service returned invalid route details.');
      }
      const samples = sampleLine(routeCoordinates, ROUTE_SAMPLE_INTERVAL_METERS);
      return {
        id: `route-${index + 1}`,
        distanceMeters: Math.round(route.distance),
        walkingTimeMinutes: Math.max(1, Math.round(route.duration / 60)),
        coordinates: routeCoordinates,
        ...scoreRouteSafety({ samples, places, safetyReports }),
      };
    });
    const shortest = routes.reduce((best, route) =>
      route.distanceMeters < best.distanceMeters ? route : best, routes[0]);
    const safest = routes.reduce((best, route) =>
      route.safetyScore > best.safetyScore ? route : best, routes[0]);
    const result = {
      routes: routes.map((route) => ({
        ...route,
        isSafest: route.id === safest.id,
        isShortest: route.id === shortest.id,
      })),
    };
    if (cache.size >= MAX_CACHE_SIZE) cache.delete(cache.keys().next().value);
    cache.set(key, { result, expiresAt: Date.now() + CACHE_DURATION_MS });
    return result;
  })();
  inFlight.set(key, routeRequest);
  try {
    return await routeRequest;
  } finally {
    inFlight.delete(key);
  }
};

module.exports = { RoutingError, getSafeRoutes };
