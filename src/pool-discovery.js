const CPMM='CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C';
const TOKEN='TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const DISCOVERY_URL='https://api-v3.raydium.io/pools/info/list?poolType=standard&poolSortField=volume24h&sortType=desc&pageSize=100&page=1';
const address=x=>typeof x==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x);
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
/** Metadata is only a discovery hint. The observer must validate on-chain roles. */
export function selectActivePool(payload,{exclude}={}){
 const rows=payload?.data?.data;
 check(payload?.success===true&&Array.isArray(rows)&&rows.length<=100,'Invalid Raydium directory response');
 const candidates=rows.filter(p=>p?.programId===CPMM&&address(p.id)&&p.id!==exclude&&address(p.mintA?.address)&&address(p.mintB?.address)&&p.mintA.address!==p.mintB.address&&[p.mintA,p.mintB].every(m=>m.programId===undefined||m.programId===TOKEN)&&Number.isFinite(p.day?.volume)&&p.day.volume>=100000&&Number.isFinite(p.tvl)&&p.tvl>=10000);
 candidates.sort((a,b)=>b.day.volume-a.day.volume||a.id.localeCompare(b.id));
 check(candidates.length>0,'No compatible high-volume CPMM candidate in directory page');
 const p=candidates[0];return {pool:p.id,mints:[p.mintA.address,p.mintB.address],reportedVolume24hUsd:p.day.volume,reportedTvlUsd:p.tvl,source:DISCOVERY_URL,candidateCount:candidates.length};
}
export async function discoverActivePool({exclude,transport=globalThis.fetch}={}){
 const response=await transport(DISCOVERY_URL,{method:'GET',redirect:'error',signal:AbortSignal.timeout(15000)});
 check(response.ok&&response.body,'Raydium directory HTTP failure');
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;check(size<=2*1024*1024,'Raydium directory too large');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return selectActivePool(JSON.parse(Buffer.concat(chunks).toString('utf8')),{exclude});
}
