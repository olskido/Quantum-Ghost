import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeTimings,summarizeStateSurvival,summarizeAdmissionBudgets} from '../src/benchmark-stats.js';
test('nearest-rank timings are deterministic and input is not mutated',()=>{
 const a=[5,1,3,2,4];assert.deepEqual(summarizeTimings(a),{count:5,minMs:1,p50Ms:3,p95Ms:5,maxMs:5,meanMs:3});assert.deepEqual(a,[5,1,3,2,4]);
 for(const x of [[],[NaN],[Infinity],[-1]])assert.throws(()=>summarizeTimings(x));
});
const a='a'.repeat(64),b='b'.repeat(64);
test('survival counts intermediate changes and excludes duplicate slot observations',()=>{
 const s=[{elapsedMs:0,slot:1,root:a},{elapsedMs:1000,slot:1,root:a},{elapsedMs:2000,slot:2,root:b},{elapsedMs:4000,slot:3,root:a},{elapsedMs:6000,slot:4,root:a}];
 const r=summarizeStateSurvival(s,[2000,4000,8000],0);
 assert.equal(r.distinctFinalizedSlots,4);assert.equal(r.rootChangesObserved,2);
 assert.deepEqual(r.windows,[{horizonMs:2000,eligible:3,allObservedEqual:1,observedSurvivalPct:33.333},{horizonMs:4000,eligible:2,allObservedEqual:0,observedSurvivalPct:0},{horizonMs:8000,eligible:0,allObservedEqual:0,observedSurvivalPct:null}]);
});
test('inconsistent or unordered finalized snapshots fail closed',()=>{
 const s={elapsedMs:0,slot:1,root:a};for(const p of [{elapsedMs:1,slot:1,root:b},{elapsedMs:1,slot:0,root:a},{elapsedMs:0,slot:2,root:a},{elapsedMs:1,slot:2,root:'bad'}])assert.throws(()=>summarizeStateSurvival([s,p]));
 assert.equal(summarizeStateSurvival([s,{elapsedMs:10000,slot:2,root:a}],[2000],100).windows[0].eligible,0);
});
test('admission budget comparisons treat the exact cutoff as closed',()=>{
 const r=summarizeAdmissionBudgets([999,1000,1500,4000]);
 assert.deepEqual(r.budgets,[{budgetMs:1000,within:1,missed:3,withinPct:25},{budgetMs:2000,within:3,missed:1,withinPct:75},{budgetMs:4000,within:3,missed:1,withinPct:75}]);
 assert.throws(()=>summarizeAdmissionBudgets([1],[0]));assert.throws(()=>summarizeAdmissionBudgets([]));
});
