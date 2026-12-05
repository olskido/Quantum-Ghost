import * as c from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir,platform,arch,cpus} from 'node:os';
import {join} from 'node:path';
import {base58} from '../src/guard.js';
import {keyFingerprint} from '../src/ticket.js';
import {GhostJournal} from '../src/journal.js';
import {GhostWitness,witnessAudience} from '../src/witness.js';
import {prepareSettlementOrder,SettlementJournal} from '../src/settlement.js';
import {buildRaydiumFixtureSwap,pubkey,DEMO_POOL,USDC,WSOL} from '../src/raydium-fork.js';
import {CPMM_AUTHORITY} from '../src/raydium-evidence.js';
import {SPL_TOKEN} from '../src/raydium.js';
import {summarizeTimings,summarizeAdmissionBudgets} from '../src/benchmark-stats.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
check(process.argv.length===2||(process.argv.length===3&&process.argv[2]==='--compare-reuse'),'Use no argument or --compare-reuse');
const compare=process.argv[2]==='--compare-reuse';
check(typeof c.encapsulate==='function'&&typeof c.decapsulate==='function','Node 24 native PQ crypto required');
const t=performance.now(),sender=c.generateKeyPairSync('ml-dsa-65'),authority=c.generateKeyPairSync('ml-dsa-65'),witnesses=Array.from({length:4},()=>c.generateKeyPairSync('ml-dsa-65'));
const keyGenerationMs=performance.now()-t,pubs=witnesses.map(w=>w.publicKey),senderId=keyFingerprint(sender.publicKey),authorityId=keyFingerprint(authority.publicKey),audience=witnessAudience(pubs);
const resolveSender=id=>id===senderId?sender.publicKey:null;
const address=()=>base58(c.randomBytes(32));
async function runBatch(count,shared=null){
 const dir=mkdtempSync(join(tmpdir(),'qg-bench-')),resources=[],metrics={};
 const elapsed=(name,fn)=>{const start=performance.now(),result=fn();metrics[name]=performance.now()-start;return result;};
 try{
  const fixtures=elapsed('buildAndSign',()=>Array.from({length:count},()=>{
   const payer=c.generateKeyPairSync('ed25519'),accounts={payer:pubkey(payer.publicKey),pool:DEMO_POOL,authority:CPMM_AUTHORITY,ammConfig:address(),source:address(),destination:address(),inputVault:address(),outputVault:address(),observation:address(),inputMint:USDC,outputMint:WSOL,inputTokenProgram:SPL_TOKEN,outputTokenProgram:SPL_TOKEN};
   return buildRaydiumFixtureSwap({payer,accounts,blockhash:address(),stateGuard:{programId:address(),root:c.randomBytes(32).toString('hex')}});
  }));
  const admissionStart=performance.now();
  const issuedAt=Date.now();let logicalNow=issuedAt;const clock=()=>logicalNow;
  if(shared)shared.now=issuedAt;
  const scope={network:'localnet',audience,authority:authorityId,epoch:c.randomBytes(16).toString('hex'),cutoff:issuedAt+1000,maxOrders:count};
  const {journal,signers,settlement}=elapsed('databaseSetup',()=>{
   const journal=new GhostJournal(join(dir,'journal.sqlite'),{scope,authorityPrivateKey:authority.privateKey,resolveSender,clock});resources.push(journal);
   if(shared)return {journal,signers:shared.signers,settlement:shared.settlement};
   const signers=witnesses.slice(0,3).map((w,i)=>{const x=new GhostWitness(join(dir,'witness-'+i+'.sqlite'),{privateKey:w.privateKey,witnessPublicKeys:pubs,authorityPublicKey:authority.publicKey,clock});resources.push(x);return x;});
   const settlement=new SettlementJournal(join(dir,'settlement.sqlite'));resources.push(settlement);return {journal,signers,settlement};
  });
  const prepared=elapsed('encryptAndAuthenticate',()=>fixtures.map(f=>prepareSettlementOrder(f.bytes,f.approval,sender.privateKey,{scope,witnessPublicKeys:pubs,issuedAt,expiresAt:issuedAt+60000})));
  const receipts=elapsed('admit',()=>prepared.map(p=>journal.admit(p.ticket)));
  // Benchmark-only injected clock. Wall-clock work is measured independently.
  const admissionWallMs=performance.now()-admissionStart;
  logicalNow=scope.cutoff;
  if(shared)shared.now=logicalNow;

  const transcript=elapsed('freezeAndRead',()=>{journal.freeze();return journal.transcript();});
  const votes=elapsed('witnessVotes',()=>signers.map(w=>w.vote(scope,transcript)));
  const proof={scope,transcript,authorityPublicKey:authority.publicKey,witnessPublicKeys:pubs,votes,now:clock()};
  const openings=elapsed('releaseOpenings',()=>prepared.map((p,i)=>({ticket:p.ticket,release:p.releaseOpening({...proof,receipt:receipts[i]})})));
  const approvals=new Map(receipts.map((r,i)=>[r.ticketId,fixtures[i].approval]));
  const plan=elapsed('verifyOpenAndReserve',()=>settlement.reserve({...proof,openings,resolveSender,resolveApproval:(id,t)=>id===senderId?approvals.get(t):null}));
  check(plan.entries.length===count&&plan.entries.every((e,i)=>e.transactionBase64===fixtures[i].bytes.toString('base64')),'Benchmark exact order mismatch');
  const phases=Object.keys(metrics);
  metrics.activeWork=phases.reduce((sum,k)=>sum+metrics[k],0);
  return {admissionWallMs,metrics,wireBytes:fixtures[0].bytes.length,ticketBytes:Buffer.byteLength(JSON.stringify(prepared[0].ticket)),openingBytes:Buffer.byteLength(JSON.stringify(openings[0].release))};
 }finally{for(const r of resources.reverse())r.close();rmSync(dir,{recursive:true,force:true});}
}
const groups=[];
async function measure(orders,iterations,shared=null){
 console.log('Benchmarking '+orders+' order(s) per batch; one warm-up, '+iterations+' measured samples.');
 await runBatch(orders,shared);const rows=[];for(let i=0;i<iterations;i++)rows.push(await runBatch(orders,shared));
 const metrics=Object.fromEntries(Object.keys(rows[0].metrics).map(k=>[k,summarizeTimings(rows.map(r=>r.metrics[k]))]));
 groups.push({storageMode:shared?'reused-witness-and-settlement':'cold-all-databases',ordersPerBatch:orders,iterations,metrics,admissionBudgetComparison:summarizeAdmissionBudgets(rows.map(r=>r.admissionWallMs)),wireBytes:rows[0].wireBytes,ticketJsonBytes:rows.map(r=>r.ticketBytes),openingJsonBytes:rows.map(r=>r.openingBytes)});
}
let sharedSetupMs=null;
if(compare){
 const dir=mkdtempSync(join(tmpdir(),'qg-bench-reuse-')),resources=[],shared={now:Date.now()};
 try{
  const t=performance.now();
  shared.signers=witnesses.slice(0,3).map((w,i)=>{const x=new GhostWitness(join(dir,'witness-'+i+'.sqlite'),{privateKey:w.privateKey,witnessPublicKeys:pubs,authorityPublicKey:authority.publicKey,clock:()=>shared.now});resources.push(x);return x;});
  shared.settlement=new SettlementJournal(join(dir,'settlement.sqlite'));resources.push(shared.settlement);
  sharedSetupMs=performance.now()-t;
  for(const [orders,iterations] of [[1,12],[4,6]]){
   await measure(orders,iterations);
   await measure(orders,iterations,shared);
  }
 }finally{for(const r of resources.reverse())r.close();rmSync(dir,{recursive:true,force:true});}
}else{
 for(const [orders,iterations] of [[1,12],[4,6]])await measure(orders,iterations);
}
console.log(JSON.stringify({state:'local-crypto-benchmark-complete',node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model??'unknown',keyGenerationMs:Math.round(keyGenerationMs*1000)/1000,clockMode:'controlled-test-clock-no-real-cutoff-wait',logicalCutoffMs:1000,admissionBudgetComparisonIsHypothetical:true,storage:'local-file-sqlite',comparisonMode:compare,sharedSetupMs:sharedSetupMs===null?null:Math.round(sharedSetupMs*1000)/1000,groups,networkRequests:0,submittedTransactions:0,realFunds:false,mevProtectionDemonstrated:false},null,2));
