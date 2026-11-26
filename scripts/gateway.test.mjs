import test from 'node:test';
import assert from 'node:assert/strict';
import { CANDIDATES, newLanguage, newDirection, transition, evaluateDirection, isBidirectional, isLanguageTag } from '../registry/languages.mjs';
import { TranslationGateway, GatewayError } from '../gateway/gateway.mjs';
import { CircuitBreaker } from '../gateway/circuit.mjs';
import { validateCapabilities } from '../gateway/contract.mjs';

const ctx = { module: 'face_to_face', audience: 'public', country: 'US', plan: 'plus', cohort: null };
function dir(source, target, provider, model, status, extra = {}) {
  const d = { ...newDirection({ source, target, provider, model }), modes: ['cascade'], evidence: [{ kind: 'test', ref: 't', at: 'x' }], ...extra };
  return { ...d, status };
}
function adapter(id, model, directions, behaviour, extra = {}) {
  const calls = [];
  return {
    calls,
    capabilities: { providerId: id, modelId: model, releaseStatus: 'general', modes: ['cascade'], directions, audioFormats: ['wav'], dataRegion: 'any', maxSessionSeconds: null, ...extra },
    async health() { return { ok: true }; },
    async translateUtterance(r) { calls.push(r.utteranceId); return behaviour(calls.length, r); },
  };
}
const err = (kind) => Object.assign(new Error(kind), { kind });
const req = (n = 1, over = {}) => ({ sessionId: 's1', utteranceId: 'u' + n, source: 'en', target: 'sw', mode: 'cascade', ctx, text: 'hi', ...over });

test('candidate languages are registered only, with unknown capabilities and no active direction', () => {
  assert.equal(CANDIDATES.length, 22);
  const l = newLanguage(CANDIDATES.find((c) => c.code === 'ny'));
  assert.equal(l.status, 'registered');
  assert.deepEqual(Object.values(l.capabilities), ['unknown', 'unknown', 'unknown', 'unknown']);
  assert.ok(isLanguageTag('pt-BR') && isLanguageTag('zh-Hans-CN') && !isLanguageTag('english'));
});

test('lifecycle cannot skip states, and beta+ needs evidence, certification needs approver and a verified mode', () => {
  let d = { ...newDirection({ source: 'en', target: 'sw', provider: 'p', model: 'm' }) };
  assert.throws(() => transition(d, 'beta'), /skipped/);
  d = transition(transition(d, 'development'), 'internal_testing');
  assert.throws(() => transition(d, 'beta'), /evidence/);
  d = transition({ ...d, evidence: [{ kind: 'bilingual_review', ref: 'r1', at: 'x' }] }, 'beta');
  assert.throws(() => transition(d, 'certified', {}), /approver|verified mode/);
  assert.throws(() => transition(d, 'certified', { approvedBy: 'a' }), /verified mode/);
  assert.equal(transition({ ...d, modes: ['cascade'] }, 'certified', { approvedBy: 'a' }).status, 'certified');
});

test('suspension blocks use immediately and resume cannot jump above the prior state', () => {
  const d = dir('en', 'sw', 'p', 'm', 'production');
  const s = transition(d, 'suspended');
  assert.deepEqual(evaluateDirection(s, ctx), { allowed: false, reason: 'suspended' });
  assert.throws(() => transition({ ...s, suspendedFrom: 'beta' }, 'production'), /Resume/);
});

test('audience stage thresholds are enforced on the server', () => {
  const beta = dir('en', 'sw', 'p', 'm', 'beta');
  assert.equal(evaluateDirection(beta, { ...ctx, audience: 'public' }).reason, 'stage_too_early_for_audience');
  assert.equal(evaluateDirection(beta, { ...ctx, audience: 'beta' }).allowed, true);
  assert.equal(evaluateDirection(dir('en', 'sw', 'p', 'm', 'registered'), { ...ctx, audience: 'internal' }).allowed, false);
});

test('scopes: module, country, plan, cohort and unverified mode all deny independently', () => {
  const d = dir('en', 'sw', 'p', 'm', 'beta', { scope: { modules: ['face_to_face'], countries: ['KE'], plans: ['pro'], cohorts: ['c1'] } });
  const base = { ...ctx, audience: 'beta', country: 'KE', plan: 'pro', cohort: 'c1' };
  assert.equal(evaluateDirection(d, base).allowed, true);
  assert.equal(evaluateDirection(d, { ...base, module: 'meetings' }).reason, 'module_not_enabled');
  assert.equal(evaluateDirection(d, { ...base, country: 'US' }).reason, 'country_not_enabled');
  assert.equal(evaluateDirection(d, { ...base, plan: 'free' }).reason, 'plan_not_enabled');
  assert.equal(evaluateDirection(d, { ...base, cohort: 'c2' }).reason, 'not_in_testing_cohort');
  assert.equal(evaluateDirection(d, { ...base, mode: 'native_s2s' }).reason, 'mode_not_verified');
  assert.equal(evaluateDirection(undefined, base).reason, 'direction_not_registered');
});

test('a pair is bidirectional only when both directions are usable', () => {
  const dirs = [dir('en', 'sw', 'p', 'm', 'production')];
  assert.equal(isBidirectional(dirs, 'en', 'sw', ctx), false);
  dirs.push(dir('sw', 'en', 'p', 'm', 'beta'));
  assert.equal(isBidirectional(dirs, 'en', 'sw', ctx), false);
  dirs[1] = dir('sw', 'en', 'p', 'm', 'production');
  assert.equal(isBidirectional(dirs, 'en', 'sw', ctx), true);
});

test('adapter capabilities are validated, including unknown session limits being explicit', () => {
  assert.deepEqual(validateCapabilities(adapter('a', 'm', [{ source: 'en', target: 'sw' }], () => ({})).capabilities), []);
  assert.ok(validateCapabilities({ providerId: 'a' }).length > 3);
  const g = new TranslationGateway({ directions: [] });
  assert.throws(() => g.register({ capabilities: { providerId: 'x' } }), GatewayError);
});

test('no provider is used unless it is enabled, declared, registry-approved and generally available', () => {
  const a = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => 'ok');
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production')] });
  g.register(a);
  assert.deepEqual(g.plan(req()).excluded, [{ provider: 'a', reason: 'disabled' }]);
  g.setEnabled('a', true);
  assert.deepEqual(g.plan(req()).candidates, ['a']);
  assert.equal(g.plan(req(1, { source: 'sw', target: 'en' })).excluded[0].reason, 'direction_not_declared');
  assert.equal(g.plan(req(1, { mode: 'native_s2s' })).excluded[0].reason, 'mode_not_declared');
  const p = adapter('p', 'm2', [{ source: 'en', target: 'sw' }], () => 'ok', { releaseStatus: 'preview' });
  const g2 = new TranslationGateway({ directions: [dir('en', 'sw', 'p', 'm2', 'production')] });
  g2.register(p, { enabled: true });
  assert.equal(g2.plan(req()).excluded[0].reason, 'not_generally_available');
  assert.deepEqual(g2.plan(req(1, { allowPreview: true })).candidates, ['p']);
  // a registry record for a different model id does not authorise this adapter
  const g3 = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'OTHER', 'production')] });
  g3.register(adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => 'ok'), { enabled: true });
  assert.equal(g3.plan(req()).excluded[0].reason, 'registry:direction_not_registered');
});

test('fails over after a retryable error, delivers once, and rejects duplicate utterances', async () => {
  const a = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => { throw err('unavailable'); });
  const b = adapter('b', 'm2', [{ source: 'en', target: 'sw' }], () => 'translated');
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production'), dir('en', 'sw', 'b', 'm2', 'production')], maxAttempts: 4 });
  g.register(a, { enabled: true, priority: 1 }); g.register(b, { enabled: true, priority: 2 });
  const out = await g.translate(req());
  assert.equal(out.provider, 'b'); assert.equal(out.result, 'translated');
  assert.equal(b.calls.length, 1);
  await assert.rejects(g.translate(req()), (e) => e.code === 'duplicate_utterance');
});

test('invalid requests do not fail over; auth failures skip to the next provider without retrying', async () => {
  const bad = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => { throw err('invalid_request'); });
  const next = adapter('b', 'm2', [{ source: 'en', target: 'sw' }], () => 'ok');
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production'), dir('en', 'sw', 'b', 'm2', 'production')] });
  g.register(bad, { enabled: true, priority: 1 }); g.register(next, { enabled: true, priority: 2 });
  await assert.rejects(g.translate(req()), (e) => e.kind === 'invalid_request');
  assert.equal(next.calls.length, 0);
  const auth = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => { throw err('auth'); });
  const g2 = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production'), dir('en', 'sw', 'b', 'm2', 'production')] });
  g2.register(auth, { enabled: true, priority: 1 }); g2.register(next, { enabled: true, priority: 2 });
  assert.equal((await g2.translate(req(2))).provider, 'b');
  assert.equal(auth.calls.length, 1);
});

test('retries are bounded and exhaustion is reported without leaking provider detail', async () => {
  const a = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => { throw err('timeout'); });
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production')], maxAttempts: 3, maxAttemptsPerProvider: 3, breakerOptions: { failureThreshold: 100 } });
  g.register(a, { enabled: true });
  await assert.rejects(g.translate(req()), (e) => e.code === 'all_providers_failed' && !/timeout/.test(e.message));
  assert.equal(a.calls.length, 3);
});

test('sensitive-region policy never reroutes to a non-compliant provider, and no provider yields an explicit error', async () => {
  const us = adapter('us', 'm1', [{ source: 'en', target: 'sw' }], () => 'ok', { dataRegion: 'us' });
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'us', 'm1', 'production')] });
  g.register(us, { enabled: true });
  await assert.rejects(g.translate(req(1, { requireRegion: 'eu' })), (e) => e.code === 'no_provider' && e.excluded[0].reason === 'region_policy');
  assert.equal(us.calls.length, 0);
});

test('spend limit excludes a provider and negative spend is rejected', () => {
  const a = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => 'ok');
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production')] });
  g.register(a, { enabled: true, spendLimitUsd: 10 });
  g.recordSpend('a', 10);
  assert.equal(g.plan(req()).excluded[0].reason, 'spend_limit');
  assert.throws(() => g.recordSpend('a', -1), GatewayError);
});

test('circuit breaker opens, admits a single half-open probe, and recovers', () => {
  let t = 0; const cb = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 100, now: () => t });
  cb.failure(); assert.equal(cb.state, 'closed'); cb.failure(); assert.equal(cb.state, 'open'); assert.equal(cb.allow(), false);
  t = 150; assert.equal(cb.state, 'half_open'); assert.equal(cb.allow(), true); assert.equal(cb.allow(), false);
  cb.failure(); assert.equal(cb.state, 'open');
  t = 400; assert.equal(cb.allow(), true); cb.success(); assert.equal(cb.state, 'closed');
});

test('an open circuit removes a provider from planning', async () => {
  let t = 0;
  const a = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => { throw err('unavailable'); });
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production')], now: () => t, maxAttempts: 5, maxAttemptsPerProvider: 5, breakerOptions: { failureThreshold: 2, cooldownMs: 1000 } });
  g.register(a, { enabled: true });
  await assert.rejects(g.translate(req()));
  assert.equal(g.plan(req(2)).excluded[0].reason, 'circuit_open');
  t = 2000; assert.deepEqual(g.plan(req(2)).candidates, ['a']);
});

test('retry budget on a failing provider cannot starve failover', async () => {
  const a = adapter('a', 'm1', [{ source: 'en', target: 'sw' }], () => { throw err('timeout'); });
  const b = adapter('b', 'm2', [{ source: 'en', target: 'sw' }], () => 'ok');
  const g = new TranslationGateway({ directions: [dir('en', 'sw', 'a', 'm1', 'production'), dir('en', 'sw', 'b', 'm2', 'production')], breakerOptions: { failureThreshold: 100 } });
  g.register(a, { enabled: true, priority: 1 }); g.register(b, { enabled: true, priority: 2 });
  const out = await g.translate(req());
  assert.equal(a.calls.length, 2); assert.equal(out.provider, 'b'); assert.equal(out.attempts, 3);
});
