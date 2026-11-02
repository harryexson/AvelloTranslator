import test from 'node:test';import assert from 'node:assert/strict';
import {moduleAvailability} from '../packages/modules/registry.mjs';
import {createModulesHandler} from '../api/modules.mjs';
test('four modules exist and none claim to be activated by client metadata',()=>{assert.deepEqual(moduleAvailability().map(m=>m.number),[1,2,3,4]);assert.ok(moduleAvailability().every(m=>!m.enabled));});
test('public metadata cannot activate remote sessions',async()=>{for(const method of ['POST','PUT','PATCH','DELETE']){const res={setHeader(){},end(value){this.body=JSON.parse(value);}};await createModulesHandler()({method},res);assert.equal(res.statusCode,503);assert.match(res.body.error,/release hold/);}});
test('missing configuration fails closed and metadata is non-cacheable',async()=>{const headers={};let data;const res={setHeader(k,v){headers[k]=v;},end(v){data=JSON.parse(v);}};await createModulesHandler({store:{query:async()=>{throw Error('Unavailable');}}})({method:'GET'},res);assert.equal(res.statusCode,503);assert.equal(headers['Cache-Control'],'no-store');assert.equal(data.policy.faceToFaceEnabled,false);assert.deepEqual(data.policy.enabledLanguages,[]);});
