import * as crypto from 'node:crypto';
const SUITE='QG1/ML-KEM-768/HKDF-SHA256/AES-256-GCM';
const INFO=Buffer.from(SUITE,'utf8');
const MAX=16384;
const b64=b=>Buffer.from(b).toString('base64');
function decode(s,size,max=size){
  if(typeof s!=='string'||s.length>Math.ceil(max/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(s))throw Error('Invalid envelope encoding');
  const b=Buffer.from(s,'base64');
  if(b64(b)!==s||b.length<size||b.length>max)throw Error('Invalid envelope size');
  return b;
}
function runtime(){if(typeof crypto.encapsulate!=='function'||typeof crypto.decapsulate!=='function')throw Error('ML-KEM requires Node >=24.7; no downgrade');}
function keyType(k,type){if(!k||k.type!==type||k.asymmetricKeyType!=='ml-kem-768')throw Error('Expected ML-KEM-768 '+type+' key');}
const keyId=k=>crypto.createHash('sha256').update(k.export({type:'spki',format:'der'})).digest('hex');
const aad=(kid,kem,iv)=>Buffer.from(JSON.stringify([SUITE,kid,b64(kem),b64(iv)]));
const derive=(shared,kem)=>Buffer.from(crypto.hkdfSync('sha256',shared,crypto.createHash('sha256').update(kem).digest(),INFO,32));
export function generateSealKeyPair(){runtime();return crypto.generateKeyPairSync('ml-kem-768');}
export function sealOrder(payload,publicKey){
  runtime();keyType(publicKey,'public');
  if(!(payload instanceof Uint8Array)||payload.length<1||payload.length>MAX)throw Error('Invalid payload length');
  const {sharedKey,ciphertext:kem}=crypto.encapsulate(publicKey);
  const iv=crypto.randomBytes(12),kid=keyId(publicKey),key=derive(sharedKey,kem);
  try{
    const c=crypto.createCipheriv('aes-256-gcm',key,iv,{authTagLength:16});c.setAAD(aad(kid,kem,iv));
    const ciphertext=Buffer.concat([c.update(payload),c.final()]);
    return {suite:SUITE,kid,kem:b64(kem),iv:b64(iv),ciphertext:b64(ciphertext),tag:b64(c.getAuthTag())};
  }finally{key.fill(0);sharedKey.fill(0);}
}
export function openOrder(envelope,privateKey){
  runtime();keyType(privateKey,'private');
  if(!envelope||envelope.suite!==SUITE||envelope.kid!==keyId(crypto.createPublicKey(privateKey)))throw Error('Wrong suite or recipient');
  const kem=decode(envelope.kem,1088),iv=decode(envelope.iv,12),ciphertext=decode(envelope.ciphertext,1,MAX),tag=decode(envelope.tag,16);
  const sharedKey=crypto.decapsulate(privateKey,kem),key=derive(sharedKey,kem);
  try{
    const d=crypto.createDecipheriv('aes-256-gcm',key,iv,{authTagLength:16});d.setAAD(aad(envelope.kid,kem,iv));d.setAuthTag(tag);
    return Buffer.concat([d.update(ciphertext),d.final()]);
  }finally{key.fill(0);sharedKey.fill(0);}
}
