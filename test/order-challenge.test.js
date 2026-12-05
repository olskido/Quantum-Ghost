import test from 'node:test';
import assert from 'node:assert/strict';
import {readQuote,compareQuotes,submitLocalOnce} from '../src/order-challenge.js';
const owner='test-program';
test('quote reads exact raw token amount and rejects malformed results',()=>{
 const b=Buffer.alloc(165);b[108]=1;b.writeBigUInt64LE(123n,64);
 const q={err:null,accounts:[{owner,executable:false,data:[b.toString('base64'),'base64']}]};
 assert.equal(readQuote(q,owner),123n);assert.throws(()=>readQuote(q,'wrong'));assert.throws(()=>readQuote({...q,err:'failure'},owner));
});
test('adverse quote comparison uses integer arithmetic and rejects no movement',()=>{
 assert.deepEqual(compareQuotes(1000n,950n),{baselineOutputRaw:'1000',postCompetitionOutputRaw:'950',outputLossRaw:'50',outputLossBpsFloor:500});assert.throws(()=>compareQuotes(1000n,1000n));assert.throws(()=>compareQuotes(1000n,1100n));
});
function fixture(){const calls=[];const swap={verified:{transaction:{signature:'signature'}},msg:Buffer.from('message'),bytes:Buffer.from('wire'),approval:{},policy:{}};let now=0;const opts={swap,expectedGenesis:'local',assertLocal:(expected,actual)=>assert.equal(expected,actual),clock:()=>now,pause:async ms=>{now+=ms;},verify:()=>({feeLamports:5000,slot:21}),call:async(method)=>{calls.push(method);switch(method){case 'getGenesisHash':return 'local';case 'getFeeForMessage':return {value:5000};case 'simulateTransaction':return {value:{err:null}};case 'sendTransaction':return 'signature';case 'getSignatureStatuses':return {value:[{err:null,confirmationStatus:'finalized'}]};case 'getTransaction':return {meta:{err:null}};default:throw Error('unexpected');}}};return {calls,opts};}
test('competing local transaction is submitted once and requires finalized evidence',async()=>{const f=fixture();assert.equal((await submitLocalOnce(f.opts)).slot,21);assert.equal(f.calls.filter(m=>m==='sendTransaction').length,1);assert.equal(f.calls.at(-1),'getTransaction');});
test('mismatched genesis and failed simulation prevent any send',async()=>{for(const [method,result] of [['getGenesisHash','public'],['simulateTransaction',{value:{err:'failure'}}]]){const f=fixture(),call=f.opts.call;f.opts.call=async m=>{const r=await call(m);return m===method?result:r;};await assert.rejects(submitLocalOnce(f.opts));assert.equal(f.calls.includes('sendTransaction'),false);}});
