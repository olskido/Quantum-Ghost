import {createHash} from 'node:crypto';
export const ALT_PROGRAM='AddressLookupTab1e1111111111111111111111111';
const ALPHABET='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function decodeAddress(value){
 if(typeof value!=='string'||value.length<32||value.length>44)throw Error('Invalid address');
 let n=0n;for(const ch of value){const i=ALPHABET.indexOf(ch);if(i<0)throw Error('Invalid address');n=n*58n+BigInt(i);}
 const hex=n.toString(16),raw=n?Buffer.from(hex.length%2?'0'+hex:hex,'hex'):Buffer.alloc(0);
 const bytes=Buffer.concat([Buffer.alloc(value.match(/^1*/)[0].length),raw]);
 if(bytes.length!==32)throw Error('Invalid address length');return bytes;
}
export function decodeLookupAccount(account,slot){
 if(!Number.isSafeInteger(slot)||slot<0||!account||account.owner!==ALT_PROGRAM||account.executable!==false||!Array.isArray(account.data)||account.data[1]!=='base64')throw Error('Invalid lookup account');
 const s=account.data[0];if(typeof s!=='string'||s.length>11000)throw Error('Invalid lookup data');
 const b=Buffer.from(s,'base64');
 if(b.toString('base64')!==s||b.length<56||b.length>56+256*32||(b.length-56)%32||b.readUInt32LE(0)!==1)throw Error('Invalid lookup layout');
 if(b.readBigUInt64LE(4)!==0xffffffffffffffffn)throw Error('Lookup table not active');
 const extended=b.readBigUInt64LE(12),start=b[20],total=(b.length-56)/32;
 if(extended>=BigInt(slot)||start>total||b[21]>1)throw Error('Lookup table not warmed up or invalid metadata');
 return Array.from({length:total},(_,i)=>b.subarray(56+i*32,88+i*32));
}
// RPC snapshots are trusted inputs, not cryptographic proofs of Solana account state.
export function resolveLookupAddresses(lookups,snapshot){
 if(!snapshot||!Number.isSafeInteger(snapshot.slot)||snapshot.slot<0||!snapshot.accounts||typeof snapshot.genesisHash!=='string')throw Error('Missing trusted lookup snapshot');
 const seen=new Set(),writable=[],readonly=[],binding=[];
 for(const l of lookups){
  if(seen.has(l.table)||!Object.hasOwn(snapshot.accounts,l.table))throw Error('Missing or duplicate lookup table');seen.add(l.table);
  const addresses=decodeLookupAccount(snapshot.accounts[l.table],snapshot.slot);
  const used=new Set();const load=(indices,dest)=>indices.map(i=>{
   if(i>=addresses.length||used.has(i))throw Error('Invalid or duplicate lookup index');used.add(i);const b=addresses[i];dest.push(b);return [i,b.toString('hex')];
  });
  binding.push([l.table,load(l.writable,writable),load(l.readonly,readonly)]);
 }
 const hash=createHash('sha256').update(JSON.stringify(['QG/LOOKUP/1',snapshot.genesisHash,binding])).digest('hex');
 return {writable,readonly,hash};
}
// Read-only RPC adapter; call is supplied by the integrator, who must trust its endpoint.
export async function fetchLookupSnapshot(tableAddresses,{call,expectedGenesisHash,minContextSlot=0}={}){
 if(typeof call!=='function'||typeof expectedGenesisHash!=='string'||!expectedGenesisHash||!Number.isSafeInteger(minContextSlot)||minContextSlot<0||!Array.isArray(tableAddresses)||!tableAddresses.length||tableAddresses.length>64||new Set(tableAddresses).size!==tableAddresses.length)throw Error('Invalid lookup request');
 tableAddresses.forEach(decodeAddress);
 const genesis=await call('getGenesisHash',[]);if(genesis!==expectedGenesisHash)throw Error('RPC cluster mismatch');
 const result=await call('getMultipleAccounts',[tableAddresses,{encoding:'base64',commitment:'finalized',minContextSlot}]);
 const slot=result?.context?.slot;
 if(!Number.isSafeInteger(slot)||slot<minContextSlot||!Array.isArray(result?.value)||result.value.length!==tableAddresses.length)throw Error('Invalid lookup RPC response');
 const accounts=Object.fromEntries(tableAddresses.map((a,i)=>{decodeLookupAccount(result.value[i],slot);return [a,result.value[i]];}));
 return {genesisHash:genesis,slot,accounts};
}
