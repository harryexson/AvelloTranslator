import test from 'node:test';
import assert from 'node:assert/strict';
import { newModuleConfig, transitionStage, setGate, setKillSwitch, setRollout, evaluateModule, compareVersions, bucket, GATES, gatesComplete } from '../release/modules.mjs';
import { evaluateEntitlement, publicMessage } from '../entitlements/evaluate.mjs';
import { newDirection } from '../registry/languages.mjs';

const allGates = (cfg) => GATES.reduce((c, g) => setGate(c, g, 'pass', `ev:${g}`), cfg);
function ready(over = {}) {
  let c = { ...newModuleConfig('face_to_face'), platforms: ['android'], minClientVersion: { android: '1.2.0' }, ...over };
  return c;
}
function prod(over = {}) {
  let c = ready({ rolloutPercent: 100, ...over });
  for (const s of ['DEVELOPMENT', 'INTERNAL_TESTING', 'BETA', 'RELEASE_CANDIDATE']) c = transitionStage(c, s);
  return transitionStage(allGates(c), 'PRODUCTION', { approvedBy: 'admin1' });
}
const ctx = (o = {}) => ({ userId: 'u1', audience: 'public', platform: 'android', clientVersion: '1.2.0', country: 'US', ...o });

test('new modules start DISABLED with every gate untested; stages cannot be skipped', () => {
  const c = newModuleConfig('meetings');
  assert.equal(c.stage, 'DISABLED'); assert.ok(GATES.every((g) => c.gates[g].status === 'not_tested'));
  assert.throws(() => transitionStage(c, 'BETA'), /skipped/);
  assert.equal(evaluateModule(c, ctx()).reason, 'disabled');
});

test('PRODUCTION needs all gates, an approver, a rollout and BETA+ needs platforms with version floors', () => {
  let c = ready({ rolloutPercent: 0 });
  for (const s of ['DEVELOPMENT', 'INTERNAL_TESTING']) c = transitionStage(c, s);
  assert.throws(() => transitionStage(newModuleConfig('video') && { ...c, platforms: [] }, 'BETA'), /platform/);
  assert.throws(() => transitionStage({ ...c, platforms: ['ios'] }, 'BETA'), /Minimum client version/);
  c = transitionStage(transitionStage(c, 'BETA'), 'RELEASE_CANDIDATE');
  assert.throws(() => transitionStage(c, 'PRODUCTION', { approvedBy: 'a' }), /gates incomplete/);
  c = allGates(c);
  assert.throws(() => transitionStage(c, 'PRODUCTION'), /approver/);
  assert.throws(() => transitionStage(c, 'PRODUCTION', { approvedBy: 'a' }), /rollout/);
  assert.equal(transitionStage(setRollout(c, 10), 'PRODUCTION', { approvedBy: 'a' }).stage, 'PRODUCTION');
});

test('gate evidence is mandatory for pass and for not_applicable', () => {
  const c = newModuleConfig('face_to_face');
  assert.throws(() => setGate(c, 'security', 'pass'), /evidence/);
  assert.throws(() => setGate(c, 'platform', 'not_applicable'), /justification/);
  assert.throws(() => setGate(c, 'nope', 'pass', 'x'), /Invalid/);
  assert.deepEqual(gatesComplete(c).open.length, 10);
});

test('kill switch and suspension deny immediately even in PRODUCTION; rollback needs no approval', () => {
  const p = prod();
  assert.equal(evaluateModule(p, ctx()).allowed, true);
  assert.equal(evaluateModule(setKillSwitch(p, true), ctx()).reason, 'kill_switch');
  const s = transitionStage(p, 'SUSPENDED');
  assert.equal(evaluateModule(s, ctx()).reason, 'suspended');
  assert.throws(() => transitionStage({ ...s, suspendedFrom: 'BETA' }, 'PRODUCTION', { approvedBy: 'a' }), /skipped/);
  assert.equal(transitionStage(p, 'BETA').stage, 'BETA'); // rollback
  assert.equal(transitionStage(p, 'BETA').approvedBy, null);
});

test('direct data edits cannot bypass gates or approval in PRODUCTION (defence in depth)', () => {
  const p = prod();
  assert.equal(evaluateModule({ ...p, approvedBy: null }, ctx()).reason, 'no_recorded_approval');
  assert.equal(evaluateModule({ ...p, gates: { ...p.gates, security: { status: 'fail', evidence: null } } }, ctx()).reason, 'gates_incomplete');
});

test('platform, version floor and country are enforced server-side', () => {
  const p = prod({ countries: ['US'] });
  assert.equal(evaluateModule(p, ctx({ platform: 'ios' })).reason, 'platform_not_enabled');
  assert.equal(evaluateModule(p, ctx({ platform: 'plan9' })).reason, 'unknown_platform');
  assert.equal(evaluateModule(p, ctx({ clientVersion: '1.1.9' })).reason, 'client_update_required');
  assert.equal(evaluateModule(p, ctx({ clientVersion: 'abc' })).reason, 'invalid_client_version');
  assert.equal(evaluateModule(p, ctx({ clientVersion: '1.10.0' })).allowed, true);
  assert.equal(evaluateModule(p, ctx({ country: 'KE' })).reason, 'country_not_enabled');
  assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
});

test('audience rules per stage: internal-only, tester list, rollout buckets are stable', () => {
  const dev = transitionStage(ready(), 'DEVELOPMENT');
  assert.equal(evaluateModule(dev, ctx({ audience: 'tester' })).reason, 'stage_internal_only');
  assert.equal(evaluateModule(dev, ctx({ audience: 'internal' })).allowed, true);
  const it = transitionStage(dev, 'INTERNAL_TESTING');
  assert.equal(evaluateModule({ ...it, testers: ['u1'] }, ctx({ audience: 'tester' })).allowed, true);
  assert.equal(evaluateModule(it, ctx({ audience: 'tester' })).reason, 'not_an_authorized_tester');
  assert.equal(evaluateModule(it, ctx({ audience: 'public' })).reason, 'not_an_authorized_tester');
  const half = prod(); const lo = setRollout(half, 1), all = setRollout(half, 100);
  const users = Array.from({ length: 400 }, (_, i) => `user${i}`);
  const inLo = users.filter((u) => evaluateModule(lo, ctx({ userId: u })).allowed).length;
  assert.ok(inLo > 0 && inLo < 40, `1% rollout admitted ${inLo}/400`);
  assert.ok(users.every((u) => evaluateModule(all, ctx({ userId: u })).allowed));
  assert.equal(bucket('x', 'meetings'), bucket('x', 'meetings'));
});

// ---- entitlement intersection ----
const NOW = Date.parse('2026-11-26T12:00:00Z');
const dir = { ...newDirection({ source: 'en', target: 'sw', provider: 'p', model: 'm' }), status: 'production', modes: ['cascade'], evidence: [{ kind: 't' }] };
function base(over = {}) {
  return {
    identity: { userId: 'u1', authenticated: true },
    workspace: { id: 'w1', type: 'personal', ownerId: 'u1' },
    membership: null,
    subscription: { workspaceId: 'w1', plan: 'plus', status: 'active', periodEnd: '2026-12-01T00:00:00Z' },
    module: { config: prod(), ctx: ctx() },
    language: { directions: [dir], ctx: { module: 'face_to_face', audience: 'public', country: 'US', plan: 'plus', cohort: null, mode: 'cascade' } },
    providers: { eligibleCount: 1 },
    usage: { usedSeconds: 600, reservedSeconds: 60 },
    concurrency: { active: 0 },
    want: { module: 'face_to_face' },
    ...over,
  };
}
const run = (i) => evaluateEntitlement(i, { now: NOW });
const reasons = (r) => r.denials.map((d) => d.reason);

test('happy path grants the remaining allowance charged to the workspace', () => {
  const r = run(base());
  assert.equal(r.allowed, true);
  assert.equal(r.grant.chargeTo, 'w1'); assert.equal(r.grant.maxSeconds, 60 * 60 - 660);
});

test('a paid plan never overrides a disabled, killed or suspended module', () => {
  for (const cfg of [newModuleConfig('face_to_face'), setKillSwitch(prod(), true), transitionStage(prod(), 'SUSPENDED')]) {
    const r = run(base({ module: { config: cfg, ctx: ctx() } }));
    assert.equal(r.allowed, false); assert.ok(r.denials.some((d) => d.check === 'module'));
  }
});

test('modules outside the catalog-derived plan entitlement are denied even if released', () => {
  const r = run(base({ want: { module: 'meetings' } }));
  assert.ok(reasons(r).includes('module_not_in_plan'));
  assert.ok(reasons(run(base({ want: { module: 'face_to_face', feature: 'recording' } }))).includes('feature_not_in_plan'));
});

test('subscription states: only active/trialing/grace within period grant service', () => {
  for (const status of ['past_due', 'unpaid', 'paused', 'revoked', 'expired', 'canceled', 'incomplete']) {
    assert.ok(reasons(run(base({ subscription: { ...base().subscription, status } }))).includes('subscription_not_in_service'), status);
  }
  for (const status of ['active', 'trialing', 'grace']) assert.equal(run(base({ subscription: { ...base().subscription, status } })).allowed, true, status);
  assert.ok(reasons(run(base({ subscription: { ...base().subscription, periodEnd: '2026-11-01T00:00:00Z' } }))).includes('period_ended'));
  assert.ok(reasons(run(base({ subscription: { ...base().subscription, billingHold: true } }))).includes('billing_hold'));
  assert.ok(reasons(run(base({ subscription: null }))).includes('no_subscription'));
});

test('workspace isolation: no cross-workspace billing, no non-owner personal use, no revoked or read-only members', () => {
  assert.ok(reasons(run(base({ subscription: { ...base().subscription, workspaceId: 'w2' } }))).includes('cross_workspace_subscription'));
  assert.ok(reasons(run(base({ workspace: { id: 'w1', type: 'personal', ownerId: 'someone-else' } }))).includes('not_workspace_owner'));
  const org = (member, plan = 'business_growth') => base({
    workspace: { id: 'o1', type: 'organization' }, membership: member,
    subscription: { workspaceId: 'o1', plan, status: 'active', periodEnd: '2026-12-01T00:00:00Z' },
    language: { directions: [dir], ctx: { module: 'face_to_face', audience: 'public', country: 'US', plan, cohort: null, mode: 'cascade' } },
  });
  assert.equal(run(org({ workspaceId: 'o1', role: 'staff' })).allowed, true);
  assert.ok(reasons(run(org(null))).includes('not_a_member'));
  assert.ok(reasons(run(org({ workspaceId: 'other', role: 'staff' }))).includes('not_a_member'));
  assert.ok(reasons(run(org({ workspaceId: 'o1', role: 'staff', revokedAt: 'x' }))).includes('not_a_member'));
  assert.ok(reasons(run(org({ workspaceId: 'o1', role: 'viewer' }))).includes('role_cannot_interpret'));
  assert.ok(reasons(run(org({ workspaceId: 'o1', role: 'staff' }, 'plus'))).includes('plan_audience_mismatch'));
  assert.ok(reasons(run({ ...base(), subscription: { ...base().subscription, plan: 'business_growth' } })).includes('plan_audience_mismatch'));
});

test('language activation, provider availability, usage and concurrency all gate access and fail closed', () => {
  assert.ok(reasons(run(base({ language: { ...base().language, directions: [] } }))).includes('language_pair_not_active'));
  assert.ok(reasons(run(base({ language: { ...base().language, directions: [{ ...dir, status: 'beta' }] } }))).includes('language_pair_not_active'));
  assert.ok(reasons(run(base({ providers: { eligibleCount: 0 } }))).includes('no_provider_available'));
  assert.ok(reasons(run(base({ usage: { usedSeconds: 3000, reservedSeconds: 600 } }))).includes('allowance_exhausted'));
  assert.ok(reasons(run(base({ usage: { usedSeconds: 3000, reservedSeconds: 500, requestedSeconds: 200 } }))).includes('request_exceeds_allowance'));
  assert.ok(reasons(run(base({ usage: undefined }))).includes('usage_unavailable'));
  assert.ok(reasons(run(base({ usage: { usedSeconds: -1, reservedSeconds: 0 } }))).includes('invalid_usage_record'));
  assert.ok(reasons(run(base({ concurrency: { active: 1 } }))).includes('concurrent_session_limit'));
  assert.ok(reasons(run(base({ concurrency: undefined }))).includes('concurrency_unavailable'));
});

test('identity and security holds deny; all denials are reported together; messages hide internals', () => {
  assert.ok(reasons(run(base({ identity: { userId: 'u1', authenticated: false } }))).includes('not_authenticated'));
  const locked = run(base({ identity: { userId: 'u1', authenticated: true, locked: true } }));
  assert.ok(reasons(locked).includes('account_locked'));
  const multi = run(base({ providers: { eligibleCount: 0 }, concurrency: { active: 5 } }));
  assert.ok(multi.denials.length >= 2);
  assert.ok(!/provider|circuit|kill/i.test(publicMessage(run(base({ module: { config: setKillSwitch(prod(), true), ctx: ctx() } })).denials)));
});

test('a plan with no approved entitlement table gets nothing; free plan resolves from the existing catalog', () => {
  assert.ok(reasons(evaluateEntitlement(base(), { now: NOW, planEntitlements: () => null })).includes('no_plan_entitlements'));
  const free = base({ subscription: { workspaceId: 'w1', plan: 'free', status: 'active', periodEnd: '2026-12-01T00:00:00Z' }, usage: { usedSeconds: 0, reservedSeconds: 0 } });
  free.language = { ...free.language, ctx: { ...free.language.ctx, plan: 'free' } };
  const r = run(free); assert.equal(r.allowed, true); assert.equal(r.grant.maxSeconds, 600);
});

test('verification older than 24h denies; ignoreChecks only removes the named checks', () => {
  const stale = base({ subscription: { ...base().subscription, verifiedAt: '2026-11-24T12:00:00Z' } });
  assert.ok(reasons(run(stale)).includes('verification_stale'));
  assert.equal(run(base({ subscription: { ...base().subscription, verifiedAt: '2026-11-26T10:00:00Z' } })).allowed, true);
  const exhausted = base({ usage: { usedSeconds: 3600, reservedSeconds: 0 }, concurrency: { active: 5 } });
  assert.equal(evaluateEntitlement(exhausted, { now: NOW, ignoreChecks: ['usage', 'concurrency'] }).allowed, true);
  assert.equal(evaluateEntitlement({ ...exhausted, providers: { eligibleCount: 0 } }, { now: NOW, ignoreChecks: ['usage', 'concurrency'] }).allowed, false);
});
