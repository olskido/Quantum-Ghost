import {createHash} from 'node:crypto';
import {guard} from './guard.js';
import {decodeAddress} from './lookup.js';
export const RAYDIUM_CPMM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
export const COMPUTE_BUDGET='ComputeBudget111111111111111111111111111111';
export const SPL_TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const DISC=createHash('sha256').update('global:swap_base_input').digest().subarray(0,8);
const FIELDS=['payer','authority','ammConfig','pool','source','destination','inputVault','outputVault','inputTokenProgram','outputTokenProgram','inputMint','outputMint','observation'];
const WRITABLE=new Set([0,3,4,5,6,7,12]);
function u64(x){if(typeof x!=='bigint'||x<0n||x>0xffffffffffffffffn)throw Error('Expected u64 bigint');return x;}
/** Offline exact-input policy for the pinned Raydium CPMM instruction layout. */
export function guardRaydiumSwap(bytes,approval,policy){
 const tx=guard(bytes,approval);
 if(!policy||!policy.accounts||tx.decodedInstructions.length!==3||tx.resolvedAccounts.filter(a=>a.signer).length!==1)throw Error('Unsupported swap shape');
 const {accounts}=policy;
 for(const field of FIELDS)decodeAddress(accounts[field]);
 if(accounts.payer!==tx.feePayer||accounts.inputTokenProgram!==SPL_TOKEN||accounts.outputTokenProgram!==SPL_TOKEN||accounts.source===accounts.destination||accounts.inputMint===accounts.outputMint||accounts.inputVault===accounts.outputVault)throw Error('Unsupported token or account policy');
 const [limit,price,swap]=tx.decodedInstructions;
 if(limit.program!==COMPUTE_BUDGET||price.program!==COMPUTE_BUDGET||swap.program!==RAYDIUM_CPMM)throw Error('Unexpected program sequence');
 if(limit.accounts.length!==1||limit.accounts[0].address!==tx.marker||price.accounts.length!==0)throw Error('Unexpected compute budget accounts');
 const l=Buffer.from(limit.dataHex,'hex'),p=Buffer.from(price.dataHex,'hex');
 if(l.length!==5||l[0]!==2||p.length!==9||p[0]!==3)throw Error('Unsupported compute budget instruction');
 const units=l.readUInt32LE(1),microLamports=p.readBigUInt64LE(1);
 if(!Number.isSafeInteger(policy.maxComputeUnits)||policy.maxComputeUnits<1||policy.maxComputeUnits>1400000||units<1||units>policy.maxComputeUnits)throw Error('Compute limit exceeds policy');
 const priorityFee=(BigInt(units)*microLamports+999999n)/1000000n;
 if(priorityFee>u64(policy.maxPriorityFeeLamports))throw Error('Priority fee exceeds policy');
 const data=Buffer.from(swap.dataHex,'hex');
 if(data.length!==24||!data.subarray(0,8).equals(DISC)||swap.accounts.length!==FIELDS.length)throw Error('Unsupported Raydium instruction');
 for(let i=0;i<FIELDS.length;i++){
  const a=swap.accounts[i];if(a.address!==accounts[FIELDS[i]]||a.signer!==(i===0)||a.writable!==WRITABLE.has(i))throw Error('Swap account mismatch: '+FIELDS[i]);
 }
 const amountIn=data.readBigUInt64LE(8),minimumOut=data.readBigUInt64LE(16);
 if(!amountIn||!minimumOut||!policy.minimumOutput||amountIn!==u64(policy.amountIn)||minimumOut<u64(policy.minimumOutput))throw Error('Swap amount or minimum output violates policy');
 return Object.freeze({transaction:tx,amountIn,minimumOut,priorityFeeLamports:priorityFee,state:'offline-policy-verified-not-submitted'});
}
