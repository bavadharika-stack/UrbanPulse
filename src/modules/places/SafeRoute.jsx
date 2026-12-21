import React, { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import {
  MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap, useMapEvents,
} from 'react-leaflet';
import {
  AlertTriangle, Flag, Footprints, LocateFixed, MapPin, Route, Search, ShieldCheck,
} from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import { getSafeRoutes, searchPlaces } from '../../api';
import { useI18n } from '../../i18n/I18nProvider';

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

const ROUTE_COLORS = ['#2563eb', '#7c3aed', '#c2410c'];
const DEFAULT_CENTER = [13.0475, 80.2209];
const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const namedIcon = (label, className) => L.divIcon({
  className: 'safe-route-marker-wrapper',
  html: `<span class="safe-route-marker ${className}">${escapeHtml(label)}</span>`,
  iconSize: [42, 34],
  iconAnchor: [21, 17],
});

function MapPicker({ pickTarget, onPick }) {
  useMapEvents({
    click(event) {
      if (pickTarget) onPick(pickTarget, event.latlng);
    },
  });
  return null;
}

function FitRoutes({ routes, endpoints }) {
  const map = useMap();
  useEffect(() => {
    const points = [
      ...routes.flatMap((route) => route.coordinates.map(([longitude, latitude]) => [latitude, longitude])),
      ...Object.values(endpoints).filter(Boolean).map((point) => [point.latitude, point.longitude]),
    ];
    if (points.length > 1) map.fitBounds(L.latLngBounds(points), { padding: [32, 32], maxZoom: 16 });
    else if (points.length === 1) map.setView(points[0], 15);
  }, [map, routes, endpoints]);
  return null;
}

function PlaceSearch({ target, label, query, results, busy, onQueryChange, onSearch, onSelect }) {
  const { t } = useI18n();
  const inputId = `safe-route-${target}-search`;
  return (
    <div className="safe-route-search">
      <label className="form-label" htmlFor={inputId}>{t(label)}</label>
      <div className="safe-route-search-row">
        <input
          id={inputId}
          className="form-control input-no-prefix"
          type="search"
          maxLength={120}
          value={query}
          placeholder={t('Search for a place or address')}
          onChange={(event) => onQueryChange(target, event.target.value)}
        />
        <button type="button" className="btn btn-secondary" onClick={() => onSearch(target)} disabled={busy}>
          <Search size={16} /><span>{t('Search')}</span>
        </button>
      </div>
      {results.length > 0 && (
        <div className="safe-route-search-results" role="listbox" aria-label={t('Search results')}>
          {results.map((place, index) => (
            <button type="button" role="option" aria-selected="false"
              key={`${place.latitude}-${place.longitude}-${index}`}
              onClick={() => onSelect(target, place)}>
              <strong>{place.name}</strong>
              {place.address && <small>{place.address}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const formatDistance = (meters) => meters >= 1000
  ? `${(meters / 1000).toFixed(1)} km`
  : `${Math.round(meters)} m`;

const routeLabel = (route, index, t) => [
  route.isSafest ? t('Safest') : '',
  route.isShortest ? t('Shortest') : '',
  t('Route {count}', { count: index + 1 }),
].filter(Boolean).join(' · ');

export default function SafeRoute() {
  const { t } = useI18n();
  const [endpoints, setEndpoints] = useState({ start: null, end: null });
  const [queries, setQueries] = useState({ start: '', end: '' });
  const [searchResults, setSearchResults] = useState({ start: [], end: [] });
  const [searching, setSearching] = useState('');
  const [pickTarget, setPickTarget] = useState(null);
  const [routes, setRoutes] = useState([]);
  const [selectedRouteId, setSelectedRouteId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [locationBusy, setLocationBusy] = useState(false);

  const selectedRoute = useMemo(
    () => routes.find((route) => route.id === selectedRouteId),
    [routes, selectedRouteId],
  );

  const updateEndpoint = (target, point) => {
    setEndpoints((current) => ({ ...current, [target]: point }));
    setSearchResults((current) => ({ ...current, [target]: [] }));
    setRoutes([]);
    setSelectedRouteId('');
    setError('');
  };

  const handleSearch = async (target) => {
    if (queries[target].trim().length < 3) {
      setError(t('Enter at least 3 characters to search.'));
      return;
    }
    setSearching(target);
    setError('');
    try {
      const results = await searchPlaces(queries[target].trim());
      setSearchResults((current) => ({ ...current, [target]: results }));
      if (!results.length) setError(t('No places matched that search.'));
    } catch (searchError) {
      setError(searchError.message);
    } finally {
      setSearching('');
    }
  };

  const selectSearchResult = (target, place) => {
    updateEndpoint(target, place);
    setQueries((current) => ({ ...current, [target]: place.name }));
  };

  const handleMapPick = (target, point) => {
    updateEndpoint(target, {
      latitude: point.lat,
      longitude: point.lng,
      name: target === 'start' ? t('Map start point') : t('Map destination'),
    });
    setQueries((current) => ({
      ...current,
      [target]: target === 'start' ? t('Map start point') : t('Map destination'),
    }));
    setPickTarget(null);
  };

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setError(t('Location is not available in this browser.'));
      return;
    }
    setLocationBusy(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        updateEndpoint('start', {
          latitude: coords.latitude,
          longitude: coords.longitude,
          name: t('My location'),
        });
        setQueries((current) => ({ ...current, start: t('My location') }));
        setLocationBusy(false);
      },
      (locationError) => {
        setError(locationError.code === locationError.PERMISSION_DENIED
          ? t('Location permission was denied.')
          : t('Could not get your location. Please try again or choose it on the map.'));
        setLocationBusy(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const findRoutes = async (event) => {
    event.preventDefault();
    if (!endpoints.start || !endpoints.end) {
      setError(t('Choose both a start point and a destination.'));
      return;
    }
    setLoading(true);
    setError('');
    setRoutes([]);
    setSelectedRouteId('');
    try {
      const result = await getSafeRoutes({
        fromLat: endpoints.start.latitude,
        fromLng: endpoints.start.longitude,
        toLat: endpoints.end.latitude,
        toLng: endpoints.end.longitude,
      });
      setRoutes(result.routes);
      if (result.routes.length) {
        const safest = result.routes.find((route) => route.isSafest) || result.routes[0];
        setSelectedRouteId(safest.id);
      }
    } catch (routeError) {
      setError(routeError.message);
    } finally {
      setLoading(false);
    }
  };

  const handleQueryChange = (target, value) => {
    setQueries((current) => ({ ...current, [target]: value }));
    setSearchResults((current) => ({ ...current, [target]: [] }));
  };

  return (
    <div className="dashboard-container map-page safe-route-page">
      <section className="card">
        <div className="safe-route-heading">
          <div>
            <div className="user-role-tag">{t('Walking route planner')}</div>
            <h1 className="dashboard-title"><Route size={21} aria-hidden="true" />{t('Safe Route')}</h1>
            <p className="dashboard-subtitle">{t('Compare community-rated walking routes up to 15 km away.')}</p>
          </div>
        </div>
        <p className="safe-route-disclaimer">
          <AlertTriangle size={17} aria-hidden="true" />
          <span>{t('Safe-route scores use citizen ratings and reports; they are estimates, not a guarantee of safety.')}</span>
        </p>

        <form className="safe-route-form" onSubmit={findRoutes}>
          <div className="safe-route-endpoints">
            {['start', 'end'].map((target) => (
              <div className="safe-route-endpoint" key={target}>
                <PlaceSearch
                  target={target}
                  label={target === 'start' ? 'Start point' : 'Destination'}
                  query={queries[target]}
                  results={searchResults[target]}
                  busy={searching === target}
                  onQueryChange={handleQueryChange}
                  onSearch={handleSearch}
                  onSelect={selectSearchResult}
                />
                <button type="button"
                  className={`btn btn-sm ${pickTarget === target ? 'btn-primary' : 'btn-secondary'}`}
                  aria-pressed={pickTarget === target}
                  onClick={() => setPickTarget((current) => current === target ? null : target)}>
                  <MapPin size={15} /><span>{t('Choose on map')}</span>
                </button>
              </div>
            ))}
          </div>
          {pickTarget && (
            <p className="safe-route-map-instruction" role="status">
              {t('Click the map to choose the {point}.', { point: pickTarget === 'start' ? t('start point') : t('destination') })}
            </p>
          )}
          <div className="safe-route-actions">
            <button type="button" className="btn btn-secondary" onClick={useMyLocation} disabled={locationBusy}>
              <LocateFixed size={16} /><span>{t(locationBusy ? 'Getting your location…' : 'Use my location')}</span>
            </button>
            <button type="submit" className="btn btn-primary" disabled={loading}>
              <Route size={16} /><span>{t(loading ? 'Finding routes…' : 'Find routes')}</span>
            </button>
          </div>
        </form>

        {error && <div className="alert alert-error mt-3" role="alert">{error}</div>}

        <MapContainer center={DEFAULT_CENTER} zoom={12} scrollWheelZoom className="public-space-map safe-route-map">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <MapPicker pickTarget={pickTarget} onPick={handleMapPick} />
          <FitRoutes routes={routes} endpoints={endpoints} />
          {endpoints.start && (
            <Marker position={[endpoints.start.latitude, endpoints.start.longitude]} icon={namedIcon(t('Start'), 'safe-route-start')}>
              <Tooltip>{endpoints.start.name}</Tooltip>
            </Marker>
          )}
          {endpoints.end && (
            <Marker position={[endpoints.end.latitude, endpoints.end.longitude]} icon={namedIcon(t('End'), 'safe-route-end')}>
              <Tooltip>{endpoints.end.name}</Tooltip>
            </Marker>
          )}
          {routes.map((route, index) => {
            const color = route.isSafest ? '#15803d' : ROUTE_COLORS[index % ROUTE_COLORS.length];
            const points = route.coordinates.map(([longitude, latitude]) => [latitude, longitude]);
            const labelIndex = Math.floor(points.length / 2);
            return (
              <React.Fragment key={route.id}>
                <Polyline
                  positions={points}
                  pathOptions={{
                    color,
                    weight: route.id === selectedRouteId ? 9 : route.isSafest ? 7 : 5,
                    opacity: route.id === selectedRouteId ? 0.96 : 0.78,
                    dashArray: route.isShortest ? '12 6' : undefined,
                  }}
                  eventHandlers={{ click: () => setSelectedRouteId(route.id) }}
                >
                  <Tooltip sticky>{routeLabel(route, index, t)}</Tooltip>
                </Polyline>
                <Marker
                  position={points[labelIndex]}
                  icon={namedIcon(routeLabel(route, index, t), `safe-route-label${route.isSafest ? ' safest' : ''}`)}
                  interactive={false}
                  keyboard={false}
                />
              </React.Fragment>
            );
          })}
        </MapContainer>

        {routes.length > 0 && (
          <section className="safe-route-results" aria-label={t('Route comparisons')}>
            <h2>{t('Walking route alternatives')}</h2>
            {selectedRoute && (
              <p className="safe-route-selected" role="status">
                <Flag size={16} /> {t('Chosen route')}: {routeLabel(selectedRoute, routes.indexOf(selectedRoute), t)}
              </p>
            )}
            <div className="safe-route-cards">
              {routes.map((route, index) => (
                <article key={route.id}
                  className={`safe-route-card${route.id === selectedRouteId ? ' is-selected' : ''}${route.isSafest ? ' is-safest' : ''}`}
                  style={{ '--route-color': route.isSafest ? '#15803d' : ROUTE_COLORS[index % ROUTE_COLORS.length] }}>
                  <div className="safe-route-card-heading">
                    <h3>{routeLabel(route, index, t)}</h3>
                    {route.isSafest && <span className="safe-route-tag"><ShieldCheck size={14} />{t('Safest')}</span>}
                    {!route.isSafest && route.isShortest && (
                      <span className="safe-route-tag"><Flag size={14} />{t('Shortest')}</span>
                    )}
                  </div>
                  <div className="safe-route-stats">
                    <span><MapPin size={15} />{formatDistance(route.distanceMeters)}</span>
                    <span><Footprints size={15} />{t('{count} min walk', { count: route.walkingTimeMinutes })}</span>
                    <strong><ShieldCheck size={15} />{t('Safety score')}: {route.safetyScore}/100</strong>
                  </div>
                  <p className="safe-route-reason">{route.reason}</p>
                  {route.confidence === 'low' && (
                    <p className="safe-route-confidence low" role="alert">
                      <AlertTriangle size={15} />
                      {t('Low confidence: local ratings are sparse ({count}% of route samples have place data).', {
                        count: route.supportCoveragePercent,
                      })}
                    </p>
                  )}
                  {route.confidence === 'medium' && (
                    <p className="safe-route-confidence medium">
                      {t('Moderate confidence: ratings are available for {count}% of route samples.', {
                        count: route.supportCoveragePercent,
                      })}
                    </p>
                  )}
                  <p className="safe-route-weakest">
                    <strong>{t('Weakest stretch')}:</strong>{' '}
                    {route.weakestStretches.map((stretch) =>
                      `${stretch.startMeters}–${stretch.endMeters} m (${stretch.score}/100)`).join(', ')}
                  </p>
                  <button type="button"
                    className={`btn ${route.id === selectedRouteId ? 'btn-primary' : 'btn-secondary'} safe-route-choose`}
                    aria-pressed={route.id === selectedRouteId}
                    onClick={() => setSelectedRouteId(route.id)}>
                    {route.id === selectedRouteId ? t('Chosen route') : t('Choose this route')}
                  </button>
                </article>
              ))}
            </div>
          </section>
        )}
      </section>
    </div>
  );
}
