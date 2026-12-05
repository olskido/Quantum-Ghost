import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyReservedQuote} from '../src/quote-status.js';
test('classifies reserved quote failures without authorizing retries',()=>{
 assert.equal(classifyReservedQuote({err:null}),'success');
 assert.equal(classifyReservedQuote({err:'BlockhashNotFound'}),'blockhash-unavailable');
 assert.equal(classifyReservedQuote({err:{InstructionError:[2,{Custom:6005}]}}),'minimum-output-rejected');
 assert.equal(classifyReservedQuote({err:{InstructionError:[1,{Custom:6005}]}}),'unexpected-error');
 assert.equal(classifyReservedQuote({err:{InstructionError:[2,'UnsupportedProgramId']}}),'unexpected-error');
 assert.equal(classifyReservedQuote({}),'invalid-response');
 assert.equal(classifyReservedQuote(null),'invalid-response');
});
