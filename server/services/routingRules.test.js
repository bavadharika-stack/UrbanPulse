const test = require('node:test');
const assert = require('node:assert/strict');
const {
  NEUTRAL_SAFETY_SCORE,
  safeRouteQuerySchema,
  sampleLine,
  scoreRouteSafety,
} = require('./routingRules');

test('samples line geometry at roughly 50 metre intervals and includes its endpoint', () => {
  const samples = sampleLine([[0, 0], [0.001, 0]]);
  assert.equal(samples.length, 4);
  assert.equal(samples[0].distanceMeters, 0);
  assert.ok(Math.abs(samples[1].distanceMeters - 50) < 0.01);
  assert.ok(Math.abs(samples[2].distanceMeters - 100) < 0.01);
  assert.ok(samples[3].distanceMeters > samples[2].distanceMeters);
  assert.ok(samples[3].longitude > samples[2].longitude);
});

test('scores nearby ratings with inverse-distance weighting and penalizes nearby verified safety reports', () => {
  const samples = [{ latitude: 0, longitude: 0, distanceMeters: 0 }];
  const place = {
    latitude: 0,
    longitude: 0,
    safety: 80,
    lighting: 80,
    walkability: 80,
    supportCount: 5,
  };
  const withoutReport = scoreRouteSafety({ samples, places: [place], safetyReports: [] });
  const withReport = scoreRouteSafety({
    samples,
    places: [place],
    safetyReports: [{ id: 1, latitude: 0, longitude: 0 }],
  });
  assert.equal(withoutReport.safetyScore, 80);
  assert.equal(withoutReport.confidence, 'high');
  assert.equal(withReport.safetyScore, 65);
  assert.match(withReport.reason, /open verified safety report/);
});

test('gives closer rated places more influence than farther places', () => {
  const result = scoreRouteSafety({
    samples: [{ latitude: 0, longitude: 0, distanceMeters: 0 }],
    places: [
      { latitude: 0, longitude: 0, safety: 100, supportCount: 3 },
      { latitude: 0, longitude: 0.001, safety: 0, supportCount: 3 },
    ],
    safetyReports: [],
  });
  assert.ok(result.safetyScore > 60);
});

test('uses a neutral score and low confidence when no nearby place data exists', () => {
  const result = scoreRouteSafety({
    samples: [{ latitude: 0, longitude: 0, distanceMeters: 0 }],
    places: [],
    safetyReports: [],
  });
  assert.equal(result.safetyScore, NEUTRAL_SAFETY_SCORE);
  assert.equal(result.confidence, 'low');
  assert.equal(result.supportCoveragePercent, 0);
  assert.match(result.reason, /No nearby rating data/);
  assert.equal(result.weakestStretches.length, 1);
});

test('validates coordinate bounds and rejects trips over 15 km', () => {
  const valid = safeRouteQuerySchema.safeParse({
    fromLat: '13.05',
    fromLng: '80.25',
    toLat: '13.1',
    toLng: '80.25',
  });
  assert.equal(valid.success, true);

  const outOfBounds = safeRouteQuerySchema.safeParse({
    fromLat: '91',
    fromLng: '80.25',
    toLat: '13.1',
    toLng: '80.25',
  });
  assert.equal(outOfBounds.success, false);

  const tooFar = safeRouteQuerySchema.safeParse({
    fromLat: '0',
    fromLng: '0',
    toLat: '0.14',
    toLng: '0',
  });
  assert.equal(tooFar.success, false);
});
