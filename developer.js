import {languageCodes} from './business/catalog.mjs';
const $=id=>document.getElementById(id);
const names={'face-to-face':'01 · Face-to-Face','calling':'02 · Live Phone & VoIP','conferences':'03 · Meetings & Conferences','live-video':'04 · Live Video'};
let state=null, current=null;
const list=value=>value.split(/[\s,]+/).filter(Boolean);
async function api(action,body) {
 const res=await fetch(`/api/control-plane?action=${action}`,{method:body?'POST':'GET',credentials:'same-origin',headers:body?{'Content-Type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})});
 const data=await res.json().catch(()=>({error:'The server returned an invalid response.'}));
 if(!res.ok) throw Error(data.error || 'The request could not be completed.');return data;
}
const capabilityLabels={microphone:'Microphone',camera:'Camera',captions:'Captions',screenShare:'Screen sharing',recording:'Consent-based recording'};
Object.entries(capabilityLabels).forEach(([id,text])=>{const label=document.createElement('label');label.className='check';const input=document.createElement('input');input.type='checkbox';input.id=`cap-${id}`;label.append(input,document.createTextNode(text));$('capabilities').append(label);});
function select(label,values,value) {const wrap=document.createElement('label');wrap.append(document.createTextNode(label));const input=document.createElement('select');values.forEach(item=>{const option=document.createElement('option');option.value=item;option.textContent=item;input.append(option);});input.value=value;wrap.append(input);return wrap;}
function route(value={source:'en',target:'es',provider:'openai',quality:'testing'}) {
 const row=document.createElement('div');row.className='route';
 row.append(select('Source',languageCodes,value.source),select('Target',languageCodes,value.target),select('Provider',['openai'],value.provider),select('Quality',['candidate','testing','certified'],value.quality));
 const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.addEventListener('click',()=>row.remove());row.append(remove);$('routes').append(row);
}
function render() {
 current=state.policies.find(p=>p.module_id===$('module').value);if(!current)return;
 const p=current.document;$('version').textContent=`Version ${current.version}`;$('stage').value=p.stage;$('emergency').checked=p.emergencyStop;$('rollout').value=p.rolloutPercent;$('countries').value=p.countries.join(', ');$('plans').value=p.plans.join(', ');$('testers').value=p.testers.join('\n');
 Object.keys(capabilityLabels).forEach(k=>$(`cap-${k}`).checked=p.capabilities[k]);$('participants').value=p.limits.participants;$('duration').value=p.limits.durationSeconds;$('concurrent').value=p.limits.concurrentSessions;
 $('routes').replaceChildren();p.pairs.forEach(route);$('reason').value='';$('save').disabled=!state.roles.includes('platform_admin');
}
async function refresh() {
 try {const previous=$('module').value;state=await api('overview');$('module').replaceChildren(...state.policies.map(p=>{const option=document.createElement('option');option.value=p.module_id;option.textContent=names[p.module_id];return option;}));if(previous)$('module').value=previous;render();$('workspace').hidden=false;$('status').textContent='Connected to the server. Changes apply to future authorization checks.';
 $('audit').replaceChildren(...state.audit.map(entry=>{const article=document.createElement('article');article.textContent=`${names[entry.module_id]} · v${entry.version} — ${entry.reason}`;const small=document.createElement('small');small.textContent=`${new Date(entry.created_at).toLocaleString()} · Audit #${entry.sequence}`;article.append(small);return article;}));
 } catch(error){$('workspace').hidden=true;$('status').textContent=error.message;}
}
$('module').addEventListener('change',render);$('refresh').addEventListener('click',refresh);$('add-route').addEventListener('click',()=>route());
$('policy-form').addEventListener('submit',async event=>{event.preventDefault();$('save').disabled=true;
 try {const policy={stage:$('stage').value,emergencyStop:$('emergency').checked,rolloutPercent:Number($('rollout').value),countries:list($('countries').value),plans:list($('plans').value),testers:list($('testers').value),pairs:[...$('routes').children].map(row=>{const [source,target,provider,quality]=[...row.querySelectorAll('select')].map(el=>el.value);return{source,target,provider,quality,input:true,output:true};}),capabilities:Object.fromEntries(Object.keys(capabilityLabels).map(k=>[k,$(`cap-${k}`).checked])),limits:{participants:Number($('participants').value),durationSeconds:Number($('duration').value),concurrentSessions:Number($('concurrent').value)}};
 await api('update',{module:current.module_id,expectedVersion:current.version,policy,reason:$('reason').value});await refresh();$('status').textContent='Configuration saved and recorded in the audit log.';
 }catch(error){$('status').textContent=error.message;$('save').disabled=!state?.roles.includes('platform_admin');}
});
void refresh();
