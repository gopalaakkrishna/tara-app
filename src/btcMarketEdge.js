// Pure BTC 15m execution & market-implied edge diagnostics.
// Advisory only: never modifies orders, AutoTrade pause, or protected call policies.
const num = v => v == null || v === '' || typeof v === 'boolean' ? null : (Number.isFinite(Number(v)) ? Number(v) : null);

export function kalshiTakerFeeCents(costCents, multiplier = 1) {
  const c = num(costCents), m = num(multiplier);
  if (c === null || m === null || m < 0 || c <= 0 || c >= 100) return null;
  const p = c / 100;
  return Math.ceil(0.07 * m * p * (1 - p) * 100);
}

export function kalshiMakerFeeCents(costCents, multiplier = 1, hasMakerFee = false) {
  const c = num(costCents), m = num(multiplier);
  if (c === null || m === null || m < 0 || c <= 0 || c >= 100) return null;
  if (!hasMakerFee) return 0;
  const p = c / 100;
  return Math.ceil(0.0175 * m * p * (1 - p) * 100);
}

// Compares Tara's pre-calibration probability against Kalshi's implied book probability,
// contrasting taker execution (crossing the spread + quadratic fee) vs resting maker orders.
export function computeBtc15mEdge({ direction, probabilityUp, quote, multiplier = 1, hasMakerFee = false } = {}) {
  const pUp = num(probabilityUp), bid = num(quote?.bid), ask = num(quote?.ask);
  if (pUp === null || pUp < 0 || pUp > 100 || bid === null || ask === null || bid <= 0 || ask >= 100 || ask < bid) {
    return null;
  }
  const mid = num(quote?.mid) ?? (bid + ask) / 2;
  const spreadCents = Math.round((ask - bid) * 10) / 10;
  const side = direction === 'UP' || direction === 'DOWN' ? direction : (pUp >= 50 ? 'UP' : 'DOWN');
  const modelSidePct = side === 'UP' ? pUp : 100 - pUp;
  const impliedSidePct = side === 'UP' ? mid : 100 - mid;
  const takerCost = side === 'UP' ? ask : 100 - bid;
  const makerCost = side === 'UP' ? bid : 100 - ask;
  const takerFee = kalshiTakerFeeCents(takerCost, multiplier);
  const makerFee = kalshiMakerFeeCents(makerCost, multiplier, hasMakerFee);
  if (takerFee === null || makerFee === null) return null;
  const takerNetEdgeCents = Math.round((modelSidePct - takerCost - takerFee) * 10) / 10;
  const makerNetEdgeCents = Math.round((modelSidePct - makerCost - makerFee) * 10) / 10;
  const rawModelVsMidCents = Math.round((modelSidePct - impliedSidePct) * 10) / 10;
  const executionHint = takerNetEdgeCents > 0
    ? (spreadCents >= 2 && makerNetEdgeCents > takerNetEdgeCents ? 'maker-preferred' : 'taker-ok')
    : (makerNetEdgeCents > 0 ? 'maker-only' : 'no-edge');
  return {
    side,
    modelSidePct: Math.round(modelSidePct * 10) / 10,
    impliedSidePct: Math.round(impliedSidePct * 10) / 10,
    rawModelVsMidCents,
    spreadCents,
    takerCost,
    takerFee,
    takerNetEdgeCents,
    makerCost,
    makerFee,
    makerNetEdgeCents,
    executionHint,
  };
}

// Summarizes multi-venue feed freshness and warns when decisions depend on a single venue.
export function summarizeVenueFlowHealth({ sourceHealth = [], now = Date.now(), maxAgeMs = 15000 } = {}) {
  const rows = Array.isArray(sourceHealth) ? sourceHealth : [];
  const freshVenues = [];
  const staleVenues = [];
  for (const s of rows) {
    if (!s?.name) continue;
    const at = num(s.receivedAt ?? s.sourceAt);
    const isFresh = s.status === 'fresh' && at !== null && now - at >= -5000 && now - at <= maxAgeMs;
    if (isFresh) freshVenues.push(s.name);
    else staleVenues.push(s.name);
  }
  const singleVenueRisk = freshVenues.length === 1;
  const degraded = freshVenues.length === 0;
  return {
    total: rows.length,
    freshCount: freshVenues.length,
    freshVenues,
    staleVenues,
    singleVenueRisk,
    degraded,
    warning: degraded
      ? 'No fresh comparison venues reporting.'
      : singleVenueRisk
        ? `Single-venue risk: only ${freshVenues[0]} is fresh.`
        : null,
  };
}
