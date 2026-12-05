import {createHash} from 'node:crypto';
import {base58} from './guard.js';
import {decodeAddress} from './lookup.js';
import {RAYDIUM_CPMM,SPL_TOKEN} from './raydium.js';
import {CPMM_AUTHORITY} from './raydium-evidence.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const disc=createHash('sha256').update('account:PoolState').digest().subarray(0,8);
const addr=(b,o)=>base58(b.subarray(o,o+32));
/** Read-only classic SPL CPMM pool layout. Never used to authorize execution. */
export function readOnlyPoolRoles(account,pool){
 decodeAddress(pool);
 check(account?.owner===RAYDIUM_CPMM&&account.executable===false&&Array.isArray(account.data)&&account.data[1]==='base64'&&typeof account.data[0]==='string'&&account.data[0].length<=852,'Invalid observed pool owner or encoding');
 const b=Buffer.from(account.data[0],'base64');
 check(b.length===637&&b.toString('base64')===account.data[0]&&b.subarray(0,8).equals(disc),'Unsupported observed pool layout');
 check(addr(b,232)===SPL_TOKEN&&addr(b,264)===SPL_TOKEN&&b[328]===253&&(b[329]&4)===0,'Unsupported pool token program, authority bump or status');
 const roles={pool,ammConfig:addr(b,8),inputVault:addr(b,72),outputVault:addr(b,104),inputMint:addr(b,168),outputMint:addr(b,200),observation:addr(b,296),authority:CPMM_AUTHORITY};
 // Preserve the historical USDC-to-wSOL direction when this pair is observed.
 const USDC='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',WSOL='So11111111111111111111111111111111111111112';
 if(roles.inputMint===WSOL&&roles.outputMint===USDC){[roles.inputMint,roles.outputMint]=[roles.outputMint,roles.inputMint];[roles.inputVault,roles.outputVault]=[roles.outputVault,roles.inputVault];}
 const unique=[pool,roles.ammConfig,roles.inputVault,roles.outputVault,roles.inputMint,roles.outputMint,roles.observation,roles.authority];
 check(new Set(unique).size===unique.length&&unique.every(x=>x!=='11111111111111111111111111111111'),'Invalid observed pool account roles');
 return roles;
}
