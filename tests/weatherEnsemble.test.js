import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOpenMeteoUrl, parseOpenMeteoDaily, blendWeatherForecast } from '../src/weatherEnsemble.js';

test('buildOpenMeteoUrl and parseOpenMeteoDaily match exact local date', () => {
  const url = buildOpenMeteoUrl({ lat: 40.7831, lon: -73.9662, tz: 'America/New_York' });
  assert.match(url, /ncep_hrrr_conus/);
  assert.match(url, /gfs_seamless/);
  assert.match(url, /ecmwf_ifs025/);
  const parsed = parseOpenMeteoDaily({
    daily: {
      time: ['2026-12-30'],
      temperature_2m_max_ncep_hrrr_conus: [42.0],
      temperature_2m_max_gfs_seamless: [42.0],
      temperature_2m_max_ecmwf_ifs025: [41.6],
    },
  }, '2026-12-30');
  assert.deepEqual(parsed, { hrrr: 42.0, gfs: 42.0, ecmwf: 41.6 });
  assert.equal(parseOpenMeteoDaily({ daily: { time: ['2026-12-31'] } }, '2026-12-30'), null);
});

test('blendWeatherForecast falls back cleanly to NWS and adjusts sigma by inter-model spread', () => {
  const nwsOnly = blendWeatherForecast({ nwsFc: 75, ensemble: null, baseSigma: 2.0 });
  assert.equal(nwsOnly.mu, 75);
  assert.equal(nwsOnly.sigma, 2.0);
  assert.deepEqual(nwsOnly.sources, ['nws']);

  const tight = blendWeatherForecast({ nwsFc: 75, ensemble: { hrrr: 75.1, gfs: 75.0, ecmwf: 74.9 }, baseSigma: 2.0 });
  assert.ok(tight.sigma < 2.0 && tight.sigma >= 1.3);
  assert.equal(tight.sources.length, 4);

  const wide = blendWeatherForecast({ nwsFc: 72, ensemble: { hrrr: 76, gfs: 79, ecmwf: 74 }, baseSigma: 2.0 });
  assert.ok(wide.sigma > 2.5);
  assert.ok(wide.spreadF > 2.0);

  const biased = blendWeatherForecast({ nwsFc: 75, ensemble: { hrrr: 75 }, baseSigma: 1.5, cityBiasF: -0.5 });
  assert.equal(biased.mu, 74.5);
});
