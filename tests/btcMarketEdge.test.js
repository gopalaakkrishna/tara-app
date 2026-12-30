import test from 'node:test';
import assert from 'node:assert/strict';
import { kalshiTakerFeeCents, kalshiMakerFeeCents, computeBtc15mEdge, summarizeVenueFlowHealth } from '../src/btcMarketEdge.js';

test('kalshi fee helpers distinguish taker vs maker schedules', () => {
  assert.equal(kalshiTakerFeeCents(50, 1), 2);
  assert.equal(kalshiMakerFeeCents(50, 1, false), 0);
  assert.equal(kalshiMakerFeeCents(50, 1, true), 1);
  assert.equal(kalshiTakerFeeCents(0, 1), null);
});

test('computeBtc15mEdge flags maker-only vs maker-preferred vs no-edge cleanly', () => {
  const makerOnly = computeBtc15mEdge({ direction: 'UP', probabilityUp: 53, quote: { bid: 50, ask: 52 } });
  assert.equal(makerOnly.takerCost, 52);
  assert.equal(makerOnly.takerFee, 2);
  assert.equal(makerOnly.takerNetEdgeCents, -1);
  assert.equal(makerOnly.makerCost, 50);
  assert.equal(makerOnly.makerNetEdgeCents, 3);
  assert.equal(makerOnly.executionHint, 'maker-only');

  const takerOk = computeBtc15mEdge({ direction: 'DOWN', probabilityUp: 30, quote: { bid: 50, ask: 51 } });
  assert.equal(takerOk.side, 'DOWN');
  assert.equal(takerOk.modelSidePct, 70);
  assert.equal(takerOk.executionHint, 'taker-ok');

  const noEdge = computeBtc15mEdge({ direction: 'UP', probabilityUp: 48, quote: { bid: 50, ask: 52 } });
  assert.equal(noEdge.executionHint, 'no-edge');
  assert.equal(computeBtc15mEdge({ direction: 'UP', probabilityUp: 55, quote: null }), null);
});

test('summarizeVenueFlowHealth highlights single-venue dependence and stale feeds', () => {
  const now = 100000;
  const one = summarizeVenueFlowHealth({
    sourceHealth: [
      { name: 'BYB', status: 'fresh', receivedAt: now - 2000 },
      { name: 'CB', status: 'unavailable', receivedAt: null },
    ],
    now,
  });
  assert.equal(one.singleVenueRisk, true);
  assert.match(one.warning, /BYB/);

  const multi = summarizeVenueFlowHealth({
    sourceHealth: [
      { name: 'BYB', status: 'fresh', receivedAt: now - 2000 },
      { name: 'OKX', status: 'fresh', receivedAt: now - 3000 },
    ],
    now,
  });
  assert.equal(multi.singleVenueRisk, false);
  assert.equal(multi.warning, null);

  const none = summarizeVenueFlowHealth({ sourceHealth: [{ name: 'BYB', status: 'stale', receivedAt: now - 60000 }], now });
  assert.equal(none.degraded, true);
});
