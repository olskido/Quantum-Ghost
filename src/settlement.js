import {DatabaseSync} from 'node:sqlite';
import {guard,MAX_BYTES} from './guard.js';
import {prepareWitnessedGhostOrder,openWitnessedOrder,verifyWitnessQuorum} from './witness.js';
import {canonical,digest,scopeFingerprint} from './ticket.js';

const PREFIX=Buffer.from('QG/SOLANA-TX/1\0','ascii');
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
export const MAX_RESEARCH_BATCH=16;
function checkScope(scope){
 if(scope?.network!=='localnet'||scope.maxOrders>MAX_RESEARCH_BATCH)throw Error('Settlement research is restricted to bounded localnet batches');
 scopeFingerprint(scope);
}
/** Encode the exact independently approved, already-signed transaction. */
export function encodeSettlementPayload(input,approval){
 if(!(input instanceof Uint8Array))throw Error('Expected transaction bytes');
 const tx=Buffer.from(input);
 guard(tx,approval);
 return Buffer.concat([PREFIX,tx]);
}
export function decodeSettlementPayload(payload,approval){
 if(!(payload instanceof Uint8Array)||payload.length<=PREFIX.length||payload.length>PREFIX.length+MAX_BYTES)throw Error('Invalid settlement payload size');
 const bytes=Buffer.from(payload);
 if(!bytes.subarray(0,PREFIX.length).equals(PREFIX))throw Error('Invalid settlement payload domain');
 const tx=bytes.subarray(PREFIX.length);
 const checked=guard(tx,approval);
 return {transaction:checked,transactionBase64:tx.toString('base64')};
}
export function prepareSettlementOrder(input,approval,senderPrivateKey,options){
 checkScope(options?.scope);
 return prepareWitnessedGhostOrder(encodeSettlementPayload(input,approval),senderPrivateKey,options);
}
/** Full-batch verification. No partial fills, no network I/O, no broadcast. */
export function buildSettlementPlan({scope,transcript,authorityPublicKey,witnessPublicKeys,votes,openings,resolveSender,resolveApproval,now=Date.now()}={}){
 checkScope(scope);
 if(typeof resolveSender!=='function'||typeof resolveApproval!=='function')throw Error('Pinned sender and independent approval resolvers required');
 const proof={scope,transcript,authorityPublicKey,witnessPublicKeys,votes,now};
 const quorum=verifyWitnessQuorum(proof);
 const receipts=transcript.receipts;
 if(!receipts.length||receipts.length>MAX_RESEARCH_BATCH||!Array.isArray(openings)||openings.length!==receipts.length)throw Error('Complete nonempty batch openings required');
 const byId=new Map();
 for(const o of openings){
  const id=o?.release?.ticketId;
  if(!hex(id)||byId.has(id))throw Error('Invalid or duplicate opening');
  byId.set(id,o);
 }
 const entries=[],signatures=new Set(),messages=new Set();
 for(const receipt of receipts){
  const o=byId.get(receipt.ticketId);
  if(!o)throw Error('Missing committed opening');
  const sender=resolveSender(receipt.sender);
  if(!sender)throw Error('Unregistered sender');
  // Approval comes from trusted independent configuration, never from decrypted bytes.
  const approval=resolveApproval(receipt.sender,receipt.ticketId);
  if(!approval)throw Error('Missing independent transaction approval');
  const payload=openWitnessedOrder(o.ticket,sender,o.release,{...proof,receipt});
  const result=decodeSettlementPayload(payload,approval);
  const tx=result.transaction;
  if(signatures.has(tx.signature)||messages.has(tx.messageHash))throw Error('Duplicate signed transaction in batch');
  signatures.add(tx.signature);messages.add(tx.messageHash);
  entries.push(Object.freeze({seq:receipt.seq,ticketId:receipt.ticketId,sender:receipt.sender,...result}));
 }
 const id=digest(canonical(['QG/SETTLEMENT-PLAN/1',quorum.scopeHash,quorum.commitment,...entries.map(e=>[e.seq,e.ticketId,e.transaction.transactionHash])]));
 return Object.freeze({state:'local-verified-not-submitted',scopeHash:quorum.scopeHash,commitment:quorum.commitment,root:quorum.root,planId:id,entries:Object.freeze(entries)});
}
/** Atomically reserve a fully verified plan once, persisting only public identifiers.
 * Does not send, sign, confirm, or release funds. No retry/reset API.
 */
export class SettlementJournal{
 #db;
 constructor(path){
  this.#db=new DatabaseSync(path);
  try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS settlement_plans (scope_hash TEXT PRIMARY KEY, plan_id TEXT NOT NULL UNIQUE, commitment TEXT NOT NULL, count INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS settlement_transactions (signature TEXT PRIMARY KEY, message_hash TEXT NOT NULL UNIQUE, ticket_id TEXT NOT NULL UNIQUE, scope_hash TEXT NOT NULL REFERENCES settlement_plans(scope_hash), seq INTEGER NOT NULL, UNIQUE(scope_hash,seq));');}
  catch(e){this.#db.close();throw e;}
 }
 reserve(proof){
  const plan=buildSettlementPlan(proof);
  this.#db.exec('BEGIN IMMEDIATE');
  try{
   if(this.#db.prepare('SELECT plan_id FROM settlement_plans WHERE scope_hash=?').get(plan.scopeHash))throw Error('Scope already reserved');
   this.#db.prepare('INSERT INTO settlement_plans VALUES (?,?,?,?)').run(plan.scopeHash,plan.planId,plan.commitment,plan.entries.length);
   for(const entry of plan.entries){
    const tx=entry.transaction;
    if(this.#db.prepare('SELECT signature FROM settlement_transactions WHERE signature=? OR message_hash=? OR ticket_id=?').get(tx.signature,tx.messageHash,entry.ticketId))throw Error('Transaction or ticket already reserved');
    this.#db.prepare('INSERT INTO settlement_transactions VALUES (?,?,?,?,?)').run(tx.signature,tx.messageHash,entry.ticketId,plan.scopeHash,entry.seq);
   }
   this.#db.exec('COMMIT');
   return Object.freeze({...plan,state:'local-reserved-not-submitted'});
  }catch(e){this.#db.exec('ROLLBACK');throw e;}
 }
 lookup(scopeHash){
  if(!hex(scopeHash))throw Error('Invalid scope identifier');
  const p=this.#db.prepare('SELECT plan_id,commitment,count FROM settlement_plans WHERE scope_hash=?').get(scopeHash);
  if(!p)return null;
  const entries=this.#db.prepare('SELECT seq,signature,message_hash,ticket_id FROM settlement_transactions WHERE scope_hash=? ORDER BY seq').all(scopeHash);
  return {state:'local-reserved-not-submitted',scopeHash,planId:p.plan_id,commitment:p.commitment,count:p.count,entries};
 }
 close(){this.#db.close();}
}
