import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {base58,inspectSignedTransaction,guard,submitProtected,generateSealKeyPair,sealOrder,openOrder,JITO_ENDPOINT} from '../src/index.js';
const alphabet='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function decode58(s){let n=0n;for(const a of s)n=n*58n+BigInt(alphabet.indexOf(a));const hex=n.toString(16);const raw=n?Buffer.from(hex.length%2?'0'+hex:hex,'hex'):Buffer.alloc(0);return Buffer.concat([Buffer.alloc(s.match(/^1*/)[0].length),raw]);}
const marker=decode58('jitodontfront111111111111111111111111111111');
function fixture({withMarker=true,v0=false,lookup=false,referenced=true,writable=false}={}){
  const {publicKey,privateKey}=c.generateKeyPairSync('ed25519');
  const payer=publicKey.export({format:'der',type:'spki'}).subarray(-32);
  const program=Buffer.alloc(32,9),keys=[payer,program,...(withMarker?[marker]:[])];
  assert.equal(marker.length,32);
  const accounts=withMarker&&referenced?[0,2]:[0];
  // Writable-marker case puts the marker before the read-only program in a separate fixture.
  if(writable&&withMarker){keys[1]=marker;keys[2]=program;accounts[1]=1;}
  const msg=Buffer.concat([...(v0?[Buffer.from([128])]:[]),Buffer.from([1,0,writable?1:keys.length-1,keys.length]),...keys,Buffer.alloc(32,5),Buffer.from([1,writable?2:1,accounts.length,...accounts,1,7]),...(v0?[Buffer.from([lookup?1:0])]:[])]);
  const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,privateKey),msg]);
  return {bytes,options:{approvedMessageHash:c.createHash('sha256').update(msg).digest('hex'),expectedFeePayer:base58(payer),allowedPrograms:[base58(program)]}};
}
test('signed legacy and v0 transactions pass exact approval and marker checks',()=>{for(const v0 of [false,true]){const f=fixture({v0});assert.ok(guard(f.bytes,f.options).marker.startsWith('jitodontfront'));}});
test('mutated signed message fails signature verification',()=>{const f=fixture();f.bytes[f.bytes.length-1]^=1;assert.throws(()=>inspectSignedTransaction(f.bytes),/signature/);});
test('missing, unused or writable marker fails closed',()=>{for(const opt of [{withMarker:false},{referenced:false},{writable:true}]){const f=fixture(opt);assert.throws(()=>guard(f.bytes,f.options),/marker/);}});
test('unapproved message, payer and program rejected',()=>{const f=fixture();for(const patch of [{approvedMessageHash:'0'.repeat(64)},{expectedFeePayer:'wrong'},{allowedPrograms:['wrong']}])assert.throws(()=>guard(f.bytes,{...f.options,...patch}));});
test('unresolved lookup tables, oversized and trailing data rejected',()=>{assert.throws(()=>inspectSignedTransaction(fixture({v0:true,lookup:true}).bytes),/lookup/);assert.throws(()=>inspectSignedTransaction(Buffer.alloc(1233)));assert.throws(()=>inspectSignedTransaction(Buffer.concat([fixture().bytes,Buffer.from([0])])));});
test('mainnet submission disabled by default',async()=>{const f=fixture();let calls=0;await assert.rejects(submitProtected(f.bytes,{...f.options,transport:async()=>{calls++;}}),/opt-in/);assert.equal(calls,0);});
test('relay calls exact endpoint once and acknowledges without claiming settlement',async()=>{const f=fixture();const sig=guard(f.bytes,f.options).signature;let calls=0;const result=await submitProtected(f.bytes,{...f.options,allowMainnet:true,transport:async(url,req)=>{calls++;assert.equal(url,JITO_ENDPOINT);assert.equal(req.redirect,'error');assert.equal(JSON.parse(req.body).params[0],f.bytes.toString('base64'));return new Response(JSON.stringify({jsonrpc:'2.0',id:1,result:sig}),{headers:{'x-bundle-id':'mock-bundle'}});}});assert.equal(calls,1);assert.equal(result.state,'acknowledged-not-confirmed');});
test('timeout or mismatched signature requires reconciliation, never auto-retries',async()=>{const f=fixture();for(const failure of ['throw','wrong']){let calls=0;const r=await submitProtected(f.bytes,{...f.options,allowMainnet:true,transport:async()=>{calls++;if(failure==='throw')throw Error('timeout');return new Response(JSON.stringify({jsonrpc:'2.0',id:1,result:'bad'}));}});assert.equal(calls,1);assert.equal(r.state,'unknown-reconcile-before-retry');}});
const pq=typeof c.encapsulate==='function'&&typeof c.decapsulate==='function';
test('ML-KEM round trip, randomized envelopes and authenticated tamper rejection',{skip:!pq},()=>{const {publicKey,privateKey}=generateSealKeyPair();const msg=Buffer.from('private order');const a=sealOrder(msg,publicKey),b=sealOrder(msg,publicKey);assert.notEqual(a.kem,b.kem);assert.deepEqual(openOrder(a,privateKey),msg);const tag=Buffer.from(a.tag,'base64');tag[0]^=1;assert.throws(()=>openOrder({...a,tag:tag.toString('base64')},privateKey));assert.throws(()=>openOrder(a,generateSealKeyPair().privateKey));assert.throws(()=>sealOrder(Buffer.alloc(16385),publicKey));});
test('no cryptographic downgrade on older Node',{skip:pq},()=>assert.throws(()=>generateSealKeyPair(),/no downgrade/));
