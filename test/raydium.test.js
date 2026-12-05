import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {base58} from '../src/guard.js';
import {decodeAddress} from '../src/lookup.js';
import {guardRaydiumSwap,RAYDIUM_CPMM,COMPUTE_BUDGET,SPL_TOKEN} from '../src/raydium.js';
function fixture({amount=100n,min=90n,price=1000n,extra=false}={}){
 const {publicKey,privateKey}=c.generateKeyPairSync('ed25519'),payer=publicKey.export({type:'spki',format:'der'}).subarray(-32);
 const keys=[payer,...Array.from({length:6},(_,i)=>Buffer.alloc(32,i+1)),...Array.from({length:4},(_,i)=>Buffer.alloc(32,i+10)),decodeAddress(SPL_TOKEN),decodeAddress(RAYDIUM_CPMM),decodeAddress(COMPUTE_BUDGET),decodeAddress('jitodontfront111111111111111111111111111111')];
 const indexes=[0,7,8,1,2,3,4,5,11,11,9,10,6],names=['payer','authority','ammConfig','pool','source','destination','inputVault','outputVault','inputTokenProgram','outputTokenProgram','inputMint','outputMint','observation'];
 const accounts=Object.fromEntries(names.map((n,i)=>[n,base58(keys[indexes[i]])]));
 const l=Buffer.alloc(5);l[0]=2;l.writeUInt32LE(200000,1);const p=Buffer.alloc(9);p[0]=3;p.writeBigUInt64LE(price,1);
 const data=Buffer.alloc(24);c.createHash('sha256').update('global:swap_base_input').digest().copy(data,0,0,8);data.writeBigUInt64LE(amount,8);data.writeBigUInt64LE(min,16);
 const ix=(program,accounts,data)=>Buffer.concat([Buffer.from([program,accounts.length,...accounts,data.length]),data]);
 const msg=Buffer.concat([Buffer.from([1,0,8,15]),...keys,Buffer.alloc(32,99),Buffer.from([extra?4:3]),ix(13,[14],l),ix(13,[],p),ix(12,indexes,data),...(extra?[ix(13,[],p)]:[])]);
 const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,privateKey),msg]);
 return {bytes,approval:{approvedMessageHash:c.createHash('sha256').update(msg).digest('hex'),expectedFeePayer:base58(payer),allowedPrograms:[COMPUTE_BUDGET,RAYDIUM_CPMM]},policy:{accounts,amountIn:100n,minimumOutput:90n,maxComputeUnits:200000,maxPriorityFeeLamports:200n}};
}
test('Raydium exact input policy decodes amount, minimum output and bounded priority fee',()=>{const f=fixture(),r=guardRaydiumSwap(f.bytes,f.approval,f.policy);assert.equal(r.amountIn,100n);assert.equal(r.minimumOut,90n);assert.equal(r.priorityFeeLamports,200n);assert.equal(r.state,'offline-policy-verified-not-submitted');});
test('Raydium policy rejects signed amount, slippage, fee and extra instruction substitutions',()=>{for(const [option,error] of [[{amount:101n},/amount/],[{min:89n},/amount/],[{price:1001n},/fee/],[{extra:true},/shape/]]){const f=fixture(option);assert.throws(()=>guardRaydiumSwap(f.bytes,f.approval,f.policy),error);}});
test('Raydium policy rejects recipient substitution and unapproved compute budget',()=>{const f=fixture();assert.throws(()=>guardRaydiumSwap(f.bytes,f.approval,{...f.policy,accounts:{...f.policy.accounts,destination:base58(Buffer.alloc(32,42))}}),/destination/);assert.throws(()=>guardRaydiumSwap(f.bytes,f.approval,{...f.policy,maxComputeUnits:199999}),/limit/);});
