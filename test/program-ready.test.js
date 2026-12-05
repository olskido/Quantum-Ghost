import test from 'node:test';
import assert from 'node:assert/strict';
import {waitForRaydiumProbe} from '../src/program-ready.js';
const id='cpmm-fixture';
const pending={err:{InstructionError:[2,'UnsupportedProgramId']},logs:['Program '+id+' invoke [1]','Program is not deployed']};
const slippage={err:{InstructionError:[2,{Custom:6005}]},logs:[]};
function fixture(slots,probes){let t=0,si=0,pi=0;const calls=[];const opts={programId:id,clock:()=>t,pause:async ms=>{t+=ms;},buildNegative:blockhash=>({bytes:Buffer.from(blockhash)}),call:async(method,args)=>{calls.push([method,args]);if(method==='getSlot')return slots[Math.min(si++,slots.length-1)];if(method==='getLatestBlockhash')return {context:{slot:args[0].minContextSlot},value:{blockhash:'fixture'}};if(method==='simulateTransaction')return {value:probes[Math.min(pi++,probes.length-1)]};throw Error('Unexpected method');}};return {opts,calls};}
test('waits beyond genesis and retries only deployment-readiness error',async()=>{const f=fixture([0,8,9],[pending,slippage]);const r=await waitForRaydiumProbe(f.opts);assert.equal(r.timedOut,false);assert.deepEqual(r.probe,slippage);assert.equal(r.attempts,3);assert.equal(f.calls.filter(c=>c[0]==='simulateTransaction').length,2);assert.equal(f.calls.some(c=>c[0]==='sendTransaction'),false);});
test('unrelated instruction error fails without retry',async()=>{const failure={err:{InstructionError:[2,{Custom:1}]},logs:[]};const f=fixture([8],[failure]);assert.deepEqual((await waitForRaydiumProbe(f.opts)).probe,failure);assert.equal(f.calls.length,3);});
test('persistent unavailable program times out without broadcast',async()=>{const f=fixture([8],[pending]);const r=await waitForRaydiumProbe({...f.opts,timeoutMs:1500});assert.equal(r.timedOut,true);assert.deepEqual(r.probe,pending);assert.equal(r.attempts,2);});
test('unsupported program without explicit deployment log is not retried',async()=>{const failure={err:{InstructionError:[2,'UnsupportedProgramId']},logs:[]};const f=fixture([8],[failure]);assert.equal((await waitForRaydiumProbe(f.opts)).attempts,1);});
