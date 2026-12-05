import {createPrivateKey,randomBytes} from 'node:crypto';
import {generateSealKeyPair,sealOrder,openOrder} from './seal.js';
import {scopeFingerprint,verifyTicket,plaintextCommitment} from './ticket.js';
import {verifyBatch} from './journal.js';

function checkOpening(ticket,senderPublicKey,{transcript,receipt,authorityPublicKey,observedRoot,scope,now=Date.now()}={}){
 if(!transcript||!receipt||!scope||scopeFingerprint(transcript.scope)!==scopeFingerprint(scope))throw Error('Unexpected frozen scope');
 if(!Number.isSafeInteger(now)||now<scope.cutoff||transcript.batch?.frozenAt>now)throw Error('Opening too early');
 if(typeof observedRoot!=='string'||!/^[0-9a-f]{64}$/.test(observedRoot)||transcript.batch?.root!==observedRoot)throw Error('Independently observed root required');
 const verified=verifyBatch(scope,transcript.batch,transcript.receipts,authorityPublicKey,receipt);
 const id=verifyTicket(ticket,senderPublicKey,{scope,now});
 if(receipt.ticketId!==id||receipt.sender!==ticket.header.sender||receipt.nonce!==ticket.header.nonce)throw Error('Receipt does not bind this ticket');
 return verified;
}
/** Client-side one-time KEM. Never pass a wallet key or a reusable decryption key. */
export function prepareGhostOrder(payload,senderPrivateKey,{scope,...timing}={}){
 const {publicKey,privateKey}=generateSealKeyPair();
 return createPrepared(payload,senderPrivateKey,scope,timing,publicKey,privateKey);
}
function createPrepared(payload,senderPrivateKey,scope,timing,publicKey,privateKey){
 if(!(payload instanceof Uint8Array)||payload.length<1||payload.length>16384)throw Error('Invalid payload length');
 const salt=randomBytes(32),snapshot=Buffer.from(payload);
 let ticket;try{ticket=createSigned(snapshot,senderPrivateKey,scope,timing,publicKey,salt);}finally{snapshot.fill(0);}
 const senderPublicKey=publicFromPrivate(senderPrivateKey);
 let releasedRoot=null;
 return Object.freeze({
  ticket:structuredClone(ticket),
  releaseOpening(proof){
   const verified=checkOpening(ticket,senderPublicKey,{...proof,scope});
   if(releasedRoot!==null&&releasedRoot!==verified.root)throw Error('Conflicting batch root');
   releasedRoot=verified.root;
   // This is a one-time ML-KEM decryption key, NOT a wallet or authentication key.
   const der=privateKey.export({type:'pkcs8',format:'der'});
   try{return {ticketId:proof.receipt.ticketId,root:verified.root,opening:der.toString('base64'),salt:salt.toString('hex')};}finally{der.fill(0);}
  }
 });
}
import {createPublicKey as publicFromPrivate} from 'node:crypto';
import {createTicket} from './ticket.js';
function createSigned(payload,key,scope,timing,publicKey,salt){
 return createTicket(sealOrder(payload,publicKey),key,{...timing,scope,plaintextCommitment:plaintextCommitment(payload,salt)});
}
/** Offline reveal verification only. Does not submit or execute transactions. */
export function openReleasedOrder(ticket,senderPublicKey,release,proof){
 const verified=checkOpening(ticket,senderPublicKey,proof);
 if(!release||release.root!==verified.root||release.ticketId!==proof.receipt.ticketId||typeof release.opening!=='string'||release.opening.length>8192||typeof release.salt!=='string'||!/^[0-9a-f]{64}$/.test(release.salt))throw Error('Invalid opening');
 const der=Buffer.from(release.opening,'base64');
 if(!der.length||der.toString('base64')!==release.opening)throw Error('Invalid opening encoding');
 try{
  const key=createPrivateKey({key:der,type:'pkcs8',format:'der'});
  if(key.asymmetricKeyType!=='ml-kem-768')throw Error('Expected one-time ML-KEM opening key');
  const payload=openOrder(ticket.envelope,key);
  if(plaintextCommitment(payload,Buffer.from(release.salt,'hex'))!==ticket.header.plaintextCommitment){payload.fill(0);throw Error('Plaintext commitment mismatch');}
  return payload;
 }finally{der.fill(0);}
}
