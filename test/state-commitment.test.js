import test from 'node:test';
import assert from 'node:assert/strict';
import {stateCommitment} from '../src/state-commitment.js';
const rows=()=>Array.from({length:4},(_,i)=>({address:Buffer.alloc(32,i+1),owner:Buffer.alloc(32,i<2?8:9),lamports:100n+BigInt(i),data:Buffer.from([i,42])}));
test('state commitment is deterministic and binds all ordered account fields',()=>{
 const a=rows(),root=stateCommitment(a);assert.equal(root.length,32);assert.deepEqual(root,stateCommitment(rows()));
 for(const field of ['address','owner','lamports','data']){const b=rows();b[0][field]=field==='lamports'?101n:Buffer.alloc(field==='data'?2:32,77);assert.notDeepEqual(stateCommitment(b),root);}
 assert.notDeepEqual(stateCommitment([a[1],a[0],a[2],a[3]]),root);
});
test('invalid length, duplicate account, and invalid lamports fail closed',()=>{
 assert.throws(()=>stateCommitment(rows().slice(1)));const a=rows();a[1].address=a[0].address;assert.throws(()=>stateCommitment(a),/Duplicate/);
 const b=rows();b[0].lamports=-1n;assert.throws(()=>stateCommitment(b),/lamports/);const c=rows();c[0].data=Buffer.alloc(0);assert.throws(()=>stateCommitment(c),/data/);
});
