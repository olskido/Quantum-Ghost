import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {base58} from '../src/guard.js';
import {keyFingerprint,scopeFingerprint} from '../src/ticket.js';
import {GhostJournal} from '../src/journal.js';
import {GhostWitness,witnessAudience} from '../src/witness.js';
import {encodeSettlementPayload,decodeSettlementPayload,prepareSettlementOrder,buildSettlementPlan,SettlementJournal} from '../src/settlement.js';

const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function transaction(){
 const {publicKey,privateKey}=c.generateKeyPairSync('ed25519');
 const payer=publicKey.export({format:'der',type:'spki'}).subarray(-32),program=Buffer.alloc(32,9);
 let n=0n;for(const ch of 'jitodontfront111111111111111111111111111111')n=n*58n+BigInt(alphabet.indexOf(ch));
 const hex=n.toString(16),marker=Buffer.from(hex.length%2?'0'+hex:hex,'hex');
 assert.equal(marker.length,32);
 const msg=Buffer.concat([Buffer.from([1,0,2,3]),payer,program,marker,Buffer.alloc(32,5),Buffer.from([1,1,2,0,2,1,7])]);
 const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,privateKey),msg]);
 return {bytes,approval:{approvedMessageHash:c.createHash('sha256').update(msg).digest('hex'),expectedFeePayer:base58(payer),allowedPrograms:[base58(program)]}};
}
test('settlement encoding round trip preserves exact independently approved signed bytes',()=>{
 const a=transaction(),encoded=encodeSettlementPayload(a.bytes,a.approval),decoded=decodeSettlementPayload(encoded,a.approval);
 assert.deepEqual(Buffer.from(decoded.transactionBase64,'base64'),a.bytes);
 assert.equal(decoded.transaction.messageHash,a.approval.approvedMessageHash);
 assert.equal(decoded.transaction.transactionHash,c.createHash('sha256').update(a.bytes).digest('hex'));
});
test('settlement payload rejects domain, signature, independent message and size substitutions',()=>{
 const a=transaction(),b=transaction(),payload=encodeSettlementPayload(a.bytes,a.approval),domain=Buffer.from(payload),tampered=Buffer.from(payload);
 domain[0]^=1;tampered[tampered.length-1]^=1;
 assert.throws(()=>decodeSettlementPayload(domain,a.approval),/domain/);
 assert.throws(()=>decodeSettlementPayload(tampered,a.approval),/signature/);
 assert.throws(()=>decodeSettlementPayload(payload,b.approval),/approved/);
 assert.throws(()=>encodeSettlementPayload(a.bytes,undefined),/approved/);
 assert.throws(()=>decodeSettlementPayload(Buffer.alloc(1300),a.approval),/size/);
});
test('settlement remains restricted to bounded localnet research and has no implicit mainnet path',()=>{
 for(const network of ['mainnet-beta','devnet'])assert.throws(()=>buildSettlementPlan({scope:{network,maxOrders:1}}),/localnet/);
 assert.throws(()=>buildSettlementPlan({scope:{network:'localnet',maxOrders:17}}),/bounded/);
 assert.throws(()=>prepareSettlementOrder(Buffer.alloc(0),{},null,{scope:{network:'mainnet-beta'}}),/localnet/);
});
function fixture(t){
 const sender=c.generateKeyPairSync('ml-dsa-65'),authority=c.generateKeyPairSync('ml-dsa-65');
 const witnesses=Array.from({length:4},()=>c.generateKeyPairSync('ml-dsa-65')),pubs=witnesses.map(k=>k.publicKey);
 const senderId=keyFingerprint(sender.publicKey),authorityId=keyFingerprint(authority.publicKey);
 const dir=mkdtempSync(join(tmpdir(),'qg-settlement-')),resources=[];
 t.after(()=>{for(const r of resources)r.close();rmSync(dir,{recursive:true,force:true});});
 const resolveSender=id=>id===senderId?sender.publicKey:undefined;
 function batch(epoch,transactions){
  let now=1000000;
  const scope={network:'localnet',epoch,cutoff:1001000,maxOrders:4,audience:witnessAudience(pubs),authority:authorityId};
  const journal=new GhostJournal(':memory:',{scope,authorityPrivateKey:authority.privateKey,resolveSender,clock:()=>now});resources.push(journal);
  const orders=transactions.map(a=>prepareSettlementOrder(a.bytes,a.approval,sender.privateKey,{scope,witnessPublicKeys:pubs,issuedAt:1000000,expiresAt:1005000}));
  const receipts=orders.map(o=>journal.admit(o.ticket));now=scope.cutoff;journal.freeze();
  const transcript=journal.transcript(),votes=witnesses.slice(0,3).map(k=>{
   const w=new GhostWitness(':memory:',{privateKey:k.privateKey,witnessPublicKeys:pubs,authorityPublicKey:authority.publicKey,clock:()=>now});resources.push(w);return w.vote(scope,transcript);
  });
  const proof={scope,transcript,authorityPublicKey:authority.publicKey,witnessPublicKeys:pubs,votes,now};
  const approvals=new Map(receipts.map((r,i)=>[r.ticketId,transactions[i].approval]));
  const openings=orders.map((o,i)=>({ticket:o.ticket,release:o.releaseOpening({...proof,receipt:receipts[i]})}));
  return {...proof,openings:openings.reverse(),resolveSender,resolveApproval:(id,ticketId)=>id===senderId?approvals.get(ticketId):undefined};
 }
 const journal=()=>{const j=new SettlementJournal(join(dir,'settlement.sqlite'));resources.push(j);return j;};
 return {batch,journal};
}
const native=typeof c.encapsulate==='function'&&typeof c.decapsulate==='function';
test('native witnessed settlement preserves receipt order; reservation is durable and cross-epoch replay rolls back atomically',{skip:!native},t=>{
 const f=fixture(t),a=transaction(),b=transaction(),other=transaction(),p=f.batch('first',[a,b]);
 const plan=buildSettlementPlan(p);
 assert.equal(plan.state,'local-verified-not-submitted');
 assert.deepEqual(plan.entries.map(e=>e.transaction.messageHash),[a.approval.approvedMessageHash,b.approval.approvedMessageHash]);
 assert.deepEqual(plan.entries.map(e=>e.seq),[1,2]);
 const j=f.journal(),reserved=j.reserve(p);
 assert.equal(reserved.state,'local-reserved-not-submitted');assert.equal(reserved.planId,plan.planId);
 const reopened=f.journal(),record=reopened.lookup(plan.scopeHash);
 assert.equal(record.planId,plan.planId);assert.equal(record.entries.length,2);
 assert.equal(Object.hasOwn(record.entries[0],'transactionBase64'),false);
 assert.throws(()=>reopened.reserve(p),/Scope already reserved/);
 const p2=f.batch('second',[other,a]);
 assert.throws(()=>reopened.reserve(p2),/already reserved/);
 assert.equal(reopened.lookup(scopeFingerprint(p2.scope)),null);
 const p3=f.batch('third',[other]);assert.equal(reopened.reserve(p3).entries.length,1);
});
test('native settlement rejects incomplete openings, duplicates, absent independent approvals and insufficient witnesses',{skip:!native},t=>{
 const f=fixture(t),a=transaction(),b=transaction(),p=f.batch('first',[a,b]);
 assert.throws(()=>buildSettlementPlan({...p,openings:p.openings.slice(0,1)}),/Complete/);
 assert.throws(()=>buildSettlementPlan({...p,openings:[p.openings[0],p.openings[0]]}),/duplicate opening/);
 assert.throws(()=>buildSettlementPlan({...p,resolveApproval:()=>null}),/Missing independent/);
 assert.throws(()=>buildSettlementPlan({...p,votes:p.votes.slice(0,2)}),/Three/);
 assert.throws(()=>buildSettlementPlan(f.batch('duplicate',[a,a])),/Duplicate signed/);
});
