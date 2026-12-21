const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../config');
const { RoutingError, getSafeRoutes } = require('./routing');

test('requests at most three walking alternatives, caches them, and limits a user', async () => {
  let upstreamCalls = 0;
  let requestedUrl;
  let requestedUserAgent;
  const fetchImpl = async (url, options) => {
    upstreamCalls += 1;
    requestedUrl = new URL(url);
    requestedUserAgent = options.headers['User-Agent'];
    return {
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{
          distance: 120,
          duration: 90,
          geometry: { coordinates: [[80.22, 13.05], [80.221, 13.05]] },
        }],
      }),
    };
  };
  const request = {
    userId: 'routing-cache-limit-test-user',
    fromLat: 13.05,
    fromLng: 80.22,
    toLat: 13.05,
    toLng: 80.221,
    fetchImpl,
  };

  for (let index = 0; index < 10; index += 1) {
    const result = await getSafeRoutes(request);
    assert.equal(result.routes.length, 1);
    assert.equal(result.routes[0].distanceMeters, 120);
  }
  await assert.rejects(getSafeRoutes(request), (error) =>
    error instanceof RoutingError && error.status === 429);

  assert.equal(upstreamCalls, 1);
  assert.equal(requestedUrl.searchParams.get('alternatives'), '3');
  assert.equal(requestedUrl.pathname, '/routed-foot/route/v1/foot/80.22,13.05;80.221,13.05');
  assert.equal(requestedUserAgent, config.geocoderUserAgent);
});
