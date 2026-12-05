import * as c from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {base58,guard} from './guard.js';
import {decodeAddress} from './lookup.js';
import {keyFingerprint} from './ticket.js';
import {GhostJournal} from './journal.js';
import {GhostWitness,witnessAudience} from './witness.js';
import {prepareSettlementOrder,SettlementJournal} from './settlement.js';

export const LOCAL_RPC='http://127.0.0.1:8899';
const SYSTEM='11111111111111111111111111111111';
const MARKER='jitodontfront111111111111111111111111111111';
const PUBLIC_PREFIXES=['5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp','EtWTRABZaYq6iMfeYKouRu166VU2xqa1','4uhcVJyU9pJkvQyS88uRDiswHXSCkY3z'];
const ALLOWED=new Set(['getGenesisHash','getVersion','requestAirdrop','getSignatureStatuses','getLatestBlockhash','getFeeForMessage','simulateTransaction','sendTransaction','getTransaction']);
const safeNumber=n=>Number.isSafeInteger(n)&&n>=0;
function assert(ok,message){if(!ok)throw Error(message);}
export function validateLocalGenesis(expected,actual){
 decodeAddress(expected);
 assert(!PUBLIC_PREFIXES.some(p=>expected.startsWith(p)),'Public cluster refused');
 assert(expected===actual,'Local genesis mismatch');
}
export function localRpc({transport=globalThis.fetch}={}){
 let id=0;
 return async(method,params=[])=>{
  assert(ALLOWED.has(method),'Unsupported rehearsal RPC method');
  const requestId=++id;
  const response=await transport(LOCAL_RPC,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})});
  assert(response.ok,'Local RPC HTTP failure');
  const r=await response.json();
  assert(r.jsonrpc==='2.0'&&r.id===requestId&&!r.error&&Object.hasOwn(r,'result'),'Local RPC rejected '+method);
  return r.result;
 };
}
function pub(key){return key.export({type:'spki',format:'der'}).subarray(-32);}
export function buildLocalTransfer({payer,recipient,blockhash,lamports}){
 assert(safeNumber(lamports)&&lamports>0&&lamports<=10000000,'Invalid rehearsal amount');
 const payerKey=pub(payer.publicKey),recipientKey=pub(recipient.publicKey);
 const data=Buffer.alloc(12);data.writeUInt32LE(2);data.writeBigUInt64LE(BigInt(lamports),4);
 const msg=Buffer.concat([Buffer.from([1,0,2,4]),payerKey,recipientKey,decodeAddress(SYSTEM),decodeAddress(MARKER),decodeAddress(blockhash),Buffer.from([1,2,3,0,1,3,12]),data]);
 const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,payer.privateKey),msg]);
 const approval={approvedMessageHash:c.createHash('sha256').update(msg).digest('hex'),expectedFeePayer:base58(payerKey),allowedPrograms:[SYSTEM]};
 const tx=guard(bytes,approval);
 return {bytes,msg,approval,tx};
}
export function verifyLedgerTransfer(result,{bytes,fee,amount}){
 assert(result&&safeNumber(result.slot)&&result.meta&&result.meta.err===null,'Transaction not successfully finalized');
 assert(Array.isArray(result.transaction)&&result.transaction[1]==='base64'&&result.transaction[0]===Buffer.from(bytes).toString('base64'),'Finalized transaction bytes mismatch');
 const {preBalances:pre,postBalances:post,fee:actualFee}=result.meta;
 assert(safeNumber(fee)&&safeNumber(amount)&&amount>0&&actualFee===fee,'Unexpected transaction fee');
 assert(Array.isArray(pre)&&Array.isArray(post)&&pre.length===4&&post.length===4&&pre.every(safeNumber)&&post.every(safeNumber),'Invalid ledger balances');
 assert(pre[0]-post[0]===amount+fee&&post[1]-pre[1]===amount&&pre[2]===post[2]&&pre[3]===post[3],'Ledger balance delta mismatch');
 return {slot:result.slot,feeLamports:actualFee,recipientDeltaLamports:post[1]-pre[1]};
}
async function confirm(call,signature){
 const deadline=Date.now()+90000;
 while(Date.now()<deadline){
  const s=(await call('getSignatureStatuses',[[signature],{searchTransactionHistory:true}]))?.value?.[0];
  if(s){assert(s.err===null,'Local transaction failed');if(s.confirmationStatus==='finalized')return;}
  await sleep(500);
 }
 throw Error('Confirmation timeout; reconcile by signature, do not retry');
}
/** An explicit local-only, freshly funded single-transfer integration rehearsal.
 * Never uses existing keys, public RPCs, Jito or a DEX. No real-value transaction.
 */
export async function rehearseLocal({expectedGenesis,executeLocal=false,call=localRpc()}={}){
 assert(executeLocal===true,'Explicit local execution opt-in required');
 assert(typeof c.encapsulate==='function'&&typeof c.decapsulate==='function','Node 24 native post-quantum crypto required');
 validateLocalGenesis(expectedGenesis,await call('getGenesisHash'));
 const version=await call('getVersion');
 const payer=c.generateKeyPairSync('ed25519'),recipient=c.generateKeyPairSync('ed25519');
 const payerAddress=base58(pub(payer.publicKey));
 const fundingSignature=await call('requestAirdrop',[payerAddress,1000000000,{commitment:'finalized'}]);
 assert(typeof fundingSignature==='string'&&fundingSignature.length>=64,'Invalid airdrop acknowledgement');
 await confirm(call,fundingSignature);
 const latest=(await call('getLatestBlockhash',[{commitment:'finalized'}]))?.value;
 const amount=10000000,transfer=buildLocalTransfer({payer,recipient,blockhash:latest?.blockhash,lamports:amount});
 const fee=(await call('getFeeForMessage',[transfer.msg.toString('base64'),{commitment:'confirmed'}]))?.value;
 assert(safeNumber(fee)&&fee<=1000000,'Unapproved local fee');
 const resources=[];
 try{
  const sender=c.generateKeyPairSync('ml-dsa-65'),authority=c.generateKeyPairSync('ml-dsa-65');
  const keys=Array.from({length:4},()=>c.generateKeyPairSync('ml-dsa-65')),pubs=keys.map(k=>k.publicKey);
  const senderId=keyFingerprint(sender.publicKey);
  const issuedAt=Date.now(),scope={network:'localnet',audience:witnessAudience(pubs),epoch:c.randomBytes(16).toString('hex'),cutoff:issuedAt+4000,maxOrders:1,authority:keyFingerprint(authority.publicKey)};
  const resolveSender=id=>id===senderId?sender.publicKey:null;
  const journal=new GhostJournal(':memory:',{scope,authorityPrivateKey:authority.privateKey,resolveSender});resources.push(journal);
  const order=prepareSettlementOrder(transfer.bytes,transfer.approval,sender.privateKey,{scope,witnessPublicKeys:pubs,issuedAt,expiresAt:issuedAt+60000});
  const receipt=journal.admit(order.ticket);
  await sleep(Math.max(0,scope.cutoff-Date.now())+5);
  journal.freeze();const transcript=journal.transcript();
  const votes=keys.slice(0,3).map(k=>{const w=new GhostWitness(':memory:',{privateKey:k.privateKey,witnessPublicKeys:pubs,authorityPublicKey:authority.publicKey});resources.push(w);return w.vote(scope,transcript);});
  const proof={scope,transcript,authorityPublicKey:authority.publicKey,witnessPublicKeys:pubs,votes,receipt};
  const release=order.releaseOpening(proof);
  const settlement=new SettlementJournal(':memory:');resources.push(settlement);
  const plan=settlement.reserve({...proof,openings:[{ticket:order.ticket,release}],resolveSender,resolveApproval:(id,ticket)=>id===senderId&&ticket===receipt.ticketId?transfer.approval:null});
  const entry=plan.entries[0],encoded=entry.transactionBase64;
  assert(plan.entries.length===1&&encoded===transfer.bytes.toString('base64'),'Unexpected settlement plan');
  const sim=(await call('simulateTransaction',[encoded,{encoding:'base64',sigVerify:true,replaceRecentBlockhash:false,commitment:'confirmed'}]))?.value;
  assert(sim&&sim.err===null,'Local validator simulation failed');
  validateLocalGenesis(expectedGenesis,await call('getGenesisHash'));
  const signature=entry.transaction.signature;
  try{
   const ack=await call('sendTransaction',[encoded,{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0}]);
   assert(ack===signature,'Unexpected transaction acknowledgement');
   await confirm(call,signature);
   const record=await call('getTransaction',[signature,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);
   const evidence=verifyLedgerTransfer(record,{bytes:transfer.bytes,fee,amount});
   return {state:'local-validator-finalized',genesis:expectedGenesis,validatorVersion:version?.['solana-core']??null,signature,planId:plan.planId,simulationUnits:sim.unitsConsumed??null,...evidence,realFunds:false,mevProtectionDemonstrated:false};
  }catch{throw Error('Local execution outcome unknown or failed verification; reconcile signature '+signature+'; no retry performed');}
 }finally{for(const r of resources.reverse())r.close();}
}
