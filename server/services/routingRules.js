const { z } = require('zod');

const EARTH_RADIUS_METERS = 6371008.8;
const MAX_ROUTE_DISTANCE_METERS = 15000;
const ROUTE_SAMPLE_INTERVAL_METERS = 50;
const PLACE_SEARCH_RADIUS_METERS = 300;
const NEUTRAL_SAFETY_SCORE = 50;

const haversineDistance = (first, second) => {
  const toRadians = (degrees) => degrees * Math.PI / 180;
  const latitudeDelta = toRadians(second.latitude - first.latitude);
  const longitudeDelta = toRadians(second.longitude - first.longitude);
  const firstLatitude = toRadians(first.latitude);
  const secondLatitude = toRadians(second.latitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(firstLatitude) * Math.cos(secondLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const boundedA = Math.min(1, Math.max(0, a));
  return 2 * EARTH_RADIUS_METERS * Math.atan2(Math.sqrt(boundedA), Math.sqrt(1 - boundedA));
};

const coordinateQueryValue = (minimum, maximum) => z.preprocess(
  (value) => typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN,
  z.number().finite().min(minimum).max(maximum),
);

const safeRouteQuerySchema = z.object({
  fromLat: coordinateQueryValue(-90, 90),
  fromLng: coordinateQueryValue(-180, 180),
  toLat: coordinateQueryValue(-90, 90),
  toLng: coordinateQueryValue(-180, 180),
}).superRefine((coordinates, context) => {
  const distance = haversineDistance(
    { latitude: coordinates.fromLat, longitude: coordinates.fromLng },
    { latitude: coordinates.toLat, longitude: coordinates.toLng },
  );
  if (distance > MAX_ROUTE_DISTANCE_METERS) {
    context.addIssue({
      code: 'custom',
      path: ['toLat'],
      message: 'Start and end points must be no more than 15 km apart.',
    });
  }
});

const interpolateCoordinate = (start, end, fraction) => ({
  latitude: start.latitude + (end.latitude - start.latitude) * fraction,
  longitude: start.longitude + (end.longitude - start.longitude) * fraction,
});

const sampleLine = (coordinates, intervalMeters = ROUTE_SAMPLE_INTERVAL_METERS) => {
  if (!Array.isArray(coordinates) || coordinates.length < 2
    || !Number.isFinite(intervalMeters) || intervalMeters <= 0) {
    throw new TypeError('A route needs at least two coordinates and a positive sample interval.');
  }
  const points = coordinates.map((coordinate) => {
    if (!Array.isArray(coordinate) || coordinate.length < 2
      || !Number.isFinite(coordinate[0]) || !Number.isFinite(coordinate[1])
      || Math.abs(coordinate[1]) > 90 || Math.abs(coordinate[0]) > 180) {
      throw new TypeError('Route geometry contains invalid coordinates.');
    }
    return { latitude: coordinate[1], longitude: coordinate[0] };
  });
  const segments = [];
  let totalDistance = 0;
  for (let index = 0; index < points.length - 1; index += 1) {
    const distance = haversineDistance(points[index], points[index + 1]);
    segments.push({ start: points[index], end: points[index + 1], startDistance: totalDistance, distance });
    totalDistance += distance;
  }

  const distances = [];
  for (let distance = 0; distance < totalDistance; distance += intervalMeters) distances.push(distance);
  if (!distances.length || totalDistance - distances[distances.length - 1] > 0.01) {
    distances.push(totalDistance);
  } else {
    distances[distances.length - 1] = totalDistance;
  }

  return distances.map((distanceMeters) => {
    const segment = segments.find((item) => distanceMeters <= item.startDistance + item.distance)
      || segments[segments.length - 1];
    const fraction = segment.distance === 0
      ? 0
      : Math.max(0, Math.min(1, (distanceMeters - segment.startDistance) / segment.distance));
    return { ...interpolateCoordinate(segment.start, segment.end, fraction), distanceMeters };
  });
};

const isScore = (value) => Number.isFinite(value) && value >= 0 && value <= 100;

const scoreRouteSafety = ({ samples, places, safetyReports }) => {
  if (!Array.isArray(samples) || !samples.length) {
    throw new TypeError('At least one route sample is required.');
  }
  const reportsBySample = [];
  const scoredSamples = samples.map((sample) => {
    let weightedScoreTotal = 0;
    let totalWeight = 0;
    let weightedSupportTotal = 0;
    let supportingPlaces = 0;
    for (const place of places) {
      const distance = haversineDistance(sample, place);
      if (distance > PLACE_SEARCH_RADIUS_METERS) continue;
      const placeScores = [place.safety, place.lighting, place.walkability].filter(isScore);
      if (!placeScores.length) continue;
      const weight = 1 / Math.max(distance, 25);
      for (const score of placeScores) {
        weightedScoreTotal += score * weight;
        totalWeight += weight;
      }
      weightedSupportTotal += (place.supportCount || 0) * weight;
      supportingPlaces += weight;
    }

    // Place dimensions are existing 0–100 scores derived from citizen ratings. Each 50 m
    // sample gets equal weight; safety, lighting, and walkability are combined with 1/distance
    // weights within 300 m, while unsupported samples use neutral 50 and lower confidence.
    // Each open, verified safety report subtracts up to 15 points by proximity, tapering to
    // zero at 300 m; the total penalty is capped at 45.
    const nearbyReports = safetyReports.filter((report) =>
      haversineDistance(sample, report) <= PLACE_SEARCH_RADIUS_METERS);
    reportsBySample.push(nearbyReports);
    const nearbyScore = totalWeight ? weightedScoreTotal / totalWeight : NEUTRAL_SAFETY_SCORE;
    const reportPenalty = Math.min(45, nearbyReports.reduce((sum, report) => {
      const distance = haversineDistance(sample, report);
      return sum + 15 * (1 - distance / PLACE_SEARCH_RADIUS_METERS);
    }, 0));
    return {
      distanceMeters: sample.distanceMeters,
      score: Math.max(0, Math.min(100, nearbyScore - reportPenalty)),
      hasData: totalWeight > 0,
      supportCount: supportingPlaces ? weightedSupportTotal / supportingPlaces : 0,
    };
  });

  const dataSamples = scoredSamples.filter((sample) => sample.hasData);
  const supportCoverage = dataSamples.length / scoredSamples.length;
  const averageSupportCount = dataSamples.length
    ? dataSamples.reduce((sum, sample) => sum + sample.supportCount, 0) / dataSamples.length
    : 0;
  const safetyScore = Math.round(
    scoredSamples.reduce((sum, sample) => sum + sample.score, 0) / scoredSamples.length,
  );
  const confidence = supportCoverage >= 0.75 && averageSupportCount >= 3
    ? 'high'
    : supportCoverage >= 0.4 && averageSupportCount >= 1.5
      ? 'medium'
      : 'low';

  const weakestThreshold = Math.min(45, safetyScore - 10);
  const weakRuns = [];
  let activeRun = [];
  scoredSamples.forEach((sample, index) => {
    if (sample.score <= weakestThreshold) {
      activeRun.push({ ...sample, index });
    } else if (activeRun.length) {
      weakRuns.push(activeRun);
      activeRun = [];
    }
  });
  if (activeRun.length) weakRuns.push(activeRun);
  if (!weakRuns.length) {
    const weakestSample = scoredSamples.reduce((weakest, sample) =>
      sample.score < weakest.score ? sample : weakest, scoredSamples[0]);
    weakRuns.push([{ ...weakestSample, index: scoredSamples.indexOf(weakestSample) }]);
  }
  const weakestStretches = weakRuns
    .map((run) => ({
      startMeters: Math.round(run[0].distanceMeters),
      endMeters: Math.round(Math.min(
        samples[samples.length - 1].distanceMeters,
        run[run.length - 1].distanceMeters + ROUTE_SAMPLE_INTERVAL_METERS,
      )),
      score: Math.round(run.reduce((sum, sample) => sum + sample.score, 0) / run.length),
    }))
    .sort((left, right) => left.score - right.score)
    .slice(0, 3);

  const poorlyLitPlaces = places.filter((place) =>
    isScore(place.lighting) && place.lighting < 40
      && samples.some((sample) => haversineDistance(sample, place) <= PLACE_SEARCH_RADIUS_METERS));
  const nearbyReportIds = new Set(reportsBySample.flat().map((report) => report.id ?? report));
  let reason;
  if (poorlyLitPlaces.length) {
    reason = `Passes ${poorlyLitPlaces.length} poorly lit place${poorlyLitPlaces.length === 1 ? '' : 's'}`;
  } else if (nearbyReportIds.size) {
    reason = `Near ${nearbyReportIds.size} open verified safety report${nearbyReportIds.size === 1 ? '' : 's'}`;
  } else if (!dataSamples.length) {
    reason = 'No nearby rating data; safety score is neutral';
  } else {
    reason = 'Based on nearby safety, lighting, and walkability ratings';
  }

  return {
    safetyScore,
    confidence,
    supportCoveragePercent: Math.round(supportCoverage * 100),
    weakestStretches,
    reason,
  };
};

module.exports = {
  MAX_ROUTE_DISTANCE_METERS,
  PLACE_SEARCH_RADIUS_METERS,
  ROUTE_SAMPLE_INTERVAL_METERS,
  NEUTRAL_SAFETY_SCORE,
  haversineDistance,
  safeRouteQuerySchema,
  sampleLine,
  scoreRouteSafety,
};
