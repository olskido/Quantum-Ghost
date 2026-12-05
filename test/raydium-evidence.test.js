import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {base58} from '../src/guard.js';
import {decodeAddress} from '../src/lookup.js';
import {guardRaydiumSwap,RAYDIUM_CPMM,COMPUTE_BUDGET,SPL_TOKEN} from '../src/raydium.js';
import {CPMM_AUTHORITY,verifyRaydiumAccounts,verifyRaydiumLedger,fetchRaydiumLedger} from '../src/raydium-evidence.js';
function fixture({amount=100n,min=90n,price=1000n,extra=false}={}){
 const {publicKey,privateKey}=c.generateKeyPairSync('ed25519'),payer=publicKey.export({type:'spki',format:'der'}).subarray(-32);
 const keys=[payer,...Array.from({length:6},(_,i)=>Buffer.alloc(32,i+1)),decodeAddress(CPMM_AUTHORITY),...Array.from({length:3},(_,i)=>Buffer.alloc(32,i+11)),decodeAddress(SPL_TOKEN),decodeAddress(RAYDIUM_CPMM),decodeAddress(COMPUTE_BUDGET),decodeAddress('jitodontfront111111111111111111111111111111')];
 const indexes=[0,7,8,1,2,3,4,5,11,11,9,10,6],names=['payer','authority','ammConfig','pool','source','destination','inputVault','outputVault','inputTokenProgram','outputTokenProgram','inputMint','outputMint','observation'];
 const accounts=Object.fromEntries(names.map((n,i)=>[n,base58(keys[indexes[i]])]));
 const l=Buffer.alloc(5);l[0]=2;l.writeUInt32LE(200000,1);const p=Buffer.alloc(9);p[0]=3;p.writeBigUInt64LE(price,1);
 const data=Buffer.alloc(24);c.createHash('sha256').update('global:swap_base_input').digest().copy(data,0,0,8);data.writeBigUInt64LE(amount,8);data.writeBigUInt64LE(min,16);
 const ix=(program,accounts,data)=>Buffer.concat([Buffer.from([program,accounts.length,...accounts,data.length]),data]);
 const msg=Buffer.concat([Buffer.from([1,0,8,15]),...keys,Buffer.alloc(32,99),Buffer.from([extra?4:3]),ix(13,[14],l),ix(13,[],p),ix(12,indexes,data),...(extra?[ix(13,[],p)]:[])]);
 const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,privateKey),msg]);
 return {bytes,approval:{approvedMessageHash:c.createHash('sha256').update(msg).digest('hex'),expectedFeePayer:base58(payer),allowedPrograms:[COMPUTE_BUDGET,RAYDIUM_CPMM]},policy:{accounts,amountIn:100n,minimumOutput:90n,maxComputeUnits:200000,maxPriorityFeeLamports:200n}};
}
const genesis=base58(Buffer.alloc(32,98));
const roles=['pool','ammConfig','observation','source','destination','inputVault','outputVault','inputMint','outputMint'];
function snapshot(policy){
 const a=policy.accounts;
 const account=(owner,b)=>({owner,executable:false,data:[b.toString('base64'),'base64']});
 const anchor=(name,len)=>{const b=Buffer.alloc(len);c.createHash('sha256').update('account:'+name).digest().copy(b,0,0,8);return b;};
 const set=(b,o,k)=>decodeAddress(k).copy(b,o);
 const pool=anchor('PoolState',637);
 for(const [o,k] of [[8,a.ammConfig],[72,a.inputVault],[104,a.outputVault],[168,a.inputMint],[200,a.outputMint],[232,SPL_TOKEN],[264,SPL_TOKEN],[296,a.observation]])set(pool,o,k);
 pool[328]=253;pool[331]=6;pool[332]=9;
 const obs=anchor('ObservationState',64);set(obs,11,a.pool);
 const token=(m,o,n)=>{const b=Buffer.alloc(165);set(b,0,m);set(b,32,o);b.writeBigUInt64LE(n,64);b[108]=1;return account(SPL_TOKEN,b);};
 const mint=d=>{const b=Buffer.alloc(82);b[44]=d;b[45]=1;return account(SPL_TOKEN,b);};
 return {context:{slot:100},value:[account(RAYDIUM_CPMM,pool),account(RAYDIUM_CPMM,anchor('AmmConfig',128)),account(RAYDIUM_CPMM,obs),token(a.inputMint,a.payer,500n),token(a.outputMint,a.payer,0n),token(a.inputMint,a.authority,1000n),token(a.outputMint,a.authority,1000n),mint(6),mint(9),{executable:true},{executable:true}]};
}
function mutate(r,i,fn){const v=structuredClone(r);const b=Buffer.from(v.value[i].data[0],'base64');fn(b);v.value[i].data[0]=b.toString('base64');return v;}
function rpc(r,g=genesis){return async(method,params)=>{if(method==='getGenesisHash')return g;assert.equal(method,'getMultipleAccounts');assert.equal(params[1].commitment,'finalized');return r;};}
test('Raydium account snapshot checks actual owner, vault, mint and source balance relationships',async()=>{
 const f=fixture(),r=snapshot(f.policy),v=await verifyRaydiumAccounts(f.policy,{call:rpc(r),expectedGenesisHash:genesis,minContextSlot:100,nowSeconds:100});assert.equal(v.source,500n);assert.equal(v.destination,0n);assert.equal(v.slot,100);
});
test('Raydium snapshot rejects stale context, wrong cluster and account state substitutions',async()=>{
 const f=fixture(),r=snapshot(f.policy);const run=(s,g=genesis,min=100)=>verifyRaydiumAccounts(f.policy,{call:rpc(s,g),expectedGenesisHash:genesis,minContextSlot:min,nowSeconds:100});
 await assert.rejects(run(r,base58(Buffer.alloc(32,97))),/cluster/);await assert.rejects(run(r,genesis,101),/snapshot/);
 for(const [i,fn,error] of [[0,b=>b[329]=4,/disabled/],[0,b=>b[72]^=1,/vault/],[2,b=>b[11]^=1,/Observation/],[3,b=>b[32]^=1,/authority/],[4,b=>b[108]=2,/state/],[3,b=>b.writeBigUInt64LE(1n,64),/Insufficient/],[7,b=>b[44]=8,/decimals/]])await assert.rejects(run(mutate(r,i,fn)),error);
});
function record(f){
 const tx=guardRaydiumSwap(f.bytes,f.approval,f.policy).transaction,a=f.policy.accounts;
 const balance=(role,m,o,n)=>({accountIndex:tx.resolvedAccounts.findIndex(k=>k.address===a[role]),mint:m,owner:o,programId:SPL_TOKEN,uiTokenAmount:{amount:String(n)}});
 const rows=(s,d,x,y)=>[balance('source',a.inputMint,a.payer,s),balance('destination',a.outputMint,a.payer,d),balance('inputVault',a.inputMint,a.authority,x),balance('outputVault',a.outputMint,a.authority,y)];
 return {slot:123,transaction:[f.bytes.toString('base64'),'base64'],meta:{err:null,fee:5200,preTokenBalances:rows(500,0,1000,1000),postTokenBalances:rows(400,91,1100,909)}};
}
test('finalized swap verifier requires exact bytes and user and vault balance deltas',()=>{
 const f=fixture(),r=record(f),v=verifyRaydiumLedger(r,f.bytes,f.approval,f.policy);assert.equal(v.input,100n);assert.equal(v.output,91n);assert.equal(v.mevProtectionDemonstrated,false);
 for(const patch of [x=>x.transaction[0]='bad',x=>x.meta.err='failed',x=>x.meta.postTokenBalances[1].uiTokenAmount.amount='89',x=>x.meta.postTokenBalances[3].uiTokenAmount.amount='910',x=>x.meta.postTokenBalances[1].owner=x.meta.postTokenBalances[2].owner,x=>x.meta.postTokenBalances.push(x.meta.postTokenBalances[1])]){const bad=structuredClone(r);patch(bad);assert.throws(()=>verifyRaydiumLedger(bad,f.bytes,f.approval,f.policy));}
});
test('ledger fetch uses finalized read-only RPC and rejects missing records',async()=>{
 const f=fixture(),r=record(f);const call=async(method,params)=>{if(method==='getGenesisHash')return genesis;assert.equal(method,'getTransaction');assert.equal(params[1].commitment,'finalized');return r;};
 assert.equal((await fetchRaydiumLedger(f.bytes,f.approval,f.policy,{call,expectedGenesisHash:genesis})).output,91n);
 await assert.rejects(fetchRaydiumLedger(f.bytes,f.approval,f.policy,{call:async m=>m==='getGenesisHash'?genesis:null,expectedGenesisHash:genesis}),/status/);
});

test('opt-in commitment comes from the verified coherent finalized account snapshot',async()=>{
 const f=fixture(),r=snapshot(f.policy);for(const row of r.value.slice(0,9))row.lamports=3000000;
 const run=s=>verifyRaydiumAccounts(f.policy,{call:rpc(s),expectedGenesisHash:genesis,minContextSlot:100,nowSeconds:100,includeStateCommitment:true});
 const a=await run(r);assert.match(a.stateRoot,/^[0-9a-f]{64}$/);
 const changed=mutate(r,5,b=>b.writeBigUInt64LE(1001n,64));assert.notEqual((await run(changed)).stateRoot,a.stateRoot);
 const bad=structuredClone(r);delete bad.value[0].lamports;await assert.rejects(run(bad),/lamports/);
});
