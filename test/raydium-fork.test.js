import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from 'node:crypto';
import {base58} from '../src/guard.js';
import {decodeAddress} from '../src/lookup.js';
import {guardRaydiumSwap,guardRaydiumStateSwap,INSTRUCTIONS_SYSVAR,RAYDIUM_CPMM,SPL_TOKEN} from '../src/raydium.js';
import {CPMM_AUTHORITY} from '../src/raydium-evidence.js';
import {DEMO_POOL,USDC,WSOL,CHALLENGE_INPUT,pubkey,poolRoles,syntheticTokenAccount,buildRaydiumFixtureSwap,mainnetReadOnly} from '../src/raydium-fork.js';
const key=n=>base58(Buffer.alloc(32,n));
const payer=c.generateKeyPairSync('ed25519');
const accounts={payer:pubkey(payer.publicKey),pool:DEMO_POOL,authority:CPMM_AUTHORITY,ammConfig:key(2),source:key(3),destination:key(4),inputVault:key(5),outputVault:key(6),inputTokenProgram:SPL_TOKEN,outputTokenProgram:SPL_TOKEN,inputMint:USDC,outputMint:WSOL,observation:key(7)};
test('fixture swap builds exact guarded USDC-to-WSOL instructions',()=>{
 const r=buildRaydiumFixtureSwap({payer,accounts,blockhash:key(8)});assert.equal(r.verified.amountIn,1000000n);assert.equal(r.verified.minimumOut,100000n);assert.equal(r.verified.priorityFeeLamports,0n);assert.ok(r.bytes.length<=1232);
 const neg=buildRaydiumFixtureSwap({payer,accounts,blockhash:key(8),minimumOut:0xffffffffffffffffn});assert.equal(neg.verified.minimumOut,0xffffffffffffffffn);assert.throws(()=>buildRaydiumFixtureSwap({payer,accounts:{...accounts,payer:key(9)},blockhash:key(8)}),/scope/);
});
test('synthetic classic token accounts encode exact balance and native reserve',()=>{
 const a=syntheticTokenAccount(USDC,accounts.payer,10000000n),b=Buffer.from(a.data[0],'base64');assert.equal(b.length,165);assert.equal(b.readBigUInt64LE(64),10000000n);assert.equal(b.readUInt32LE(109),0);
 const w=syntheticTokenAccount(WSOL,accounts.payer,7n),d=Buffer.from(w.data[0],'base64');assert.equal(d.readUInt32LE(109),1);assert.equal(w.lamports,Number(d.readBigUInt64LE(113))+7);assert.throws(()=>syntheticTokenAccount(USDC,accounts.payer,10000001n));
});
test('public pool roles are bound to exact program and mint direction',()=>{
 const b=Buffer.alloc(637);c.createHash('sha256').update('account:PoolState').digest().copy(b,0,0,8);for(const [o,k] of [[8,accounts.ammConfig],[72,accounts.outputVault],[104,accounts.inputVault],[168,WSOL],[200,USDC],[232,SPL_TOKEN],[264,SPL_TOKEN],[296,accounts.observation]])decodeAddress(k).copy(b,o);b[328]=253;
 const a={owner:RAYDIUM_CPMM,executable:false,data:[b.toString('base64'),'base64']};assert.equal(poolRoles(a).inputVault,accounts.inputVault);assert.throws(()=>poolRoles({...a,owner:SPL_TOKEN}));b[329]=4;assert.throws(()=>poolRoles({...a,data:[b.toString('base64'),'base64']}));
});
test('public snapshot adapter refuses transaction submission before transport',async()=>{
 let calls=0;const rpc=mainnetReadOnly({transport:async(url,opts)=>{calls++;assert.equal(url,'https://api.mainnet-beta.solana.com');assert.equal(opts.redirect,'error');const p=JSON.parse(opts.body);return new Response(JSON.stringify({jsonrpc:'2.0',id:p.id,result:'fixture'}));}});assert.equal(await rpc('getGenesisHash'),'fixture');await assert.rejects(rpc('sendTransaction',[]),/read-only/);assert.equal(calls,1);
});

test('explicit local competitor fixture has fixed bounded synthetic input; default remains unchanged',()=>{
 const r=buildRaydiumFixtureSwap({payer,accounts,blockhash:key(8),challenge:true});assert.equal(r.verified.amountIn,CHALLENGE_INPUT);assert.equal(r.policy.amountIn,1000000000n);assert.equal(buildRaydiumFixtureSwap({payer,accounts,blockhash:key(8)}).verified.amountIn,1000000n);
 const a=syntheticTokenAccount(USDC,accounts.payer,CHALLENGE_INPUT,{challenge:true});assert.equal(Buffer.from(a.data[0],'base64').readBigUInt64LE(64),CHALLENGE_INPUT);assert.throws(()=>syntheticTokenAccount(USDC,accounts.payer,CHALLENGE_INPUT));assert.throws(()=>syntheticTokenAccount(USDC,accounts.payer,CHALLENGE_INPUT+1n,{challenge:true}));assert.throws(()=>syntheticTokenAccount(WSOL,accounts.payer,CHALLENGE_INPUT,{challenge:true}));
});

test('guarded fixture explicitly binds root, program and account sequence; default rejects',()=>{
 const stateGuard={programId:key(19),root:'ab'.repeat(32)};
 const r=buildRaydiumFixtureSwap({payer,accounts,blockhash:key(8),stateGuard});
 assert.ok(r.bytes.length<=1232);assert.equal(r.verified.amountIn,1000000n);
 const ix=r.verified.transaction.decodedInstructions[2];
 assert.equal(ix.program,stateGuard.programId);assert.equal(ix.dataHex,stateGuard.root);
 assert.deepEqual(ix.accounts.map(a=>a.address),[accounts.ammConfig,accounts.pool,accounts.inputVault,accounts.outputVault,INSTRUCTIONS_SYSVAR]);
 assert.deepEqual(ix.accounts.map(a=>a.writable),[false,true,true,true,false]);
 assert.throws(()=>guardRaydiumSwap(r.bytes,r.approval,r.policy),/shape/);
 assert.throws(()=>guardRaydiumStateSwap(r.bytes,r.approval,{...r.policy,stateGuard:{...stateGuard,root:'cd'.repeat(32)}}),/assertion mismatch/);
 assert.throws(()=>guardRaydiumStateSwap(r.bytes,r.approval,{...r.policy,stateGuard:{...stateGuard,programId:key(20)}}),/assertion mismatch/);
 assert.throws(()=>guardRaydiumStateSwap(r.bytes,r.approval,{...r.policy,accounts:{...accounts,inputVault:accounts.outputVault,outputVault:accounts.inputVault}}),/assertion account mismatch/);
 const plain=buildRaydiumFixtureSwap({payer,accounts,blockhash:key(8)});
 assert.throws(()=>guardRaydiumStateSwap(plain.bytes,plain.approval,{...plain.policy,stateGuard}),/shape/);
});
