import test from 'node:test';
import assert from 'node:assert/strict';
import {selectActivePool,discoverActivePool,DISCOVERY_URL} from '../src/pool-discovery.js';
const CPMM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C',TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const row=(id,volume=100000)=>({id:id.repeat(32),programId:CPMM,mintA:{address:'A'.repeat(32),programId:TOKEN},mintB:{address:'B'.repeat(32),programId:TOKEN},day:{volume},tvl:10000});
const payload=rows=>({success:true,data:{data:rows}});
test('selects highest reported volume compatible pool, excludes demo and unsupported programs',()=>{
 const rows=[row('C',200000),row('D',300000),{...row('E',900000),programId:'other'},{...row('F',800000),mintA:{address:'A'.repeat(32),programId:'other'}},row('G',50000)];
 assert.equal(selectActivePool(payload(rows)).pool,'D'.repeat(32));assert.equal(selectActivePool(payload(rows),{exclude:'D'.repeat(32)}).pool,'C'.repeat(32));assert.equal(rows[0].id,'C'.repeat(32));
});
test('fails closed for absent, malformed, or insufficient candidates',()=>{
 for(const x of [null,{success:false},payload([]),payload([row('C',99999)]),payload([{...row('C'),tvl:9999}]),payload([row('0')])])assert.throws(()=>selectActivePool(x));
});
test('directory uses fixed GET without redirect and refuses HTTP errors',async()=>{
 const got=await discoverActivePool({transport:async(url,options)=>{assert.equal(url,DISCOVERY_URL);assert.equal(options.method,'GET');assert.equal(options.redirect,'error');return new Response(JSON.stringify(payload([row('C')])));}});assert.equal(got.pool,'C'.repeat(32));
 await assert.rejects(discoverActivePool({transport:async()=>new Response('',{status:429})}),/HTTP/);
});
