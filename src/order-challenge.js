import {setTimeout as sleep} from 'node:timers/promises';
const check=(ok,message)=>{if(!ok)throw Error(message);};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
export function readQuote(result,tokenProgram){
 check(result?.err===null&&Array.isArray(result.accounts)&&result.accounts.length===1,'Quote simulation failed');
 const a=result.accounts[0];check(a?.owner===tokenProgram&&a.executable===false&&Array.isArray(a.data)&&a.data[1]==='base64','Invalid quote token account');
 const b=Buffer.from(a.data[0],'base64');check(b.length===165&&b.toString('base64')===a.data[0]&&b[108]===1,'Invalid quote token layout');
 return b.readBigUInt64LE(64);
}
export function compareQuotes(before,after){
 check(typeof before==='bigint'&&typeof after==='bigint'&&before>0n&&after>0n&&after<before,'Expected adverse quote movement');
 return {baselineOutputRaw:before.toString(),postCompetitionOutputRaw:after.toString(),outputLossRaw:(before-after).toString(),outputLossBpsFloor:Number((before-after)*10000n/before)};
}
export async function submitLocalOnce({call,swap,expectedGenesis,verify,assertLocal,pause=sleep,clock=Date.now}){
 check(typeof call==='function'&&typeof verify==='function'&&typeof assertLocal==='function','Missing local execution safeguards');
 assertLocal(expectedGenesis,await call('getGenesisHash'));
 const signature=swap.verified.transaction.signature;
 const fee=(await call('getFeeForMessage',[swap.msg.toString('base64'),{commitment:'confirmed'}]))?.value;
 check(uint(fee)&&fee<=1000000,'Invalid local fee');
 const encoded=swap.bytes.toString('base64');
 const sim=(await call('simulateTransaction',[encoded,{encoding:'base64',sigVerify:true,replaceRecentBlockhash:false,commitment:'confirmed'}]))?.value;
 check(sim?.err===null,'Competing local swap simulation failed');
 assertLocal(expectedGenesis,await call('getGenesisHash'));
 const ack=await call('sendTransaction',[encoded,{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0}]);
 check(ack===signature,'Unexpected acknowledgement; reconcile '+signature+' without retry');
 const deadline=clock()+90000;
 while(clock()<deadline){
  const s=(await call('getSignatureStatuses',[[signature],{searchTransactionHistory:true}]))?.value?.[0];
  if(s){check(s.err===null,'Local competitor failed: '+signature);if(s.confirmationStatus==='finalized'){
   const r=await call('getTransaction',[signature,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);
   if(r){const e=verify(r,swap.bytes,swap.approval,swap.policy);check(e.feeLamports===fee,'Fee mismatch');return e;}
  }}
  await pause(500);
 }
 throw Error('Unresolved competing local transaction '+signature+'; no retry');
}
