import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTicket,keyFingerprint,plaintextCommitment} from '../src/ticket.js';
import {generateSealKeyPair,sealOrder} from '../src/seal.js';
import {GhostJournal} from '../src/journal.js';
import {GhostWitness,witnessAudience,verifyWitnessQuorum,prepareWitnessedGhostOrder,openWitnessedOrder} from '../src/witness.js';

function fixture(t,algorithm='ed25519'){
 const sender=c.generateKeyPairSync(algorithm),authority=c.generateKeyPairSync(algorithm);
 const keys=Array.from({length:4},()=>c.generateKeyPairSync(algorithm)),pubs=keys.map(k=>k.publicKey);
 const scope={network:'localnet',audience:witnessAudience(pubs),epoch:'witness-test',cutoff:1001000,maxOrders:4,authority:keyFingerprint(authority.publicKey)};
 let now=1000000;
 const dir=mkdtempSync(join(tmpdir(),'qg-witness-'));
 const journals=[],witnesses=[];
 t.after(()=>{for(const j of journals)j.close();for(const w of witnesses)w.close();rmSync(dir,{recursive:true,force:true});});
 const envelope={suite:'QG1/ML-KEM-768/HKDF-SHA256/AES-256-GCM',kid:'a'.repeat(64),kem:Buffer.alloc(1088,1).toString('base64'),iv:Buffer.alloc(12,2).toString('base64'),ciphertext:'Aw==',tag:Buffer.alloc(16,4).toString('base64')};
 const ticket=()=>createTicket(envelope,sender.privateKey,{scope,issuedAt:1000000,expiresAt:1005000,plaintextCommitment:'c'.repeat(64)});
 const journal=()=>{const j=new GhostJournal(':memory:',{scope,authorityPrivateKey:authority.privateKey,resolveSender:()=>sender.publicKey,clock:()=>now});journals.push(j);return j;};
 const witness=(i,filename='w'+i)=>{const w=new GhostWitness(join(dir,filename+'.sqlite'),{privateKey:keys[i].privateKey,witnessPublicKeys:pubs,authorityPublicKey:authority.publicKey,clock:()=>now});witnesses.push(w);return w;};
 const proof=transcript=>({scope,transcript,authorityPublicKey:authority.publicKey,witnessPublicKeys:pubs,now});
 return {sender,authority,keys,pubs,scope,ticket,journal,witness,proof,freeze:()=>{now=scope.cutoff;}};
}
test('pinned 3-of-4 quorum accepts distinct votes and rejects insufficient, duplicate or forged votes',t=>{
 const f=fixture(t),j=f.journal();j.admit(f.ticket());f.freeze();j.freeze();
 const tr=j.transcript(),votes=[0,1,2].map(i=>f.witness(i).vote(f.scope,tr)),proof=f.proof(tr);
 assert.equal(verifyWitnessQuorum({...proof,votes}).witnessCount,3);
 assert.throws(()=>verifyWitnessQuorum({...proof,votes:votes.slice(0,2)}),/Three/);
 assert.throws(()=>verifyWitnessQuorum({...proof,votes:[votes[0],votes[0],votes[1]]}),/Duplicate/);
 assert.throws(()=>verifyWitnessQuorum({...proof,votes:[votes[0],votes[1],{...votes[2],signature:Buffer.alloc(64).toString('base64')}]}),/signature/);
 assert.throws(()=>verifyWitnessQuorum({...proof,witnessPublicKeys:[f.pubs[0],f.pubs[1],f.pubs[2],c.generateKeyPairSync('ed25519').publicKey],votes}),/policy/);
 assert.throws(()=>witnessAudience([f.pubs[0],f.pubs[0],f.pubs[1],f.pubs[2]]),/Duplicate/);
});
test('durable witness rejects coordinator equivocation even through a second database handle',t=>{
 const f=fixture(t),a=f.journal(),b=f.journal();
 a.admit(f.ticket());b.admit(f.ticket());f.freeze();a.freeze();b.freeze();
 const tr=a.transcript(),fork=b.transcript(),w=f.witness(0),vote=w.vote(f.scope,tr);
 const reopened=f.witness(0);
 assert.deepEqual(reopened.vote(f.scope,tr),vote);
 assert.throws(()=>reopened.vote(f.scope,fork),/Conflicting/);
 assert.throws(()=>verifyWitnessQuorum({...f.proof(fork),votes:[vote,f.witness(1).vote(f.scope,tr),f.witness(2).vote(f.scope,tr)]}),/bind/);
});
test('premature witness and wrong authority are rejected',t=>{
 const f=fixture(t),j=f.journal(),w=f.witness(0);
 assert.throws(()=>w.vote(f.scope,{scope:f.scope,batch:{frozenAt:f.scope.cutoff}}),/current/);
 f.freeze();j.freeze();
 assert.throws(()=>verifyWitnessQuorum({...f.proof(j.transcript()),authorityPublicKey:f.pubs[0],votes:[]}),/authority/);
});
test('native ML-KEM opening requires ML-DSA witness quorum',{skip:typeof c.encapsulate!=='function'},t=>{
 const f=fixture(t,'ml-dsa-65'),j=f.journal(),payload=Buffer.from('local-only fixture');
 const order=prepareWitnessedGhostOrder(payload,f.sender.privateKey,{scope:f.scope,witnessPublicKeys:f.pubs,issuedAt:1000000,expiresAt:1005000});
 const receipt=j.admit(order.ticket);f.freeze();j.freeze();
 const transcript=j.transcript(),votes=[0,1,2].map(i=>f.witness(i).vote(f.scope,transcript));
 const proof={...f.proof(transcript),receipt,votes};
 assert.throws(()=>order.releaseOpening({...proof,votes:[]}),/Three/);
 assert.throws(()=>order.releaseOpening({...proof,votes:votes.slice(0,2),observedRoot:transcript.batch.root}),/Three/);
 const release=order.releaseOpening(proof);
 assert.deepEqual(openWitnessedOrder(order.ticket,f.sender.publicKey,release,proof),payload);
 assert.throws(()=>openWitnessedOrder(order.ticket,f.sender.publicKey,{...release,salt:'00'.repeat(32)},proof),/Plaintext commitment mismatch/);
});

test('F-1: valid encrypted opening with different signed plaintext commitment is rejected after a real ML-DSA quorum',{skip:typeof c.encapsulate!=='function'},t=>{
 const f=fixture(t,'ml-dsa-65'),j=f.journal(),{publicKey,privateKey}=generateSealKeyPair();
 const salt=c.randomBytes(32),actual=Buffer.from('different plaintext'),committed=Buffer.from('committed plaintext');
 const ticket=createTicket(sealOrder(actual,publicKey),f.sender.privateKey,{scope:f.scope,issuedAt:1000000,expiresAt:1005000,plaintextCommitment:plaintextCommitment(committed,salt)});
 const receipt=j.admit(ticket);f.freeze();j.freeze();
 const transcript=j.transcript(),votes=[0,1,2].map(i=>f.witness(i).vote(f.scope,transcript));
 const proof={...f.proof(transcript),receipt,votes};
 const der=privateKey.export({type:'pkcs8',format:'der'});
 try{
  const release={ticketId:receipt.ticketId,root:transcript.batch.root,opening:der.toString('base64'),salt:salt.toString('hex')};
  assert.equal(verifyWitnessQuorum(proof).witnessCount,3);
  assert.throws(()=>openWitnessedOrder(ticket,f.sender.publicKey,release,proof),/Plaintext commitment mismatch/);
 }finally{der.fill(0);}
});
