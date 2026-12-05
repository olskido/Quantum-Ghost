import {createHash,createPublicKey,verify} from 'node:crypto';
import {resolveLookupAddresses} from './lookup.js';
const ALPHABET='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58(bytes){
  let n=0n; for(const b of bytes)n=(n<<8n)+BigInt(b);
  let out='';while(n){out=ALPHABET[Number(n%58n)]+out;n/=58n;}
  for(const b of bytes){if(b!==0)break;out='1'+out;}return out;
}
const sha=b=>createHash('sha256').update(b).digest('hex');
const edPrefix=Buffer.from('302a300506032b6570032100','hex');
export const MAX_BYTES=1232;
export function inspectSignedTransaction(input,{lookupSnapshot}={}){
  if(!(input instanceof Uint8Array)||input.length>MAX_BYTES||input.length<70)throw Error('Invalid transaction size');
  const b=Buffer.from(input);let p=0;
  const read=n=>{if(!Number.isSafeInteger(n)||n<0||p+n>b.length)throw Error('Truncated transaction');const x=b.subarray(p,p+n);p+=n;return x;};
  const u8=()=>read(1)[0];
  const count=()=>{let v=0;for(let i=0;i<3;i++){const x=u8();if(i===2&&(x&252))throw Error('Invalid shortvec');v|=(x&127)<<(i*7);if(!(x&128)){if(i&&!(x&127))throw Error('Noncanonical shortvec');return v;}}throw Error('Invalid shortvec');};
  const sigCount=count();if(sigCount<1||sigCount>12)throw Error('Unsupported signature count');
  const signatures=Array.from({length:sigCount},()=>read(64));
  const start=p;
  let required=u8(),version='legacy';
  if(required&128){if(required!==128)throw Error('Unsupported message version');version='v0';required=u8();}
  const roSigned=u8(),roUnsigned=u8(),keyCount=count();
  if(required!==sigCount||roSigned>=required||keyCount<required||keyCount>64||roUnsigned>keyCount-required)throw Error('Invalid message header');
  const keys=Array.from({length:keyCount},()=>read(32));
  let names=keys.map(base58);
  if(new Set(names).size!==names.length)throw Error('Duplicate static account');
  const blockhash=read(32);
  const instructionCount=count();if(!instructionCount||instructionCount>64)throw Error('Invalid instruction count');
  const instructions=[];
  for(let i=0;i<instructionCount;i++){
    const program=u8(),accounts=Array.from(read(count())),data=read(count());
    if(program===0||program>=keyCount||(version==='legacy'&&accounts.some(a=>a>=keyCount)))throw Error('Unresolved account index');
    instructions.push({program,accounts,data});
  }
  let lookupResolutionHash=null,loadedWritableCount=0;const lookups=[];
  if(version==='v0'){
    const n=count();if(n>64)throw Error('Too many lookup tables');
    if(n&&!lookupSnapshot)throw Error('Address lookup tables require a trusted lookup snapshot');
    for(let i=0;i<n;i++){
      const table=base58(read(32)),writable=Array.from(read(count())),readonly=Array.from(read(count()));
      if(!writable.length&&!readonly.length)throw Error('Empty lookup');lookups.push({table,writable,readonly});
    }
    if(n){const resolved=resolveLookupAddresses(lookups,lookupSnapshot);names=names.concat(resolved.writable.map(base58),resolved.readonly.map(base58));loadedWritableCount=resolved.writable.length;lookupResolutionHash=resolved.hash;}
  }
  if(names.length>64||new Set(names).size!==names.length||instructions.some(ix=>ix.accounts.some(a=>a>=names.length)))throw Error('Invalid resolved accounts');
  if(p!==b.length)throw Error('Unexpected trailing bytes');
  const msg=b.subarray(start);
  for(let i=0;i<sigCount;i++){
    const pub=createPublicKey({key:Buffer.concat([edPrefix,keys[i]]),format:'der',type:'spki'});
    if(!verify(null,msg,pub,signatures[i]))throw Error('Invalid transaction signature');
  }
  const marker=names.findIndex((key,i)=>key.startsWith('jitodontfront')&&i>=keyCount-roUnsigned&&i<keyCount&&instructions.some(ix=>ix.accounts.includes(i))&&!instructions.some(ix=>ix.program===i));
  const resolvedAccounts=Object.freeze(names.map((address,i)=>Object.freeze({address,signer:i<required,writable:i<required?i<required-roSigned:i<keyCount?i<keyCount-roUnsigned:i<keyCount+loadedWritableCount}))); 
  const decodedInstructions=Object.freeze(instructions.map(ix=>Object.freeze({program:names[ix.program],accounts:Object.freeze(ix.accounts.map(i=>resolvedAccounts[i])),dataHex:ix.data.toString('hex')})));
  return Object.freeze({resolvedAccounts,decodedInstructions,version,bytes:b.length,messageHash:sha(msg),transactionHash:sha(b),signature:base58(signatures[0]),feePayer:names[0],lookupResolutionHash,blockhash:base58(blockhash),programs:Object.freeze([...new Set(instructions.map(ix=>names[ix.program]))]),marker:marker<0?null:names[marker]});
}
export function guard(input,{approvedMessageHash,expectedFeePayer,allowedPrograms,lookupSnapshot,approvedLookupResolutionHash}={}){
  const tx=inspectSignedTransaction(input,{lookupSnapshot});
  if(tx.lookupResolutionHash!==null&&tx.lookupResolutionHash!==approvedLookupResolutionHash)throw Error('Lookup resolution not independently approved');
  if(typeof approvedMessageHash!=='string'||!/^[0-9a-f]{64}$/.test(approvedMessageHash)||tx.messageHash!==approvedMessageHash)throw Error('Message not independently approved');
  if(!expectedFeePayer||tx.feePayer!==expectedFeePayer)throw Error('Unexpected fee payer');
  if(!Array.isArray(allowedPrograms)||!allowedPrograms.length||tx.programs.some(p=>!allowedPrograms.includes(p)))throw Error('Program not allowed');
  if(!tx.marker)throw Error('Missing referenced read-only Jito marker');
  return tx;
}
