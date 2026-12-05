import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTicket,verifyTicket,keyFingerprint} from '../src/ticket.js';
import {GhostJournal,verifyBatch} from '../src/journal.js';
import {prepareGhostOrder,openReleasedOrder} from '../src/execution.js';

const t0=1000000;
function setup(t,{algorithm='ed25519',maxOrders=3}={}){
 const sender=c.generateKeyPairSync(algorithm),authority=c.generateKeyPairSync(algorithm);
 const scope={network:'localnet',audience:'a'.repeat(64),epoch:'test-1',cutoff:t0+1000,maxOrders,authority:keyFingerprint(authority.publicKey)};
 let now=t0;
 const dir=mkdtempSync(join(tmpdir(),'qg-test-')),path=join(dir,'journal.sqlite');
 const options={scope,authorityPrivateKey:authority.privateKey,resolveSender:id=>id===keyFingerprint(sender.publicKey)?sender.publicKey:null,clock:()=>now};
 let journal=new GhostJournal(path,options);
 t.after(()=>{try{journal.close();}finally{rmSync(dir,{recursive:true,force:true});}});
 // Structurally valid synthetic envelope for the authentication tests, not actual encryption.
 const envelope={suite:'QG1/ML-KEM-768/HKDF-SHA256/AES-256-GCM',kid:'b'.repeat(64),kem:Buffer.alloc(1088,1).toString('base64'),iv:Buffer.alloc(12,2).toString('base64'),ciphertext:'Aw==',tag:Buffer.alloc(16,4).toString('base64')};
 return {sender,authority,scope,envelope,options,path,make:(extra={})=>createTicket(envelope,sender.privateKey,{scope,issuedAt:t0,expiresAt:t0+5000,plaintextCommitment:'c'.repeat(64),...extra}),clock:n=>{now=n;},get journal(){return journal;},reopen:()=>{journal.close();journal=new GhostJournal(path,options);}};
}
test('signed ticket binds ciphertext, sender, exact scope and expiry',t=>{
 const s=setup(t),ticket=s.make();
 const verify=(v=ticket,scope=s.scope,now=t0)=>verifyTicket(v,s.sender.publicKey,{scope,now});
 assert.match(verify(),/^[a-f0-9]{64}$/);
 const changed=structuredClone(ticket);changed.envelope.ciphertext='BA==';
 assert.throws(()=>verify(changed),/commitment/);
 assert.throws(()=>verify(ticket,{...s.scope,cutoff:s.scope.cutoff+1}),/scope/);
 assert.throws(()=>verify(ticket,s.scope,ticket.header.expiresAt),/current/);
 const changedCommit=structuredClone(ticket);changedCommit.header.plaintextCommitment='d'.repeat(64);assert.throws(()=>verify(changedCommit),/signature/);
 const legacy=structuredClone(ticket);legacy.header.version=1;delete legacy.header.plaintextCommitment;assert.throws(()=>verify(legacy));
 const wrong=c.generateKeyPairSync('ed25519');
 assert.throws(()=>verifyTicket(ticket,wrong.publicKey,{scope:s.scope,now:t0}),/Sender/);
 const mutated=structuredClone(ticket);mutated.header.nonce='f'.repeat(64);
 assert.throws(()=>verify(mutated),/signature/);
});
test('persistent nonce replay protection and deterministic receipt ordering',t=>{
 const s=setup(t),a=s.make(),b=s.make();
 const r1=s.journal.admit(a);assert.equal(r1.seq,1);
 s.reopen();
 assert.deepEqual(s.journal.getReceipt(a.header.sender,a.header.nonce),r1);
 assert.throws(()=>s.journal.admit(a),/Replay/);
 assert.equal(s.journal.admit(b).seq,2);
 assert.throws(()=>s.journal.frozenTickets(),/not frozen/);
 assert.throws(()=>s.journal.freeze(),/Cutoff/);
 s.clock(s.scope.cutoff);
 const frozen=s.journal.freeze();assert.equal(frozen.count,2);
 s.reopen();assert.deepEqual(s.journal.freeze(),frozen);
 assert.throws(()=>s.journal.admit(s.make()),/closed/);
 assert.deepEqual(s.journal.frozenTickets(),[a,b]);
});
test('batch signature, receipt substitution, omission and order tampering fail',t=>{
 const s=setup(t),r1=s.journal.admit(s.make());s.journal.admit(s.make());
 s.clock(s.scope.cutoff);s.journal.freeze();
 const {scope,batch,receipts}=s.journal.transcript(),key=s.authority.publicKey;
 assert.equal(verifyBatch(scope,batch,receipts,key,r1).count,2);
 assert.throws(()=>verifyBatch(scope,batch,receipts.slice(1),key));
 assert.throws(()=>verifyBatch(scope,batch,[...receipts].reverse(),key));
 assert.throws(()=>verifyBatch(scope,{...batch,root:'f'.repeat(64)},receipts,key));
 assert.throws(()=>verifyBatch(scope,batch,receipts,key,{...r1,ticketId:'f'.repeat(64)}),/omitted/);
 const wrong=c.generateKeyPairSync('ed25519');assert.throws(()=>verifyBatch(scope,batch,receipts,wrong.publicKey));
});
test('capacity, expired reveal window, future ticket and clock rollback fail closed',t=>{
 const s=setup(t,{maxOrders:1});
 assert.throws(()=>s.journal.admit(s.make({expiresAt:s.scope.cutoff})),/expires/);
 assert.throws(()=>s.journal.admit(s.make({issuedAt:t0+3000})),/current/);
 s.journal.admit(s.make());assert.throws(()=>s.journal.admit(s.make()),/capacity/);
});
test('clock rollback and journal scope changes are rejected',t=>{
 const s=setup(t);
 s.clock(t0+100);s.journal.admit(s.make());s.clock(t0);
 assert.throws(()=>s.journal.admit(s.make()),/backwards/);
 assert.throws(()=>new GhostJournal(s.path,{...s.options,scope:{...s.scope,epoch:'other'}}),/scope changed/);
});
test('unknown sender and altered envelope are not admitted',t=>{
 const s=setup(t),other=c.generateKeyPairSync('ed25519');
 const ticket=createTicket(s.envelope,other.privateKey,{scope:s.scope,issuedAt:t0,expiresAt:t0+5000,plaintextCommitment:'c'.repeat(64)});
 assert.throws(()=>s.journal.admit(ticket),/Unknown/);
 const bad=s.make();bad.envelope.iv=Buffer.alloc(12,9).toString('base64');
 assert.throws(()=>s.journal.admit(bad),/commitment/);
 assert.equal(s.journal.admit(s.make()).seq,1);
});
const pqAvailable=typeof c.encapsulate==='function'&&typeof c.decapsulate==='function';
test('one-time ML-KEM opening is gated by signed frozen transcript and exact root',{skip:!pqAvailable},t=>{
 const s=setup(t,{algorithm:'ml-dsa-65'}),payload=Buffer.from('local fixture, not a transaction');
 const prepared=prepareGhostOrder(payload,s.sender.privateKey,{scope:s.scope,issuedAt:t0,expiresAt:t0+5000});
 const receipt=s.journal.admit(prepared.ticket);
 s.clock(s.scope.cutoff);s.journal.freeze();
 const transcript=s.journal.transcript();
 const proof={scope:s.scope,transcript,receipt,authorityPublicKey:s.authority.publicKey,observedRoot:transcript.batch.root,now:s.scope.cutoff};
 assert.throws(()=>prepared.releaseOpening({...proof,now:t0}),/early/);
 assert.throws(()=>prepared.releaseOpening({...proof,observedRoot:'f'.repeat(64)}),/root/);
 const release=prepared.releaseOpening(proof);
 assert.deepEqual(openReleasedOrder(prepared.ticket,s.sender.publicKey,release,proof),payload);
 assert.throws(()=>openReleasedOrder(prepared.ticket,s.sender.publicKey,{...release,salt:'00'.repeat(32)},proof),/Plaintext commitment mismatch/);
 assert.throws(()=>openReleasedOrder(prepared.ticket,s.sender.publicKey,{...release,ticketId:'f'.repeat(64)},proof));
 assert.throws(()=>openReleasedOrder(prepared.ticket,s.sender.publicKey,release,{...proof,now:t0+5000}),/current/);
});
