// Capability identifiers shared by all clients. Availability is always server-authoritative.
export const modules=Object.freeze([
 {id:'face-to-face',number:1,name:'Face-to-Face Translation',release:'existing'},
 {id:'calling',number:2,name:'Live Phone and VoIP Calls',release:'hold'},
 {id:'conferences',number:3,name:'Meetings and Conferences',release:'hold'},
 {id:'live-video',number:4,name:'Live Video Conversations',release:'hold'},
].map(Object.freeze));
export function moduleAvailability(){return modules.map(m=>({...m,enabled:false,reason:m.number===1?'Uses existing authenticated, metered account access.':'Release hold: media infrastructure and approval gates are incomplete.'}));}
