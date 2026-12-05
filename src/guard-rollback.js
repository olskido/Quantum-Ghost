const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const CPMM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
export function assertGuardRejection(result,programId,logField='logs'){
 const e=result?.err?.InstructionError,logs=result?.[logField];
 check(Array.isArray(e)&&e.length===2&&e[0]===2&&e[1]?.Custom===1,'Expected stale-state guard error');
 check(typeof programId==='string'&&Array.isArray(logs)&&logs.every(x=>typeof x==='string')&&logs.includes('Program '+programId+' invoke [1]')&&logs.includes('Program '+programId+' failed: custom program error: 0x1')&&!logs.some(x=>x.startsWith('Program '+CPMM+' invoke')),'Guard failure logs do not establish rejection before Raydium');
}
/** Verify finalized failure, original wire bytes, and fee-only lamport change. */
export function verifyGuardRollback(record,{bytes,programId,expectedFee,minSlot,accountCount}){
 check(bytes instanceof Uint8Array&&uint(expectedFee)&&expectedFee<=1000000&&uint(minSlot)&&uint(accountCount)&&accountCount>0,'Invalid rollback expectation');
 check(record&&uint(record.slot)&&record.slot>=minSlot&&Array.isArray(record.transaction)&&record.transaction[1]==='base64'&&record.transaction[0]===Buffer.from(bytes).toString('base64'),'Failed transaction bytes or slot mismatch');
 const meta=record.meta;assertGuardRejection(meta,programId,'logMessages');
 check(meta.fee===expectedFee,'Unexpected failed transaction fee');
 const pre=meta.preBalances,post=meta.postBalances;
 check(Array.isArray(pre)&&Array.isArray(post)&&pre.length===accountCount&&post.length===accountCount&&pre.every(uint)&&post.every(uint),'Invalid lamport evidence');
 check(pre[0]>=expectedFee&&pre[0]-post[0]===expectedFee&&pre.slice(1).every((n,i)=>n===post[i+1]),'Unexpected non-fee lamport change');
 return {slot:record.slot,feeLamports:expectedFee,feeOnlyLamportChange:true};
}
/** Compare finalized snapshots from immediately before and after the failed transaction. */
export function assertUnchangedSwapState(before,after,minSlot){
 check(uint(minSlot)&&uint(before?.slot)&&uint(after?.slot)&&after.slot>=minSlot&&after.slot>=before.slot&&typeof before.genesisHash==='string'&&before.genesisHash===after.genesisHash,'Invalid rollback snapshot context');
 check(typeof before.stateRoot==='string'&&/^[0-9a-f]{64}$/.test(before.stateRoot)&&before.stateRoot===after.stateRoot,'Pool state changed during rejected transaction');
 for(const role of ['source','destination','inputVault','outputVault'])check(typeof before[role]==='bigint'&&before[role]>=0n&&before[role]===after[role],'Token balance changed: '+role);
 return {sourceDeltaRaw:'0',destinationDeltaRaw:'0',inputVaultDeltaRaw:'0',outputVaultDeltaRaw:'0',poolStateUnchanged:true};
}
