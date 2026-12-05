import {createHash} from 'node:crypto';
const hash=(...parts)=>{const h=createHash('sha256');for(const p of parts)h.update(p);return h.digest();};
const DOMAIN=Buffer.from('QG/STATE/ACCOUNT/1');
const ROOT=Buffer.from('QG/STATE/ROOT/1');
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export function stateCommitment(rows){
 check(Array.isArray(rows)&&rows.length===4,'Expected config, pool, input vault and output vault');
 const keys=new Set();
 const leaves=rows.map(({address,owner,lamports,data})=>{
  check(address instanceof Uint8Array&&address.length===32&&owner instanceof Uint8Array&&owner.length===32,'Expected binary account keys');
  const key=Buffer.from(address).toString('hex');check(!keys.has(key),'Duplicate state account');keys.add(key);
  check(typeof lamports==='bigint'&&lamports>=0n&&lamports<=0xffffffffffffffffn,'Invalid lamports');
  check(data instanceof Uint8Array&&data.length>0&&data.length<=65536,'Invalid account data');
  const n=Buffer.alloc(8),len=Buffer.alloc(4);n.writeBigUInt64LE(lamports);len.writeUInt32LE(data.length);
  return hash(DOMAIN,address,owner,n,len,data);
 });
 return hash(ROOT,...leaves);
}
