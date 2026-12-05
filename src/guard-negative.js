import {sign,verify} from 'node:crypto';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
/** Research fixture only: construct malformed local simulation inputs from a known-good legacy message. No RPC or submission. */
export function buildGuardNegativeProbes({msg,bytes,payer}){
 check(Buffer.isBuffer(msg)&&Buffer.isBuffer(bytes)&&msg.length<1167&&bytes.length===msg.length+65&&bytes[0]===1&&bytes.subarray(65).equals(msg),'Invalid local fixture wire');
 check(payer?.privateKey?.asymmetricKeyType==='ed25519'&&payer?.publicKey?.asymmetricKeyType==='ed25519'&&verify(null,msg,payer.publicKey,bytes.subarray(1,65)),'Expected valid fixture payer signature');
 check(msg[0]===1&&msg[1]===0&&msg[2]===10&&msg[3]===17,'Unexpected guarded fixture header');
 check(msg.subarray(4,36).equals(payer.publicKey.export({type:'spki',format:'der'}).subarray(-32)),'Fixture payer mismatch');
 const countOffset=4+17*32+32;
 check(msg[countOffset]===4,'Expected four fixture instructions');
 let pos=countOffset+1;const instructions=[];
 for(let i=0;i<4;i++){
  check(pos+3<=msg.length,'Truncated fixture instruction');
  const start=pos,program=msg[pos++],n=msg[pos++];
  check(program<17&&n<128&&pos+n<msg.length,'Invalid fixture account list');
  const accounts=Buffer.from(msg.subarray(pos,pos+n));pos+=n;
  const size=msg[pos++];check(size<128&&pos+size<=msg.length&&accounts.every(a=>a<17),'Invalid fixture instruction data');
  const data=Buffer.from(msg.subarray(pos,pos+size));pos+=size;
  instructions.push({program,accounts,data,start});
 }
 check(pos===msg.length&&instructions[0].data.length===5&&instructions[0].data[0]===2&&instructions[1].data.length===9&&instructions[1].data[0]===3&&instructions[2].accounts.length===5&&instructions[2].data.length===32&&instructions[3].accounts.length===13&&instructions[3].data.length===24,'Unexpected fixture instruction shape');
 const encode=ix=>Buffer.concat([Buffer.from([ix.program,ix.accounts.length]),ix.accounts,Buffer.from([ix.data.length]),ix.data]);
 const probe=(name,edit)=>{
  const copy=instructions.map(ix=>({program:ix.program,accounts:Buffer.from(ix.accounts),data:Buffer.from(ix.data)}));edit(copy);
  const message=Buffer.concat([msg.subarray(0,countOffset),Buffer.from([copy.length]),...copy.map(encode)]);
  const wire=Buffer.concat([Buffer.from([1]),sign(null,message,payer.privateKey),message]);check(wire.length<=1232,'Negative fixture too large');
  return {name,bytes:wire};
 };
 return [
  probe('wrong-root',a=>{a[2].data[0]^=1;}),
  probe('swapped-guard-vaults',a=>{const x=a[2].accounts;[x[2],x[3]]=[x[3],x[2]];}),
  probe('duplicate-guard-account',a=>{a[2].accounts[3]=a[2].accounts[2];}),
  probe('substituted-instructions-sysvar',a=>{a[2].accounts[4]=a[2].accounts[0];}),
  probe('short-root',a=>{a[2].data=a[2].data.subarray(0,31);}),
  probe('mismatched-swap-vault',a=>{a[3].accounts[6]=a[3].accounts[7];}),
  probe('extra-instruction',a=>{a.push(a[3]);})
 ];
}
export function verifyNegativeGuardProbe(result,programId,{wrongRoot=false}={}){
 const error=result?.err?.InstructionError,logs=result?.logs;
 check(Array.isArray(error)&&error.length===2&&error[0]===2&&error[1]!==null&&Array.isArray(logs)&&logs.every(x=>typeof x==='string'),'Expected instruction-2 rejection');
 check(logs.includes('Program '+programId+' invoke [1]')&&logs.some(x=>x.startsWith('Program '+programId+' failed:'))&&!logs.some(x=>x.startsWith('Program CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C invoke')),'Expected guard rejection before Raydium');
 if(wrongRoot)check(error[1]?.Custom===1,'Wrong root must return stale-state code 1');
 else check(error[1]==='InvalidInstructionData'||error[1]==='InvalidAccountData'||error[1]==='UnsupportedSysvar','Unexpected malformed-instruction rejection');
 return true;
}
