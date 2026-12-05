import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {base58,guard,inspectSignedTransaction} from '../src/guard.js';
import {ALT_PROGRAM,decodeAddress,decodeLookupAccount,fetchLookupSnapshot} from '../src/lookup.js';
function fixture(){
 const {publicKey,privateKey}=c.generateKeyPairSync('ed25519');
 const payer=publicKey.export({format:'der',type:'spki'}).subarray(-32),program=Buffer.alloc(32,9),marker=decodeAddress('jitodontfront111111111111111111111111111111');
 const table=Buffer.alloc(32,8),name=base58(table),meta=Buffer.alloc(56);meta.writeUInt32LE(1);meta.writeBigUInt64LE(0xffffffffffffffffn,4);meta.writeBigUInt64LE(10n,12);
 const account={owner:ALT_PROGRAM,executable:false,data:[Buffer.concat([meta,Buffer.alloc(32,7),Buffer.alloc(32,6)]).toString('base64'),'base64']};
 const snapshot={genesisHash:'trusted-test',slot:11,accounts:{[name]:account}};
 const msg=Buffer.concat([Buffer.from([128,1,0,2,3]),payer,program,marker,Buffer.alloc(32,5),Buffer.from([1,1,4,0,2,3,4,1,7,1]),table,Buffer.from([1,0,1,1])]);
 const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,privateKey),msg]);
 const approval={approvedMessageHash:c.createHash('sha256').update(msg).digest('hex'),expectedFeePayer:base58(payer),allowedPrograms:[base58(program)],lookupSnapshot:snapshot};
 return {bytes,approval,snapshot,name,account};
}
test('v0 lookup addresses require independently pinned resolution hash',()=>{
 const f=fixture();assert.throws(()=>inspectSignedTransaction(f.bytes),/snapshot/);
 const v=inspectSignedTransaction(f.bytes,{lookupSnapshot:f.snapshot});assert.match(v.lookupResolutionHash,/^[a-f0-9]{64}$/);assert.equal(v.resolvedAccounts[3].address,base58(Buffer.alloc(32,7)));assert.equal(v.resolvedAccounts[3].writable,true);assert.equal(v.resolvedAccounts[4].writable,false);assert.equal(v.decodedInstructions[0].accounts[2],v.resolvedAccounts[3]);
 assert.throws(()=>guard(f.bytes,f.approval),/resolution/);
 const approval={...f.approval,approvedLookupResolutionHash:v.lookupResolutionHash};assert.equal(guard(f.bytes,approval).version,'v0');
 const changed=structuredClone(f.snapshot);const b=Buffer.from(changed.accounts[f.name].data[0],'base64');b[56]^=1;changed.accounts[f.name].data[0]=b.toString('base64');
 assert.throws(()=>guard(f.bytes,{...approval,lookupSnapshot:changed}),/resolution/);
});
test('lookup owner, active state and warmup are enforced',()=>{
 const f=fixture();assert.throws(()=>decodeLookupAccount(f.account,10),/warmed/);assert.throws(()=>decodeLookupAccount({...f.account,owner:'wrong'},11),/account/);
 const b=Buffer.from(f.account.data[0],'base64');b.writeBigUInt64LE(9n,4);assert.throws(()=>decodeLookupAccount({...f.account,data:[b.toString('base64'),'base64']},11),/active/);
});
test('read-only snapshot adapter verifies genesis and finalized context',async()=>{
 const f=fixture(),calls=[];const call=async(method,params)=>{calls.push([method,params]);return method==='getGenesisHash'?'trusted-test':{context:{slot:11},value:[f.account]};};
 const got=await fetchLookupSnapshot([f.name],{call,expectedGenesisHash:'trusted-test',minContextSlot:11});assert.deepEqual(got,f.snapshot);assert.equal(calls[1][1][1].commitment,'finalized');
 await assert.rejects(fetchLookupSnapshot([f.name],{call,expectedGenesisHash:'wrong'}),/cluster/);await assert.rejects(fetchLookupSnapshot([f.name],{call,expectedGenesisHash:'trusted-test',minContextSlot:12}),/response/);
});
