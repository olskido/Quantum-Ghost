import test from 'node:test';
import assert from 'node:assert/strict';
import {plaintextCommitment,createTicket,verifyTicket,keyFingerprint} from '../src/ticket.js';
import {generateKeyPairSync} from 'node:crypto';
test('F-1 commitment binds exact salt and arbitrary payload bytes',()=>{
 const salt=Buffer.alloc(32,1),payload=Buffer.from('order A');
 const a=plaintextCommitment(payload,salt);
 assert.equal(a,'0177f2c9344535b26c2e9ab589125714a573d7b15272a93686806028936ae76f');
 assert.notEqual(a,plaintextCommitment(Buffer.from('order B'),salt));
 assert.notEqual(a,plaintextCommitment(payload,Buffer.alloc(32,2)));
 for(const bad of [Buffer.alloc(0),Buffer.alloc(31),Buffer.alloc(33)])assert.throws(()=>plaintextCommitment(payload,bad));
 assert.throws(()=>plaintextCommitment(Buffer.alloc(16385),salt));
});
test('F-1 signed v2 ticket requires commitment, rejects edits and refuses legacy wire format',()=>{
 const {publicKey,privateKey}=generateKeyPairSync('ed25519');
 const scope={network:'localnet',audience:'a'.repeat(64),authority:keyFingerprint(publicKey),epoch:'test',cutoff:2000,maxOrders:1};
 const envelope={suite:'QG1/ML-KEM-768/HKDF-SHA256/AES-256-GCM',kid:'b'.repeat(64),kem:Buffer.alloc(1088,1).toString('base64'),iv:Buffer.alloc(12,2).toString('base64'),ciphertext:'Aw==',tag:Buffer.alloc(16,4).toString('base64')};
 const opts={scope,issuedAt:1000,expiresAt:3000};
 assert.throws(()=>createTicket(envelope,privateKey,opts));
 const ticket=createTicket(envelope,privateKey,{...opts,plaintextCommitment:plaintextCommitment(Buffer.from('order A'),Buffer.alloc(32,1))});
 assert.equal(ticket.header.version,2);
 assert.match(verifyTicket(ticket,publicKey,{scope,now:1000}),/^[a-f0-9]{64}$/);
 const changed=structuredClone(ticket);changed.header.plaintextCommitment='a'.repeat(64);assert.throws(()=>verifyTicket(changed,publicKey,{scope,now:1000}),/signature/);
 changed.header.version=1;delete changed.header.plaintextCommitment;assert.throws(()=>verifyTicket(changed,publicKey,{scope,now:1000}));
});
