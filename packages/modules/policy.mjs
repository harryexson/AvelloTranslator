import {languageCodes} from '../../business/catalog.mjs';

// Server-owned policy. An explicitly empty/invalid allowlist disables translation.
export function desktopPolicy(environment = process.env) {
  const configured = environment.AVELLO_ENABLED_LANGUAGES;
  const enabledLanguages = configured === undefined ? [...languageCodes]
    : [...new Set(configured.split(',').map(code => code.trim()).filter(code => languageCodes.includes(code)))];
  return {
    faceToFaceEnabled: environment.AVELLO_FACE_TO_FACE_ENABLED !== '0' && enabledLanguages.length >= 2,
    enabledLanguages,
    callsEnabled: false,
    meetingsEnabled: false,
    streamingEnabled: false,
  };
}

export function assertTranslationPolicy(pair, environment) {
  const policy = desktopPolicy(environment);
  if (!policy.faceToFaceEnabled) throw Object.assign(new Error('Face-to-face translation is currently disabled by the service administrator.'), {status: 403});
  if (!Array.isArray(pair) || !pair.every(code => policy.enabledLanguages.includes(code)))
    throw Object.assign(new Error('One of these languages is not currently activated. Refresh language settings.'), {status: 403});
}
