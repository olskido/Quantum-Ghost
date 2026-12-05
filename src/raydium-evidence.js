import {createHash} from 'node:crypto';
import {base58} from './guard.js';
import {decodeAddress} from './lookup.js';
import {guardRaydiumSwap,guardRaydiumStateSwap,RAYDIUM_CPMM,SPL_TOKEN} from './raydium.js';
import {stateCommitment} from './state-commitment.js';
export const CPMM_AUTHORITY='GpMZbSM2GgvTKHJirzeGfMFoaZ8UR2X7F4v8vHTvxFbL';
const disc=name=>createHash('sha256').update('account:'+name).digest().subarray(0,8);
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const key=(b,o)=>base58(b.subarray(o,o+32));
function data(account,owner,length){
 check(account&&account.owner===owner&&account.executable===false&&Array.isArray(account.data)&&account.data[1]==='base64','Invalid account owner or encoding');
 const s=account.data[0];check(typeof s==='string'&&s.length<=131072,'Invalid account data');const b=Buffer.from(s,'base64');
 check(b.toString('base64')===s&&(length===undefined||b.length===length),'Invalid account layout');return b;
}
function anchor(account,name,length){const b=data(account,RAYDIUM_CPMM,length);check(b.subarray(0,8).equals(disc(name)),'Invalid '+name+' discriminator');return b;}
function token(account,mint,owner){const b=data(account,SPL_TOKEN,165);check(key(b,0)===mint&&key(b,32)===owner&&b[108]===1,'Token account mint, authority or state mismatch');return b.readBigUInt64LE(64);}
function mint(account){const b=data(account,SPL_TOKEN,82);check(b[45]===1,'Uninitialized mint');return b[44];}
/** Read-only, independently pinned account roles. RPC data is trusted, not a state proof. */
export async function verifyRaydiumAccounts(policy,{call,expectedGenesisHash,minContextSlot=0,includeStateCommitment=false,nowSeconds=Math.floor(Date.now()/1000)}={}){
 check(typeof call==='function'&&typeof expectedGenesisHash==='string'&&uint(minContextSlot)&&uint(nowSeconds),'Invalid snapshot options');
 decodeAddress(expectedGenesisHash);const a=policy?.accounts;check(a&&a.authority===CPMM_AUTHORITY&&a.inputTokenProgram===SPL_TOKEN&&a.outputTokenProgram===SPL_TOKEN,'Unsupported authority or token program');
 const roles=['pool','ammConfig','observation','source','destination','inputVault','outputVault','inputMint','outputMint'];const addresses=roles.map(r=>a[r]);addresses.forEach(decodeAddress);decodeAddress(a.payer);check(new Set(addresses).size===addresses.length,'Duplicate account roles');
 check(await call('getGenesisHash',[])===expectedGenesisHash,'RPC cluster mismatch');
 const res=await call('getMultipleAccounts',[[...addresses,RAYDIUM_CPMM,SPL_TOKEN],{encoding:'base64',commitment:'finalized',minContextSlot}]);
 check(uint(res?.context?.slot)&&res.context.slot>=minContextSlot&&Array.isArray(res.value)&&res.value.length===11,'Invalid finalized snapshot');
 const accounts=Object.fromEntries(roles.map((r,i)=>[r,res.value[i]]));check(res.value[9]?.executable===true&&res.value[10]?.executable===true,'Program not executable');
 const pool=anchor(accounts.pool,'PoolState',637),config=anchor(accounts.ammConfig,'AmmConfig'),obs=anchor(accounts.observation,'ObservationState');
 check(config.length>=8&&obs.length>=43&&key(obs,11)===a.pool,'Observation pool mismatch');
 check(key(pool,8)===a.ammConfig&&key(pool,296)===a.observation&&pool[328]===253,'Pool config, observation or authority bump mismatch');
 check((pool[329]&4)===0&&pool.readBigUInt64LE(373)<=BigInt(nowSeconds),'Pool swap disabled or not open');
 const forward=key(pool,168)===a.inputMint&&key(pool,200)===a.outputMint;
 const reverse=key(pool,200)===a.inputMint&&key(pool,168)===a.outputMint;
 check(forward||reverse,'Pool mint mismatch');check(key(pool,232)===SPL_TOKEN&&key(pool,264)===SPL_TOKEN,'Pool token program mismatch');
 check(key(pool,forward?72:104)===a.inputVault&&key(pool,forward?104:72)===a.outputVault,'Pool vault mismatch');
 check(mint(accounts.inputMint)===pool[forward?331:332]&&mint(accounts.outputMint)===pool[forward?332:331],'Mint decimals mismatch');
 const source=token(accounts.source,a.inputMint,a.payer),destination=token(accounts.destination,a.outputMint,a.payer),inputVault=token(accounts.inputVault,a.inputMint,a.authority),outputVault=token(accounts.outputVault,a.outputMint,a.authority);
 check(typeof policy.amountIn==='bigint'&&policy.amountIn>0n&&source>=policy.amountIn&&inputVault>0n&&outputVault>0n,'Insufficient source or empty pool');
 const stateRoot=includeStateCommitment?stateCommitment(['ammConfig','pool','inputVault','outputVault'].map(role=>{const row=accounts[role];check(uint(row.lamports),'Invalid state account lamports');return {address:decodeAddress(a[role]),owner:decodeAddress(row.owner),lamports:BigInt(row.lamports),data:Buffer.from(row.data[0],'base64')};})).toString('hex'):undefined;
 return {state:'rpc-snapshot-checked-not-executed',slot:res.context.slot,genesisHash:expectedGenesisHash,source,destination,inputVault,outputVault,...(includeStateCommitment?{stateRoot}:{})};
}
/** Verify finalized RPC evidence against exact approved signed bytes. No send path. */
export function verifyRaydiumLedger(record,bytes,approval,policy,{guarded=false}={}){
 const checked=(guarded===true?guardRaydiumStateSwap:guardRaydiumSwap)(bytes,approval,policy),tx=checked.transaction,a=policy.accounts;
 check(record&&uint(record.slot)&&record.meta?.err===null&&Array.isArray(record.transaction)&&record.transaction[1]==='base64'&&record.transaction[0]===Buffer.from(bytes).toString('base64'),'Finalized swap bytes or status mismatch');
 const meta=record.meta;check(uint(meta.fee),'Invalid finalized fee');
 const read=(list,role,mintAddress,owner)=>{
  const i=tx.resolvedAccounts.findIndex(k=>k.address===a[role]);check(Array.isArray(list),'Missing token balances');const matches=list.filter(b=>b.accountIndex===i);const b=matches[0];
  check(matches.length===1&&b.mint===mintAddress&&b.owner===owner&&b.programId===SPL_TOKEN&&typeof b.uiTokenAmount?.amount==='string'&&/^(0|[1-9][0-9]{0,19})$/.test(b.uiTokenAmount.amount),'Invalid token balance evidence');const n=BigInt(b.uiTokenAmount.amount);check(n<=0xffffffffffffffffn,'Token amount overflow');return n;
 };
 const delta=(role,m,o)=>read(meta.postTokenBalances,role,m,o)-read(meta.preTokenBalances,role,m,o);
 const input=-delta('source',a.inputMint,a.payer),output=delta('destination',a.outputMint,a.payer);
 check(input===checked.amountIn&&output>=checked.minimumOut&&delta('inputVault',a.inputMint,a.authority)===input&&-delta('outputVault',a.outputMint,a.authority)===output,'Swap token balance delta mismatch');
 return {state:'rpc-finalized-swap-evidence-checked',slot:record.slot,signature:tx.signature,input,output,feeLamports:meta.fee,mevProtectionDemonstrated:false};
}
export async function fetchRaydiumLedger(bytes,approval,policy,{call,expectedGenesisHash}={}){
 check(typeof call==='function','Missing trusted RPC');decodeAddress(expectedGenesisHash);
 const {transaction}=guardRaydiumSwap(bytes,approval,policy);
 check(await call('getGenesisHash',[])===expectedGenesisHash,'RPC cluster mismatch');
 const record=await call('getTransaction',[transaction.signature,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);
 return {...verifyRaydiumLedger(record,bytes,approval,policy),genesisHash:expectedGenesisHash};
}
