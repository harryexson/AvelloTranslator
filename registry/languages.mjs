// Language capability registry. Pure, server-side, no I/O.
// Candidate languages are REGISTERED only: every capability is `unknown` and every direction
// is inactive until evidence is recorded and an administrator advances the lifecycle.
// Recognition support never implies synthesis or native speech-to-speech support.

export const LIFECYCLE = Object.freeze(['unsupported', 'registered', 'development', 'internal_testing', 'beta', 'certified', 'production', 'suspended']);
const rank = Object.fromEntries(LIFECYCLE.map((s, i) => [s, i]));
/** Stages at which each audience may use a direction. Anything else is denied. */
export const AUDIENCE_MIN = Object.freeze({ internal: 'development', tester: 'internal_testing', beta: 'beta', public: 'production' });
export const MODULES = Object.freeze(['face_to_face', 'phone_voip', 'meetings', 'video']);
export const MODES = Object.freeze(['native_s2s', 'cascade', 'caption_only']);
export const CAPABILITY = Object.freeze(['unknown', 'unsupported', 'supported']);

/** Candidate list from the product directive. NOT a statement of support. */
export const CANDIDATES = Object.freeze([
  ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['pt', 'Portuguese'], ['de', 'German'], ['it', 'Italian'],
  ['ar', 'Arabic'], ['zh', 'Mandarin Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['hi', 'Hindi'], ['ru', 'Russian'],
  ['id', 'Indonesian'], ['vi', 'Vietnamese'], ['sw', 'Swahili'], ['ny', 'Chichewa'], ['yo', 'Yoruba'], ['ig', 'Igbo'],
  ['zu', 'Zulu'], ['sn', 'Shona'], ['am', 'Amharic'], ['so', 'Somali'],
].map(([code, name]) => Object.freeze({ code, name })));

// Structural BCP-47 check (language[-script][-region]); does not assert the tag exists in IANA.
const BCP47 = /^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/;
export const isLanguageTag = (t) => typeof t === 'string' && BCP47.test(t);

export function newLanguage({ code, name }) {
  if (!isLanguageTag(code)) throw new Error('Invalid language tag');
  return { code, name, dialect: null, status: 'registered', capabilities: { asr: 'unknown', textTranslation: 'unknown', tts: 'unknown', nativeS2S: 'unknown' } };
}

/** A direction is one source -> target on one provider/model. Bidirectional pairs are two records. */
export function newDirection({ source, target, provider, model }) {
  if (!isLanguageTag(source) || !isLanguageTag(target) || source === target) throw new Error('Invalid direction');
  if (!provider || !model) throw new Error('Direction needs a provider and model identifier');
  return {
    source, target, provider, model, status: 'registered', modes: [],
    // Activation scopes. Empty array = no restriction on that axis, but only once status allows use.
    scope: { modules: [], countries: [], plans: [], cohorts: [] },
    evidence: [], // {kind, ref, at} — required for beta and above
  };
}

const intersects = (allow, v) => allow.length === 0 || (v != null && allow.includes(v));

/** Advance a direction's lifecycle. Pure: returns a new record or throws. */
export function transition(direction, to, { approvedBy } = {}) {
  if (!(to in rank)) throw new Error('Unknown lifecycle state');
  const from = direction.status;
  if (to === 'suspended' || to === 'unsupported') return { ...direction, status: to, suspendedFrom: to === 'suspended' ? from : undefined };
  if (from === 'suspended' && to !== direction.suspendedFrom && rank[to] > rank[direction.suspendedFrom ?? 'registered']) throw new Error('Resume at or below the pre-suspension state');
  if (rank[to] - rank[from === 'suspended' ? (direction.suspendedFrom ?? 'registered') : from] > 1) throw new Error('Lifecycle states cannot be skipped');
  if (rank[to] >= rank.beta && direction.evidence.length === 0) throw new Error('Beta and above require test evidence');
  if (rank[to] >= rank.certified && !approvedBy) throw new Error('Certification requires a recorded approver');
  if (rank[to] >= rank.certified && direction.modes.length === 0) throw new Error('Certification requires at least one verified mode');
  return { ...direction, status: to, suspendedFrom: undefined };
}

/**
 * Backend enforcement: may this request use this direction?
 * ctx: { module, audience: 'internal'|'tester'|'beta'|'public', country, plan, cohort, mode }
 * Returns { allowed, reason } and never throws on policy denials.
 */
export function evaluateDirection(direction, ctx) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!direction) return deny('direction_not_registered');
  if (direction.status === 'suspended') return deny('suspended');
  if (!(ctx.audience in AUDIENCE_MIN)) return deny('unknown_audience');
  if (rank[direction.status] < rank[AUDIENCE_MIN[ctx.audience]]) return deny('stage_too_early_for_audience');
  if (!MODULES.includes(ctx.module)) return deny('unknown_module');
  if (!intersects(direction.scope.modules, ctx.module)) return deny('module_not_enabled');
  if (!intersects(direction.scope.countries, ctx.country)) return deny('country_not_enabled');
  if (!intersects(direction.scope.plans, ctx.plan)) return deny('plan_not_enabled');
  if (direction.status !== 'production' && !intersects(direction.scope.cohorts, ctx.cohort)) return deny('not_in_testing_cohort');
  if (ctx.mode && !direction.modes.includes(ctx.mode)) return deny('mode_not_verified');
  return { allowed: true, reason: 'ok' };
}

/** Index of directions by `source>target`; lets callers enumerate all candidates providers for a pair. */
export function directionsFor(directions, source, target) {
  return directions.filter((d) => d.source === source && d.target === target);
}

/** A pair may be advertised as bidirectional only if BOTH directions are usable by the audience. */
export function isBidirectional(directions, a, b, ctx) {
  const ok = (s, t) => directionsFor(directions, s, t).some((d) => evaluateDirection(d, ctx).allowed);
  return ok(a, b) && ok(b, a);
}
