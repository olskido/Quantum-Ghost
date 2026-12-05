import * as c from 'node:crypto';
import {base58} from './guard.js';
import {decodeAddress} from './lookup.js';
import {guardRaydiumSwap,guardRaydiumStateSwap,INSTRUCTIONS_SYSVAR,RAYDIUM_CPMM,COMPUTE_BUDGET,SPL_TOKEN} from './raydium.js';
import {CPMM_AUTHORITY} from './raydium-evidence.js';
export const DEMO_POOL='7JuwJuNU88gurFnyWeiyGKbFmExMWcmRZntn9imEzdny';
export const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export const WSOL='So11111111111111111111111111111111111111112';
export const MARKER='jitodontfront111111111111111111111111111111';
export const INPUT=1000000n, MIN_OUTPUT=100000n;
export const CHALLENGE_INPUT=1000000000n;
const LOADER='BPFLoaderUpgradeab1e11111111111111111111111';
const MAINNET='https://api.mainnet-beta.solana.com';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export const pubkey=key=>base58(key.export({type:'spki',format:'der'}).subarray(-32));
const sha=b=>c.createHash('sha256').update(b).digest('hex');
const disc=name=>c.createHash('sha256').update(name).digest().subarray(0,8);
const addr=(b,o)=>base58(b.subarray(o,o+32));
function accountBytes(a,owner,limit=4*1024*1024){
 check(a&&a.owner===owner&&Array.isArray(a.data)&&a.data[1]==='base64'&&typeof a.data[0]==='string'&&a.data[0].length<=Math.ceil(limit/3)*4,'Unexpected account owner or encoding');
 const b=Buffer.from(a.data[0],'base64');check(b.length<=limit&&b.toString('base64')===a.data[0],'Invalid account bytes');return b;
}
export function poolRoles(account){
 const b=accountBytes(account,RAYDIUM_CPMM,637);
 check(!account.executable&&b.length===637&&b.subarray(0,8).equals(disc('account:PoolState')),'Unexpected CPMM pool layout');
 const forward=addr(b,168)===USDC&&addr(b,200)===WSOL;
 check(forward||(addr(b,200)===USDC&&addr(b,168)===WSOL),'Demo pool is not USDC/WSOL');
 check(addr(b,232)===SPL_TOKEN&&addr(b,264)===SPL_TOKEN&&b[328]===253&&(b[329]&4)===0,'Unsupported pool state');
 return {pool:DEMO_POOL,ammConfig:addr(b,8),observation:addr(b,296),inputMint:USDC,outputMint:WSOL,inputVault:addr(b,forward?72:104),outputVault:addr(b,forward?104:72),authority:CPMM_AUTHORITY,inputTokenProgram:SPL_TOKEN,outputTokenProgram:SPL_TOKEN};
}
export function syntheticTokenAccount(mint,owner,amount,{challenge=false}={}){
 check(typeof amount==='bigint'&&amount>=0n&&amount<=(challenge===true&&mint===USDC?CHALLENGE_INPUT:10000000n)&&[USDC,WSOL].includes(mint),'Invalid synthetic fixture amount');
 const b=Buffer.alloc(165);decodeAddress(mint).copy(b);decodeAddress(owner).copy(b,32);b.writeBigUInt64LE(amount,64);b[108]=1;
 const rent=3000000;
 if(mint===WSOL){b.writeUInt32LE(1,109);b.writeBigUInt64LE(BigInt(rent),113);}
 return {lamports:rent+(mint===WSOL?Number(amount):0),owner:SPL_TOKEN,executable:false,rentEpoch:0,data:[b.toString('base64'),'base64']};
}
export function buildRaydiumFixtureSwap({payer,accounts,blockhash,minimumOut=MIN_OUTPUT,challenge=false,stateGuard}){
 const amount=challenge===true?CHALLENGE_INPUT:INPUT;
 if(stateGuard!==undefined)check(challenge!==true&&typeof stateGuard.root==='string'&&/^[0-9a-f]{64}$/.test(stateGuard.root),'Invalid guarded fixture scope');
 check(accounts.payer===pubkey(payer.publicKey)&&accounts.pool===DEMO_POOL&&accounts.inputMint===USDC&&accounts.outputMint===WSOL&&accounts.authority===CPMM_AUTHORITY,'Fixture scope mismatch');
 const writable=['payer','pool','source','destination','inputVault','outputVault','observation'];
 const readonly=['authority','ammConfig','inputMint','outputMint'];
 const keys=[...writable.map(k=>accounts[k]),...readonly.map(k=>accounts[k]),SPL_TOKEN,RAYDIUM_CPMM,COMPUTE_BUDGET,MARKER,...(stateGuard?[stateGuard.programId,INSTRUCTIONS_SYSVAR]:[])];
 check(new Set(keys).size===keys.length,'Duplicate fixture account');
 const ix=(program,addresses,data)=>{const indexes=addresses.map(a=>keys.indexOf(a));check(indexes.every(i=>i>=0),'Missing account');return Buffer.concat([Buffer.from([keys.indexOf(program),indexes.length,...indexes,data.length]),data]);};
 const limit=Buffer.alloc(5);limit[0]=2;limit.writeUInt32LE(200000,1);
 const price=Buffer.alloc(9);price[0]=3;
 const swap=Buffer.alloc(24);disc('global:swap_base_input').copy(swap);swap.writeBigUInt64LE(amount,8);swap.writeBigUInt64LE(minimumOut,16);
 const roles=['payer','authority','ammConfig','pool','source','destination','inputVault','outputVault','inputTokenProgram','outputTokenProgram','inputMint','outputMint','observation'];
 const assertion=stateGuard?[ix(stateGuard.programId,[accounts.ammConfig,accounts.pool,accounts.inputVault,accounts.outputVault,INSTRUCTIONS_SYSVAR],Buffer.from(stateGuard.root,'hex'))]:[];
 const msg=Buffer.concat([Buffer.from([1,0,keys.length-7,keys.length]),...keys.map(decodeAddress),decodeAddress(blockhash),Buffer.from([stateGuard?4:3]),ix(COMPUTE_BUDGET,[MARKER],limit),ix(COMPUTE_BUDGET,[],price),...assertion,ix(RAYDIUM_CPMM,roles.map(r=>accounts[r]),swap)]);
 const bytes=Buffer.concat([Buffer.from([1]),c.sign(null,msg,payer.privateKey),msg]);
 const approval={approvedMessageHash:sha(msg),expectedFeePayer:accounts.payer,allowedPrograms:[COMPUTE_BUDGET,RAYDIUM_CPMM,...(stateGuard?[stateGuard.programId]:[])]};
 const policy={accounts,amountIn:amount,minimumOutput:MIN_OUTPUT,maxComputeUnits:200000,maxPriorityFeeLamports:0n,...(stateGuard?{stateGuard:{...stateGuard}}:{})};
 const verified=(stateGuard?guardRaydiumStateSwap:guardRaydiumSwap)(bytes,approval,policy);
 return {bytes,msg,approval,policy,verified};
}
export function mainnetReadOnly({transport=globalThis.fetch}={}){
 let id=0;return async(method,params=[])=>{
  check(['getGenesisHash','getMultipleAccounts'].includes(method),'Public RPC is read-only');const requestId=++id;
  const res=await transport(MAINNET,{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:requestId,method,params})});
  check(res.ok,'Public RPC HTTP failure '+res.status);const r=await res.json();check(r.jsonrpc==='2.0'&&r.id===requestId&&!r.error&&Object.hasOwn(r,'result'),'Public RPC rejected '+method);return r.result;
 };
}
function programDataAddress(program){
 const b=accountBytes(program,LOADER,36);check(program.executable===true&&b.length===36&&b.readUInt32LE(0)===2,'Unexpected program loader state');return addr(b,4);
}
/** Fetch one coherent finalized bank for public program + pool accounts. Never submit. */
export async function fetchPublicFixture(call=mainnetReadOnly()){
 const genesis=await call('getGenesisHash',[]);check(typeof genesis==='string'&&genesis.startsWith('5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp'),'Not mainnet snapshot source');
 const read=async(keys,minContextSlot=0)=>{const r=await call('getMultipleAccounts',[keys,{encoding:'base64',commitment:'finalized',minContextSlot}]);check(Number.isSafeInteger(r?.context?.slot)&&r.context.slot>=minContextSlot&&Array.isArray(r.value)&&r.value.length===keys.length&&r.value.every(Boolean),'Incomplete finalized snapshot');return r;};
 const first=await read([DEMO_POOL,RAYDIUM_CPMM]);const roles=poolRoles(first.value[0]),dataAddress=programDataAddress(first.value[1]);
 const addresses=[DEMO_POOL,roles.ammConfig,roles.observation,roles.inputVault,roles.outputVault,USDC,WSOL,RAYDIUM_CPMM,dataAddress];
 check(new Set(addresses).size===addresses.length,'Duplicate snapshot accounts');const final=await read(addresses,first.context.slot);
 check(JSON.stringify(poolRoles(final.value[0]))===JSON.stringify(roles)&&programDataAddress(final.value[7])===dataAddress,'Pool or program changed during snapshot');
 const data=accountBytes(final.value[8],LOADER);check(final.value[8].executable===false&&data.length>45&&data.readUInt32LE(0)===3&&data[12]<=1,'Invalid ProgramData');
 const binary=data.subarray(45);check(binary.subarray(0,4).equals(Buffer.from([127,69,76,70])),'ProgramData is not ELF');
 const accounts=addresses.slice(0,7).map((address,i)=>{const a=final.value[i];check(Number.isSafeInteger(a.lamports)&&a.lamports>0&&a.executable===false&&Array.isArray(a.data)&&a.data[1]==='base64','Invalid fixture account');const len=Buffer.from(a.data[0],'base64').length;return {address,account:{lamports:Math.max(a.lamports,(128+len)*6960),owner:a.owner,executable:false,rentEpoch:0,data:a.data}};});
 return {roles,accounts,binary,programSha256:sha(binary),programDeploymentSlot:data.readBigUInt64LE(4).toString(),snapshotSlot:final.context.slot};
}
