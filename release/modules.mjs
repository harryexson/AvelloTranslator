// Server-controlled module release stages. Pure logic, no I/O. A module is usable only if EVERY check passes;
// a paid plan or an administrator toggle can never override a stage, kill switch, gate, platform or version floor.
import { createHash } from 'node:crypto';

export const STAGES = Object.freeze(['DISABLED', 'DEVELOPMENT', 'INTERNAL_TESTING', 'BETA', 'RELEASE_CANDIDATE', 'PRODUCTION', 'SUSPENDED']);
const order = Object.fromEntries(STAGES.map((s, i) => [s, i]));
export const MODULES = Object.freeze(['face_to_face', 'phone_voip', 'meetings', 'video']);
export const PLATFORMS = Object.freeze(['android', 'ios', 'windows', 'macos', 'web']);
/** Mandatory certification gates (directive §30). Applicability is per module. */
export const GATES = Object.freeze(['architecture', 'functional', 'ai_translation', 'media', 'billing', 'security', 'platform', 'operations', 'commercial', 'release_approval']);
export const GATE_STATUS = Object.freeze(['not_tested', 'fail', 'blocked', 'pass', 'not_applicable']);
const AUDIENCE_RANK = { internal: 0, tester: 1, beta: 2, public: 3 };

export function newModuleConfig(module) {
  if (!MODULES.includes(module)) throw new Error('Unknown module');
  return {
    module, stage: 'DISABLED', killSwitch: false, suspendedFrom: null,
    rolloutPercent: 0, // only meaningful for RELEASE_CANDIDATE/PRODUCTION
    testers: [], // user ids, INTERNAL_TESTING/BETA
    platforms: [], // platforms on which the module may be offered
    minClientVersion: {}, // platform -> 'x.y.z'. Platform with no entry is NOT offered.
    countries: [], // empty = no country restriction
    gates: Object.fromEntries(GATES.map((g) => [g, { status: 'not_tested', evidence: null }])),
    approvedBy: null,
  };
}

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
export function compareVersions(a, b) {
  const pa = SEMVER.exec(a), pb = SEMVER.exec(b);
  if (!pa || !pb) throw new Error('Invalid version');
  for (let i = 1; i <= 3; i++) if (+pa[i] !== +pb[i]) return +pa[i] < +pb[i] ? -1 : 1;
  return 0;
}

/** Stable per-user/module bucket in [0,100). Same user always lands in the same bucket for a module. */
export function bucket(userId, module) {
  return createHash('sha256').update(`${module}:${userId}`).digest().readUInt32BE(0) % 100;
}

export function gatesComplete(cfg) {
  const open = GATES.filter((g) => !['pass', 'not_applicable'].includes(cfg.gates[g]?.status));
  return { complete: open.length === 0, open };
}

export function setGate(cfg, gate, status, evidence) {
  if (!GATES.includes(gate) || !GATE_STATUS.includes(status)) throw new Error('Invalid gate or status');
  if (status === 'pass' && !evidence) throw new Error('A passing gate requires an evidence reference');
  if (status === 'not_applicable' && !evidence) throw new Error('Marking a gate not applicable requires a recorded justification');
  return { ...cfg, gates: { ...cfg.gates, [gate]: { status, evidence: evidence ?? null } } };
}

/**
 * Stage transition. Forward moves are one step at a time; BETA and above need ≥1 platform and a version floor for each;
 * PRODUCTION needs every gate passed (or justified N/A), a recorded approver, and a rollout percentage.
 * Moving backwards (rollback) is always allowed one or more steps and never needs approval. SUSPENDED is allowed from any state.
 */
export function transitionStage(cfg, to, { approvedBy } = {}) {
  if (!(to in order)) throw new Error('Unknown stage');
  const from = cfg.stage;
  if (to === from) return cfg;
  if (to === 'SUSPENDED') return { ...cfg, stage: 'SUSPENDED', suspendedFrom: from === 'SUSPENDED' ? cfg.suspendedFrom : from };
  const base = from === 'SUSPENDED' ? (cfg.suspendedFrom ?? 'DISABLED') : from;
  if (order[to] > order[base]) {
    if (order[to] - order[base] > 1) throw new Error('Stages cannot be skipped');
    if (order[to] >= order.BETA) {
      if (cfg.platforms.length === 0) throw new Error('Select at least one platform before BETA');
      const missing = cfg.platforms.filter((p) => !cfg.minClientVersion[p]);
      if (missing.length) throw new Error(`Minimum client version required for: ${missing.join(', ')}`);
    }
    if (to === 'PRODUCTION') {
      const g = gatesComplete(cfg);
      if (!g.complete) throw new Error(`Release gates incomplete: ${g.open.join(', ')}`);
      if (!approvedBy) throw new Error('Production activation requires a recorded approver');
      if (!(cfg.rolloutPercent > 0)) throw new Error('Set a rollout percentage above 0 before PRODUCTION');
    }
  }
  return { ...cfg, stage: to, suspendedFrom: null, approvedBy: to === 'PRODUCTION' ? approvedBy : (order[to] < order.PRODUCTION ? null : cfg.approvedBy) };
}

export function setKillSwitch(cfg, on) { return { ...cfg, killSwitch: !!on }; }
export function setRollout(cfg, percent) {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new Error('Rollout must be an integer 0-100');
  return { ...cfg, rolloutPercent: percent };
}

/**
 * ctx: { userId, audience: 'internal'|'tester'|'beta'|'public', platform, clientVersion, country }
 * `audience` is derived server-side from the account (never from the client).
 * Returns { allowed, reason }.
 */
export function evaluateModule(cfg, ctx) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!cfg) return deny('module_not_configured');
  if (cfg.killSwitch) return deny('kill_switch');
  if (cfg.stage === 'DISABLED' || cfg.stage === 'SUSPENDED') return deny(cfg.stage.toLowerCase());
  if (!(ctx.audience in AUDIENCE_RANK)) return deny('unknown_audience');
  if (!PLATFORMS.includes(ctx.platform)) return deny('unknown_platform');
  if (!cfg.platforms.includes(ctx.platform)) return deny('platform_not_enabled');
  const floor = cfg.minClientVersion[ctx.platform];
  if (!floor) return deny('no_version_floor');
  let cmp;
  try { cmp = compareVersions(ctx.clientVersion, floor); } catch { return deny('invalid_client_version'); }
  if (cmp < 0) return deny('client_update_required');
  if (cfg.countries.length && !cfg.countries.includes(ctx.country)) return deny('country_not_enabled');
  const listed = ctx.audience === 'internal' || cfg.testers.includes(ctx.userId);
  switch (cfg.stage) {
    case 'DEVELOPMENT': if (ctx.audience !== 'internal') return deny('stage_internal_only'); break;
    case 'INTERNAL_TESTING': if (!listed) return deny('not_an_authorized_tester'); break;
    case 'BETA': if (!listed) return deny('not_in_beta'); break;
    case 'RELEASE_CANDIDATE': case 'PRODUCTION': {
      if (!listed && bucket(ctx.userId, cfg.module) >= cfg.rolloutPercent) return deny('outside_rollout');
      if (cfg.stage === 'PRODUCTION' && !gatesComplete(cfg).complete) return deny('gates_incomplete'); // defence in depth against direct data edits
      if (cfg.stage === 'PRODUCTION' && !cfg.approvedBy) return deny('no_recorded_approval');
      break;
    }
    default: return deny('unknown_stage');
  }
  return { allowed: true, reason: 'ok' };
}
