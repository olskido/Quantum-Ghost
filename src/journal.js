import {DatabaseSync} from 'node:sqlite';
import * as c from 'node:crypto';
import {canonical,digest,keyFingerprint,verifyTicket} from './ticket.js';

const ZERO='0'.repeat(64), hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const scopeBytes=s=>canonical(['QG/SCOPE/1',s.network,s.audience,s.epoch,s.cutoff,s.maxOrders,s.authority]);
function validateScope(s){
 if(!s||!['localnet','devnet','mainnet-beta'].includes(s.network)||!hex(s.audience)||typeof s.epoch!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(s.epoch)||!integer(s.cutoff)||!integer(s.maxOrders)||s.maxOrders<1||s.maxOrders>10000||!hex(s.authority))throw Error('Invalid journal scope');
}
function keyCheck(key,type){
 if(!key||key.type!==type||!['ed25519','ml-dsa-65'].includes(key.asymmetricKeyType))throw Error('Unsupported authority key');
}
function signature(key,bytes){return c.sign(null,bytes,key).toString('base64');}
function verifySignature(key,bytes,sig){
 keyCheck(key,'public');
 const len=key.asymmetricKeyType==='ed25519'?64:3309;
 if(typeof sig!=='string'||sig.length!==Math.ceil(len/3)*4)throw Error('Invalid authority signature');
 const b=Buffer.from(sig,'base64');
 if(b.length!==len||b.toString('base64')!==sig||!c.verify(null,bytes,key,b))throw Error('Invalid authority signature');
}
function receiptBytes(r){return canonical(['QG/RECEIPT/1',r.scopeHash,r.seq,r.prev,r.ticketId,r.sender,r.nonce,r.acceptedAt]);}
function receiptHash(r){return digest(canonical([digest(receiptBytes(r)),r.signature]));}
function batchBytes(b){return canonical(['QG/BATCH/1',b.scopeHash,b.count,b.root,b.frozenAt]);}
function checkReceipt(r,scopeHash,scope,key,seq,prev){
 if(!r||r.scopeHash!==scopeHash||r.seq!==seq||r.prev!==prev||!hex(r.ticketId)||!hex(r.sender)||!hex(r.nonce)||!integer(r.acceptedAt)||r.acceptedAt>=scope.cutoff)throw Error('Invalid receipt chain');
 verifySignature(key,receiptBytes(r),r.signature);
 return receiptHash(r);
}
/** Verify an authority-signed transcript. Does not prove inclusion of every submitted order. */
export function verifyBatch(scope,batch,receipts,authorityPublicKey,ownReceipt){
 validateScope(scope);keyCheck(authorityPublicKey,'public');
 if(keyFingerprint(authorityPublicKey)!==scope.authority)throw Error('Wrong authority');
 const scopeHash=digest(scopeBytes(scope));
 if(!batch||batch.scopeHash!==scopeHash||!Array.isArray(receipts)||receipts.length>scope.maxOrders||batch.count!==receipts.length||!integer(batch.frozenAt)||batch.frozenAt<scope.cutoff)throw Error('Invalid batch');
 verifySignature(authorityPublicKey,batchBytes(batch),batch.signature);
 let prev=ZERO;const seen=new Set();let previousTime=0;
 for(let i=0;i<receipts.length;i++){
  const r=receipts[i];
  prev=checkReceipt(r,scopeHash,scope,authorityPublicKey,i+1,prev);
  const id=r.sender+':'+r.nonce;
  if(seen.has(id)||r.acceptedAt<previousTime)throw Error('Invalid admission history');
  seen.add(id);previousTime=r.acceptedAt;
 }
 if(batch.root!==prev)throw Error('Batch root mismatch');
 if(ownReceipt!==undefined){
  if(!integer(ownReceipt.seq)||ownReceipt.seq<1||ownReceipt.seq>receipts.length||receiptHash(ownReceipt)!==receiptHash(receipts[ownReceipt.seq-1]))throw Error('Own receipt omitted or replaced');
 }
 return {verified:true,count:receipts.length,root:prev};
}
/** Single-operator, local research journal. Not a consensus or execution service. */
export class GhostJournal{
 #db;#scope;#scopeHash;#key;#pub;#resolve;#clock;
 constructor(path,{scope,authorityPrivateKey,resolveSender,clock=Date.now}={}){
  keyCheck(authorityPrivateKey,'private');validateScope(scope);
  if(scope.authority!==keyFingerprint(authorityPrivateKey)||typeof resolveSender!=='function'||typeof clock!=='function')throw Error('Invalid journal authority or resolver');
  this.#scope=Object.freeze({...scope});this.#scopeHash=digest(scopeBytes(this.#scope));this.#key=authorityPrivateKey;this.#pub=c.createPublicKey(authorityPrivateKey);this.#resolve=resolveSender;this.#clock=clock;
  this.#db=new DatabaseSync(path);
  try{
   this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK(id=1), scope_hash TEXT NOT NULL, frozen TEXT); CREATE TABLE IF NOT EXISTS orders (seq INTEGER PRIMARY KEY, sender TEXT NOT NULL, nonce TEXT NOT NULL, ticket_id TEXT NOT NULL UNIQUE, ticket TEXT NOT NULL, receipt TEXT NOT NULL, UNIQUE(sender,nonce));');
   this.#tx(()=>{
    const row=this.#db.prepare('SELECT scope_hash FROM meta WHERE id=1').get();
    if(!row)this.#db.prepare('INSERT INTO meta(id,scope_hash) VALUES(1,?)').run(this.#scopeHash);
    else if(row.scope_hash!==this.#scopeHash)throw Error('Journal scope changed');
   });
  }catch(e){this.#db.close();throw e;}
 }
 #tx(fn){this.#db.exec('BEGIN IMMEDIATE');try{const result=fn();this.#db.exec('COMMIT');return result;}catch(e){this.#db.exec('ROLLBACK');throw e;}}
 #now(){const n=this.#clock();if(!integer(n))throw Error('Invalid clock');return n;}
 admit(input){
  const ticket=structuredClone(input);
  return this.#tx(()=>{
   const now=this.#now(),scope=this.#scope;
   if(now>=scope.cutoff||this.#db.prepare('SELECT frozen FROM meta WHERE id=1').get().frozen)throw Error('Admission closed');
   const h=ticket?.header;
   if(!h||!hex(h.sender))throw Error('Invalid sender');
   const pub=this.#resolve(h.sender);
   if(!pub)throw Error('Unknown sender');
   const ticketId=verifyTicket(ticket,pub,{...scope,now});
   if(h.expiresAt<=scope.cutoff)throw Error('Ticket expires before reveal');
   if(this.#db.prepare('SELECT seq FROM orders WHERE sender=? AND nonce=?').get(h.sender,h.nonce))throw Error('Replay rejected');
   const last=this.#db.prepare('SELECT seq,receipt FROM orders ORDER BY seq DESC LIMIT 1').get();
   const previous=last?JSON.parse(last.receipt):null,seq=last?last.seq+1:1;
   if(seq>scope.maxOrders)throw Error('Batch capacity reached');
   if(previous&&now<previous.acceptedAt)throw Error('Clock moved backwards');
   const receipt={scopeHash:this.#scopeHash,seq,prev:previous?receiptHash(previous):ZERO,ticketId,sender:h.sender,nonce:h.nonce,acceptedAt:now};
   receipt.signature=signature(this.#key,receiptBytes(receipt));
   this.#db.prepare('INSERT INTO orders(seq,sender,nonce,ticket_id,ticket,receipt) VALUES(?,?,?,?,?,?)').run(seq,h.sender,h.nonce,ticketId,JSON.stringify(ticket),JSON.stringify(receipt));
   return receipt;
  });
 }
 getReceipt(sender,nonce){
  if(!hex(sender)||!hex(nonce))throw Error('Invalid receipt identity');
  const row=this.#db.prepare('SELECT receipt FROM orders WHERE sender=? AND nonce=?').get(sender,nonce);
  return row?JSON.parse(row.receipt):null;
 }
 freeze(){
  return this.#tx(()=>{
   const existing=this.#db.prepare('SELECT frozen FROM meta WHERE id=1').get().frozen;
   if(existing)return JSON.parse(existing);
   const now=this.#now();
   if(now<this.#scope.cutoff)throw Error('Cutoff not reached');
   const receipts=this.#db.prepare('SELECT receipt FROM orders ORDER BY seq').all().map(r=>JSON.parse(r.receipt));
   const batch={scopeHash:this.#scopeHash,count:receipts.length,root:receipts.length?receiptHash(receipts.at(-1)):ZERO,frozenAt:now};
   batch.signature=signature(this.#key,batchBytes(batch));
   verifyBatch(this.#scope,batch,receipts,this.#pub);
   this.#db.prepare('UPDATE meta SET frozen=? WHERE id=1').run(JSON.stringify(batch));
   return batch;
  });
 }
 transcript(){
  const stored=this.#db.prepare('SELECT frozen FROM meta WHERE id=1').get().frozen;
  if(!stored)throw Error('Batch not frozen');
  const batch=JSON.parse(stored),receipts=this.#db.prepare('SELECT receipt FROM orders ORDER BY seq').all().map(r=>JSON.parse(r.receipt));
  verifyBatch(this.#scope,batch,receipts,this.#pub);
  return {scope:{...this.#scope},batch,receipts};
 }
 frozenTickets(){
  const {receipts}=this.transcript();
  const rows=this.#db.prepare('SELECT ticket FROM orders ORDER BY seq').all();
  return rows.map((r,i)=>{
   const ticket=JSON.parse(r.ticket),pub=this.#resolve(ticket.header.sender);
   const id=verifyTicket(ticket,pub,{...this.#scope,now:receipts[i].acceptedAt});
   if(id!==receipts[i].ticketId)throw Error('Stored ticket mismatch');
   return ticket;
  });
 }
 close(){this.#db.close();}
}
