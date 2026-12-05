import {createHash} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {decodeAddress} from '../src/lookup.js';
import {mainnetReadOnly,DEMO_POOL} from '../src/raydium-fork.js';
import {discoverActivePool} from '../src/pool-discovery.js';
import {readOnlyPoolRoles} from '../src/pool-observation.js';
import {RAYDIUM_CPMM,SPL_TOKEN} from '../src/raydium.js';
import {stateCommitment} from '../src/state-commitment.js';
import {summarizeStateSurvival,summarizeTimings} from '../src/benchmark-stats.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const disc=name=>createHash('sha256').update('account:'+name).digest().subarray(0,8);
check(process.argv.length===2||(process.argv.length===3&&typeof process.argv[2]==='string'),'Usage: bench:pool [CPMM pool address | --active]');
const discovery=process.argv[2]==='--active'?await discoverActivePool({exclude:DEMO_POOL}):null;
const pool=discovery?.pool??process.argv[2]??DEMO_POOL;decodeAddress(pool);
if(discovery)console.log('Selected public directory candidate: '+JSON.stringify(discovery));
const call=mainnetReadOnly(),genesis=await call('getGenesisHash');
check(typeof genesis==='string'&&genesis.startsWith('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'),'Unexpected public genesis');
const read=async(addresses,minContextSlot=0)=>{
 const r=await call('getMultipleAccounts',[addresses,{encoding:'base64',commitment:'finalized',minContextSlot}]);
 check(uint(r?.context?.slot)&&r.context.slot>=minContextSlot&&Array.isArray(r.value)&&r.value.length===addresses.length&&r.value.every(Boolean),'Incomplete finalized snapshot');
 return r;
};
const first=await read([pool]),roles=readOnlyPoolRoles(first.value[0],pool);
if(discovery)check(JSON.stringify([...discovery.mints].sort())===JSON.stringify([roles.inputMint,roles.outputMint].sort()),'Directory and on-chain pool mints differ');
const addresses=[roles.ammConfig,roles.pool,roles.inputVault,roles.outputVault];
check(new Set(addresses).size===4,'Duplicate commitment accounts');
const rows=(result)=>{
 check(JSON.stringify(readOnlyPoolRoles(result.value[1],pool))===JSON.stringify(roles),'Pool roles changed during sample');
 return result.value.map((a,i)=>{
  check(a.owner===(i<2?RAYDIUM_CPMM:SPL_TOKEN)&&a.executable===false&&uint(a.lamports)&&Array.isArray(a.data)&&a.data[1]==='base64'&&typeof a.data[0]==='string'&&a.data[0].length<=87384,'Unexpected commitment account');
  const b=Buffer.from(a.data[0],'base64');check(b.length>0&&b.length<=65536&&b.toString('base64')===a.data[0],'Invalid account bytes');
  if(i===0)check(b.subarray(0,8).equals(disc('AmmConfig')),'Invalid config discriminator');
  if(i>=2)check(b.length===165&&b.subarray(0,32).equals(decodeAddress(i===2?roles.inputMint:roles.outputMint))&&b.subarray(32,64).equals(decodeAddress(roles.authority))&&b[108]===1,'Invalid pool vault');
  return {address:decodeAddress(addresses[i]),owner:decodeAddress(a.owner),lamports:BigInt(a.lamports),data:b};
 });
};
const samples=[],intervalMs=2000,target=24,start=performance.now();
let minSlot=first.context.slot,failure=null;
console.log('Sampling public Raydium CPMM pool '+pool+'; 24 sequential finalized snapshots, at least 2s between requests. No signing or sends.');
try{
 for(let i=0;i<target;i++){
  if(i)await sleep(intervalMs);
  const t=performance.now(),r=await read(addresses,minSlot),root=stateCommitment(rows(r)).toString('hex');
  const elapsedMs=performance.now()-start,rpcMs=performance.now()-t;
  minSlot=r.context.slot;samples.push({slot:minSlot,root,elapsedMs,rpcMs});
  console.log('Sample '+(i+1)+'/'+target+' at slot '+minSlot);
 }
}catch(e){failure=e instanceof Error?e.message:'Snapshot error';process.exitCode=1;}
let summary=null;
try{if(samples.length>=2)summary=summarizeStateSurvival(samples);}catch(e){failure=e.message;process.exitCode=1;}
console.log(JSON.stringify({state:failure?'public-pool-benchmark-incomplete':'public-pool-benchmark-complete',pool,discovery,mints:[roles.inputMint,roles.outputMint],genesis,commitment:'finalized',targetSamples:target,minDelayBetweenRequestsMs:intervalMs,horizonsMs:[2000,4000,8000],summary,rpcTiming:samples.length?summarizeTimings(samples.map(s=>s.rpcMs)):null,samples,error:failure,readOnly:true,signedTransactions:0,submittedTransactions:0,realFunds:false,mevProtectionDemonstrated:false,limitations:'One pool, overlapping windows, finalized snapshots only, changes between samples may be missed, not a live landing or rejection probability.'},null,2));
