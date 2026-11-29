import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UI_LANGUAGES, translateNav, translateText } from './i18n.js';
import { ComposableMap, Geographies, Geography, Marker } from 'react-simple-maps';

const API_BASE = (import.meta.env.VITE_API_BASE || 'http://127.0.0.1:8000').replace(/\/$/, '');
const navItems = [
  { id: 'overview', label: 'Overview', glyph: '◫' },
  { id: 'history', label: 'Historical data', glyph: '▤' },
  { id: 'signals', label: 'Global signals', glyph: '↗' },
  { id: 'india-reports', label: 'India reports', glyph: '▧' },
  { id: 'report-review', label: 'Report review queue', glyph: '✓', adminOnly: true },
  { id: 'staged-data', label: 'Staged NCDC data', glyph: '▦', adminOnly: true },
  { id: 'anomalies', label: 'Anomaly detection', glyph: '⌁' },
  { id: 'map', label: 'Map & hotspots', glyph: '⌖' },
  { id: 'assistant', label: 'Evidence assistant', glyph: '✦' },
];
async function api(path, options = {}) {
  const { headers: customHeaders = {}, ...fetchOptions } = options;

  const publicAuthPaths = [
    '/auth/login',
    '/auth/register',
    '/auth/user/login',
  ];

  const isPublicAuth = publicAuthPaths.includes(path);
  const token = sessionStorage.getItem('sk_access_token');

  const headers = {
    'Content-Type': 'application/json',
    ...(token && !isPublicAuth
      ? { Authorization: `Bearer ${token}` }
      : {}),
    ...customHeaders,
  };

  const response = await fetch(`${API_BASE}${path}`, {
    cache: token && !isPublicAuth ? 'no-store' : 'default',
    ...fetchOptions,
    headers,
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401 && !isPublicAuth && sessionStorage.getItem('sk_access_token') === token) {
      sessionStorage.removeItem('sk_access_token');
      window.dispatchEvent(new Event('sk-auth-expired'));
    }

    const detail = typeof body.detail === 'string'
      ? body.detail
      : `Request failed (${response.status})`;

    throw new Error(detail);
  }

  return body;
}
function formatNumber(value) {
  return new Intl.NumberFormat('en-IN').format(Number(value || 0));
}

function formatDateTime(value) {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function Badge({ children, tone = 'neutral' }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

function MetricCard({ label, value, footnote, accent, glyph, language = 'en' }) {
  return (
    <article className={`metric-card accent-${accent}`}>
      <div className="metric-top"><span>{translateText(language, label)}</span><span className="metric-glyph">{glyph}</span></div>
      <div className="metric-value">{value === null || value === undefined ? '—' : formatNumber(value)}</div>
      <div className="metric-footnote">{translateText(language, footnote)}</div>
    </article>
  );
}

function EmptyState({ title, body }) {
  return <div className="empty-state"><div className="empty-symbol">◇</div><strong>{title}</strong><p>{body}</p></div>;
}

function TrendChart({ points = [] }) {
  if (!points.length) return <EmptyState title="No trend data yet" body="The selected database does not contain enough reporting periods to plot a trend." />;
  const width = 720; const height = 220; const pad = { left: 38, right: 18, top: 16, bottom: 38 };
  const values = points.map((p) => Number(p.cases || 0));
  const max = Math.max(...values, 1);
  const usableW = width - pad.left - pad.right; const usableH = height - pad.top - pad.bottom;
  const coords = values.map((v, i) => ({
    x: pad.left + (points.length === 1 ? usableW / 2 : (i / (points.length - 1)) * usableW),
    y: pad.top + usableH - (v / max) * usableH,
  }));
  const line = coords.map((p) => `${p.x},${p.y}`).join(' ');
  const area = `${pad.left},${pad.top + usableH} ${line} ${pad.left + usableW},${pad.top + usableH}`;
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Weekly reported cases trend" className="trend-svg">
        {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
          const y = pad.top + usableH - fraction * usableH;
          return <g key={fraction}><line x1={pad.left} x2={width - pad.right} y1={y} y2={y} className="grid-line"/><text x={pad.left - 8} y={y + 4} textAnchor="end" className="axis-label">{Math.round(max * fraction)}</text></g>;
        })}
        <polygon points={area} className="trend-area" />
        <polyline points={line} className="trend-line" />
        {coords.map((p, i) => <circle key={points[i].period} cx={p.x} cy={p.y} r="3.8" className="trend-dot"><title>{points[i].period}: {formatNumber(values[i])} cases</title></circle>)}
        {points.map((p, i) => (i === 0 || i === points.length - 1 || i === Math.floor(points.length / 2)) ? <text key={p.period} x={coords[i].x} y={height - 12} textAnchor="middle" className="axis-label">{p.period}</text> : null)}
      </svg>
      <div className="chart-foot"><span><i className="legend-dot" /> Reported cases</span><span>Latest {points.length} year-week buckets</span></div>
    </div>
  );
}

function HorizontalBars({ items = [], valueKey = 'cases' }) {
  if (!items.length) return <EmptyState title="No comparison data" body="No state or disease aggregates are available for these filters." />;
  const max = Math.max(...items.map((item) => Number(item[valueKey] || 0)), 1);
  return <div className="bars">{items.slice(0, 7).map((item) => <div className="bar-row" key={item.name}>
    <div className="bar-label" title={item.name}>{item.name}</div>
    <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.max(1, Number(item[valueKey] || 0) / max * 100)}%` }} /></div>
    <div className="bar-value">{formatNumber(item[valueKey])}</div>
  </div>)}</div>;
}

function IcaPlot({ signals = [] }) {
  if (!signals.length) return null;
  const components = Object.keys(signals[0]).filter((key) => key.startsWith('IC'));
  const width = 720; const height = 250; const left = 34; const right = 16; const top = 18; const bottom = 42;
  const raw = signals.flatMap((s) => components.map((c) => Number(s[c] || 0)));
  const maxAbs = Math.max(...raw.map(Math.abs), 1);
  const innerW = width - left - right; const innerH = height - top - bottom;
  return <div className="chart-wrap"><svg viewBox={`0 0 ${width} ${height}`} className="trend-svg" role="img" aria-label="ICA component signals over weekly periods">
    <line x1={left} x2={width-right} y1={top + innerH/2} y2={top + innerH/2} className="grid-line" />
    {components.map((component, ci) => {
      const pts = signals.map((s, i) => {
        const x = left + (signals.length === 1 ? innerW / 2 : i / (signals.length - 1) * innerW);
        const y = top + innerH / 2 - (Number(s[component] || 0) / maxAbs) * (innerH / 2 - 4);
        return `${x},${y}`;
      }).join(' ');
      return <g key={component}><polyline points={pts} className={`ica-line ica-line-${ci % 4}`} /><text x={width-right-4} y={top+16+ci*18} textAnchor="end" className={`ica-label ica-label-${ci % 4}`}>{component}</text></g>;
    })}
    {signals.filter((_, i) => i === 0 || i === signals.length-1 || i === Math.floor(signals.length/2)).map((s) => <text key={s.period} x={left + signals.indexOf(s)/(Math.max(1, signals.length-1))*innerW} y={height-13} textAnchor="middle" className="axis-label">{s.period}</text>)}
  </svg><div className="chart-foot"><span>Standardized ICA signals</span><span>Exploratory; not an outbreak prediction</span></div></div>;
}


function mapNameKey(value) {
  return String(value || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
}

const MAP_STATE_ALIASES = {
  orissa: 'odisha',
  uttaranchal: 'uttarakhand',
  pondicherry: 'puducherry',
  nctofdelhi: 'delhi',
  delhinationalcapitalterritory: 'delhi',
  andamannicobarislands: 'andamanandnicobarislands',
  andamanandnicobar: 'andamanandnicobarislands',
  dadraandnagarhavelianddamandiu: 'dadraandnagarhavelianddamandiu',
  jammuandkashmir: 'jammuandkashmir',

  dadraandnagarhaveli: 'dadraandnagarhavelianddamandiu',
  damananddiu: 'dadraandnagarhavelianddamandiu',
  dadraandnagarhavelianddamananddiu: 'dadraandnagarhavelianddamandiu',
  nctdelhi: 'delhi',
  nationalcapitalterritoryofdelhi: 'delhi',
};

function canonicalMapName(value) {
  const key = mapNameKey(value);
  return MAP_STATE_ALIASES[key] || key;
}

function featureStateName(feature) {
  const properties = feature?.properties || {};
  const preferred = Object.keys(properties).find((key) =>
    /^(st_nm|stname|state|state_name|name|name_1|adm1_en)$/i.test(key)
  );
  if (preferred && properties[preferred] != null) return String(properties[preferred]);
  const fallback = Object.entries(properties).find(([, value]) => typeof value === 'string' && value.trim());
  return fallback ? fallback[1] : String(feature?.id || 'Unknown state');
}


// Approximate state/UT centroids, used only to place state-level markers on the map.
// These are not district or individual case coordinates.
const MAP_STATE_COORDINATES = {
  andhrapradesh: [80.1, 15.9], arunachalpradesh: [94.5, 28.2], assam: [92.8, 26.2],
  bihar: [85.6, 25.9], chhattisgarh: [81.8, 21.3], goa: [74.0, 15.4], gujarat: [71.5, 22.5],
  haryana: [76.1, 29.0], himachalpradesh: [77.2, 31.9], jharkhand: [85.3, 23.6],
  karnataka: [76.3, 15.3], kerala: [76.3, 10.5], madhyapradesh: [78.5, 23.5],
  maharashtra: [75.7, 19.5], manipur: [93.9, 24.7], meghalaya: [91.3, 25.5],
  mizoram: [92.8, 23.2], nagaland: [94.1, 26.1], odisha: [85.6, 20.9], punjab: [75.4, 31.0],
  rajasthan: [73.8, 26.5], sikkim: [88.5, 27.5], tamilnadu: [78.6, 11.0], telangana: [79.0, 18.1],
  tripura: [91.7, 23.8], uttarpradesh: [80.9, 26.8], uttarakhand: [79.0, 30.0], westbengal: [87.8, 22.8],
  delhi: [77.2, 28.6], jammuandkashmir: [75.3, 33.7], ladakh: [77.8, 34.2],
  andamanandnicobarislands: [92.7, 11.7], chandigarh: [76.8, 30.7],
  dadraandnagarhavelianddamandiu: [72.9, 20.3], lakshadweep: [72.6, 10.5], puducherry: [79.8, 11.9],
};

function IndiaMapHotspots() {
  const [mapData, setMapData] = useState(null);
  const [anomalies, setAnomalies] = useState([]);
  const [selectedState, setSelectedState] = useState('');
  const [sourceFilter, setSourceFilter] = useState('official');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const mapRequest = useRef(null);
  const official = sourceFilter === 'official';

  const refresh = useCallback(async () => {
    mapRequest.current?.abort();
    const { signal } = (mapRequest.current = new AbortController());
    setRefreshing(true);
    setError('');
    try {
      const first = await api(`/public/surveillance?page=1&page_size=100&source=${sourceFilter}`, { signal });
      const pageCount = Math.max(1, Number(first.pages || 1));
      const rest = await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) =>
        api(`/public/surveillance?page=${index + 2}&page_size=100&source=${sourceFilter}`, { signal })
      ));
      const allRecords = [ ...(first.items || []), ...rest.flatMap((result) => result.items || []) ];
      const sourceRecords = allRecords.filter((row) =>
        official ? row.is_synthetic !== true : row.is_synthetic === true
      );
      if (signal.aborted) return;
      if (!sourceRecords.length) {
        setMapData({ period: 'No reporting period available', rows: [], sourceRows: 0 });
      } else {
        const grouped = new Map();
        for (const row of sourceRecords) {
          const name = String(row.state || 'Unknown state').trim();
          const key = canonicalMapName(name);
          if (!grouped.has(key)) grouped.set(key, {
            state: name, casesSum: 0, casesKnown: 0, deathsSum: 0, deathsKnown: 0,
            records: 0, districts: new Set(), diseases: new Set(), periodEnd: '', sources: new Set(),
            hasActivity: false,
          });
          const item = grouped.get(key);
          item.records += 1;
          if (row.district) item.districts.add(String(row.district));
          if (row.disease) item.diseases.add(String(row.disease));
          if (row.reporting_end_date && String(row.reporting_end_date) > item.periodEnd) item.periodEnd = String(row.reporting_end_date);
          if (row.source_url) item.sources.add(String(row.source_url));
          if (row.cases !== null && row.cases !== undefined && row.cases !== '' && Number.isFinite(Number(row.cases))) {
            item.casesSum += Number(row.cases); item.casesKnown += 1;
            item.hasActivity ||= Number(row.cases) > 0;
          }
          if (row.deaths !== null && row.deaths !== undefined && row.deaths !== '' && Number.isFinite(Number(row.deaths))) {
            item.deathsSum += Number(row.deaths); item.deathsKnown += 1;
            item.hasActivity ||= Number(row.deaths) > 0;
          }
        }
        const rows = Array.from(grouped.values()).map((item) => ({
          state: item.state,
          cases: item.casesKnown ? item.casesSum : null,
          cases_known_records: item.casesKnown,
          deaths: item.deathsKnown ? item.deathsSum : null,
          deaths_known_records: item.deathsKnown,
          records: item.records,
          districts: item.districts.size,
          diseases: item.diseases.size,
          period_end: item.periodEnd || null,
          sources: Array.from(item.sources),
          hasActivity: item.hasActivity,
        })).sort((a, b) => (b.cases || 0) - (a.cases || 0));
        setMapData({
          period: 'All available reporting weeks',
          periodEnd: rows.map((row) => row.period_end).filter(Boolean).sort().at(-1) || null,
          rows,
          sourceRows: sourceRecords.length,
          totalStates: rows.length,
          note: first.data_note || 'Aggregate records only; source coverage may vary.',
        });
      }
      try {
        const anomalyEndpoint = sourceFilter === 'synthetic'
        ? '/analytics/anomalies/synthetic'
        : '/analytics/anomalies';
        const result = await api(anomalyEndpoint, { signal });
        if (signal.aborted) return;
        setAnomalies((result.items || []).filter((item) =>
          sourceFilter === 'synthetic'
        ? item.is_synthetic === true
        : !item.is_synthetic && item.type !== 'demo_anomaly'
      ));
      } catch {
        if (!signal.aborted) setAnomalies([]);
      }
    } catch (err) {
      if (!signal.aborted) setError(err.message || 'Could not load surveillance data for the map.');
    } finally {
      if (!signal.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [sourceFilter, official]);

  useEffect(() => {
    refresh();
    return () => mapRequest.current?.abort();
  }, [refresh]);

  const stateByKey = useMemo(() => {
    const lookup = new Map();
    for (const row of mapData?.rows || []) lookup.set(canonicalMapName(row.state), row);
    return lookup;
  }, [mapData]);

  const hotspotKeys = useMemo(() => new Set(anomalies.map((item) => canonicalMapName(item.state)).filter(Boolean)), [anomalies]);
  const maxCases = useMemo(() => Math.max(1, ...(mapData?.rows || []).map((row) => Number(row.cases || 0))), [mapData]);
  const mapMarkers = useMemo(() => {
    const candidateNames = new Map();
    for (const row of mapData?.rows || []) {
      const key = canonicalMapName(row.state);
      if (key && (row.hasActivity || hotspotKeys.has(key))) candidateNames.set(key, row.state);
    }
    for (const item of anomalies) {
      const key = canonicalMapName(item.state);
      if (key && item.state && stateByKey.has(key)) candidateNames.set(key, item.state);
    }
    return Array.from(candidateNames.entries()).flatMap(([key, state]) => {
      const coordinates = MAP_STATE_COORDINATES[key];
      if (!coordinates) return [];
      const row = stateByKey.get(key);
      const flagged = hotspotKeys.has(key);
      const cases = row && row.cases !== null && row.cases !== undefined && Number.isFinite(Number(row.cases))
        ? Number(row.cases) : null;
      const ratio = cases === null ? 0 : Math.max(0, cases / maxCases);
      return [{
        key, state, coordinates, flagged, cases,
        radius: Math.max(3, Math.min(7.5, 3 + Math.sqrt(ratio) * 4.5 + (flagged ? 1 : 0))),
      }];
    });
  }, [mapData, anomalies, hotspotKeys, stateByKey, maxCases]);

  const selected = selectedState ? stateByKey.get(canonicalMapName(selectedState)) : null;

  const topHotspots = useMemo(() => {
    const seen = new Set();
    return anomalies.filter((item) => {
      const key = `${canonicalMapName(item.state)}|${String(item.disease || '').toLowerCase()}|${item.year}|${item.week}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 10);
  }, [anomalies]);

  return (
    <div className="map-hotspots-page">
      <section className="hero-compact map-hero">
        <div><Badge tone="blue">GEOGRAPHIC SURVEILLANCE</Badge><h2>India map & potential hotspots</h2>
          <p>{official
            ? 'State-level view of official surveillance across all available reporting weeks. Red markers indicate historical statistical anomaly candidates.'
            : 'State-level view of synthetic surveillance across all available reporting weeks. Red markers indicate simulated anomaly candidates.'}</p>
        </div><div className="map-hero-mark">⌖</div>
      </section>
      {error && <div className="alert-banner error-banner"><strong>Map data issue</strong><span>{error}</span></div>}
      <section className="panel">
        <div className="panel-heading map-panel-heading"><div><span className="eyebrow">{official ? 'OFFICIAL REPORTING COVERAGE' : 'SYNTHETIC REPORTING COVERAGE'}</span><h3>{mapData?.period || (loading ? 'Loading reporting period…' : 'No period available')}</h3>
          <p className="muted small">{mapData?.sourceRows || 0} source rows · {mapData?.totalStates || 0} states/UT labels with records{mapData?.periodEnd ? ` · latest end date ${mapData.periodEnd}` : ''}</p>
       </div>
<div className="map-controls">
  <select
    value={sourceFilter}
    onChange={(event) => {
      mapRequest.current?.abort();
      setSourceFilter(event.target.value);
      setSelectedState('');
      setMapData(null);
      setAnomalies([]);
      setLoading(true);
    }}
    aria-label="Map data source"
  >
    <option value="official">Official data</option>
    <option value="synthetic">Synthetic demo data</option>
  </select>
  <button className="button button-outline" disabled={refreshing} onClick={refresh}>
    {refreshing ? 'Refreshing…' : 'Refresh map data'}
  </button>
</div>
</div>
        <p className="map-disclaimer">
  {sourceFilter === 'synthetic'
    ? 'SIMULATED DATA ONLY. This map displays generated sample records, not official surveillance reports. Synthetic anomaly results are experimental screening outputs, not confirmed outbreaks or public-health alerts.'
    : 'OFFICIAL DATA VIEW. This map displays official aggregate surveillance records available in this installation. Historical statistical anomaly candidates are screening aids, not confirmed outbreaks. Missing values remain unknown.'}
  {' '}Markers show approximate state-centroid locations, not exact case locations.
</p>
        {loading && !mapData ? <div className="loading-line"><span className="spinner" /> Loading geographic data…</div> : (
          <div className="map-layout">
            <div className="india-map-wrap">
              <ComposableMap projection="geoMercator" projectionConfig={{ scale: 850, center: [82, 22] }} width={620} height={620} role="img" aria-label="India state surveillance map">
                <Geographies geography="/india-states-simplified.geojson">
                  {({ geographies }) => geographies.map((geo) => {
                    const name = featureStateName(geo);
                    return <Geography
                      key={geo.rsmKey || geo.id || name}
                      geography={geo}
                      className="surveillance-state"
                      fill="#000"
                      stroke="none"
                      onClick={() => setSelectedState(name)}
                    />;
                  })}
                </Geographies>
                {mapMarkers.map((marker) => (
                  <Marker key={marker.key} coordinates={marker.coordinates}>
                    <g
                      className={`outbreak-marker ${marker.flagged ? 'is-flagged' : 'is-reported'}`}
                      onClick={() => setSelectedState(marker.state)}
                      role="button"
                      aria-label={`Select ${marker.state}; ${marker.flagged ? 'historical anomaly candidate' : 'reported aggregate activity'}`}
                    >
                      <circle className="hotspot-glow" r={marker.radius * 3.1} />
                      <circle className="hotspot-pulse" r={marker.radius * 2.0} />
                      <g className="hotspot-rays">
                        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
                          <line key={angle} transform={`rotate(${angle})`} x1="0" y1={-(marker.radius + 1)} x2="0" y2={-(marker.radius + 4)} />
                        ))}
                      </g>
                      <circle className="hotspot-core" r={marker.radius} />
                      <circle className="hotspot-center" r={Math.max(1.2, marker.radius * 0.32)} />
                      <title>{`${marker.state}: ${marker.flagged ? 'historical anomaly candidate' : 'reported aggregate activity'}${marker.cases === null ? '' : ` · ${formatNumber(marker.cases)} known reported cases across available weeks`}`}</title>
                    </g>
                  </Marker>
                ))}
              </ComposableMap>
              <div className="map-legend"><span><i className="map-dot reported" />Reported aggregate activity</span><span><i className="map-dot flagged" />Historical anomaly candidate</span></div>
              <p className="map-attribution">State boundary data: AbhinavSwami28/india-official-geojson, MIT license. Verify boundary depiction with Survey of India for formal publication.</p>
            </div>
            <aside className="map-side-panel">
              <div className="map-selected-card"><span className="eyebrow">SELECTED STATE / UT</span><h3>{selectedState || 'Choose a state on the map'}</h3>
                {selected ? <>
                  <div className="map-state-metrics"><div><small>Known cases sum</small><strong>{selected.cases == null ? 'Unavailable' : formatNumber(selected.cases)}</strong></div><div><small>Known deaths sum</small><strong>{selected.deaths == null ? 'Unavailable' : formatNumber(selected.deaths)}</strong></div></div>
                  <div className="map-detail-line"><span>{official ? 'Official records' : 'Synthetic records'}</span><strong>{formatNumber(selected.records)}</strong></div>
                  <div className="map-detail-line"><span>District labels</span><strong>{formatNumber(selected.districts)}</strong></div>
                  <div className="map-detail-line"><span>Disease labels</span><strong>{formatNumber(selected.diseases)}</strong></div>
                  <div className="map-detail-line"><span>Latest report end date</span><strong>{selected.period_end || 'Unavailable'}</strong></div>
                  <small className="muted">Cases known for {selected.cases_known_records} of {selected.records} rows; deaths known for {selected.deaths_known_records} of {selected.records} rows.</small>
                </> : <p className="muted small">{official ? 'Select a state or hotspot to inspect its official records.' : 'Select a state or hotspot to inspect its synthetic records.'}</p>}
              </div>
              <div className="map-hotspot-list"><div className="map-list-title"><div><span className="eyebrow">STATISTICAL SCREENING</span><h3>Potential hotspots</h3></div><Badge tone={topHotspots.length ? 'warning' : 'neutral'}>{topHotspots.length}</Badge></div>
                <p className="muted small">{official ? 'Candidates from historical time-series anomaly screening require human review.' : 'Candidates from synthetic time-series anomaly screening are simulated.'}</p>
                {topHotspots.length ? topHotspots.map((item, index) => <button className="map-hotspot-row" key={`${item.state}-${item.disease}-${item.year}-${item.week}-${index}`} onClick={() => setSelectedState(item.state || '')}>
                  <span className="map-hotspot-number">{index + 1}</span><span className="map-hotspot-text"><strong>{item.state || 'Unknown state'}</strong><small>{item.district ? `${item.district} · ` : ''}{item.disease || 'Disease not labelled'} · {item.year || 'Year ?'} W{item.week || '?'}</small></span><span className="map-hotspot-cases">{item.cases == null ? '—' : formatNumber(item.cases)}</span>
                </button>) : <EmptyState title="No candidates returned" body="No eligible historical anomaly candidate is available from the current API result. This does not prove there is no outbreak." />}
              </div>
            </aside>
          </div>
        )}
      </section>
    </div>
  );
}


function ReportReviewQueuePanel() {
  const [queue, setQueue] = useState(null);
  const [statusFilter, setStatusFilter] = useState('pending_review');
  const [notesById, setNotesById] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingId, setSavingId] = useState('');
  const [notice, setNotice] = useState('');

  const refreshQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const query = statusFilter === 'all'
        ? '?limit=200'
        : `?status=${encodeURIComponent(statusFilter)}&limit=200`;
      const result = await api(`/admin/ncdc-report-queue${query}`);
      setQueue(result);
      setNotesById((previous) => {
        const next = { ...previous };
        for (const item of (result.items || [])) {
          if (next[item.report_id] === undefined) next[item.report_id] = item.review_notes || '';
        }
        return next;
      });
    } catch (err) {
      setError(err.message || 'Could not load the report review queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { refreshQueue(); }, [refreshQueue]);

  const saveReview = async (item, nextStatus) => {
    setSavingId(item.report_id);
    setError('');
    setNotice('');
    try {
      await api(`/admin/ncdc-report-queue/items/${encodeURIComponent(item.report_id)}/review`, {
        method: 'POST',
        body: JSON.stringify({ status: nextStatus, notes: notesById[item.report_id] || '' }),
      });
      setNotice(nextStatus === 'reviewed'
        ? 'Review marked complete. This does not import case counts into live surveillance.'
        : nextStatus === 'ignored'
          ? 'Report marked ignored; it remains in the review history.'
          : 'Report returned to pending review.');
      await refreshQueue();
    } catch (err) {
      setError(err.message || 'Could not save the review decision.');
    } finally {
      setSavingId('');
    }
  };

  const counts = queue?.counts || {};
  return (
    <div className="rq-page">
      <section className="hero-compact rq-hero">
        <div>
          <Badge tone="blue">OFFICIAL SOURCE REVIEW</Badge>
          <h2>NCDC report review queue</h2>
          <p>Newly discovered official PDF links are tracked here. Review the source report and record notes before any separate, approved data import.</p>
        </div>
        <div className="rq-hero-symbol" aria-hidden="true">PDF</div>
      </section>

      {error && <div className="alert-banner error-banner"><strong>Queue issue</strong><span>{error}</span></div>}
      {notice && <div className="alert-banner info-banner"><strong>Saved</strong><span>{notice}</span><button className="close-notice" aria-label="Dismiss notice" onClick={() => setNotice('')}>×</button></div>}

      <section className="metric-grid three-metrics rq-metrics">
        <MetricCard label="Pending review" value={counts.pending_review || 0} footnote="Awaiting human review" accent="rose" glyph="◷" />
        <MetricCard label="Reviewed" value={counts.reviewed || 0} footnote="Review status only; not imported" accent="teal" glyph="✓" />
        <MetricCard label="Ignored" value={counts.ignored || 0} footnote="Retained in queue history" accent="violet" glyph="—" />
      </section>

      <section className="panel rq-panel">

        <div className="panel-heading rq-toolbar">
          <div><span className="eyebrow">REPORT CATALOGUE</span><h3>Discovered official reports</h3>
            <p className="muted small">{queue?.total || 0} report(s) in the selected view · last queue sync: {formatDateTime(queue?.last_sync_at)}</p>
          </div>
          <div className="rq-toolbar-actions">
            <label className="rq-filter-label">Status
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="pending_review">Pending review</option>
                <option value="reviewed">Reviewed</option>
                <option value="ignored">Ignored</option>
                <option value="all">All reports</option>
              </select>
            </label>
            <button className="button button-outline" onClick={refreshQueue} disabled={loading || Boolean(savingId)}>{loading ? 'Loading…' : 'Refresh queue'}</button>
          </div>
        </div>
        {loading && <div className="loading-line"><span className="spinner" /> Loading report queue…</div>}
        {!loading && !error && (queue?.items || []).length === 0 && <EmptyState title="No reports in this view" body="Try another status or refresh the queue. Source discovery may return the same reports until NCDC publishes updates." />}
        <div className="rq-list">
          {(queue?.items || []).map((item) => (
            <article className="rq-item" key={item.report_id}>
              <div className="rq-item-main">
                <div className="rq-item-title-row">
                  <strong>{item.title || 'NCDC weekly outbreak report'}</strong>
                  <Badge tone={item.status === 'reviewed' ? 'success' : item.status === 'ignored' ? 'neutral' : 'warning'}>{(item.status || 'pending_review').replaceAll('_', ' ')}</Badge>
                </div>
                <div className="rq-meta"><span>First seen: {formatDateTime(item.first_seen_at)}</span><span>Last seen: {formatDateTime(item.last_seen_at)}</span></div>
                <div className="rq-links"><a className="source-link" href={item.url} target="_blank" rel="noreferrer">Open official PDF ↗</a><a className="source-link" href={item.archive_url || 'https://ncdc.mohfw.gov.in/includes/WeeklyOutbreaks.php'} target="_blank" rel="noreferrer">NCDC archive ↗</a></div>
                <label className="rq-notes-label">Review notes
                  <textarea rows={2} maxLength={2000} value={notesById[item.report_id] || item.review_notes || ''} onChange={(event) => setNotesById((previous) => ({ ...previous, [item.report_id]: event.target.value }))} placeholder="Record source page/table, corrections needed, or supervisor notes…" />
                </label>
                <div className="rq-item-actions">
                  <button className="button button-primary" disabled={Boolean(savingId)} onClick={() => saveReview(item, 'reviewed')}>{savingId === item.report_id ? 'Saving…' : 'Mark reviewed'}</button>
                  <button className="button button-outline" disabled={Boolean(savingId)} onClick={() => saveReview(item, 'ignored')}>Ignore</button>
                  {item.status !== 'pending_review' && <button className="button button-quiet" disabled={Boolean(savingId)} onClick={() => saveReview(item, 'pending_review')}>Reopen</button>}
                </div>
              </div>
            </article>
          ))}
        </div>
        <p className="rq-caution">Important: “Reviewed” records a human review decision only. It does not authorize import into PostgreSQL or mark case counts as confirmed. Use the separate validated staging and explicit-approval workflow.</p>
      </section>
    </div>
  );
}

/* SAMRAKSHA_STAGING_PREVIEW_UI */
function StagedNcdcPreviewPanel() {
  const [data, setData] = useState(null);
  const [statusFilter, setStatusFilter] = useState('pending_supervisor_review');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pipelineCandidates, setPipelineCandidates] = useState([]);
  const [pipelineLoading, setPipelineLoading] = useState(true);
  const [pipelineError, setPipelineError] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ limit: '200' });
      if (statusFilter !== 'all') params.set('review_status', statusFilter);
      setData(await api(`/admin/ncdc-staging/summary?${params.toString()}`));
    } catch (err) {
      setError(err.message || 'Could not load NCDC staging data.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => { loadData(); }, [loadData]);
  const [candidateStatus, setCandidateStatus] = useState('pending_supervisor_review');
  const loadPipelineCandidates = useCallback(async () => {
  setPipelineLoading(true);
  setPipelineError('');

  try {
    const result = await api(
      `/admin/pipeline/candidates?review_status=${candidateStatus}&limit=200`
    );
    setPipelineCandidates(result.items || []);
  } catch (err) {
    setPipelineError(err.message || 'Could not load extracted NCDC candidates.');
  } finally {
    setPipelineLoading(false);
  }
}, [candidateStatus]);

useEffect(() => {
  loadPipelineCandidates();
}, [loadPipelineCandidates]);
  const totals = data?.totals || {};
  const states = data?.by_state || [];
  const rows = data?.items || [];
  return (
    <div className="sk-staging-page">
      <section className="hero-compact sk-staging-hero">
        <div><Badge tone="blue">SEPARATE REVIEW DATASET</Badge><h2>NCDC staging data preview</h2>
          <p>Verify extracted weekly report rows before approval. Approved candidates require a separate explicit import into live surveillance.</p></div>
        <div className="sk-staging-mark" aria-hidden="true">QA</div>
      </section>
      {error && <div className="alert-banner error-banner"><strong>Staging preview issue</strong><span>{error}</span></div>}
      <section className="panel">
  <div className="panel-heading">
    <div>
      <span className="eyebrow">AUTOMATED PDF EXTRACTION</span>
      <h3>New NCDC extracted candidates</h3>
      <p className="muted small">
        Extracted weekly-report records awaiting human review.
        These are separate from legacy staging and live surveillance.
      </p>
    </div>
    <button
      className="button button-outline"
      onClick={loadPipelineCandidates}
      disabled={pipelineLoading}
    >
      {pipelineLoading ? 'Loading...' : 'Refresh candidates'}
    </button>
  </div>

  {pipelineError && (
    <div className="alert-banner error-banner">
      <strong>Candidate loading issue</strong>
      <span>{pipelineError}</span>
    </div>
  )}

  <p className="muted small">
    <label>Candidate status: {' '}
      <select value={candidateStatus}
        onChange={e => setCandidateStatus(e.target.value)}>
        <option value="pending_supervisor_review">Pending review</option>
        <option value="approved">Approved</option>
        <option value="promoted">Promoted</option>
        <option value="rejected">Rejected</option>
      </select>
    </label>
    {' '}Displayed candidates: {formatNumber(pipelineCandidates.length)}
    {pipelineCandidates.length === 200 ? ' (display limit reached)' : ''}
  </p>

  {pipelineLoading && (
    <div className="loading-line">
      <span className="spinner" /> Loading extracted candidates...
    </div>
  )}

  {!pipelineLoading && !pipelineError && pipelineCandidates.length === 0 && (
    <EmptyState
      title="No candidates in this status"
      body="Refresh after the ingestion pipeline processes additional reports."
    />
  )}

  {!pipelineLoading && pipelineCandidates.length > 0 && (
    <div className="sk-staging-table-wrap">
      <table className="sk-staging-table">
        <thead>
          <tr>
            <th>Report</th>
            <th>State / District</th>
            <th>Disease</th>
            <th>Cases</th>
            <th>Deaths</th>
            <th>Validation</th>
            <th>Source PDF</th>
            <th>Review actions</th>
          </tr>
        </thead>
        <tbody>
          {pipelineCandidates.map((candidate) => (
            <tr key={candidate.candidate_id}>
              <td>
                <strong>
                  {candidate.report_year}-W{String(candidate.report_week).padStart(2, '0')}
                </strong>
                <small>{candidate.candidate_id}</small>
              </td>
              <td>
                {candidate.state || 'Unknown'}
                <small>{candidate.district || 'Unknown district'}</small>
              </td>
              <td>{candidate.disease || 'Unknown'}</td>
              <td>{candidate.cases == null ? 'Unknown' : formatNumber(candidate.cases)}</td>
              <td>{candidate.deaths == null ? 'Unknown' : formatNumber(candidate.deaths)}</td>
              <td>
                <Badge
                  tone={candidate.validation_status === 'passed_preliminary_checks' ? 'success' : 'warning'}
                >
                  {String(candidate.validation_status || 'needs review').replaceAll('_', ' ')}
                </Badge>
                <small>
                  {Array.isArray(candidate.validation_errors)
                    ? candidate.validation_errors.join(', ')
                    : candidate.validation_errors || ''}
                </small>
              </td>
              <td>
                {candidate.source_url ? (
                  <a
                    className="source-link"
                    href={candidate.source_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open official PDF ↗
                  </a>
                ) : 'Unavailable'}
              </td>
              <td>
                <CandidateReviewActions
                  key={`${candidate.candidate_id}:${candidate.updated_at}`}
                  candidate={candidate}
                  onRefresh={loadPipelineCandidates}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )}

  <p className="sk-staging-warning">
    These are extracted candidates. Displaying them does not approve,
    reject, or import them into live surveillance.
  </p>
</section>
      <section className="metric-grid three-metrics">
        <MetricCard label="Staged records" value={data?.total_records || 0} footnote="Separate from live surveillance" accent="blue" glyph="▤" />
        <MetricCard label="Known cases sum" value={totals.known_cases_sum} footnote="Staging sum only; not a national total" accent="teal" glyph="⌁" />
        <MetricCard label="Unknown case rows" value={totals.unknown_case_rows || 0} footnote="Not treated as zero" accent="rose" glyph="?" />
      </section>
      <section className="panel">
        <div className="panel-heading sk-staging-toolbar">
          <div><span className="eyebrow">REVIEW STATE</span><h3>Rows awaiting or completing review</h3>
              <p className="muted small">Pending: {formatNumber(data?.status_counts?.pending_supervisor_review || 0)} · Promoted: {formatNumber(data?.status_counts?.promoted_to_live_surveillance || 0)} · Ignored: {formatNumber(data?.status_counts?.ignored || 0)}</p>
          </div>
          <div className="sk-staging-actions">
            <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="pending_supervisor_review">Pending supervisor review</option>
              <option value="promoted_to_live_surveillance">Promoted to live</option>
              <option value="all">All staging rows</option>
            </select></label>
            <button className="button button-outline" onClick={loadData} disabled={loading}>{loading ? 'Loading…' : 'Refresh staging'}</button>
          </div>
        </div>
        {loading && <div className="loading-line"><span className="spinner" /> Loading staged records…</div>}
        {!loading && !error && rows.length === 0 && <EmptyState title="No staging rows in this view" body="The staging table may be empty or all rows may have a different review status." />}
        {!loading && rows.length > 0 && <div className="sk-staging-table-wrap"><table className="sk-staging-table"><thead><tr><th>Record ID</th><th>State / District</th><th>Disease</th><th>Cases</th><th>Deaths</th><th>Review status</th><th>Source</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.record_id}><td><code>{row.record_id}</code><small>{row.report_year}-W{String(row.report_week).padStart(2, '0')}</small></td><td>{row.state}<small>{row.district}</small></td><td>{row.disease}</td><td>{row.cases == null ? 'Unknown' : formatNumber(row.cases)}</td><td>{row.deaths == null ? 'Unknown' : formatNumber(row.deaths)}</td><td><Badge tone={row.review_status === 'promoted_to_live_surveillance' ? 'success' : 'warning'}>{String(row.review_status || 'unknown').replaceAll('_', ' ')}</Badge></td><td>
  {row.is_synthetic ? (
    <>
      <Badge tone="warning">SYNTHETIC DATA</Badge>
      <small>Not an official report</small>
    </>
  ) : row.source_url ? (
    <a className="source-link" href={row.source_url} target="_blank" rel="noreferrer">Open PDF ↗</a>
  ) : 'Unavailable'}
</td></tr>)}</tbody></table></div>}
      </section>
      <section className="panel">
        <div className="panel-heading"><div><span className="eyebrow">STATE BREAKDOWN</span><h3>Staging cases by state</h3><p className="muted small">Only known case values are summed; this is not a unique-person count.</p></div></div>
        {states.length ? <div className="sk-staging-state-grid">{states.slice(0, 12).map((row) => <div className="sk-staging-state" key={row.state}><strong>{row.state || 'Unknown state'}</strong><span>{row.known_cases_sum == null ? 'Cases unknown' : `${formatNumber(row.known_cases_sum)} known cases`}</span><small>{formatNumber(row.records)} rows · {formatNumber(row.unknown_case_rows)} missing case counts</small></div>)}</div> : <EmptyState title="No state aggregates" body="State breakdowns appear when staging rows are available." />}
      </section>
      <p className="sk-staging-warning">{data?.data_note || 'Staging data is separate from live surveillance and requires human review.'}</p>
    </div>
  );
}


function CandidateReviewActions({ candidate, onRefresh }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [duplicates, setDuplicates] = useState(null);
  const [note, setNote] = useState('');
  const [verified, setVerified] = useState(false);
  const [editing, setEditing] = useState(false);
  const [audit, setAudit] = useState(null);
  const [draft, setDraft] = useState({});
  const [repairUrl, setRepairUrl] = useState('');
  const [repairing, setRepairing] = useState(false);
  const base = `/admin/pipeline/candidates/${encodeURIComponent(candidate.candidate_id)}`;
  const pending = candidate.review_status === 'pending_supervisor_review';
  const approved = candidate.review_status === 'approved';

  async function run(action) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      await action();
    } catch (err) {
      setMessage(err.message || 'Request failed. Refresh before retrying.');
    } finally {
      setBusy(false);
    }
  }

  async function checkDuplicates() {
    await run(async () => {
      const result = await api(`${base}/duplicates`);
      setDuplicates(result);
      setMessage(result.duplicate_count
        ? 'Potential duplicates found. Import is blocked.'
        : 'No matching records found.');
    });
  }

  async function decide(action) {
    if (note.trim().length < 8) {
      setMessage('Enter a review note of at least 8 characters.');
      return;
    }
    if (action === 'approve' && (!verified || duplicates?.duplicate_count !== 0)) {
      setMessage('Verify the official PDF and check duplicates first.');
      return;
    }
    if (!window.confirm(`Confirm ${action} for this candidate?`)) return;
    await run(async () => {
      await api(`${base}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          reviewer_note: note.trim()
        })
      });
      await onRefresh();
    });
  }

  async function promote() {
    if (!verified) {
      setMessage('Confirm the official PDF has been verified.');
      return;
    }
    await run(async () => {
      const result = await api(`${base}/duplicates`);
      setDuplicates(result);
      if (result.duplicate_count !== 0) {
        setMessage('Import blocked: potential duplicates found.');
        return;
      }
      if (!window.confirm(
        `Import ${candidate.disease}, ${candidate.state}, ${candidate.cases} cases into live surveillance?`
      )) return;
      const result2 = await api(`${base}/promote`, {
        method: 'POST',
        body: JSON.stringify({ duplicate_override: false })
      });
      if (!['promoted', 'already_promoted'].includes(result2.status)) {
        throw new Error('Unexpected promotion result. Refresh before retrying.');
      }
      await onRefresh();
      window.alert('Record imported. Open Overview and refresh to view updated totals.');
    });
  }

  async function repairSource() {
    if (!repairUrl.trim() || note.trim().length < 8) {
      setMessage('Enter the replacement PDF URL and a review note of at least 8 characters.');
      return;
    }
    await run(async () => {
      const result = await api(`${base}/repair-source`, {
        method: 'POST',
        body: JSON.stringify({source_url: repairUrl.trim(), reviewer_note: note.trim()})
      });
      if (!['source_repaired', 'already_repaired'].includes(result.status)) {
        throw new Error('Unexpected repair result. Refresh before retrying.');
      }
      setVerified(false);
      setDuplicates(null);
      setRepairing(false);
      setRepairUrl('');
      setMessage('Source verified and repaired. Review the new PDF before approval.');
      await onRefresh();
    });
  }

  function startCorrection() {
    const fields = [
      'report_year', 'report_week', 'state', 'district',
      'disease', 'reporting_start_date', 'reporting_end_date',
      'cases', 'deaths'
    ];
    setDraft(Object.fromEntries(fields.map(key => [key, candidate[key] ?? ''])));
    setEditing(true);
  }

  async function saveCorrection() {
    if (note.trim().length < 8) {
      setMessage('Enter a correction note of at least 8 characters.');
      return;
    }
    const numeric = ['report_year', 'report_week', 'cases'];
    if (numeric.some(key => String(draft[key]).trim() === '' ||
      !Number.isInteger(Number(draft[key])))) {
      setMessage('Enter valid whole numbers for year, week and cases.');
      return;
    }
    if (draft.deaths !== '' && !Number.isInteger(Number(draft.deaths))) {
      setMessage('Enter a valid death count or leave it unknown.');
      return;
    }
    if (!draft.reporting_start_date || !draft.reporting_end_date) {
      setMessage('Enter verified reporting dates.');
      return;
    }
    await run(async () => {
      await api(`${base}/correct`, {
        method: 'POST',
        body: JSON.stringify({
          ...draft,
          report_year: Number(draft.report_year),
          report_week: Number(draft.report_week),
          cases: Number(draft.cases),
          deaths: draft.deaths === '' ? null : Number(draft.deaths),
          correction_note: note.trim()
        })
      });
      setEditing(false);
      setVerified(false);
      setDuplicates(null);
      setMessage('Correction saved. Verify and approve separately.');
      await onRefresh();
    });
  }

  return (
    <div style={{ minWidth: 220, display: 'grid', gap: 8 }}>
      <Badge tone={approved || candidate.review_status === 'promoted' ? 'success' : 'neutral'}>
        {String(candidate.review_status).replaceAll('_', ' ')}
      </Badge>

      {(pending || approved) && <>
        <small>
          Reporting dates: {candidate.reporting_start_date || 'Unknown'} to {candidate.reporting_end_date || 'Unknown'}
        </small>
        <label>
          <input type="checkbox" checked={verified} disabled={busy}
            onChange={e => setVerified(e.target.checked)} />
          {' '}I verified all fields against the official PDF.
        </label>
        <button className="button button-outline" disabled={busy}
          onClick={checkDuplicates}>Check duplicates</button>
      </>}

      {pending && <>
        <textarea rows={2} maxLength={1500} value={note}
          disabled={busy}
          onChange={e => setNote(e.target.value)}
          placeholder="Source page and verification notes" />

        <button className="button button-outline" disabled={busy}
          onClick={startCorrection}>Correct record</button>

        <button className="button button-outline" disabled={busy || editing}
          onClick={() => setRepairing(old => !old)}>Repair source link</button>
        {repairing && <>
          <label>Official replacement PDF URL
            <input type="url" value={repairUrl} disabled={busy}
              style={{ width: '100%' }}
              onChange={e => setRepairUrl(e.target.value)}
              placeholder="https://ncdc.mohfw.gov.in/..." />
          </label>
          <button className="button button-primary"
            disabled={busy || !repairUrl.trim() || note.trim().length < 8}
            onClick={repairSource}>Verify and repair</button>
        </>}

        <button className="button button-primary"
          disabled={busy || editing || repairing || !verified ||
            duplicates?.duplicate_count !== 0 ||
            candidate.validation_status !== 'passed_preliminary_checks' ||
            note.trim().length < 8}
          onClick={() => decide('approve')}>Approve</button>

        <button className="button button-outline"
          disabled={busy || editing || note.trim().length < 8}
          onClick={() => decide('reject')}>Reject</button>
      </>}

      {editing && pending && <>
        {Object.keys(draft).map(key => (
          <label key={key}>
            {key.replaceAll('_', ' ')}
            <input
              type={key.includes('_date') ? 'date' :
                ['report_year','report_week','cases','deaths'].includes(key) ? 'number' : 'text'}
              value={draft[key]} disabled={busy}
              style={{ width: '100%' }}
              onChange={e => setDraft(old => ({ ...old, [key]: e.target.value }))}
            />
          </label>
        ))}
        <button className="button button-primary" disabled={busy}
          onClick={saveCorrection}>Save correction</button>
        <button className="button button-outline" disabled={busy}
          onClick={() => setEditing(false)}>Cancel correction</button>
      </>}

      {approved && <button className="button button-primary"
        disabled={busy || !verified}
        onClick={promote}>Import to dashboard</button>}

      {candidate.promoted_record_id &&
        <small>Live record: {candidate.promoted_record_id}</small>}

      <button className="button button-outline" disabled={busy}
        onClick={() => run(async () => {
          const result = await api(`/admin/pipeline/audit?candidate_id=${encodeURIComponent(candidate.candidate_id)}`);
          setAudit(result.items || []);
        })}>Audit history</button>

      {duplicates && <details open>
        <summary>Duplicate matches: {duplicates.duplicate_count}</summary>
        {[...(duplicates.exact_matches || []), ...(duplicates.possible_matches || [])].map((match, i) =>
          <small key={i} style={{ display: 'block' }}>
            {match.match_type}: {match.table} - {match.reference}
            {' '}({match.cases ?? 'Unknown'} cases)
          </small>
        )}
      </details>}

      {audit && <details open>
        <summary>Review history ({audit.length})</summary>
        {audit.map((item, i) => <small key={item.audit_id || i}
          style={{ display: 'block' }}>
          {item.action} - {item.actor}: {item.note}
        </small>)}
      </details>}

      {busy && <small>Processing...</small>}
      {message && <small role="status">{message}</small>}
    </div>
  );
}

function StateOverview({ state, onBrowse }) {
  const [official, setOfficial] = useState(null);
  const [synthetic, setSynthetic] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    const { signal } = request;
    const params = new URLSearchParams({ state });
    api(`/public/surveillance/summary?${params}`, { signal })
      .then((result) => { if (!signal.aborted) setOfficial(result); })
      .catch(() => { if (!signal.aborted) setFailed(true); });
    params.set('source', 'synthetic');
    params.set('page_size', '1');
    api(`/public/surveillance?${params}`, { signal })
      .then((result) => { if (!signal.aborted) setSynthetic(result.total); })
      .catch(() => { if (!signal.aborted) setFailed(true); });
    return () => request.abort();
  }, [state]);

  return <section className="panel" aria-label="Your state surveillance">
    <div className="panel-heading"><div><h2>{state} surveillance</h2><p className="muted small">Based on the state in your profile</p></div></div>
    {failed && <p role="status">Some state data could not be loaded.</p>}
    <div className="metric-grid">
      <MetricCard label="Official records" value={official?.total_records} accent="blue" glyph="▤" />
      <MetricCard label="Reported cases" value={official?.total_cases} accent="teal" glyph="⌁" />
      <MetricCard label="Synthetic records" value={synthetic} footnote="Simulated demonstration data" accent="violet" glyph="◇" />
    </div>
    <div className="filter-actions">
      <button className="button button-outline" onClick={() => onBrowse('official')}>View state official records</button>
      <button className="button button-outline" onClick={() => onBrowse('synthetic')}>View state synthetic records</button>
    </div>
  </section>;
}

function Dashboard({ onLogout }) {
  const [currentUser, setCurrentUser] = useState(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [page, setPage] = useState('overview');
  // SK_MULTILINGUAL_UI_V1: persists the user's preferred interface language.
  const [uiLanguage, setUiLanguage] = useState(() => {
    try { return window.localStorage.getItem('sk-ui-language') || 'en'; } catch { return 'en'; }
  });
  const [summary, setSummary] = useState(null);
  const [records, setRecords] = useState([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [stateCoverage, setStateCoverage] = useState([]);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [coverageError, setCoverageError] = useState('');
  const [pageIndex, setPageIndex] = useState(1);
  const [filters, setFilters] = useState({ state: '', district: '', disease: '', year: '' });
  const [appliedFilters, setAppliedFilters] = useState({ state: '', district: '', disease: '', year: '' });
  const [sourceFilter, setSourceFilter] = useState('official');
  const [anomalies, setAnomalies] = useState([]);
  const [syntheticAnomalyResult, setSyntheticAnomalyResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [wsStatus, setWsStatus] = useState('connecting');
  const [liveEvents, setLiveEvents] = useState([]);
  const [notice, setNotice] = useState('');
  const [globalFeed, setGlobalFeed] = useState(null);
  const [globalFeedLoading, setGlobalFeedLoading] = useState(false);
  const [globalFeedError, setGlobalFeedError] = useState('');
  const [indiaReports, setIndiaReports] = useState(null);
  const [indiaReportsLoading, setIndiaReportsLoading] = useState(false);
  const [indiaReportsError, setIndiaReportsError] = useState('');
  useEffect(() => {
  let active = true;

  const loadProfile = async () => {
    try {
      const profile = await api('/auth/me');
      if (!active) return;

      setCurrentUser(profile);

    } catch (err) {
      if (active) {
        setError(`Could not load account profile: ${err.message}`);
        setLoading(false);
      }
    } finally {
      if (active) setProfileLoaded(true);
    }
  };

  loadProfile();

  return () => {
    active = false;
  };
}, []);

  useEffect(() => {
    try { window.localStorage.setItem('sk-ui-language', uiLanguage); } catch { /* storage may be disabled */ }
  }, [uiLanguage]);

  const filterParams = useMemo(() => {
    const p = new URLSearchParams();
    Object.entries(appliedFilters).forEach(([key, value]) => { if (String(value || '').trim()) p.set(key, String(value).trim()); });
    return p;
  }, [appliedFilters]);

  const refreshSummary = useCallback(async (signal) => {
    const result = await api('/public/surveillance/summary', { signal });
    if (!signal.aborted) setSummary(result);
  }, []);
  const refreshStateCoverage = useCallback(async () => {
  setCoverageLoading(true);
  setCoverageError('');

  try {
    const result = await api('/public/surveillance/synthetic/state-coverage');
    setStateCoverage(result.coverage || []);
  } catch (err) {
    setCoverageError(err.message || 'Could not load national coverage.');
  } finally {
    setCoverageLoading(false);
  }
}, []);
useEffect(() => {
  if (sourceFilter === 'synthetic') {
    refreshStateCoverage();
  }
}, [sourceFilter, refreshStateCoverage]);

  const refreshRecords = useCallback(async (signal) => {
    setRecordsLoading(true);
    try {
      const params = new URLSearchParams(filterParams);
      params.set('source', sourceFilter);
      params.set('page', String(pageIndex));
      params.set('page_size', '30');
      const result = await api(`/public/surveillance?${params.toString()}`, { signal });

      if (!signal.aborted) {
        setRecords(result.items || []);
        setTotalRecords(Number(result.total || 0));
      }
    } finally {
      if (!signal.aborted) setRecordsLoading(false);
    }
  }, [filterParams, pageIndex, sourceFilter]);
  const refreshAnomalies = useCallback(async () => {
    const result = await api('/analytics/anomalies');
    setAnomalies(result.items || []);
  }, []);

  const refreshGlobalSignals = useCallback(async (forceRefresh = false) => {
    setGlobalFeedLoading(true);
    setGlobalFeedError('');
    try {
      const result = await api(`/public/global-outbreaks?limit=25${forceRefresh ? '&force_refresh=true' : ''}`);
      setGlobalFeed(result);
    } catch (err) {
      setGlobalFeedError(err.message || 'Could not load the WHO public feed.');
    } finally {

      setGlobalFeedLoading(false);
    }
  }, []);

  const refreshIndiaReports = useCallback(async (forceRefresh = false) => {
    setIndiaReportsLoading(true);
    setIndiaReportsError('');
    try {
      const result = await api(`/public/india-outbreak-reports?limit=50${forceRefresh ? '&force_refresh=true' : ''}`);
      setIndiaReports(result);
    } catch (err) {
      setIndiaReportsError(err.message || 'Could not load the official NCDC weekly-outbreak archive.');
    } finally {
      setIndiaReportsLoading(false);
    }
  }, []);
  useEffect(() => {
    if (page !== 'history' || !profileLoaded || !currentUser) return undefined;
    const request = new AbortController();
    refreshRecords(request.signal).catch((err) => {
      if (!request.signal.aborted) setError(err.message || 'Could not load surveillance records.');
    });
    return () => request.abort();
  }, [page, profileLoaded, currentUser, refreshRecords]);

  useEffect(() => {
    if (!profileLoaded || !currentUser) return;
    refreshAnomalies().catch((err) => setError(err.message || 'Could not load anomaly results.'));
  }, [profileLoaded, currentUser, refreshAnomalies]);

  useEffect(() => {
    if (page !== 'signals' && page !== 'overview') return undefined;
    refreshGlobalSignals();
    const refreshTimer = window.setInterval(() => refreshGlobalSignals(), 15 * 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [page, refreshGlobalSignals]);

  useEffect(() => {
    if (page !== 'india-reports' && page !== 'overview') return undefined;
    refreshIndiaReports();
    const refreshTimer = window.setInterval(() => refreshIndiaReports(), 15 * 60 * 1000);
    return () => window.clearInterval(refreshTimer);
  }, [page, refreshIndiaReports]);
  useEffect(() => {
    if (page !== 'overview' || !profileLoaded || !currentUser) return undefined;
    let request;
    const refresh = () => {
      request?.abort();
      const next = new AbortController();
      request = next;
      refreshSummary(next.signal)
        .catch((err) => {
          if (!next.signal.aborted) setError(err.message || 'Could not load national surveillance totals.');
        })
        .finally(() => {
          if (!next.signal.aborted) setLoading(false);
        });
    };
    const refreshOnReturn = () => {
      if (!document.hidden) refresh();
    };
    refresh();
    const timer = window.setInterval(refreshOnReturn, 60_000);
    document.addEventListener('visibilitychange', refreshOnReturn);
    return () => {
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshOnReturn);
    };
  }, [page, profileLoaded, currentUser, refreshSummary]);

  useEffect(() => {
    let stopped = false;
    let socket;
    let reconnectTimer;
    const connect = () => {
      if (stopped) return;
      const wsUrl = `${API_BASE.replace(/^http/, 'ws')}/ws/alerts`;
      try { socket = new WebSocket(wsUrl); } catch { setWsStatus('offline'); return; }
      socket.onopen = () => { setWsStatus('connecting'); try { socket.send(JSON.stringify({ type: 'authenticate', token: sessionStorage.getItem('sk_access_token') })); } catch { setWsStatus('offline'); } };
      socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === 'connection_ready') { setWsStatus('live'); try { socket.send('ping'); } catch { /* ignore a closing socket */ } return; }
          if (payload.type === 'pong') return;
          setLiveEvents((previous) => [payload, ...previous].slice(0, 6));
          setNotice(payload.is_synthetic ? 'Demo notification received (synthetic only).' : 'New screening notification received.');
        } catch { /* ignore non-JSON messages */ }
      };
      socket.onerror = () => setWsStatus('offline');
      socket.onclose = () => { setWsStatus('reconnecting'); if (!stopped) reconnectTimer = window.setTimeout(connect, 2500); };
    };
    connect();
    return () => { stopped = true; window.clearTimeout(reconnectTimer); if (socket) socket.close(); };
  }, []);

  const applyFilters = (event) => {
    event.preventDefault(); setPageIndex(1); setAppliedFilters({ ...filters });
  };
  const clearFilters = () => {
    const empty = { state: '', district: '', disease: '', year: '' };
    setFilters(empty);
    setAppliedFilters(empty);
    setPageIndex(1);
  };
  const triggerDemo = async () => {
    setWorking(true); setError('');
    try { const result = await api('/analytics/demo-anomaly', { method: 'POST' }); setNotice(`${result.message} ${result.delivered_clients} live client(s) received it.`); }
    catch (err) { setError(err.message); }
    finally { setWorking(false); }
  };

  const runDetection = async () => {
    setWorking(true); setError('');
    try {
      const result = await api('/analytics/anomalies/run', { method: 'POST' });
      setAnomalies(result.items || []);
      setNotice(`Screening finished: ${result.count} potential anomaly/anomalies; ${result.delivered_messages} live message delivery/deliveries.`);
    } catch (err) { setError(err.message); }
    finally { setWorking(false); }
  };

  const runSyntheticScreening = async () => {
    setWorking(true); setError(''); setSyntheticAnomalyResult(null);
    try {
      const result = await api('/analytics/anomalies/demo-screening');
      setSyntheticAnomalyResult(result);
      setNotice(result.status === 'passed'
        ? 'Synthetic anomaly-screening validation passed. No surveillance records were changed.'
        : 'Synthetic anomaly-screening validation did not match the expected result.');
    } catch (err) { setError(err.message || 'Could not run the synthetic screening check.'); }
    finally { setWorking(false); }
  };

  const csvUrl = `${API_BASE}/public/surveillance/export.csv${filterParams.toString() ? `?${filterParams}` : ''}`;
  const downloadCsv = useCallback(async () => {
    try {
      const token = sessionStorage.getItem('sk_access_token');
      const response = await fetch(csvUrl, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (response.status === 401) { sessionStorage.removeItem('sk_access_token'); window.dispatchEvent(new Event('sk-auth-expired')); }
      if (!response.ok) throw new Error(`CSV download failed (${response.status})`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url; anchor.download = 'samraksha-surveillance.csv'; anchor.click();
      URL.revokeObjectURL(url);
    } catch (err) { setError(err.message || 'Could not export CSV.'); }
  }, [csvUrl]);
  const pageCount = Math.max(1, Math.ceil(totalRecords / 30));
  const pageMeta = navItems.find((item) => item.id === page) || navItems[0];
  const canReviewReports = currentUser?.role === 'admin';
  const profileState = currentUser?.role === 'user' ? currentUser.state?.trim() : '';
  const overviewState = /^(a\.?\s*p\.?)$/i.test(profileState || '') ? 'Andhra Pradesh' : profileState;
  const browseState = (source) => {
    const stateFilters = { state: overviewState, district: '', disease: '', year: '' };
    setFilters(stateFilters);
    setAppliedFilters(stateFilters);
    setSourceFilter(source);
    setPageIndex(1);
    setPage('history');
  };

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">SK</div><div><strong>Samraksha Kendra</strong><small>PUBLIC HEALTH INTELLIGENCE</small></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{navItems.filter((item) => !item.adminOnly || canReviewReports).map((item) => <button key={item.id} className={`nav-item ${page === item.id ? 'active' : ''}`} onClick={() => setPage(item.id)}><span className="nav-glyph">{item.glyph}</span>{translateNav(uiLanguage, item.id, item.label)}{page === item.id && <span className="nav-indicator" />}</button>)}</nav>
      <div className="sidebar-bottom"><div className={`connection-pill ${wsStatus}`}><span className="status-dot" />{translateText(uiLanguage, wsStatus === 'live' ? 'Live alerts connected' : wsStatus === 'connecting' || wsStatus === 'reconnecting' ? 'Connecting live alerts…' : 'Live alerts offline')}</div><div className="sidebar-note">Aggregate historical data for awareness and research. Not a diagnostic service.</div><div className="footer-brand">SAMRAKSHA KENDRA <span>”¢</span> REVIEW BUILD</div></div>
    </aside>


<main className="main-content">
  <header className="topbar">
    <div>
      <div className="eyebrow">
        SURVEILLANCE WORKSPACE / {translateNav(uiLanguage, pageMeta.id, pageMeta.label).toUpperCase()}
      </div>
      <h1>
        {translateText(uiLanguage, page === 'overview' ? 'Public health overview' : translateNav(uiLanguage, pageMeta.id, pageMeta.label))}
      </h1>
      <p>
        {page === 'overview'
          ? 'Understand available surveillance data and recent signals.'
          : page === 'history'
          ? 'Explore public, aggregate historical surveillance records.'
          : page === 'signals'
          ? 'View newly published official global outbreak notices.'
          : page === 'india-reports'
          ? 'Browse official Indian weekly outbreak reports.'
          : page === 'staged-data'
          ? 'Inspect numerical NCDC candidates awaiting supervisor review.'
          : page === 'anomalies'
          ? 'Inspect statistical flags and safely test live event delivery.'
          : page === 'map'
          ? 'Explore the latest available reporting period by state and review historical anomaly candidates.'
          : page === 'assistant'
          ? 'Ask questions using the loaded surveillance data and inspect sources.'
          : 'Explore statistical independent components from disease-count signals.'}
      </p>
    </div>

    <div className="topbar-actions">
      <label className="sk-language-switcher" title="Change interface language">
        <span>
          {uiLanguage === 'te' ? 'భాష' : uiLanguage === 'kn' ? 'ಭಾಷೆ' : uiLanguage === 'hi' ? 'भाषा' : 'Language'}
        </span>
        <select
          aria-label="Interface language"
          value={uiLanguage}
          onChange={(event) => setUiLanguage(event.target.value)}
        >
          {UI_LANGUAGES.map((language) => (
            <option key={language.code} value={language.code}>
              {language.label}
            </option>
          ))}
        </select>
      </label>

      <Badge tone={wsStatus === 'live' ? 'success' : 'neutral'}>
        {translateText(uiLanguage, wsStatus === 'live' ? 'LIVE STREAM ON' : 'STREAM ' + wsStatus.toUpperCase())}
      </Badge>

      <button
        className="button button-quiet"
        onClick={clearFilters}
        title={translateText(uiLanguage, "Clear all data filters")}
      >
        {translateText(uiLanguage, "Reset filters")}
      </button>

      <button className="button button-quiet" onClick={onLogout}>
        Sign out
      </button>
    </div>
  </header>

  {error && (
    <div className="alert-banner error-banner">
      <strong>API issue</strong>
      <span>{error}</span>
      <span className="hint">Confirm FastAPI is running and the enhancement router has been included.</span>
    </div>
  )}

  {notice && (
    <div className="alert-banner info-banner">
      <strong>Update</strong>
      <span>{notice}</span>
      <button
        className="close-notice"
        aria-label="Dismiss notice"
        onClick={() => setNotice('')}
      >
        ×
      </button>
    </div>
  )}

  {page === 'overview' && loading && (
    <div className="loading-line">
      <span className="spinner" /> Loading surveillance data…
    </div>
  )}

      {page === 'overview' && profileLoaded && <>
        {overviewState && <StateOverview key={overviewState} state={overviewState} onBrowse={browseState} />}
        <section className="hero-panel"><div className="hero-copy"><Badge tone="blue">IDSP DATA EXPLORER</Badge><h2>Evidence-led monitoring.<br /><em>Earlier signals.</em></h2><p>A shared workspace to inspect historical reports, investigate possible anomalies and demonstrate real-time alert delivery.</p><div className="hero-actions"><button className="button button-primary" onClick={() => setPage('history')}>Explore historical data <span>→</span></button><button className="button button-outline" onClick={() => setPage('anomalies')}>Open anomaly lab</button></div></div><div className="hero-visual"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><div className="hero-core"><span>SK</span><small>MONITORING</small></div><div className="orbit-tag tag-one"><span className="status-dot" /> DATA</div><div className="orbit-tag tag-two">↗ SIGNALS</div><div className="orbit-tag tag-three">◉ INSIGHTS</div></div></section>
        <div className="section-heading"><div><span className="eyebrow">CURRENT DATASET</span><h2>At a glance</h2></div><span className="muted small">Values reflect records loaded into this installation</span></div>
        <section className="metric-grid">
  <MetricCard
    label="Official surveillance records"
    value={summary?.total_records}
    footnote="National total, including promoted NCDC records"
    accent="blue"
    glyph="▤"
  />
  <MetricCard
    label="Reported cases"
    value={summary?.total_cases}
    footnote="Sum of available case counts"
    accent="teal"
    glyph="⌁"
  />
  <MetricCard
    label="Reported deaths"
    value={summary?.total_deaths}
    footnote="Sum of available death counts"
    accent="rose"
    glyph="+"
  />
  <MetricCard
    label="States / UTs"
    value={summary?.states_count}
    footnote={`${formatNumber(summary?.diseases_count)} distinct disease labels`}
    accent="violet"
    glyph="⌖"
  />
</section>

<div className="section-heading">
  <div>
    <span className="eyebrow">DATASET BREAKDOWN</span>
    <h2>All available records</h2>
  </div>
  <span className="muted small">Live database counts</span>
</div>

<section className="metric-grid">
  <MetricCard
    label="Official IDSP"
    value={summary?.official_idsp_records}
    footnote="IDSP records outside the promoted NCDC count"
    accent="blue"
    glyph="▤"
  />
  <MetricCard
    label="Approved NCDC"
    value={summary?.approved_ncdc_records}
    footnote="Promoted into official surveillance"
    accent="teal"
    glyph="✓"
  />
  <MetricCard
    label="Synthetic records"
    value={summary?.synthetic_records}
    footnote="Simulated demonstration data"
    accent="violet"
    glyph="◇"
  />
  <MetricCard
    label="Pending NCDC review"
    value={summary?.pending_ncdc_records}
    footnote="Not included in live total"
    accent="rose"
    glyph="◷"
  />
  <MetricCard
    label="Total live records"
    value={summary?.total_live_records}
    footnote="IDSP + approved NCDC + synthetic"
    accent="teal"
    glyph="∑"
  />
</section>
        <section className="panel official-live-panel">
          <div className="panel-heading official-live-heading">
            <div><span className="eyebrow">LIVE OFFICIAL SOURCE UPDATES</span><h3>Latest published outbreak intelligence</h3><p className="muted small">Fetched from WHO and the official NCDC/IDSP weekly report catalogue. These publication feeds are tracked separately from structured surveillance records.</p></div>
            <button className="button button-outline" disabled={globalFeedLoading || indiaReportsLoading} onClick={async () => { await Promise.allSettled([refreshGlobalSignals(true), refreshIndiaReports(true)]); }}>{globalFeedLoading || indiaReportsLoading ? 'Refreshing sources…' : 'Refresh official sources'}</button>
          </div>
          <div className="official-live-grid">
            <section className="official-live-source">
              <div className="official-live-source-top"><div><strong>WHO Disease Outbreak News</strong><small>Latest public global notices</small></div><Badge tone={globalFeed?.status === 'available' ? 'success' : globalFeed?.status === 'stale' ? 'warning' : 'neutral'}>{globalFeed?.status || (globalFeedLoading ? 'loading' : 'not checked')}</Badge></div>
              <div className="feed-metadata"><span>Last checked: {formatDateTime(globalFeed?.last_checked_at)}</span><span>Last success: {formatDateTime(globalFeed?.last_successful_fetch_at)}</span></div>
              {globalFeedError && <p className="feed-warning-text">{globalFeedError}</p>}
              {globalFeed?.items?.length ? <div className="official-live-items">{globalFeed.items.slice(0, 3).map((item) => <article className="official-live-item" key={item.id}><div className="official-live-date">Published {formatDateTime(item.publication_date)}</div><strong>{item.title}</strong><p>{item.summary}</p><a className="source-link" href={item.url} target="_blank" rel="noreferrer">Read WHO notice ↗</a></article>)}</div> : <p className="muted small">{globalFeedLoading ? 'Fetching latest WHO notices…' : 'No WHO notices loaded yet. Use Refresh official sources.'}</p>}
            </section>
            <section className="official-live-source">
              <div className="official-live-source-top"><div><strong>NCDC / IDSP India reports</strong><small>Official weekly report catalogue</small></div><Badge tone={indiaReports?.status === 'available' ? 'success' : indiaReports?.status === 'stale' ? 'warning' : 'neutral'}>{indiaReports?.status || (indiaReportsLoading ? 'loading' : 'not checked')}</Badge></div>
              <div className="feed-metadata"><span>Last checked: {formatDateTime(indiaReports?.last_checked_at)}</span><span>Last success: {formatDateTime(indiaReports?.last_successful_fetch_at)}</span></div>
              {indiaReportsError && <p className="feed-warning-text">{indiaReportsError}</p>}
              {indiaReports?.items?.length ? <div className="official-live-items">{indiaReports.items.slice(0, 5).map((item) => <article className="official-live-item official-live-report" key={item.url}><div className="official-live-date">{item.year ? `Year ${item.year}` : 'Official report'}{item.week ? ` · Week ${item.week}` : ''}</div><strong>{item.title}</strong><a className="source-link" href={item.url} target="_blank" rel="noreferrer">Open official NCDC report ↗</a></article>)}</div> : <p className="muted small">{indiaReportsLoading ? 'Checking the NCDC archive…' : 'No NCDC reports loaded yet. Use Refresh official sources.'}</p>}
            </section>
          </div>
          <p className="official-live-note">Refresh interval: every 15 minutes while this overview is open. “Last checked” is the retrieval time; the report’s publication date is shown separately. This is current public-source intelligence, not a continuous patient-level case-count feed. New numerical records are only added after report extraction, validation and import.</p>
        </section>
        <section className="content-grid main-chart-grid"><article className="panel large-panel"><div className="panel-heading"><div><span className="eyebrow">TIME SERIES</span><h3>Reported cases by reporting week</h3></div><Badge>Historical</Badge></div><TrendChart points={summary?.weekly_trend || []}/></article><article className="panel"><div className="panel-heading"><div><span className="eyebrow">GEOGRAPHY</span><h3>Top reported states</h3></div><span className="panel-icon">⌖</span></div><HorizontalBars items={summary?.top_states || []}/></article></section>
        <section className="content-grid"><article className="panel"><div className="panel-heading"><div><span className="eyebrow">DISEASE BREAKDOWN</span><h3>Most reported diseases</h3></div><button className="text-button" onClick={() => setPage('history')}>View data →</button></div><HorizontalBars items={summary?.top_diseases || []}/></article><article className="panel live-panel"><div className="panel-heading"><div><span className="eyebrow">EVENT STREAM</span><h3>Live alert activity</h3></div><Badge tone={wsStatus === 'live' ? 'success' : 'neutral'}>{wsStatus}</Badge></div>{liveEvents.length ? <div className="event-list">{liveEvents.slice(0, 4).map((event) => <EventRow key={event.event_id || `${event.created_at}-${event.type}`} event={event}/>)}</div> : <EmptyState title="No new live events" body="Keep this page open, then trigger a synthetic demo event from the Anomaly detection page."/>}<button className="button button-outline full-width" onClick={() => setPage('anomalies')}>Test live notification</button></article></section>
        <p className="data-disclaimer">Data note: summaries reflect only the surveillance records currently loaded in this installation. Counts can vary with source coverage, duplicates, reporting periods and updates. Anomaly flags are for review, not official outbreak declarations.</p>
      </>}

      {page === 'history' && <>
        <section className="panel filter-panel"><div className="panel-heading"><div><span className="eyebrow">PUBLIC DATA EXPLORER</span><h3>Find historical reports</h3><p className="muted small">Search available aggregate records. Personal/community reporter information is not exposed here.</p></div><Badge tone="blue">READ ONLY</Badge></div><form className="filter-form" onSubmit={applyFilters}>
          <label>State<input value={filters.state} onChange={(e) => setFilters({ ...filters, state: e.target.value })} placeholder="e.g. Karnataka" /></label>
          <label>District<input value={filters.district} onChange={(e) => setFilters({ ...filters, district: e.target.value })} placeholder="e.g. Bengaluru" /></label>
          <label>Disease<input value={filters.disease} onChange={(e) => setFilters({ ...filters, disease: e.target.value })} placeholder="e.g. Dengue" /></label>
          <label>Year<input type="number" min="2000" max="2100" value={filters.year} onChange={(e) => setFilters({ ...filters, year: e.target.value })} placeholder="All years" /></label>
          <label>
  Data source
  <select
    value={sourceFilter}
    onChange={(e) => {
      setSourceFilter(e.target.value);
      setPageIndex(1);
    }}
  >
    <option value="official">Official records</option>
    <option value="synthetic">Synthetic sample data</option>
    <option value="all">All records (labelled)</option>
  </select>
</label>
          <div className="filter-actions"><button className="button button-primary" type="submit">Apply filters</button><button className="button button-quiet" type="button" onClick={clearFilters}>Clear</button></div>
        </form></section>
        {sourceFilter === 'synthetic' && (
  <section className="panel">
    <div className="panel-heading">
      <div>
        <span className="eyebrow">NATIONAL COVERAGE</span>
        <h3>Synthetic surveillance coverage</h3>
        <p className="muted small">
          Illustrative sample coverage across all Indian States and Union Territories.
        </p>
      </div>
      <Badge tone="warning">SYNTHETIC DATA ONLY</Badge>
    </div>
      {coverageLoading ? (
  <p className="muted">Loading national coverage...</p>
) : coverageError ? (
  <p className="error-text">{coverageError}</p>
) : (
  <>
    <div className="metric-grid">
      <div className="metric-card">
        <span className="muted small">States & UTs covered</span>
        <strong>
          {stateCoverage.filter(item => item.records > 0).length} / 36
        </strong>
      </div>

      <div className="metric-card">
        <span className="muted small">Synthetic records</span>
        <strong>
          {formatNumber(stateCoverage.reduce((sum, item) => sum + item.records, 0))}
        </strong>
      </div>

      <div className="metric-card">
        <span className="muted small">Representative districts</span>
        <strong>110</strong>
      </div>
    </div>

    <h4>State-wise synthetic record distribution</h4>

    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
      gap: '12px',
      marginTop: '16px'
    }}>
      {stateCoverage.map((item) => {
        const maxRecords = Math.max(
          ...stateCoverage.map(state => state.records),
          1
        );

        return (
          <div key={item.state}>
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              marginBottom: '5px'
            }}>
              <span>{item.state}</span>
              <strong>{item.records}</strong>
            </div>

            <div style={{
              height: '9px',
              background: 'var(--border-color, #e5e7eb)',
              borderRadius: '8px',
              overflow: 'hidden'
            }}>
              <div style={{
                width: `${(item.records / maxRecords) * 100}%`,
                height: '100%',
                background: '#269b78',
                borderRadius: '8px'
              }} />
            </div>
          </div>
        );
      })}
    </div>
  </>
)}


    <p className="data-disclaimer">
      These are generated sample records, not verified disease reports.
      District coverage is representative and does not mean every district is included.
      Synthetic records are kept separate from official surveillance records.
    </p>
  </section>
)}

<section className="panel table-panel"><div className="panel-heading"><div><span className="eyebrow">RESULTS</span><h3>Surveillance records <span className="inline-count">{formatNumber(totalRecords)}</span></h3></div><button className="button button-outline" onClick={downloadCsv}>↓ Export CSV</button></div>{recordsLoading ? <div className="loading-line"><span className="spinner"/> Loading records…</div> : records.length ? <div className="table-scroll"><table><thead><tr><th>Period</th><th>State / district</th><th>Disease</th><th>Cases</th><th>Deaths</th><th>Status</th><th>Source</th></tr></thead><tbody>{records.map((row) => <tr key={row.record_id || `${row.year}-${row.week}-${row.state}-${row.disease}`}><td><strong>{row.year}-W{String(row.week).padStart(2, '0')}</strong><small>{row.reporting_start_date || 'Date unavailable'}</small></td><td>{row.state || '—'}<small>{row.district || 'District not specified'}</small></td><td>{row.disease || '—'}</td><td className="number-cell">{formatNumber(row.cases)}</td><td className="number-cell">{formatNumber(row.deaths)}</td><td><Badge tone={/outbreak|alert/i.test(row.outbreak_status || '') ? 'warning' : 'neutral'}>{row.outbreak_status || 'Reported'}</Badge></td><td>
  {row.is_synthetic ? (
    <>
      <Badge tone="warning">SYNTHETIC DATA</Badge>
      <small>Not an official report</small>
    </>
  ) : row.source_url ? (
    <a className="source-link" href={row.source_url} target="_blank" rel="noreferrer">
      Source ↗
    </a>
  ) : (
    <span className="muted">{row.source || '—'}</span>
  )}
</td></tr>)}</tbody></table></div> : <EmptyState title="No records matched" body="Try a broader state, district, disease or year filter."/>}<div className="pagination"><span className="muted small">Showing {records.length ? ((pageIndex-1)*30+1) : 0}”“{Math.min(pageIndex*30,totalRecords)} of {formatNumber(totalRecords)}</span><div><button className="button button-quiet" disabled={pageIndex <= 1} onClick={() => setPageIndex((p) => Math.max(1, p-1))}>â† Previous</button><span className="page-count">Page {pageIndex} / {pageCount}</span><button className="button button-quiet" disabled={pageIndex >= pageCount} onClick={() => setPageIndex((p) => Math.min(pageCount, p+1))}>Next →</button></div></div></section>
        <p className="data-disclaimer">CSV export is capped at 10,000 rows per request. This portal is intended for aggregate public-health awareness and research, not diagnosis or clinical decision-making.</p>
      </>}

      {page === 'signals' && <>
        <section className="hero-compact signals-hero"><div><Badge tone="blue">OFFICIAL PUBLIC SOURCE</Badge><h2>Global outbreak intelligence</h2><p>Latest notices published by the World Health Organization (WHO). This feed refreshes periodically and shows publication updates; it is not a continuous or district-level case-count stream.</p></div><div className="signals-glyph">↗</div></section>
        <section className="panel"><div className="panel-heading"><div><span className="eyebrow">EXTERNAL SOURCE FEED</span><h3>WHO Disease Outbreak News</h3><p className="muted small">Source: <a className="source-link" href="https://www.who.int/emergencies/disease-outbreak-news" target="_blank" rel="noreferrer">who.int ↗</a></p></div><div className="feed-actions"><Badge tone={globalFeed?.status === 'available' ? 'success' : globalFeed?.status === 'stale' ? 'warning' : 'neutral'}>{globalFeed?.status || (globalFeedLoading ? 'loading' : 'not loaded')}</Badge><button className="button button-outline" disabled={globalFeedLoading} onClick={() => refreshGlobalSignals(true)}>{globalFeedLoading ? 'Refreshing…' : 'Refresh feed'}</button></div></div>
          {globalFeedError && <div className="feed-warning"><strong>Feed unavailable</strong><span>{globalFeedError} Your local IDSP historical dataset is still available.</span></div>}
          {globalFeedLoading && !globalFeed && <div className="loading-line"><span className="spinner"/> Fetching official public notices…</div>}
          {globalFeed?.warning && <p className="feed-warning-text">{globalFeed.warning}</p>}
          <div className="feed-metadata"><span>Last checked: {formatDateTime(globalFeed?.last_checked_at)}</span><span>Last successful fetch: {formatDateTime(globalFeed?.last_successful_fetch_at)}</span><span>Auto-check: every 15 minutes while this page is open</span></div>
          {globalFeed?.items?.length ? <div className="source-notice-list">{globalFeed.items.map((item) => <article className="source-notice" key={item.id}><div className="source-notice-meta"><Badge tone="blue">WHO NOTICE</Badge><span>{formatDateTime(item.publication_date)}</span></div><h3>{item.title}</h3><p>{item.summary}</p><a className="source-link" href={item.url} target="_blank" rel="noreferrer">Read official WHO report ↗</a></article>)}</div> : !globalFeedLoading ? <EmptyState title="No public notices available" body={globalFeed?.source_error || 'The WHO feed may be temporarily unavailable. Try Refresh feed later; historical IDSP data remains separate.'}/> : null}
        </section>
        <section className="notice-panel signals-notice"><strong>How to interpret this feed</strong><p>WHO publishes reports when qualifying public-health events are selected for public communication. Publication time does not mean the underlying event happened at that moment, and WHO says its Disease Outbreak News is not an exhaustive list of every event it responds to. Do not add these notices to Indian case totals or treat them as an automatic outbreak declaration.</p></section>
      </>}


      {page === 'india-reports' && <>
        <section className="hero-compact india-reports-hero"><div><Badge tone="blue">OFFICIAL INDIAN SOURCE</Badge><h2>Indian outbreak report archive</h2><p>Browse official NCDC weekly outbreak PDFs compiled through India's Integrated Disease Surveillance Programme (IDSP). This catalogue refreshes periodically and links to official source reports.</p></div><div className="signals-glyph">▧</div></section>
        <section className="panel"><div className="panel-heading"><div><span className="eyebrow">PUBLIC SOURCE FEED</span><h3>NCDC Weekly Outbreak Reports</h3><p className="muted small">Source: <a className="source-link" href="https://ncdc.mohfw.gov.in/includes/WeeklyOutbreaks.php" target="_blank" rel="noreferrer">ncdc.mohfw.gov.in ↗</a></p></div><div className="feed-actions"><Badge tone={indiaReports?.status === 'available' ? 'success' : indiaReports?.status === 'stale' ? 'warning' : 'neutral'}>{indiaReports?.status || (indiaReportsLoading ? 'loading' : 'not loaded')}</Badge><button className="button button-outline" disabled={indiaReportsLoading} onClick={() => refreshIndiaReports(true)}>{indiaReportsLoading ? 'Refreshing…' : 'Refresh archive'}</button></div></div>
          {indiaReportsError && <div className="feed-warning"><strong>Archive unavailable</strong><span>{indiaReportsError} Your existing IDSP historical records remain available.</span></div>}
          {indiaReportsLoading && !indiaReports && <div className="loading-line"><span className="spinner"/> Fetching official NCDC report links…</div>}
          {indiaReports?.warning && <p className="feed-warning-text">{indiaReports.warning}</p>}
          <div className="feed-metadata"><span>Last checked: {formatDateTime(indiaReports?.last_checked_at)}</span><span>Last successful fetch: {formatDateTime(indiaReports?.last_successful_fetch_at)}</span><span>Auto-check: every 15 minutes while this page is open</span><span>{formatNumber(indiaReports?.count || 0)} catalogue entries</span></div>
          {indiaReports?.items?.length ? <div className="source-notice-list">{indiaReports.items.map((item, index) => <article className="source-notice" key={item.url || `${item.year}-${item.week}-${index}`}><div className="source-notice-meta"><Badge tone="blue">{item.report_type === 'pdf' ? 'OFFICIAL REPORT' : 'ARCHIVE ENTRY'}</Badge><span>{item.year ? `Year ${item.year}` : 'Year shown on source page'}{item.week ? ` · Week ${item.week}` : ''}</span></div><h3>{item.title || 'NCDC weekly outbreak report'}</h3><p>{item.report_type === 'pdf' ? 'Official report document. Open the source to read the reporting period, reported disease alerts and state/UT information.' : 'Official IDSP archive entry. Open it to access the underlying week report if available.'}</p><a className="source-link" href={item.url} target="_blank" rel="noreferrer">{item.report_type === 'pdf' ? 'Open official NCDC report ↗' : 'Open official archive entry ↗'}</a></article>)}</div> : !indiaReportsLoading ? <EmptyState title="No report links discovered" body={indiaReports?.source_error || 'The archive may have changed or may be temporarily unavailable. Use the official IDSP archive link below; no case data has been fabricated or imported.'}/> : null}
          <p className="method-note">Official archive: <a className="source-link" href={indiaReports?.source_url || 'https://ncdc.mohfw.gov.in/includes/WeeklyOutbreaks.php'} target="_blank" rel="noreferrer">Weekly Outbreaks · NCDC / IDSP ↗</a></p>
        </section>
        <section className="notice-panel"><strong>How to use these reports in the project</strong><p>This page discovers and links to official NCDC weekly outbreak reports; it does not automatically convert PDF tables into numeric case/death counts or modify the existing surveillance database. To expand the structured historical dataset, each report must be parsed and validated first. Missing numeric counts remain unknown, not zero. These weekly publication updates are not a continuous real-time case feed.</p></section>
      </>}

      {page === 'anomalies' && <>
        <section className="hero-compact"><div><Badge tone="blue">EXPLAINABLE SCREENING</Badge><h2>Find unusual changes in reported cases.</h2><p>Historical screening compares a point with its preceding observations using a trailing median and robust median absolute deviation (MAD). Human review remains essential.</p></div><div className="hero-compact-icon">⌁</div></section>
        <div className="action-row"><button className="button button-primary" disabled={working} onClick={runDetection}>{working ? 'Working…' : 'Run historical screening'}</button><button className="button button-outline" disabled={working} onClick={runSyntheticScreening}>{working ? 'Working…' : 'Validate detector (synthetic)'}</button><button className="button button-outline" disabled={working} onClick={triggerDemo}>{working ? 'Working…' : 'Generate synthetic demo event'}</button><Badge tone="warning">Demo data never enters real records</Badge></div>
        <section className="metric-grid three-metrics"><MetricCard label="Flagged historical patterns" value={anomalies.length} footnote="Current screening results" accent="rose" glyph="⌁"/><MetricCard label="Connected live clients" value={wsStatus === 'live' ? 1 : 0} footnote="This browser connection status" accent="teal" glyph="↗"/><MetricCard label="Synthetic events shown here" value={liveEvents.filter((e) => e.is_synthetic).length} footnote="Local event history" accent="violet" glyph="◇"/></section>
        <section className="panel"><div className="panel-heading"><div><span className="eyebrow">HISTORICAL RESULTS</span><h3>Potential anomalies</h3><p className="muted small">Requires enough previous observations within the same state-and-disease series.</p></div><Badge>{anomalies.length} found</Badge></div>{anomalies.length ? <div className="anomaly-list">{anomalies.map((item, i) => <div className="anomaly-card" key={`${item.state}-${item.disease}-${item.year}-${item.week}-${i}`}><div className="anomaly-bullet">!</div><div className="anomaly-body"><div className="anomaly-title-row"><strong>{item.disease}</strong><Badge tone={item.severity === 'HIGH' ? 'danger' : item.severity === 'MODERATE' ? 'warning' : 'blue'}>{item.severity}</Badge></div><p>{item.message}</p><div className="meta-row"><span>{item.state}</span><span>{item.year} · Week {item.week}</span><span>{item.method}</span></div></div><div className="anomaly-values"><strong>{formatNumber(item.cases)}</strong><small>cases</small><span>Baseline {formatNumber(item.baseline_median)}</span>{item.mad_score !== null && <span>Robust score {item.mad_score}</span>}</div></div>)}</div> : <EmptyState title="No historical anomalies flagged" body="This does not prove no outbreak exists. It means the current rule did not flag any eligible records in the loaded dataset."/>}</section>
        {syntheticAnomalyResult && <section className="panel"><div className="panel-heading"><div><span className="eyebrow">DETECTOR VALIDATION</span><h3>Synthetic anomaly screening check</h3><p className="muted small">Controlled fixture; independent of hosted surveillance records.</p></div><Badge tone={syntheticAnomalyResult.status === 'passed' ? 'success' : 'danger'}>{syntheticAnomalyResult.status.toUpperCase()}</Badge></div><p>{syntheticAnomalyResult.message}</p><div className="feed-metadata"><span>Fixture: {syntheticAnomalyResult.fixture_name}</span><span>Periods: {syntheticAnomalyResult.input_periods}</span><span>Expected flags: {syntheticAnomalyResult.expected_flags}</span><span>Detected: {syntheticAnomalyResult.count}</span></div>{syntheticAnomalyResult.items?.map((item, index) => <div className="anomaly-card" key={`synthetic-${index}`}><div className="anomaly-bullet">!</div><div className="anomaly-body"><div className="anomaly-title-row"><strong>{item.disease}</strong><Badge tone="warning">SYNTHETIC · {item.severity}</Badge></div><p>{item.message}</p><div className="meta-row"><span>{item.state}</span><span>{item.year} · Week {item.week}</span><span>{item.method}</span></div></div><div className="anomaly-values"><strong>{formatNumber(item.cases)}</strong><small>synthetic cases</small><span>Baseline {formatNumber(item.baseline_median)}</span></div></div>)}<p className="feed-warning-text">{syntheticAnomalyResult.caution}</p></section>}
        <section className="panel"><div className="panel-heading"><div><span className="eyebrow">REAL-TIME NOTIFICATIONS</span><h3>Events received by this browser</h3></div><Badge tone={wsStatus === 'live' ? 'success' : 'neutral'}>{wsStatus}</Badge></div>{liveEvents.length ? <div className="event-list">{liveEvents.map((event) => <EventRow key={event.event_id || event.created_at} event={event}/>)}</div> : <EmptyState title="Waiting for an event" body="Keep the WebSocket connected and select Generate synthetic demo event to test the live delivery path."/>}</section>
      </>}
      {page === 'map' && <IndiaMapHotspots />}

      {canReviewReports && page === 'staged-data' && <StagedNcdcPreviewPanel />}

      {canReviewReports && page === 'report-review' && <ReportReviewQueuePanel />}



      {page === 'assistant' && <EvidenceAssistant language={uiLanguage} />}

      <footer className="main-footer"><span>Samraksha Kendra · Digital Disease Surveillance & Early Warning System</span><span>Research prototype · Not a medical or official outbreak declaration service</span></footer>
    </main>
  </div>;
}



/* SK_EVIDENCE_ASSISTANT_V1 */
function EvidenceAssistant({ language = 'en' }) {
    const copy = {
    en: {
      title: 'Evidence assistant',
      subtitle: 'Ask questions about the loaded surveillance dataset. Answers are calculated from records, with source links.',
      placeholder: 'Type a question, then press Enter or click Ask question…',
      hint: 'Press Enter to send · Shift+Enter for a new line',
      ask: 'Ask question',
      busy: 'Searching records…',
      intro: 'Choose a suggested question or type your own below.',
      prompts: ['Summarize the surveillance dataset', 'Which diseases have the highest reported cases?', 'Show weekly trend', 'Show cases in Karnataka'],
      sources: 'Sources', scope: 'Data coverage',
      error: 'Could not query the evidence assistant.'
    },
    te: {
      title: 'ఆధార ఆధారిత సహాయకుడు',
      subtitle: 'లోడ్ చేసిన వ్యాధి పర్యవేక్షణ డేటా గురించి ప్రశ్నలు అడగండి. సమాధానాలు రికార్డుల ఆధారంగా లెక్కించబడతాయి; మూల లింకులు చూపబడతాయి.',
      placeholder: 'మీ ప్రశ్న టైప్ చేసి Enter నొక్కండి…',
      hint: 'పంపడానికి Enter · కొత్త లైన్ కోసం Shift+Enter',
      ask: 'ప్రశ్న అడగండి',
      busy: 'రికార్డులను వెతుకుతోంది…',
      intro: 'సూచించిన ప్రశ్నను ఎంచుకోండి లేదా మీ ప్రశ్న టైప్ చేయండి.',
      prompts: ['డేటా సారాంశం చూపండి', 'ఎక్కువ కేసులు ఉన్న వ్యాధులు ఏవి?', 'వారాల వారీ ధోరణి చూపండి', 'కర్ణాటక కేసులు చూపండి'],
      sources: 'మూలాలు', scope: 'డేటా పరిధి',
      error: 'సహాయకుడిని సంప్రదించలేకపోయాం.'
    },
    kn: {
      title: 'ಆಧಾರಿತ ಸಹಾಯಕ',
      subtitle: 'ಲೋಡ್ ಮಾಡಿದ ರೋಗ ಮೇಲ್ವಿಚಾರಣಾ ಡೇಟಾದ ಬಗ್ಗೆ ಪ್ರಶ್ನೆಗಳನ್ನು ಕೇಳಿ. ಉತ್ತರಗಳನ್ನು ದಾಖಲೆಗಳಿಂದ ಲೆಕ್ಕಹಾಕಲಾಗುತ್ತದೆ ಮತ್ತು ಮೂಲ ಲಿಂಕ್‌ಗಳನ್ನು ತೋರಿಸಲಾಗುತ್ತದೆ.',
      placeholder: 'ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ Enter ಒತ್ತಿರಿ…',
      hint: 'ಕಳುಹಿಸಲು Enter · ಹೊಸ ಸಾಲಿಗೆ Shift+Enter',
      ask: 'ಪ್ರಶ್ನೆ ಕೇಳಿ',
      busy: 'ದಾಖಲೆಗಳನ್ನು ಹುಡುಕುತ್ತಿದೆ…',
      intro: 'ಸೂಚಿಸಿದ ಪ್ರಶ್ನೆಯನ್ನು ಆಯ್ಕೆಮಾಡಿ ಅಥವಾ ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಟೈಪ್ ಮಾಡಿ.',
      prompts: ['ಡೇಟಾದ ಸಾರಾಂಶ ತೋರಿಸಿ', 'ಹೆಚ್ಚು ಪ್ರಕರಣಗಳಿರುವ ರೋಗಗಳು ಯಾವುವು?', 'ವಾರದ ಪ್ರವೃತ್ತಿ ತೋರಿಸಿ', 'ಕರ್ನಾಟಕದ ಪ್ರಕರಣಗಳನ್ನು ತೋರಿಸಿ'],
      sources: 'ಮೂಲಗಳು', scope: 'ಡೇಟಾ ವ್ಯಾಪ್ತಿ',
      error: 'ಸಹಾಯಕವನ್ನು ಸಂಪರ್ಕಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.'
    },
    hi: {
      title: 'साक्ष्य-आधारित सहायक',
      subtitle: 'लोड किए गए रोग निगरानी डेटा के बारे में प्रश्न पूछें। उत्तर रिकॉर्ड के आधार पर निकाले जाते हैं और स्रोत लिंक दिखाए जाते हैं।',
      placeholder: 'अपना प्रश्न लिखें और Enter दबाएँ…',
      hint: 'भेजने के लिए Enter · नई पंक्ति के लिए Shift+Enter',
      ask: 'प्रश्न पूछें',
      busy: 'रिकॉर्ड खोजे जा रहे हैं…',
      intro: 'सुझाया गया प्रश्न चुनें या अपना प्रश्न लिखें।',
      prompts: ['निगरानी डेटा का सारांश दें', 'किन बीमारियों के सबसे अधिक मामले हैं?', 'साप्ताहिक रुझान दिखाएँ', 'कर्नाटक के मामले दिखाएँ'],
      sources: 'स्रोत', scope: 'डेटा कवरेज',
      error: 'सहायक से प्रश्न नहीं किया जा सका।'
    },
  };

  const t = copy[language] || copy.en;
  const [question, setQuestion] = useState('');
  const [pending, setPending] = useState(false);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  const ask = async (prompt) => {
    const q = (typeof prompt === 'string' ? prompt : question).trim();
    if (!q || pending) return;

    setQuestion(q);
    setPending(true);
    setError('');
    setHistory(previous => [...previous, { role: 'user', text: q }]);

    try {
      const result = await api('/public/assistant/query', {
        method: 'POST',
        body: JSON.stringify({ question: q, language })
      });

      setHistory(previous => [...previous, {
        role: 'assistant',
        text: result.answer || 'No answer was returned.',
        items: result.items || [],
        sources: result.sources || [],
        disclaimer: result.disclaimer || ''
      }]);
      setQuestion('');
    } catch (err) {
      setError(err.message || t.error);
    } finally {
      setPending(false);
    }
  };
  return <>
    <section className="hero-compact sk-evidence-hero"><div><Badge tone="blue">RETRIEVAL-BASED · SOURCE-LINKED</Badge><h2>{t.title}</h2><p>{t.subtitle}</p></div><div className="hero-compact-icon">✦</div></section>
    <section className="panel sk-evidence-panel">
      <div className="panel-heading"><div><span className="eyebrow">PUBLIC HEALTH DATA</span><h3>{t.title}</h3><p className="muted small">{t.intro}</p></div></div>
      <div className="sk-evidence-prompts">{t.prompts.map((prompt) => <button type="button" className="button button-outline" key={prompt} disabled={pending} onClick={() => ask(prompt)}>{prompt}</button>)}</div>
      <form className="sk-evidence-form" onSubmit={(event) => { event.preventDefault(); ask(); }}>
        <textarea value={question} maxLength={400} rows={2} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); ask(); } }} placeholder={t.placeholder} aria-label={t.placeholder} />
        <button className="button button-primary" type="submit" disabled={pending || !question.trim()}>{pending ? t.busy : t.ask}</button>
      </form>
      <small className="sk-evidence-input-hint">{t.hint || "Press Enter to send · Shift+Enter for a new line"}</small>
      {error && <div className="alert-banner error-banner"><strong>{t.error}</strong><span>{error}</span></div>}
      <div className="sk-evidence-thread" aria-live="polite">
        {!history.length && <div className="empty-state"><div className="empty-symbol">✦</div><strong>{t.title}</strong><p>{t.intro}</p></div>}
        {history.map((entry, index) => <article className={`sk-evidence-message ${entry.role}`} key={`${entry.role}-${index}`}>
          <div className="sk-evidence-role">{entry.role === 'user' ? 'YOU' : 'EVIDENCE ASSISTANT'}</div>
          <p>{entry.text}</p>
          {entry.items?.length > 0 && entry.items.length < 9 && <div className="sk-evidence-result-grid">{entry.items.map((item, n) => <div className="sk-evidence-result" key={`${item.label || 'summary'}-${n}`}><strong>{item.label || `${item.records} records`}</strong><span>{item.cases} cases · {item.deaths} deaths</span></div>)}</div>}
          {entry.sources?.length > 0 && <div className="sk-evidence-sources"><strong>{t.sources}</strong>{entry.sources.map((source, n) => <div key={`${source.url || source.path}-${n}`}>{source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.title || source.url} ↗</a> : <a href={`${API_BASE}${source.path || '/public/surveillance/summary'}`} target="_blank" rel="noreferrer">{source.title || t.sources} ↗</a>}</div>)}</div>}
          {entry.disclaimer && <small className="sk-evidence-disclaimer">{entry.disclaimer}</small>}
        </article>)}
      </div>

      <div className="notice-panel sk-evidence-note">
        <strong>{t.scope}</strong>
        <p>
          General questions are answered using Gemini AI. Surveillance statistics
          are calculated from structured IDSP records loaded in this installation.
          Synthetic demonstration records are stored and analysed separately and
          must not be treated as official public-health data. This assistant does
          not diagnose patients or declare outbreaks. Always inspect linked source
          material and the coverage note.
        </p>
      </div>
    </section>
  </>;
}

function EventRow({ event }) {
  const synthetic = Boolean(event.is_synthetic);
  const time = event.created_at ? new Date(event.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now';
  return <div className="event-row"><div className={`event-icon ${synthetic ? 'synthetic' : ''}`}>{synthetic ? 'D' : '!'}</div><div className="event-main"><div className="event-title">{event.disease || 'Surveillance alert'} <Badge tone={synthetic ? 'warning' : event.severity === 'HIGH' ? 'danger' : 'neutral'}>{synthetic ? 'DEMO' : event.severity || 'SCREENING'}</Badge></div><p>{event.message || `${event.state || 'Unknown area'} · ${event.cases ?? '—'} cases`}</p><small>{event.state || 'Unknown state'} · {time}</small></div></div>;
}

function LoginScreen({ onLogin }) {
  const [mode, setMode] = useState('user-login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setSuccess('');

    try {
      if (mode === 'register') {
        await api('/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName.trim(),
            email: email.trim(),
            password,
            state: state.trim(),
            district: district.trim(),
          }),
        });

        setSuccess('Registration successful. Please sign in.');
        setMode('user-login');
        setPassword('');
      } else if (mode === 'admin-login') {
        const result = await api('/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim(),
            password,
          }),
        });
        onLogin(result.access_token);
      } else {
        const result = await api('/auth/user/login', {
          method: 'POST',
          body: JSON.stringify({
            email: email.trim(),
            password,
          }),
        });
        onLogin(result.access_token);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand-mark">SK</div>
        <p className="auth-eyebrow">PUBLIC HEALTH INTELLIGENCE</p>
        <h1>Samraksha Kendra</h1>

        <p className="auth-subtitle">
          {mode === 'register'
            ? 'Create your account to access local public health information.'
            : 'Sign in to access your surveillance workspace.'}
        </p>

        {mode !== 'admin-login' && (
          <div className="auth-mode-switch">
            <button type="button" onClick={() => {
              setMode('user-login');
              setError('');
              setSuccess('');
            }}>
              User sign in
            </button>
            <button type="button" onClick={() => {
              setMode('register');
              setError('');
              setSuccess('');
            }}>
              Register
            </button>
          </div>
        )}

        {mode === 'admin-login' && (
          <p className="auth-footnote">Administrator sign in</p>
        )}

        {mode === 'register' && (
          <>
            <label className="auth-label">
              Full name
              <input value={fullName} onChange={e => setFullName(e.target.value)}
                required maxLength={150} autoComplete="name" />
            </label>

            <label className="auth-label">
              Email
              <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                required maxLength={255} autoComplete="email" />
            </label>

            <label className="auth-label">
              Password
              <input type="password" value={password}
                onChange={e => setPassword(e.target.value)}
                required minLength={8} maxLength={128}
                autoComplete="new-password" />
            </label>

            <label className="auth-label">
              State
              <input value={state} onChange={e => setState(e.target.value)}
                required maxLength={100} placeholder="e.g. Telangana" />
            </label>

            <label className="auth-label">
              District
              <input value={district} onChange={e => setDistrict(e.target.value)}
                required maxLength={100} placeholder="e.g. Hyderabad" />
            </label>
          </>
        )}

        {mode === 'user-login' && (
          <>
            <label className="auth-label">
              Email
              <input type="email" value={email}
                onChange={e => setEmail(e.target.value)}
                required autoComplete="email" />
            </label>

            <label className="auth-label">
              Password
              <input type="password" value={password}
                onChange={e => setPassword(e.target.value)}
                required maxLength={128} autoComplete="current-password" />
            </label>
          </>
        )}

        {mode === 'admin-login' && (
          <>
            <label className="auth-label">
              Username
              <input value={username} onChange={e => setUsername(e.target.value)}
                required autoComplete="username" />
            </label>

            <label className="auth-label">
              Password
              <input type="password" value={password}
                onChange={e => setPassword(e.target.value)}
                required maxLength={256} autoComplete="current-password" />
            </label>
          </>
        )}

        {error && <div className="auth-error" role="alert">{error}</div>}
        {success && <div className="auth-success" role="status">{success}</div>}

        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? 'Please wait...' :
            mode === 'register' ? 'Create account' :
            mode === 'admin-login' ? 'Administrator sign in' : 'Secure sign in'}
        </button>

        {mode === 'user-login' && (
          <p className="auth-footnote">
            New here? Create an account to get started.
          </p>
        )}

        <button type="button" className="auth-admin-link"
          onClick={() => {
            setMode(mode === 'admin-login' ? 'user-login' : 'admin-login');
            setError('');
            setSuccess('');
            setPassword('');
          }}>
          {mode === 'admin-login' ? 'Back to user sign in' : 'Administrator access'}
        </button>
      </form>
    </main>
  );
}


export default function App() {
  const [authenticated, setAuthenticated] = useState(() => Boolean(sessionStorage.getItem('sk_access_token')));
  useEffect(() => {
    const onExpired = () => setAuthenticated(Boolean(sessionStorage.getItem('sk_access_token')));
    window.addEventListener('sk-auth-expired', onExpired);
    return () => window.removeEventListener('sk-auth-expired', onExpired);
  }, []);
  useEffect(() => {
    if (!authenticated || !import.meta.env.PROD) return undefined;
    const entrySelector = 'script[type="module"][src^="/assets/"]';
    const currentEntry = document.querySelector(entrySelector)?.getAttribute('src');
    if (!currentEntry) return undefined;

    const request = new AbortController();
    const checkRelease = async () => {
      if (document.hidden) return;
      const releaseUrl = new URL(window.location.href);
      releaseUrl.searchParams.set('_release', String(Date.now()));
      try {
        const response = await fetch(releaseUrl, { cache: 'no-store', signal: request.signal });
        if (!response.ok) return;
        const html = new DOMParser().parseFromString(await response.text(), 'text/html');
        const latestEntry = html.querySelector(entrySelector)?.getAttribute('src');
        if (!request.signal.aborted && latestEntry && latestEntry !== currentEntry) {
          window.location.replace(releaseUrl.href);
        }
      } catch {
        // Keep the current workspace available if the release check fails.
      }
    };
    checkRelease();
    document.addEventListener('visibilitychange', checkRelease);
    return () => {
      request.abort();
      document.removeEventListener('visibilitychange', checkRelease);
    };
  }, [authenticated]);
  const handleLogin = (token) => { sessionStorage.setItem('sk_access_token', token); setAuthenticated(true); };
  const handleLogout = () => { sessionStorage.removeItem('sk_access_token'); setAuthenticated(false); };
  return authenticated ? <Dashboard onLogout={handleLogout} /> : <LoginScreen onLogin={handleLogin} />;
}
