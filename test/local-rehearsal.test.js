import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {base58} from '../src/guard.js';
import {LOCAL_RPC,validateLocalGenesis,localRpc,buildLocalTransfer,verifyLedgerTransfer,rehearseLocal} from '../src/local-rehearsal.js';
const genesis=base58(Buffer.alloc(32,8));
test('local rehearsal rejects public genesis, mismatched genesis and execution without opt-in',async()=>{
 validateLocalGenesis(genesis,genesis);
 for(const g of ['5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d','EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG','4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpjk2NsNY'])assert.throws(()=>validateLocalGenesis(g,g),/Public/);
 assert.throws(()=>validateLocalGenesis(genesis,base58(Buffer.alloc(32,9))),/mismatch/);
 await assert.rejects(rehearseLocal({call:async()=>{throw Error('Unexpected RPC');}}),/opt-in/);
});
test('local RPC is confined to loopback, rejects redirects and mismatched acknowledgements',async()=>{
 let requests=0;const call=localRpc({transport:async(url,options)=>{requests++;assert.equal(url,LOCAL_RPC);assert.equal(options.redirect,'error');const r=JSON.parse(options.body);return new Response(JSON.stringify({jsonrpc:'2.0',id:r.id,result:genesis}));}});
 assert.equal(await call('getGenesisHash'),genesis);
 await assert.rejects(call('getAccountInfo'),/Unsupported/);assert.equal(requests,1);
 const bad=localRpc({transport:async()=>new Response(JSON.stringify({jsonrpc:'2.0',id:2,result:genesis}))});
 await assert.rejects(bad('getGenesisHash'),/rejected/);
});
test('fresh transfer is a valid signed message with exact amount, recipient and marker',()=>{
 const payer=c.generateKeyPairSync('ed25519'),recipient=c.generateKeyPairSync('ed25519');
 const a=buildLocalTransfer({payer,recipient,blockhash:genesis,lamports:10000000});
 assert.equal(a.tx.decodedInstructions.length,1);
 assert.equal(a.tx.decodedInstructions[0].program,'11111111111111111111111111111111');
 const data=Buffer.from(a.tx.decodedInstructions[0].dataHex,'hex');
 assert.equal(data.readUInt32LE(0),2);assert.equal(data.readBigUInt64LE(4),10000000n);
 assert.equal(a.tx.decodedInstructions[0].accounts[1].address,base58(recipient.publicKey.export({type:'spki',format:'der'}).subarray(-32)));
 assert.ok(a.tx.marker.startsWith('jitodontfront'));
 assert.throws(()=>buildLocalTransfer({payer,recipient,blockhash:genesis,lamports:10000001}),/amount/);
});
test('ledger evidence requires successful execution, exact signed bytes, fee and balance deltas',()=>{
 const bytes=Buffer.from('fixture'),options={bytes,fee:5000,amount:10000000};
 const record={slot:42,transaction:[bytes.toString('base64'),'base64'],meta:{err:null,fee:5000,preBalances:[1000000000,0,1,0],postBalances:[989995000,10000000,1,0]}};
 assert.deepEqual(verifyLedgerTransfer(record,options),{slot:42,feeLamports:5000,recipientDeltaLamports:10000000});
 for(const change of [{transaction:['bad','base64']},{meta:{...record.meta,err:'failed'}},{meta:{...record.meta,fee:4000}},{meta:{...record.meta,postBalances:[989995000,9999999,1,0]}}])assert.throws(()=>verifyLedgerTransfer({...record,...change},options));
});
