import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign,verify} from 'node:crypto';
import {buildGuardNegativeProbes,verifyNegativeGuardProbe} from '../src/guard-negative.js';
function fixture(){
 const payer=generateKeyPairSync('ed25519');
 const keys=[payer.publicKey.export({type:'spki',format:'der'}).subarray(-32),...Array.from({length:16},(_,i)=>Buffer.alloc(32,i+1))];
 const ix=(program,accounts,data)=>Buffer.concat([Buffer.from([program,accounts.length,...accounts,data.length]),data]);
 const msg=Buffer.concat([Buffer.from([1,0,10,17]),...keys,Buffer.alloc(32,99),Buffer.from([4]),ix(13,[14],Buffer.from([2,1,0,0,0])),ix(13,[],Buffer.from([3,0,0,0,0,0,0,0,0])),ix(15,[8,1,4,5,16],Buffer.alloc(32,42)),ix(12,[0,7,8,1,2,3,4,5,11,11,9,10,6],Buffer.alloc(24,42))]);
 return {payer,msg,bytes:Buffer.concat([Buffer.from([1]),sign(null,msg,payer.privateKey),msg])};
}
test('seven unique negative fixture messages remain signed and bounded, original unchanged',()=>{
 const f=fixture(),original=Buffer.from(f.bytes),probes=buildGuardNegativeProbes(f);assert.equal(probes.length,7);assert.equal(new Set(probes.map(p=>p.bytes.toString('hex'))).size,7);
 for(const p of probes){assert.ok(p.bytes.length<=1232);assert.ok(verify(null,p.bytes.subarray(65),f.payer.publicKey,p.bytes.subarray(1,65)));assert.notDeepEqual(p.bytes,original);}
 assert.deepEqual(f.bytes,original);
});
test('negative fixture construction rejects corrupt signatures and wrong headers',()=>{
 const f=fixture();f.bytes[1]^=1;assert.throws(()=>buildGuardNegativeProbes(f),/signature/);
 const g=fixture();g.msg[2]=8;g.bytes=Buffer.concat([Buffer.from([1]),sign(null,g.msg,g.payer.privateKey),g.msg]);assert.throws(()=>buildGuardNegativeProbes(g),/header/);
});
test('negative probe requires guard-specific failure before any Raydium invocation',()=>{
 const id='local';const logs=['Program local invoke [1]','Program local failed: custom program error: 0x1'];const r={err:{InstructionError:[2,{Custom:1}]},logs};
 assert.equal(verifyNegativeGuardProbe(r,id,{wrongRoot:true}),true);
 assert.equal(verifyNegativeGuardProbe({...r,err:{InstructionError:[2,'InvalidAccountData']}},id),true);
 for(const bad of [{...r,err:null},{...r,err:{InstructionError:[3,{Custom:1}]}},{...r,logs:[]},{...r,logs:[...logs,'Program CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C invoke [1]']}])assert.throws(()=>verifyNegativeGuardProbe(bad,id,{wrongRoot:true}));
 assert.throws(()=>verifyNegativeGuardProbe({...r,err:{InstructionError:[2,'ComputationalBudgetExceeded']}},id));
});
