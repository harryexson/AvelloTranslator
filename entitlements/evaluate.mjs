// Server-authoritative entitlement evaluation. Pure function over already-loaded facts; the caller loads them
// from the database (never from the client) and must call this before starting or extending a protected session.
// Effective access is the INTERSECTION of every check below: all checks run and every denial is reported.
import { getPlan, roles, quotaSummary } from '../billing/catalog.mjs';
import { evaluateModule } from '../release/modules.mjs';
import { evaluateDirection } from '../registry/languages.mjs';

/** Subscription states that grant service. Everything else (past_due, unpaid, paused, revoked, expired, canceled, incomplete*) does not. */
export const SERVICE_STATUSES = Object.freeze(['active', 'trialing', 'grace']);

/**
 * Per-plan entitlements beyond minutes. DERIVED ONLY from what the catalog already promises: every plan offers
 * two-way interpretation, which maps to Module 1 only. Other modules, premium voices, recording and participant
 * limits are NOT granted until an owner-approved table is supplied by the caller.
 */
export function defaultPlanEntitlements(planId) {
  const p = getPlan(planId);
  if (!p) return null;
  return { modules: ['face_to_face'], concurrentSessions: 1, premiumVoice: false, recording: false, participantLimit: 2 };
}

/**
 * input:
 *  identity    { userId, authenticated:boolean, locked?:boolean }          — locked = security hold
 *  workspace   { id, type:'personal'|'organization', ownerId? }
 *  membership  { workspaceId, role, revokedAt? } | null                    — required for organizations
 *  subscription{ workspaceId, plan, status, periodEnd, billingHold? } | null
 *  module      { config, ctx:{audience,platform,clientVersion,country,userId} }
 *  language    { directions:[registry direction records for the pair], ctx:{module,audience,country,plan,cohort,mode} }
 *  providers   { eligibleCount }                                           — from gateway.plan(); 0 = none available
 *  usage       { usedSeconds, reservedSeconds, requestedSeconds? }         — for THIS workspace only
 *  concurrency { active }                                                  — active protected sessions for this workspace
 *  want        { module, feature?: 'premiumVoice'|'recording' }
 *  now, planEntitlements(planId) optional
 */
export function evaluateEntitlement(input, { now = Date.now(), planEntitlements = defaultPlanEntitlements, ignoreChecks = [] } = {}) {
  const denials = [];
  const no = (check, reason) => denials.push({ check, reason });
  const { identity, workspace, membership, subscription, want } = input;

  // 1. identity
  if (!identity?.authenticated || !identity.userId) no('identity', 'not_authenticated');
  else if (identity.locked) no('security', 'account_locked');

  // 2. workspace authorization (and isolation)
  if (!workspace?.id) no('workspace', 'no_workspace');
  else if (workspace.type === 'personal') {
    if (workspace.ownerId !== identity?.userId) no('workspace', 'not_workspace_owner');
  } else if (workspace.type === 'organization') {
    if (!membership || membership.workspaceId !== workspace.id || membership.revokedAt) no('workspace', 'not_a_member');
    else if (!roles[membership.role]?.includes('interpret')) no('workspace', 'role_cannot_interpret');
  } else no('workspace', 'unknown_workspace_type');

  // 3. subscription eligibility — it must belong to THIS workspace (no cross-workspace billing)
  let plan = null;
  if (!subscription) no('subscription', 'no_subscription');
  else if (subscription.workspaceId !== workspace?.id) no('subscription', 'cross_workspace_subscription');
  else {
    plan = getPlan(subscription.plan);
    if (!plan) no('subscription', 'unknown_plan');
    else if (workspace?.type === 'personal' && plan.audience !== 'consumer') no('subscription', 'plan_audience_mismatch');
    else if (workspace?.type === 'organization' && plan.audience !== 'business') no('subscription', 'plan_audience_mismatch');
    if (!SERVICE_STATUSES.includes(subscription.status)) no('subscription', 'subscription_not_in_service');
    if (subscription.billingHold) no('subscription', 'billing_hold');
    if (!(Date.parse(subscription.periodEnd) > now)) no('subscription', 'period_ended');
    // Store/Stripe state must have been verified recently (same 24h rule as billing/verification.mjs isEntitled).
    if (subscription.verifiedAt && !(Date.parse(subscription.verifiedAt) > now - 24 * 3600 * 1000)) no('subscription', 'verification_stale');
  }

  // 4. plan entitlement for this module / feature
  const ent = plan ? planEntitlements(plan.id) : null;
  if (plan && !ent) no('plan', 'no_plan_entitlements');
  if (ent && !ent.modules.includes(want?.module)) no('plan', 'module_not_in_plan');
  if (ent && want?.feature && !ent[want.feature]) no('plan', 'feature_not_in_plan');

  // 5. module release status (global; a paid plan never overrides it)
  if (!input.module) no('module', 'module_not_evaluated');
  else {
    const m = evaluateModule(input.module.config, input.module.ctx);
    if (!m.allowed) no('module', m.reason);
  }

  // 6. language-direction activation (some registered direction must permit this request)
  const dirs = input.language?.directions ?? [];
  if (!dirs.some((d) => evaluateDirection(d, input.language.ctx).allowed)) no('language', 'language_pair_not_active');

  // 7. provider availability
  if (!(input.providers?.eligibleCount > 0)) no('provider', 'no_provider_available');

  // 8. remaining usage — this workspace's pool only; reservations count against it
  let remainingSeconds = 0;
  if (plan && input.usage) {
    const u = input.usage;
    if (![u.usedSeconds, u.reservedSeconds].every((n) => Number.isInteger(n) && n >= 0)) no('usage', 'invalid_usage_record');
    else {
      remainingSeconds = quotaSummary(u.usedSeconds + u.reservedSeconds, plan).remainingSeconds;
      if (remainingSeconds <= 0) no('usage', 'allowance_exhausted');
      else if (u.requestedSeconds && u.requestedSeconds > remainingSeconds) no('usage', 'request_exceeds_allowance');
    }
  } else if (plan) no('usage', 'usage_unavailable'); // fail closed: unknown balance is not unlimited

  // 9. concurrency
  if (ent) {
    if (!Number.isInteger(input.concurrency?.active)) no('concurrency', 'concurrency_unavailable');
    else if (input.concurrency.active >= ent.concurrentSessions) no('concurrency', 'concurrent_session_limit');
  }

  // `ignoreChecks` is for mid-session extension, where usage and concurrency are enforced atomically by the reservation functions.
  const remaining = denials.filter((d) => !ignoreChecks.includes(d.check));
  if (remaining.length) return { allowed: false, denials: remaining };
  return { allowed: true, denials: [], grant: { chargeTo: workspace.id, plan: plan.id, maxSeconds: remainingSeconds, entitlements: ent } };
}

/** Maps internal denial codes to user-safe messages. Codes themselves are logged server-side, not shown. */
export function publicMessage(denials) {
  const checks = new Set(denials.map((d) => d.check));
  if (checks.has('identity')) return 'Please sign in to continue.';
  if (checks.has('security')) return 'This account is unavailable. Contact support.';
  if (checks.has('workspace')) return 'You do not have access to this workspace.';
  if (checks.has('subscription')) return 'Your plan needs attention before you can continue.';
  if (checks.has('usage')) return 'Your translation allowance is used up for this period.';
  if (checks.has('concurrency')) return 'Another session is already running.';
  if (checks.has('module') || checks.has('plan') || checks.has('language') || checks.has('provider')) return 'This feature is not available for your account right now.';
  return 'This request is not available.';
}
