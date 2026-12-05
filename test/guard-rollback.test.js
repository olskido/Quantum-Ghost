import test from 'node:test';
import assert from 'node:assert/strict';
import {assertGuardRejection,verifyGuardRollback,assertUnchangedSwapState} from '../src/guard-rollback.js';
const id='local-guard';const bytes=Buffer.from('exact signed bytes');
const logs=['Program '+id+' invoke [1]','Program '+id+' failed: custom program error: 0x1'];
const err={InstructionError:[2,{Custom:1}]};
const fixture=()=>({slot:50,transaction:[bytes.toString('base64'),'base64'],meta:{err,logMessages:[...logs],fee:5000,preBalances:[10000,10,20],postBalances:[5000,10,20]}});
const opts={bytes,programId:id,expectedFee:5000,minSlot:49,accountCount:3};
test('requires specific Ghost rejection before any Raydium invocation',()=>{
 assert.doesNotThrow(()=>assertGuardRejection({err,logs},id));
 assert.throws(()=>assertGuardRejection({err:{InstructionError:[3,{Custom:6005}]},logs},id));
 assert.throws(()=>assertGuardRejection({err,logs:[...logs,'Program CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C invoke [1]']},id));
 assert.throws(()=>assertGuardRejection({err,logs:[]},id));
});
test('finalized failed transaction must preserve exact wire bytes and fee-only balance change',()=>{
 assert.deepEqual(verifyGuardRollback(fixture(),opts),{slot:50,feeLamports:5000,feeOnlyLamportChange:true});
 for(const patch of [x=>x.transaction[0]='wrong',x=>x.slot=48,x=>x.meta.fee=1,x=>x.meta.postBalances[0]=4999,x=>x.meta.postBalances[1]=11,x=>x.meta.err=null,x=>x.meta.preBalances.pop()]){const r=fixture();patch(r);assert.throws(()=>verifyGuardRollback(r,opts));}
});
test('rollback snapshots must retain token amounts and exact committed pool state',()=>{
 const a={slot:40,genesisHash:'local',stateRoot:'aa'.repeat(32),source:1n,destination:0n,inputVault:10n,outputVault:20n};const b={...a,slot:50};
 assert.equal(assertUnchangedSwapState(a,b,50).poolStateUnchanged,true);
 for(const patch of [{slot:49},{genesisHash:'other'},{stateRoot:'bb'.repeat(32)},{source:0n},{destination:1n},{inputVault:11n},{outputVault:19n}])assert.throws(()=>assertUnchangedSwapState(a,{...b,...patch},50));
});
