import { languageCodes, scenarios } from './business/catalog.mjs';
import {accountRefreshMessage} from './billing/access-presentation.mjs';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
let config, state, mode = 'sign-in', pending = false, starting = false, recording = null, audio = null, audioUrl = null, turns = [], recordingTimer, requestController, epoch = 0;
let generation = 0;
let businessAccounts=[];let selectedAccount='';let idleTimer;let devicePresenceTimer;
let recoveryToken = null;
function apiErrorMessage(value,fallback='The account service is unavailable. Please try again.') {
  if(typeof value==='string'&&value.trim()&&value.trim()!=='[object Object]')return value.trim();
  if(value&&typeof value==='object')for(const key of ['message','error_description','detail','error']){const nested=value[key];if(typeof nested==='string'&&nested.trim()&&nested.trim()!=='[object Object]')return nested.trim();if(nested&&typeof nested==='object'&&nested!==value){const text=apiErrorMessage(nested,'');if(text)return text;}}
  return fallback;
}
const outputAudio = { staff: null, visitor: null };
const names = new Intl.DisplayNames(['en'], { type: 'language' });
const label = code => ({ ny:'Chichewa', tum:'Tumbuka', rw:'Kinyarwanda', zu:'Zulu' }[code] || names.of(code) || code);
async function api(action, body) {
  const response = await fetch(`/api/business?action=${action}`, { method: body === undefined ? 'GET' : 'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, ...(body === undefined ? {} : {body:JSON.stringify(body)}), ...(action === 'interpret' ? { signal: requestController.signal } : {}) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(apiErrorMessage(result?.error,'Please try again.')), { status: response.status });
  return result;
}
function message(text, target = '#workspace-message') { $(target).textContent = text; }
function setMode(next) {
  if ($('#reset-form')) { $('#reset-form').hidden = true; $('#account-form').hidden = false; recoveryToken = null; }
  mode = next; const signup = next === 'sign-up';
  $('#sign-in-tab').setAttribute('aria-selected', !signup); $('#sign-up-tab').setAttribute('aria-selected', signup);
  $('#company-field').hidden = !signup; $('#scenario-field').hidden = !signup; $('#company').required = signup;
  $('#password').autocomplete = signup ? 'new-password' : 'current-password';
  $('#account-title').textContent = signup ? 'Make everyone feel welcome.' : 'Welcome back.';
  $('#account-description').textContent = signup ? 'Create your organization’s Speakira account.' : 'Sign in to your company’s Speakira account.';
  $('#account-submit').textContent = signup ? 'Create business account' : 'Sign in'; message('', '#account-message');
}
function stopAudio() { if (audio) { audio.pause(); audio = null; } if (audioUrl) { URL.revokeObjectURL(audioUrl); audioUrl = null; } }
function clearVisitor() {
  clearTimeout(idleTimer);epoch++; requestController?.abort(); if (recording) { recording.cancelled = true; recording.recorder.stop(); recording.stream.getTracks().forEach(t=>t.stop()); recording=null; } clearTimeout(recordingTimer); pending=false; starting=false; stopAudio(); turns=[]; outputAudio.staff=null; outputAudio.visitor=null;
  $('#staff-translation').textContent='Ready to welcome someone.'; $('#visitor-translation').textContent='Listos para conversar.';
  $('#staff-original').textContent='Their translated words will appear here.'; $('#visitor-original').textContent='Your translated words will appear here.';
  $('#desk-status').textContent='Ready for a new visitor.'; $('#download-desk-transcript').disabled=true; $('#typed-phrase').value='';
  $$('[data-replay]').forEach(b=>b.disabled=true); updateMicButtons();
}
function updateMicButtons() { const invalid=$('#staff-language').value===$('#visitor-language').value; $$('[data-record]').forEach(b=>{const active=recording?.side===b.dataset.record;b.textContent=active?'Finish speaking':'Tap to speak';b.setAttribute('aria-pressed',active);b.disabled=pending||starting||invalid||Boolean(recording&&!active);}); $('#desk-text-form button').disabled=pending||starting||invalid||Boolean(recording); }
function updateLanguages() { clearVisitor(); $('#staff-label').textContent=label($('#staff-language').value);$('#visitor-label').textContent=label($('#visitor-language').value);message($('#staff-language').value===$('#visitor-language').value?'Choose two different languages.':''); }
async function billingApi(action,body,retry=true){
  const response=await fetch('/api/billing?'+new URLSearchParams({action}),{method:body===undefined?'GET':'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),...(action==='interpret'?{signal:requestController.signal}:{})});
  if(response.status===401&&retry){await api('refresh',{});return billingApi(action,body,false);}const result=await response.json();if(!response.ok)throw Object.assign(Error(apiErrorMessage(result?.error,'Please retry.')),{status:response.status});return result;
}
async function syncFrontDeskPresence(account){
  clearInterval(devicePresenceTimer);if(!account?.subscription?.active)return;
  try{let key=localStorage.getItem('avello-business-device-id');if(!/^[0-9a-f-]{36}$/i.test(key||'')){key=crypto.randomUUID();localStorage.setItem('avello-business-device-id',key);}const ua=navigator.userAgent||'',type=/ipad|tablet/i.test(ua)||(/Macintosh/i.test(ua)&&navigator.maxTouchPoints>1)?'tablet':/mobile|iphone|android/i.test(ua)?'phone':'computer';await billingApi('register-device',{account:account.account.id,deviceKey:key,name:'Front desk · '+type,deviceType:type,isShared:true});devicePresenceTimer=setInterval(()=>void billingApi('device-heartbeat',{account:account.account.id,deviceKey:key}).catch(()=>{}),60000);}catch{}
}
async function renderState() {
  const ticket=++generation;
  const identity=await api('identity');const result=await billingApi('accounts');if(ticket!==generation)return;
  businessAccounts=result.accounts.filter(a=>a.account.kind==='business');const previous=selectedAccount;selectedAccount=businessAccounts.some(a=>a.account.id===selectedAccount)?selectedAccount:businessAccounts[0]?.account.id||'';
  if(previous!==selectedAccount)clearVisitor();const chosen=businessAccounts.find(a=>a.account.id===selectedAccount);
  document.querySelectorAll('a[href^="billing.html"]').forEach(link=>{link.href='billing.html'+(selectedAccount?'?account='+encodeURIComponent(selectedAccount):'');});
  $('#business-account-selector').replaceChildren(...businessAccounts.map(a=>new Option(a.account.name+' · '+a.role,a.account.id)));$('#business-account-selector').disabled=businessAccounts.length===0;
  const entitled=Boolean(chosen?.canInterpret&&chosen?.subscription?.active),speechReady=Boolean(chosen?.speechEnabled);
  state={user:identity.user,workspace:chosen?.account||null,subscription:{active:entitled&&speechReady,entitled,configured:true},access:chosen};
  $('#account-view').hidden=true;$('#workspace-view').hidden=false;$('#sign-out').hidden=false;$('#workspace-title').textContent=chosen?.account.name||'Create your organization.';$('#workspace-email').textContent=identity.user.email;$('#billing-email').textContent=identity.user.email;
  $('#workspace-form').hidden=Boolean(chosen);$('#subscription-view').hidden=!chosen||entitled;$('#frontdesk-view').hidden=!state.subscription.active;
  if(!state.subscription.active)clearVisitor();
  if(chosen)void syncFrontDeskPresence(chosen);else clearInterval(devicePresenceTimer);
  if(entitled){const trial=chosen.subscription.status==='trialing';const ending=chosen.subscription.periodEnd?' · '+(trial?'trial ends ':'paid through ')+new Date(chosen.subscription.periodEnd).toLocaleDateString():'';$('.subscription-active').textContent=(trial?'● 14-day trial active':'● Business subscription active')+ending;}
  message(chosen?.role==='viewer'?'Your viewer role can see usage; ask an administrator for interpreter access.':entitled&&!speechReady?'Your trial or subscription is verified, but the metered speech service is not enabled yet.':chosen&&!entitled?'Your business trial or subscription is inactive. Choose a plan to restore interpreter access.':'');
}
$('#business-account-selector').onchange=()=>{selectedAccount=$('#business-account-selector').value;clearVisitor();void renderState().catch(error=>message(error.message));};
$('#sign-in-tab').onclick=()=>setMode('sign-in');$('#sign-up-tab').onclick=()=>setMode('sign-up');
$('#account-form').addEventListener('submit',async event=>{
  event.preventDefault(); const button=$('#account-submit');button.disabled=true;message('','#account-message');
  try { const result=await api(mode,{email:$('#email').value.trim(),password:$('#password').value,company:$('#company').value.trim(),useCase:$('#account-use-case').value});$('#password').value='';if(result.confirmationRequired){setMode('sign-in');message(result.message,'#account-message');}else await renderState(); }
  catch(error){message(error.message,'#account-message');}finally{button.disabled=!config?.configured;}
});
$('#workspace-form').addEventListener('submit',async event=>{event.preventDefault();const b=event.submitter;b.disabled=true;try{await billingApi('create-account',{kind:'business',name:$('#workspace-name').value.trim(),industry:$('#workspace-use-case').value,country:$('#workspace-country').value.trim().toUpperCase()});await renderState();}catch(error){message(error.message);}finally{b.disabled=false;}});
$('#sign-out').onclick=async()=>{try{clearVisitor();await api('sign-out',{});generation++;state=null;$('#workspace-view').hidden=true;$('#account-view').hidden=false;$('#sign-out').hidden=true;message('','#account-message');}catch(error){message(error.message);}};
async function refresh() { const buttons=[$('#refresh-subscription'),$('#check-purchase')];buttons.forEach(b=>b.disabled=true);try{const verified=selectedAccount?await billingApi('refresh-access',{account:selectedAccount}):null;await renderState();message(accountRefreshMessage(verified||state.access||{}));}catch(error){message(error.message);}finally{buttons.forEach(b=>b.disabled=false);} }
$('#refresh-subscription').onclick=refresh;$('#check-purchase').onclick=refresh;
$('#new-visitor').onclick=clearVisitor;
$('#staff-language').onchange=updateLanguages;$('#visitor-language').onchange=updateLanguages;
$('#swap-desk-languages').onclick=()=>{const v=$('#staff-language').value;$('#staff-language').value=$('#visitor-language').value;$('#visitor-language').value=v;updateLanguages();};
$('#flip-desk').onclick=()=>{const on=$('.desk-conversation').classList.toggle('face-to-face');$('#flip-desk').setAttribute('aria-pressed',on);};
async function play(base64) {stopAudio();const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));audioUrl=URL.createObjectURL(new Blob([bytes],{type:'audio/mpeg'}));audio=new Audio(audioUrl);try{await audio.play();}catch{$('#desk-status').textContent='Translation ready. Tap Hear again to play the audio.';}}
async function translate(side, input) {
  if(pending||!state?.subscription.active)return;clearTimeout(idleTimer);const ticket=epoch;pending=true;stopAudio();requestController=new AbortController();updateMicButtons();message('');$('#desk-status').textContent='Translating…';
  const pair=[$('#staff-language').value,$('#visitor-language').value];
  try {const result=await billingApi('interpret',{...input,account:selectedAccount,requestId:crypto.randomUUID(),pair,source:pair[side==='staff'?0:1]});if(ticket!==epoch)return;const target=side==='staff'?'visitor':'staff';$(`#${target}-translation`).textContent=result.translation;$(`#${target}-translation`).lang=result.target;$(`#${target}-original`).textContent=result.original;$(`#${target}-original`).lang=result.source;outputAudio[target]=result.audio;$(`[data-replay="${target}"]`).disabled=!result.audio;turns.push(result);$('#download-desk-transcript').disabled=false;$('#desk-status').textContent=result.audioError||'Translation ready. Your turn to reply.';if(result.audio)await play(result.audio);}
  catch(error){if(ticket===epoch&&error.name!=='AbortError'){message(error.message);$('#desk-status').textContent='Please try again.';if([401,402].includes(error.status)){$('#frontdesk-view').hidden=true;if(error.status===402)$('#subscription-view').hidden=false;else{$('#account-view').hidden=false;$('#workspace-view').hidden=true;}}}}
  finally{if(ticket===epoch){pending=false;updateMicButtons();idleTimer=setTimeout(()=>{clearVisitor();message('Previous visitor conversation cleared after five minutes of inactivity.');},300000);}}
}
$$('[data-record]').forEach(button=>button.onclick=async()=>{
  const side=button.dataset.record;if(recording){recording.recorder.stop();return;}if(pending||starting)return;
  const ticket=epoch;starting=true;updateMicButtons();
  try {if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw new Error('Microphone recording is unavailable in this browser. Please type your phrase or use a current Safari, Chrome, or Edge browser.');
    stopAudio();const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});if(ticket!==epoch){stream.getTracks().forEach(t=>t.stop());return;}
    const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(t=>MediaRecorder.isTypeSupported(t));if(!mime){stream.getTracks().forEach(t=>t.stop());throw new Error('This browser does not support an audio recording format. Please type your phrase.');}
    const recorder=new MediaRecorder(stream,{mimeType:mime,audioBitsPerSecond:64000});const chunks=[];const capture={recorder,stream,side,cancelled:false};recording=capture;
    recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};recorder.onstop=async()=>{stream.getTracks().forEach(t=>t.stop());clearTimeout(recordingTimer);if(recording===capture)recording=null;updateMicButtons();if(capture.cancelled||ticket!==epoch)return;const blob=new Blob(chunks,{type:mime});if(blob.size<500){message('No clear recording received. Speak for a little longer.');return;}const reader=new FileReader();reader.onload=()=>{if(ticket===epoch)void translate(side,{audio:String(reader.result).split(',')[1],mime});};reader.readAsDataURL(blob);};recorder.onerror=()=>{capture.cancelled=true;stream.getTracks().forEach(t=>t.stop());recording=null;updateMicButtons();message('The microphone stopped unexpectedly. Please try again.');};recorder.start();starting=false;recordingTimer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},19000);$('#desk-status').textContent='Listening. Tap Finish speaking when you’re done.';updateMicButtons();
  }catch(error){if(ticket===epoch){starting=false;message(error.name==='NotAllowedError'?'Allow microphone access in your browser’s site settings, or type a phrase below.':error.message);updateMicButtons();}}
});
$$('[data-replay]').forEach(button=>button.onclick=()=>{if(outputAudio[button.dataset.replay]&&!recording&&!pending)void play(outputAudio[button.dataset.replay]);});
$('#desk-text-form').onsubmit=event=>{event.preventDefault();const text=$('#typed-phrase').value.trim();if(text&&!pending&&!recording){$('#typed-phrase').value='';void translate($('#typed-direction').value,{text});}};
$('#download-desk-transcript').onclick=()=>{if(!turns.length)return;const text=turns.map(t=>`${label(t.source)}: ${t.original}\n${label(t.target)}: ${t.translation}`).join('\n\n');const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download='avello-visitor-transcript.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
window.addEventListener('pagehide',clearVisitor);
document.addEventListener('visibilitychange',()=>{if(document.hidden){requestController?.abort();if(recording){recording.cancelled=true;recording.recorder.stop();}stopAudio();}});
async function init(){
  const query=new URLSearchParams(location.search);const hash=new URLSearchParams(location.hash.slice(1));
  if(hash.has('access_token')){if(hash.get('type')==='recovery')recoveryToken=hash.get('access_token');history.replaceState(null,'',location.pathname+location.search);}
  const forgot=document.createElement('button');forgot.type='button';forgot.className='business-text-button';forgot.textContent='Forgot your password?';forgot.onclick=async()=>{forgot.disabled=true;try{const result=await api('recover',{email:$('#email').value.trim()});message(result.message,'#account-message');}catch(error){message(error.message,'#account-message');}finally{forgot.disabled=false;}};$('#account-form').append(forgot);
  if(recoveryToken){$('#account-form').insertAdjacentHTML('afterend','<form id="reset-form"><label>New password<input id="new-password" type="password" minlength="8" maxlength="256" autocomplete="new-password" required></label><button class="business-button">Update password</button><p role="status" id="reset-message" class="business-message"></p></form>');$('#account-form').hidden=true;$('#account-title').textContent='Choose a new password.';$('#account-description').textContent='Use at least 8 characters.';$('#reset-form').onsubmit=async event=>{event.preventDefault();event.submitter.disabled=true;try{const response=await fetch('/api/business?action=update-password',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${recoveryToken}`},body:JSON.stringify({password:$('#new-password').value})});const result=await response.json();if(!response.ok)throw Error(result.error);setMode('sign-in');message(result.message,'#account-message');}catch(error){message(error.message,'#reset-message');}finally{event.submitter.disabled=false;}};}
  for(const select of [$('#account-use-case'),$('#workspace-use-case')]){for(const [value,s]of Object.entries(scenarios)){select.add(new Option(s.label,value));}select.value=Object.hasOwn(scenarios,query.get('usecase'))?query.get('usecase'):'hospitality';}
  for(const select of [$('#staff-language'),$('#visitor-language')]){for(const code of [...languageCodes].sort((a,b)=>label(a).localeCompare(label(b))))select.add(new Option(label(code),code));}
  $('#staff-language').value='en';$('#visitor-language').value='es';if(query.get('action')==='signup')setMode('sign-up');
  try{config=await api('config');$('#configuration-note').textContent=config.configured?'Sign in securely to your organization.':'Business accounts are being connected. You can explore the business section while setup is completed.';$('#account-submit').disabled=!config.configured;
    $('#apple-store').hidden=true;$('#google-store').hidden=true;
    $('#store-note').textContent='The organization owner starts the 14-day trial and manages the Stripe subscription on this website.';
    if(config.configured&&!recoveryToken){try{await renderState();}catch(error){if(error.status!==401)message(error.message,'#account-message');}}
  }catch{ $('#configuration-note').textContent='Business sign-in is temporarily unavailable. Please try again later.'; }
}
void init();
