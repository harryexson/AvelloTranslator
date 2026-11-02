const events=[];
const allowed=new Set(['turn_started','turn_completed','turn_failed','turn_interrupted']);
// Deliberately excludes free-form messages, content, identities, credentials and device IDs.
export function recordDiagnostic(code){if(!allowed.has(code))return;events.push({code,time:new Date().toISOString()});if(events.length>50)events.shift();}
export function diagnosticsSnapshot(){return {version:1,events:events.map(event=>({...event})),collection:'memory-only',transmitted:false};}
export function clearDiagnostics(){events.length=0;}
