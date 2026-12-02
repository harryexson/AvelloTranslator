import {openTranslationStream,outputLanguages} from './openai-stream.mjs';

/** Shared worker service. This is deliberately not a public token-minting API.
 * authorize must resolve identity, workspace, module and directional policy on the server.
 * reserve must atomically enforce workspace quota AND provider spending/concurrency.
 */
export function createStreamingGateway({authorize,reserve,settle,open=openTranslationStream,environment=process.env}){
 if(![authorize,reserve,settle].every(fn=>typeof fn==='function'))throw Error('Authorization and transactional metering are required.');
 return {
  async connect(request,onEvent=()=>{}){
   if(environment.AVELLO_STREAMING_ENABLED!=='1')throw Error('Streaming is disabled.');
   const grant=await authorize(request);
   if(!grant||grant.provider!=='openai-realtime-translate'||!grant.userId||!grant.workspaceId||!grant.source||!outputLanguages.includes(grant.target))throw Error('No authorized dedicated translation route.');
   if(!['face-to-face','calling','conferences','live-video'].includes(grant.module))throw Error('Unknown module.');
   if(grant.module!=='face-to-face'&&environment.VERCEL_ENV==='production')throw Error('Remote modules remain on production release hold.');
   if(grant.certified!==true)throw Error('Language direction is not certified for streaming.');
   if(!environment.OPENAI_API_KEY)throw Error('Provider credentials are missing.');
   const reservation=await reserve(grant);
   if(!reservation?.id||reservation.approved!==true)throw Error('Provider budget reservation denied.');
   let settled=false;
   // Owner must await completion and retry durable settlement failures.
   let resolveCompletion,rejectCompletion;
   const completion=new Promise((resolve,reject)=>{resolveCompletion=resolve;rejectCompletion=reject;});
   completion.catch(()=>{});
   const finalize=async usage=>{
    if(settled)return;settled=true;
    try{await settle({reservationId:reservation.id,workspaceId:grant.workspaceId,provider:grant.provider,...usage});resolveCompletion(usage);}
    catch{rejectCompletion(Error('Usage settlement requires reconciliation.'));}
   };
   try {
    const stream=open({key:environment.OPENAI_API_KEY,userId:grant.userId,target:grant.target,approved:true,
     maxInputSeconds:reservation.maxInputSeconds,maxSessionSeconds:reservation.maxSessionSeconds,
     onEvent:event=>{if(event.type==='closed')void finalize(event.usage);onEvent(event);}});
    return {...stream,completion};
   }catch(error){await finalize({inputSeconds:0});throw error;}
  }
 };
}
