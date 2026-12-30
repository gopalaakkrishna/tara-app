// Pure multi-model daily-high weather ensemble & spread-aware sigma helper.
// Blends NWS with Open-Meteo HRRR (3km US), GFS, and ECMWF. Never throws on network error.
const num = v => v == null || v === '' || typeof v === 'boolean' ? null : (Number.isFinite(Number(v)) ? Number(v) : null);

export const OPEN_METEO_MODELS = Object.freeze(['ncep_hrrr_conus', 'gfs_seamless', 'ecmwf_ifs025']);
export const DEFAULT_ENSEMBLE_WEIGHTS = Object.freeze({ nws: 0.30, hrrr: 0.30, gfs: 0.20, ecmwf: 0.20 });

export function buildOpenMeteoUrl(city) {
  const lat = num(city?.lat), lon = num(city?.lon);
  if (lat === null || lon === null || !city?.tz) return null;
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    daily: 'temperature_2m_max',
    models: OPEN_METEO_MODELS.join(','),
    temperature_unit: 'fahrenheit',
    forecast_days: '1',
    timezone: city.tz,
  });
  return 'https://api.open-meteo.com/v1/forecast?' + params.toString();
}

export function parseOpenMeteoDaily(data, todayLocal) {
  const d = data?.daily;
  if (!d || !Array.isArray(d.time) || !todayLocal) return null;
  const idx = d.time.indexOf(todayLocal);
  if (idx < 0) return null;
  const pick = key => num(d[key]?.[idx]);
  const out = {
    hrrr: pick('temperature_2m_max_ncep_hrrr_conus'),
    gfs: pick('temperature_2m_max_gfs_seamless'),
    ecmwf: pick('temperature_2m_max_ecmwf_ifs025'),
  };
  return Object.values(out).some(v => v !== null) ? out : null;
}

export async function fetchOpenMeteoEnsemble(city, todayLocal, { fetchImpl = fetch, timeoutMs = 6000 } = {}) {
  const url = buildOpenMeteoUrl(city);
  if (!url) return null;
  try {
    const r = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const data = await r.json();
    return parseOpenMeteoDaily(data, todayLocal);
  } catch {
    return null;
  }
}

export function blendWeatherForecast({ nwsFc, ensemble, baseSigma, cityBiasF = 0, weights = DEFAULT_ENSEMBLE_WEIGHTS } = {}) {
  const entries = [];
  const add = (key, val) => {
    const v = num(val);
    const w = num(weights?.[key]);
    if (v !== null && w !== null && w > 0) entries.push({ key, v, w });
  };
  add('nws', nwsFc);
  add('hrrr', ensemble?.hrrr);
  add('gfs', ensemble?.gfs);
  add('ecmwf', ensemble?.ecmwf);

  const safeSigma = num(baseSigma) ?? 1.5;
  if (!entries.length) {
    return { mu: null, sigma: Math.round(safeSigma * 100) / 100, spreadF: null, sources: [] };
  }
  const wSum = entries.reduce((s, e) => s + e.w, 0);
  const mean = entries.reduce((s, e) => s + e.v * e.w, 0) / wSum;
  const bias = num(cityBiasF) ?? 0;
  const mu = Math.round((mean + bias) * 100) / 100;

  if (entries.length < 2) {
    return { mu, sigma: Math.round(safeSigma * 100) / 100, spreadF: null, sources: entries.map(e => e.key) };
  }
  const variance = entries.reduce((s, e) => s + e.w * (e.v - mean) ** 2, 0) / wSum;
  const spreadF = Math.sqrt(Math.max(0, variance));
  // Combine time-of-day baseline floor with inter-model spread so agreement sharpens slightly
  // and disagreement honestly widens the bucket distribution.
  const sigmaRaw = Math.sqrt((safeSigma * 0.75) ** 2 + spreadF ** 2);
  const sigma = Math.max(Math.max(0.55, safeSigma * 0.65), Math.min(4.5, sigmaRaw));
  return {
    mu,
    sigma: Math.round(sigma * 100) / 100,
    spreadF: Math.round(spreadF * 100) / 100,
    sources: entries.map(e => e.key),
  };
}
