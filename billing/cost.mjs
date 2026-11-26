// Provider cost estimation. Avello does not embed real provider prices: rates come from configuration
// (AVELLO_PROVIDER_RATES, a JSON object) so they can be kept current and audited. Amounts are integer
// micro-USD (1e-6 USD) to avoid floating-point drift in money math. Unknown rate => 0 and rated:false.
//
// Rate table shape (all optional):
//   { "openai:gpt-4o-mini-tts": { "unit": "second", "usdPerUnit": 0.00015 },
//     "openai:gpt-transcribe":  { "unit": "second", "usdPerUnit": 0.0001  },
//     "openai:gpt-4.1-mini":    { "unit": "token",  "usdPerUnit": 0.0000004 } }
// `unit` is one of 'second' | 'token' | 'character'. Keys are `${provider}:${model}`.
export const COST_UNITS = Object.freeze(['second', 'token', 'character']);

export function parseRates(source) {
  if (source == null || source === '') return {};
  let raw;
  try { raw = typeof source === 'string' ? JSON.parse(source) : source; } catch { throw new Error('Invalid provider rate configuration'); }
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Provider rates must be an object');
  const out = {};
  for (const [key, v] of Object.entries(raw)) {
    if (!/^[^\s:]+:[^\s:]+$/.test(key)) throw new Error(`Invalid rate key: ${key}`);
    if (!v || !COST_UNITS.includes(v.unit) || !(typeof v.usdPerUnit === 'number' && v.usdPerUnit >= 0 && Number.isFinite(v.usdPerUnit))) throw new Error(`Invalid rate for ${key}`);
    out[key] = { unit: v.unit, usdPerUnit: v.usdPerUnit };
  }
  return out;
}

/** micro-USD for one line item; returns {micros, rated}. */
export function lineMicros(rates, { provider, model, unit, quantity }) {
  if (!COST_UNITS.includes(unit)) throw new Error('Invalid cost unit');
  if (!(Number.isFinite(quantity) && quantity >= 0)) throw new Error('Invalid quantity');
  const rate = rates[`${provider}:${model}`];
  if (!rate || rate.unit !== unit) return { micros: 0, rated: false };
  return { micros: Math.round(rate.usdPerUnit * quantity * 1e6), rated: true };
}

/**
 * Estimate the cost of a settled session's provider work.
 * items: array of { provider, model, unit, quantity }. A session with several provider calls (STT + translation + TTS)
 * passes several items. `rated` is true only if EVERY item with a non-zero quantity had a known rate.
 * Returns { micros, rated, breakdown }.
 */
export function estimateSessionCost(rates, items) {
  if (!Array.isArray(items)) throw new Error('items must be an array');
  let micros = 0, rated = true;
  const breakdown = [];
  for (const it of items) {
    const line = lineMicros(rates, it);
    micros += line.micros;
    if (it.quantity > 0 && !line.rated) rated = false;
    breakdown.push({ ...it, micros: line.micros, rated: line.rated });
  }
  return { micros, rated: items.length === 0 ? false : rated, breakdown };
}

export const microsToUsd = (micros) => Math.round(micros) / 1e6;
export const formatUsd = (micros, locale = 'en-US') => new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 6 }).format(microsToUsd(micros));
