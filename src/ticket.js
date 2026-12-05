import * as c from 'node:crypto';
const hex64=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const domain='QG/TICKET/2';
export function scopeFingerprint(s){
  if(!s||!['localnet','devnet','mainnet-beta'].includes(s.network)||!hex64(s.audience)||!hex64(s.authority)||typeof s.epoch!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(s.epoch)||!Number.isSafeInteger(s.cutoff)||s.cutoff<0||!Number.isSafeInteger(s.maxOrders)||s.maxOrders<1||s.maxOrders>10000)throw Error('Invalid scope');
  return digest(canonical(['QG/SCOPE/1',s.network,s.audience,s.epoch,s.cutoff,s.maxOrders,s.authority]));
}
export const digest=bytes=>c.createHash('sha256').update(bytes).digest('hex');
export const canonical=values=>Buffer.from(JSON.stringify(values),'utf8');
/** Salt stays private until opening; fixed-length salt and domain bind arbitrary bytes. */
export function plaintextCommitment(payload,salt){
  if(!(payload instanceof Uint8Array)||payload.length<1||payload.length>16384||!(salt instanceof Uint8Array)||salt.length!==32)throw Error('Invalid plaintext commitment input');
  return c.createHash('sha256').update('QG/PLAINTEXT/2\0','utf8').update(salt).update(payload).digest('hex');
}
export function keyFingerprint(key){
  const pub=key.type==='private'?c.createPublicKey(key):key;
  if(pub.type!=='public')throw Error('Expected public key');
  return digest(pub.export({type:'spki',format:'der'}));
}
function signingType(key,type){
  if(!key||key.type!==type||!['ed25519','ml-dsa-65'].includes(key.asymmetricKeyType))throw Error('Unsupported signing key');
  return key.asymmetricKeyType;
}
function decode(s,min,max=min){
  if(typeof s!=='string'||s.length>Math.ceil(max/3)*4)throw Error('Invalid encoding length');
  const b=Buffer.from(s,'base64');
  if(b.length<min||b.length>max||b.toString('base64')!==s)throw Error('Invalid canonical base64');
  return b;
}
const exact=(obj,keys)=>{
  if(!obj||Object.getPrototypeOf(obj)!==Object.prototype||Object.keys(obj).length!==keys.length||keys.some(k=>!Object.hasOwn(obj,k)))throw Error('Unexpected fields');
};
export function envelopeDigest(e){
  exact(e,['suite','kid','kem','iv','ciphertext','tag']);
  if(e.suite!=='QG1/ML-KEM-768/HKDF-SHA256/AES-256-GCM'||!hex64(e.kid))throw Error('Unsupported envelope');
  decode(e.kem,1088);decode(e.iv,12);decode(e.ciphertext,1,16384);decode(e.tag,16);
  return digest(canonical([e.suite,e.kid,e.kem,e.iv,e.ciphertext,e.tag]));
}
function validateHeader(h){
  exact(h,['version','scopeHash','network','audience','epoch','sender','algorithm','nonce','issuedAt','expiresAt','envelopeHash','plaintextCommitment']);
  if(h.version!==2||!hex64(h.scopeHash)||!['localnet','devnet','mainnet-beta'].includes(h.network)||!hex64(h.audience)||!hex64(h.sender)||!hex64(h.nonce)||!hex64(h.envelopeHash)||!hex64(h.plaintextCommitment)||!['ed25519','ml-dsa-65'].includes(h.algorithm)||typeof h.epoch!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(h.epoch))throw Error('Invalid ticket header');
  if(!Number.isSafeInteger(h.issuedAt)||h.issuedAt<0||!Number.isSafeInteger(h.expiresAt)||h.expiresAt<=h.issuedAt||h.expiresAt-h.issuedAt>120000)throw Error('Invalid ticket lifetime');
}
export function ticketBytes(h){
  validateHeader(h);
  return canonical([domain,h.version,h.scopeHash,h.network,h.audience,h.epoch,h.sender,h.algorithm,h.nonce,h.issuedAt,h.expiresAt,h.envelopeHash,h.plaintextCommitment]);
}
export function createTicket(envelope,privateKey,{scope,issuedAt=Date.now(),expiresAt=issuedAt+60000,nonce=c.randomBytes(32).toString('hex'),plaintextCommitment}={}){
  const algorithm=signingType(privateKey,'private');
  const header={version:2,scopeHash:scopeFingerprint(scope),network:scope.network,audience:scope.audience,epoch:scope.epoch,sender:keyFingerprint(privateKey),algorithm,nonce,issuedAt,expiresAt,envelopeHash:envelopeDigest(envelope),plaintextCommitment};
  const signature=c.sign(null,ticketBytes(header),privateKey).toString('base64');
  return {header,signature,envelope:structuredClone(envelope)};
}
export function verifyTicket(ticket,publicKey,{scope,now=Date.now()}={}){
  exact(ticket,['header','signature','envelope']);
  const h=ticket.header,bytes=ticketBytes(h);
  if(signingType(publicKey,'public')!==h.algorithm||keyFingerprint(publicKey)!==h.sender)throw Error('Sender key mismatch');
  if(h.scopeHash!==scopeFingerprint(scope)||h.network!==scope.network||h.audience!==scope.audience||h.epoch!==scope.epoch)throw Error('Ticket scope mismatch');
  if(h.envelopeHash!==envelopeDigest(ticket.envelope))throw Error('Envelope commitment mismatch');
  if(!Number.isSafeInteger(now)||now<0||h.issuedAt>now+2000||h.expiresAt<=now)throw Error('Ticket not current');
  const sig=decode(ticket.signature,h.algorithm==='ed25519'?64:3309);
  if(!c.verify(null,bytes,publicKey,sig))throw Error('Invalid ticket signature');
  return digest(canonical([domain,digest(bytes),ticket.signature]));
}
