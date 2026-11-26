// Provider adapter contract. Adapters DECLARE capabilities; the gateway never assumes them.
// Nothing here names a real model or endpoint: concrete values live in each adapter and registry record.
export const RELEASE_STATUS = Object.freeze(['unknown', 'preview', 'restricted', 'general', 'deprecated']);
export const PRIVACY_REGION = Object.freeze(['any', 'us', 'eu']);

export function validateCapabilities(c) {
  const errs = [];
  if (!c || typeof c !== 'object') return ['capabilities missing'];
  if (!c.providerId || typeof c.providerId !== 'string') errs.push('providerId required');
  if (!c.modelId || typeof c.modelId !== 'string') errs.push('modelId required');
  if (!RELEASE_STATUS.includes(c.releaseStatus)) errs.push('releaseStatus invalid');
  if (!Array.isArray(c.modes) || c.modes.length === 0 || c.modes.some((m) => !['native_s2s', 'cascade', 'caption_only'].includes(m))) errs.push('modes invalid');
  if (!Array.isArray(c.directions)) errs.push('directions must be an explicit list of {source,target}');
  else if (c.directions.some((d) => !d?.source || !d?.target || d.source === d.target)) errs.push('direction entry invalid');
  if (!Array.isArray(c.audioFormats)) errs.push('audioFormats required');
  if (!PRIVACY_REGION.includes(c.dataRegion)) errs.push('dataRegion invalid');
  if (!(c.maxSessionSeconds === null || Number.isFinite(c.maxSessionSeconds))) errs.push('maxSessionSeconds must be number or null (unknown)');
  return errs;
}

/**
 * Adapter shape (documented, duck-typed):
 *   capabilities: see validateCapabilities
 *   health(): Promise<{ok:boolean, latencyMs?:number}>
 *   translateUtterance({sessionId, utteranceId, source, target, mode, audio?, text?, signal}): Promise<Result>
 * Errors thrown MUST set `.kind` to one of: 'timeout' | 'rate_limit' | 'unavailable' | 'invalid_request' | 'auth'.
 */
export const RETRYABLE = Object.freeze(new Set(['timeout', 'rate_limit', 'unavailable']));
