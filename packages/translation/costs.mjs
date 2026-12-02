// Planning rates checked 2026-11-25; these are estimates, not provider invoices.
export function estimateTranslationCost({provider,inputSeconds,outputSeconds=0,streams=1}) {
  if(!Number.isFinite(inputSeconds)||inputSeconds<0||!Number.isFinite(outputSeconds)||outputSeconds<0||![1,2].includes(streams))throw Error('Invalid duration or stream count.');
  let usd;
  if(provider==='openai-realtime-translate')usd=inputSeconds/60*0.034*streams;
  else if(provider==='google-live-translate-preview')usd=(inputSeconds*25*3.5+outputSeconds*25*21)/1e6*streams;
  else throw Error('No verified rate configured for this provider.');
  return {usd,streams,estimated:true,includesMediaTransport:false,includesSourceTranscription:false};
}
