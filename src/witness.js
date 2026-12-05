import {DatabaseSync} from 'node:sqlite';
import * as c from 'node:crypto';
import {canonical,digest,keyFingerprint,scopeFingerprint} from './ticket.js';
import {verifyBatch} from './journal.js';
import {prepareGhostOrder,openReleasedOrder} from './execution.js';
const hex=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const supported=k=>k&&['ed25519','ml-dsa-65'].includes(k.asymmetricKeyType);
function policy(keys){
 if(!Array.isArray(keys)||keys.length!==4||keys.some(k=>!supported(k)||k.type!=='public'))throw Error('Exactly four supported public witness keys required');
 const entries=keys.map(k=>[keyFingerprint(k),k]).sort((a,b)=>a[0].localeCompare(b[0]));
 if(new Set(entries.map(e=>e[0])).size!==4)throw Error('Duplicate witness key');
 const id=digest(canonical(['QG/WITNESS-POLICY/1',3,...entries.map(e=>e[0])]));
 return {id,keys:new Map(entries)};
}
export function witnessAudience(keys){return policy(keys).id;}
function context(scope,transcript,authority,keys,now){
 const p=policy(keys);
 if(scope.audience!==p.id||p.keys.has(scope.authority))throw Error('Witness policy not bound to scope or overlaps authority');
 if(!transcript||scopeFingerprint(transcript.scope)!==scopeFingerprint(scope))throw Error('Wrong transcript scope');
 const b=transcript.batch;
 if(!Number.isSafeInteger(now)||!b||b.frozenAt>now)throw Error('Batch freeze not current');
 verifyBatch(scope,b,transcript.receipts,authority);
 return {p,scopeHash:scopeFingerprint(scope),commitment:digest(canonical(['QG/WITNESS-BATCH/1',b.scopeHash,b.count,b.root,b.frozenAt,b.signature]))};
}
function bytes(v){return canonical(['QG/WITNESS-VOTE/1',v.scopeHash,v.commitment,v.witness]);}
function checkVote(v,ctx){
 if(!v||!hex(v.witness)||v.scopeHash!==ctx.scopeHash||v.commitment!==ctx.commitment)throw Error('Vote does not bind batch');
 const key=ctx.p.keys.get(v.witness);
 if(!key)throw Error('Unrecognized witness');
 const n=key.asymmetricKeyType==='ed25519'?64:3309;
 if(typeof v.signature!=='string'||v.signature.length!==Math.ceil(n/3)*4)throw Error('Invalid witness signature');
 const sig=Buffer.from(v.signature,'base64');
 if(sig.length!==n||sig.toString('base64')!==v.signature||!c.verify(null,bytes(v),key,sig))throw Error('Invalid witness signature');
}
export function verifyWitnessQuorum({scope,transcript,authorityPublicKey,witnessPublicKeys,votes,now=Date.now()}){
 const ctx=context(scope,transcript,authorityPublicKey,witnessPublicKeys,now);
 if(!Array.isArray(votes)||votes.length<3||votes.length>4)throw Error('Three distinct witnesses required');
 const seen=new Set();
 for(const v of votes){checkVote(v,ctx);if(seen.has(v.witness))throw Error('Duplicate witness vote');seen.add(v.witness);}
 return Object.freeze({root:transcript.batch.root,commitment:ctx.commitment,scopeHash:ctx.scopeHash,witnessCount:seen.size});
}
/** Local durable sign-once witness. Independence and rollback resistance are deployment assumptions. */
export class GhostWitness{
 #db;#key;#id;#keys;#authority;#clock;
 constructor(path,{privateKey,witnessPublicKeys,authorityPublicKey,clock=Date.now}={}){
  if(!supported(privateKey)||privateKey.type!=='private'||!supported(authorityPublicKey)||authorityPublicKey.type!=='public'||typeof clock!=='function')throw Error('Invalid witness configuration');
  const p=policy(witnessPublicKeys);
  this.#id=keyFingerprint(privateKey);
  if(!p.keys.has(this.#id)||p.keys.has(keyFingerprint(authorityPublicKey)))throw Error('Invalid witness membership');
  this.#key=privateKey;this.#keys=[...witnessPublicKeys];this.#authority=authorityPublicKey;this.#clock=clock;
  this.#db=new DatabaseSync(path);
  try{this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS witness_votes (witness TEXT NOT NULL, scope_hash TEXT NOT NULL, commitment TEXT NOT NULL, vote TEXT NOT NULL, PRIMARY KEY(witness,scope_hash));');}
  catch(e){this.#db.close();throw e;}
 }
 vote(scope,transcript){
  const ctx=context(scope,transcript,this.#authority,this.#keys,this.#clock());
  this.#db.exec('BEGIN IMMEDIATE');
  try{
   const row=this.#db.prepare('SELECT commitment,vote FROM witness_votes WHERE witness=? AND scope_hash=?').get(this.#id,ctx.scopeHash);
   let vote;
   if(row){
    if(row.commitment!==ctx.commitment)throw Error('Conflicting batch: witness already voted');
    vote=JSON.parse(row.vote);checkVote(vote,ctx);
   }else{
    vote={scopeHash:ctx.scopeHash,commitment:ctx.commitment,witness:this.#id};
    vote.signature=c.sign(null,bytes(vote),this.#key).toString('base64');
    this.#db.prepare('INSERT INTO witness_votes VALUES (?,?,?,?)').run(this.#id,ctx.scopeHash,ctx.commitment,JSON.stringify(vote));
   }
   this.#db.exec('COMMIT');return vote;
  }catch(e){this.#db.exec('ROLLBACK');throw e;}
 }
 close(){this.#db.close();}
}

/** High-level research API: pinned scope and witness policy, no caller-supplied root shortcut. */
export function prepareWitnessedGhostOrder(payload,senderPrivateKey,{scope,witnessPublicKeys,...timing}={}){
 const pinned=Object.freeze({...scope}),keys=Object.freeze([...witnessPublicKeys]);
 if(pinned.audience!==witnessAudience(keys)||keys.some(k=>keyFingerprint(k)===pinned.authority))throw Error('Invalid pinned witness policy');
 const prepared=prepareGhostOrder(payload,senderPrivateKey,{scope:pinned,...timing});
 return Object.freeze({
  ticket:prepared.ticket,
  releaseOpening(proof){
   const result=verifyWitnessQuorum({...proof,scope:pinned,witnessPublicKeys:keys});
   return prepared.releaseOpening({...proof,scope:pinned,observedRoot:result.root});
  }
 });
}
export function openWitnessedOrder(ticket,senderPublicKey,release,proof){
 const result=verifyWitnessQuorum(proof);
 return openReleasedOrder(ticket,senderPublicKey,release,{...proof,observedRoot:result.root});
}
