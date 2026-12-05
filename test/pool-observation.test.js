import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {base58} from '../src/guard.js';
import {decodeAddress} from '../src/lookup.js';
import {RAYDIUM_CPMM,SPL_TOKEN} from '../src/raydium.js';
import {readOnlyPoolRoles} from '../src/pool-observation.js';
const key=n=>base58(Buffer.alloc(32,n));
const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',WSOL='So11111111111111111111111111111111111111112';
function fixture(m0=key(5),m1=key(6)){
 const b=Buffer.alloc(637);createHash('sha256').update('account:PoolState').digest().copy(b,0,0,8);
 for(const [o,k] of [[8,key(2)],[72,key(3)],[104,key(4)],[168,m0],[200,m1],[232,SPL_TOKEN],[264,SPL_TOKEN],[296,key(7)]])decodeAddress(k).copy(b,o);
 b[328]=253;
 return {owner:RAYDIUM_CPMM,executable:false,data:[b.toString('base64'),'base64']};
}
test('read-only observer accepts classic CPMM pairs and preserves historic USDC/wSOL direction',()=>{
 const x=readOnlyPoolRoles(fixture(),key(8));assert.equal(x.pool,key(8));assert.equal(x.inputMint,key(5));assert.equal(x.outputVault,key(4));
 const r=readOnlyPoolRoles(fixture(WSOL,USDC),key(8));assert.equal(r.inputMint,USDC);assert.equal(r.inputVault,key(4));
});
test('read-only observer rejects wrong owner, malformed layout, duplicate roles and unsupported programs',()=>{
 const a=fixture();
 for(const bad of [{...a,owner:SPL_TOKEN},{...a,executable:true},{...a,data:['AA==','base64']},fixture(key(5),key(5))])assert.throws(()=>readOnlyPoolRoles(bad,key(8)));
 const b=Buffer.from(a.data[0],'base64');b[232]^=1;assert.throws(()=>readOnlyPoolRoles({...a,data:[b.toString('base64'),'base64']},key(8)));
 assert.throws(()=>readOnlyPoolRoles(a,key(2)),/roles/);
});
