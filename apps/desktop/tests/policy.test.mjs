import test from 'node:test';
import assert from 'node:assert/strict';
import {desktopPolicy,assertTranslationPolicy} from '../../../packages/modules/policy.mjs';
test('administrator language allowlist is enforced and invalid configurations fail closed',()=>{
 const env={AVELLO_ENABLED_LANGUAGES:'en,es,INVALID,en'};
 assert.deepEqual(desktopPolicy(env).enabledLanguages,['en','es']);
 assert.doesNotThrow(()=>assertTranslationPolicy(['en','es'],env));
 assert.throws(()=>assertTranslationPolicy(['en','fr'],env),{status:403});
 assert.throws(()=>assertTranslationPolicy(['en','es'],{AVELLO_ENABLED_LANGUAGES:''}),{status:403});
 assert.throws(()=>assertTranslationPolicy(['en','es'],{AVELLO_FACE_TO_FACE_ENABLED:'0'}),{status:403});
 assert.equal(desktopPolicy({AVELLO_CALLS_ENABLED:'1'}).callsEnabled,false);
 assert.equal(desktopPolicy({AVELLO_MEETINGS_ENABLED:'1'}).meetingsEnabled,false);
});
