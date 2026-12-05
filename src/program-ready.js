import {setTimeout as sleep} from 'node:timers/promises';

/** Wait for a finalized bank beyond genesis, then retry only the known deployment-readiness simulation error. Never broadcasts. */
export async function waitForRaydiumProbe({call,buildNegative,programId,assertAlive=()=>{},pause=sleep,clock=Date.now,timeoutMs=90000}={}){
 if(typeof call!=='function'||typeof buildNegative!=='function'||typeof programId!=='string'||!Number.isSafeInteger(timeoutMs)||timeoutMs<1)throw Error('Invalid readiness options');
 const deadline=clock()+timeoutMs;
 let last=null,attempts=0;
 while(clock()<deadline&&attempts<120){
  assertAlive();attempts++;
  const slot=await call('getSlot',[{commitment:'finalized'}]);
  if(!Number.isSafeInteger(slot)||slot<0)throw Error('Invalid finalized slot');
  if(slot<8){await pause(750);continue;}
  const latest=await call('getLatestBlockhash',[{commitment:'finalized',minContextSlot:slot}]);
  if(!Number.isSafeInteger(latest?.context?.slot)||latest.context.slot<slot||typeof latest?.value?.blockhash!=='string')throw Error('Invalid finalized blockhash context');
  const negative=buildNegative(latest.value.blockhash);
  const response=await call('simulateTransaction',[negative.bytes.toString('base64'),{encoding:'base64',sigVerify:true,replaceRecentBlockhash:false,commitment:'confirmed',minContextSlot:slot}]);
  const probe=response?.value;
  if(!probe||!Object.hasOwn(probe,'err'))throw Error('Invalid simulation response');
  last={probe,slot,attempts};
  const e=probe.err?.InstructionError;
  if(e?.[0]===2&&e[1]==='UnsupportedProgramId'&&Array.isArray(probe.logs)&&probe.logs.includes('Program '+programId+' invoke [1]')&&probe.logs.includes('Program is not deployed')){
   await pause(750);continue;
  }
  return {...last,timedOut:false};
 }
 return {...(last??{probe:null,slot:null,attempts}),timedOut:true};
}
