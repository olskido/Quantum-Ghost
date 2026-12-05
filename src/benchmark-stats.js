const check=(ok,msg)=>{if(!ok)throw Error(msg);};
const uint=n=>Number.isSafeInteger(n)&&n>=0;
const round=n=>Math.round(n*1000)/1000;
export function summarizeTimings(samples){
 check(Array.isArray(samples)&&samples.length>0&&samples.length<=1000&&samples.every(n=>Number.isFinite(n)&&n>=0),'Invalid timing samples');
 const a=[...samples].sort((x,y)=>x-y),at=p=>a[Math.ceil(p*a.length)-1];
 return {count:a.length,minMs:round(a[0]),p50Ms:round(at(.5)),p95Ms:round(at(.95)),maxMs:round(a.at(-1)),meanMs:round(a.reduce((s,n)=>s+n,0)/a.length)};
}
/** Observed matching samples only; gaps between observations are not evidence of continuous equality. */
export function summarizeStateSurvival(samples,horizons=[2000,4000,8000],maxOvershootMs=2500){
 check(Array.isArray(samples)&&samples.length>=2&&samples.length<=1000&&uint(maxOvershootMs),'Invalid survival samples');
 for(let i=0;i<samples.length;i++){
  const s=samples[i],prev=samples[i-1];
  check(s&&Number.isFinite(s.elapsedMs)&&s.elapsedMs>=0&&uint(s.slot)&&typeof s.root==='string'&&/^[0-9a-f]{64}$/.test(s.root),'Invalid state sample');
  if(prev){check(s.elapsedMs>prev.elapsedMs&&s.slot>=prev.slot,'State sample order invalid');check(s.slot!==prev.slot||s.root===prev.root,'Inconsistent finalized state at same slot');}
 }
 check(Array.isArray(horizons)&&horizons.length>0&&horizons.length<=10&&horizons.every(n=>uint(n)&&n>0),'Invalid horizons');
 const distinct=samples.filter((s,i)=>i===0||s.slot!==samples[i-1].slot);
 const windows=horizons.map(h=>{
  let eligible=0,allObservedEqual=0;
  for(let i=0;i<distinct.length-1;i++){
   const start=distinct[i];let j=i+1;
   while(j<distinct.length&&distinct[j].elapsedMs-start.elapsedMs<h)j++;
   if(j===distinct.length||distinct[j].elapsedMs-start.elapsedMs>h+maxOvershootMs)continue;
   eligible++;if(distinct.slice(i+1,j+1).every(s=>s.root===start.root))allObservedEqual++;
  }
  return {horizonMs:h,eligible,allObservedEqual,observedSurvivalPct:eligible?round(100*allObservedEqual/eligible):null};
 });
 return {samples:samples.length,distinctFinalizedSlots:distinct.length,rootChangesObserved:distinct.filter((s,i)=>i>0&&s.root!==distinct[i-1].root).length,elapsedMs:round(samples.at(-1).elapsedMs-samples[0].elapsedMs),windows};
}
/** Compare actual admission work against hypothetical cutoff budgets (not live deadline tests). */
export function summarizeAdmissionBudgets(samples,budgets=[1000,2000,4000]){
 const timings=summarizeTimings(samples);
 check(Array.isArray(budgets)&&budgets.length>0&&budgets.length<=10&&budgets.every(n=>uint(n)&&n>0),'Invalid admission budgets');
 return {timings,budgets:budgets.map(budgetMs=>{const within=samples.filter(n=>n<budgetMs).length;return {budgetMs,within,missed:samples.length-within,withinPct:round(100*within/samples.length)};})};
}
