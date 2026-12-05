import * as c from 'node:crypto';
import {mkdtempSync,writeFileSync,openSync,closeSync,readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createConnection} from 'node:net';
import {setTimeout as sleep} from 'node:timers/promises';
import {base58} from '../src/guard.js';
import {validateLocalGenesis} from '../src/local-rehearsal.js';
import {verifyRaydiumAccounts,verifyRaydiumLedger} from '../src/raydium-evidence.js';
import {GhostJournal} from '../src/journal.js';
import {GhostWitness,witnessAudience} from '../src/witness.js';
import {keyFingerprint} from '../src/ticket.js';
import {prepareSettlementOrder,SettlementJournal} from '../src/settlement.js';
import {fetchPublicFixture,pubkey,syntheticTokenAccount,buildRaydiumFixtureSwap,USDC,WSOL,CHALLENGE_INPUT} from '../src/raydium-fork.js';
import {RAYDIUM_CPMM,SPL_TOKEN} from '../src/raydium.js';
import {waitForRaydiumProbe} from '../src/program-ready.js';
import {readQuote,compareQuotes,submitLocalOnce} from '../src/order-challenge.js';
import {classifyReservedQuote} from '../src/quote-status.js';
import {buildGuardNegativeProbes,verifyNegativeGuardProbe} from '../src/guard-negative.js';
import {assertGuardRejection,verifyGuardRollback,assertUnchangedSwapState} from '../src/guard-rollback.js';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
check(process.argv.length===3&&['--execute-local-fork','--challenge-local-ordering','--execute-local-state-guard','--verify-local-guard-rollback','--verify-local-guard-negative'].includes(process.argv[2]),'Use --execute-local-fork, --challenge-local-ordering, --execute-local-state-guard --verify-local-guard-rollback or --verify-local-guard-negative');
const challenge=process.argv[2]==='--challenge-local-ordering';
const rollback=process.argv[2]==='--verify-local-guard-rollback';
const negativeOnly=process.argv[2]==='--verify-local-guard-negative';
const guarded=process.argv[2]==='--execute-local-state-guard'||rollback||negativeOnly;
const interference=challenge||rollback;
let guardBinary,guardSha,guardId;
if(guarded){
 check(typeof process.env.QG_GUARD_ELF==='string'&&/^[0-9a-f]{64}$/.test(process.env.QG_GUARD_SHA256??''),'Specify QG_GUARD_ELF and QG_GUARD_SHA256 for the compiled local program');
 guardBinary=readFileSync(process.env.QG_GUARD_ELF);guardSha=c.createHash('sha256').update(guardBinary).digest('hex');
 check(guardSha===process.env.QG_GUARD_SHA256&&guardBinary.length>64&&guardBinary.length<=4*1024*1024&&guardBinary.subarray(0,4).equals(Buffer.from([127,69,76,70])),'Unexpected local guard ELF or hash');
 guardId=pubkey(c.generateKeyPairSync('ed25519').publicKey);
}
check(typeof c.encapsulate==='function'&&typeof c.decapsulate==='function','Node 24 native crypto required');
const port=8897, url='http://127.0.0.1:8897';
const available=port=>new Promise(resolve=>{const s=createConnection({host:'127.0.0.1',port});s.once('connect',()=>{s.destroy();resolve(false);});s.once('error',e=>resolve(e.code==='ECONNREFUSED'));s.setTimeout(1000,()=>{s.destroy();resolve(false);});});
for(const p of [port,port+1,9911,19099])check(await available(p),'Port occupied: '+p+'; no existing validator will be stopped');
let rpcId=0;
const methods=new Set(['getGenesisHash','getVersion','getSlot','getBlockHeight','getMultipleAccounts','getLatestBlockhash','getFeeForMessage','simulateTransaction','sendTransaction','getSignatureStatuses','getTransaction']);
const call=async(method,params=[])=>{
 check(methods.has(method)&&(!negativeOnly||method!=='sendTransaction'),'Local RPC method refused');const id=++rpcId;
 const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'content-type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
 check(response.ok,'Local RPC HTTP error');const r=await response.json();check(r.jsonrpc==='2.0'&&r.id===id&&!r.error&&Object.hasOwn(r,'result'),'Local RPC rejected '+method);return r.result;
};
console.log('Fetching finalized public Raydium fixture (read-only).');
const fixture=await fetchPublicFixture();
const payer=c.generateKeyPairSync('ed25519'),source=pubkey(c.generateKeyPairSync('ed25519').publicKey),destination=pubkey(c.generateKeyPairSync('ed25519').publicKey);
const accounts={...fixture.roles,payer:pubkey(payer.publicKey),source,destination};
const competitor=interference?c.generateKeyPairSync('ed25519'):null;
const competingAccounts=interference?{...fixture.roles,payer:pubkey(competitor.publicKey),source:pubkey(c.generateKeyPairSync('ed25519').publicKey),destination:pubkey(c.generateKeyPairSync('ed25519').publicKey)}:null;
const rollbackPayerFixture=rollback?[{address:accounts.payer,account:{lamports:1000000000,owner:'11111111111111111111111111111111',executable:false,rentEpoch:0,data:['','base64']}}]:[];
const competingFixtures=interference?[{address:competingAccounts.payer,account:{lamports:1000000000,owner:'11111111111111111111111111111111',executable:false,rentEpoch:0,data:['','base64']}},{address:competingAccounts.source,account:syntheticTokenAccount(USDC,competingAccounts.payer,challenge?CHALLENGE_INPUT:10000000n,{challenge})},{address:competingAccounts.destination,account:syntheticTokenAccount(WSOL,competingAccounts.payer,0n)}]:[];
const dir=mkdtempSync(join(homedir(),'qg-raydium-fork.'));const binaryPath=join(dir,'cpmm.so');writeFileSync(binaryPath,fixture.binary,{mode:0o600});
const args=['--log','--ledger',join(dir,'ledger'),'--bind-address','127.0.0.1','--rpc-port',String(port),'--faucet-port','9911','--gossip-port','19099','--dynamic-port-range','19100-19150','--mint',rollback?pubkey(c.generateKeyPairSync('ed25519').publicKey):accounts.payer,'--bpf-program',RAYDIUM_CPMM,binaryPath];
if(guarded){const guardPath=join(dir,'ghost-state-guard.so');writeFileSync(guardPath,guardBinary,{mode:0o600});args.push('--bpf-program',guardId,guardPath);console.log('Local Ghost State Guard: '+guardId+' SHA256 '+guardSha);}
for(const row of [...fixture.accounts,...rollbackPayerFixture,...competingFixtures,{address:source,account:syntheticTokenAccount(USDC,accounts.payer,10000000n)},{address:destination,account:syntheticTokenAccount(WSOL,accounts.payer,0n)}]){
 const path=join(dir,row.address+'.json');writeFileSync(path,JSON.stringify({pubkey:row.address,account:row.account}),{mode:0o600});args.push('--account',row.address,path);
}
const fd=openSync(join(dir,'validator.log'),'w',0o600);console.log('Starting dedicated local validator: '+dir);
const child=spawn('solana-test-validator',args,{stdio:['ignore',fd,fd]});closeSync(fd);
let childError=null;child.once('error',e=>{childError=e;});
const stop=()=>{if(child.exitCode===null&&child.signalCode===null&&child.pid)child.kill('SIGTERM');};
process.once('SIGINT',()=>{stop();process.exit(130);});process.once('SIGTERM',()=>{stop();process.exit(143);});
const resources=[];
rehearsal: try{
 let genesis;const deadline=Date.now()+120000;
 while(Date.now()<deadline){if(childError)throw childError;check(child.exitCode===null&&child.signalCode===null,'Validator exited; inspect '+join(dir,'validator.log'));try{genesis=await call('getGenesisHash');break;}catch{await sleep(500);}}
 check(genesis,'Local validator startup timeout');validateLocalGenesis(genesis,genesis);
 const version=await call('getVersion');
 console.log('Waiting for finalized bank and Raydium program readiness (simulation only).');
 const readiness=await waitForRaydiumProbe({call,programId:RAYDIUM_CPMM,assertAlive:()=>check(!childError&&child.exitCode===null&&child.signalCode===null,'Validator stopped during readiness check'),buildNegative:blockhash=>buildRaydiumFixtureSwap({payer,accounts,blockhash,minimumOut:0xffffffffffffffffn})});
 const reject=readiness.probe;
 if(readiness.timedOut||!(reject?.err?.InstructionError?.[0]===2&&reject.err.InstructionError[1]?.Custom===6005)){
  const details={state:'local-raydium-negative-simulation-failed',validatorVersion:version?.['solana-core'],readinessAttempts:readiness.attempts,readinessFinalizedSlot:readiness.slot,readinessTimedOut:readiness.timedOut,programSha256:fixture.programSha256,programDeploymentSlot:fixture.programDeploymentSlot,elfFlags:fixture.binary.length>=52?fixture.binary.readUInt32LE(48):null,elfLength:fixture.binary.length,error:reject?.err??null,logs:reject?.logs??[],unitsConsumed:reject?.unitsConsumed??null};
  writeFileSync(join(dir,'failure.json'),JSON.stringify(details,null,2)+'\n',{mode:0o600});
  console.error(JSON.stringify(details,null,2));
  throw Error('Expected actual Raydium slippage rejection; diagnostic evidence saved to '+join(dir,'failure.json')+'; inspect validator.log');
 }
 console.log('Raydium slippage rejection verified at finalized bank '+readiness.slot+' after '+readiness.attempts+' readiness checks.');
 const latest=(await call('getLatestBlockhash',[{commitment:'confirmed',minContextSlot:readiness.slot}]))?.value;
 check(Number.isSafeInteger(latest?.lastValidBlockHeight),'Missing transaction expiration height');
 const ordinary=buildRaydiumFixtureSwap({payer,accounts,blockhash:latest?.blockhash});
 const snapshot=await verifyRaydiumAccounts(ordinary.policy,{call,expectedGenesisHash:genesis,minContextSlot:readiness.slot,includeStateCommitment:guarded});
 const stateGuard=guarded?{programId:guardId,root:snapshot.stateRoot}:undefined;
 const swap=guarded?buildRaydiumFixtureSwap({payer,accounts,blockhash:latest?.blockhash,stateGuard}):ordinary;
 check(snapshot.source===10000000n&&snapshot.destination===0n,'Unexpected synthetic account balances');
 const simOptions={encoding:'base64',sigVerify:true,replaceRecentBlockhash:false,commitment:'confirmed',minContextSlot:readiness.slot};
 if(negativeOnly){
  const start=performance.now();
  const positive=(await call('simulateTransaction',[swap.bytes.toString('base64'),simOptions]))?.value;
  check(positive?.err===null&&positive.logs?.includes('Program '+guardId+' success'),'Known-good guard simulation failed: '+JSON.stringify(positive));
  const positiveMs=performance.now()-start;
  const results=[];
  for(const probe of buildGuardNegativeProbes({msg:swap.msg,bytes:swap.bytes,payer})){
   check(!childError&&child.exitCode===null&&child.signalCode===null,'Dedicated validator stopped');
   validateLocalGenesis(genesis,await call('getGenesisHash'));
   const t=performance.now();
   const result=(await call('simulateTransaction',[probe.bytes.toString('base64'),simOptions]))?.value;
   const elapsedMs=Math.round((performance.now()-t)*1000)/1000;
   results.push({name:probe.name,error:result?.err??null,logs:result?.logs??[],unitsConsumed:result?.unitsConsumed??null,elapsedMs});
   writeFileSync(join(dir,'negative-probes.json'),JSON.stringify(results,null,2)+'\n',{mode:0o600});
   verifyNegativeGuardProbe(result,guardId,{wrongRoot:probe.name==='wrong-root'});
   console.log('Guard rejected '+probe.name+' at instruction 2');
  }
  const after=await verifyRaydiumAccounts(ordinary.policy,{call,expectedGenesisHash:genesis,minContextSlot:snapshot.slot,includeStateCommitment:true});
  const unchanged=assertUnchangedSwapState(snapshot,after,snapshot.slot);
  const output={state:'local-guard-negative-verified',genesis,validatorVersion:version?.['solana-core'],guardProgramId:guardId,guardProgramSha256:guardSha,sourceSnapshotSlot:fixture.snapshotSlot,raydiumProgramSha256:fixture.programSha256,positiveSimulationUnits:positive.unitsConsumed??null,positiveSimulationMs:Math.round(positiveMs*1000)/1000,negativeProbesPassed:results.length,negativeProbes:results.map(({logs,...row})=>row),...unchanged,submittedTransactions:0,realFunds:false,mevProtectionDemonstrated:false};
  writeFileSync(join(dir,'evidence.json'),JSON.stringify(output,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(output,null,2));
  break rehearsal;
 }
 const quote=async transaction=>readQuote((await call('simulateTransaction',[transaction.bytes.toString('base64'),{...simOptions,accounts:{encoding:'base64',addresses:[accounts.destination]}}]))?.value,SPL_TOKEN);
 const baseline=challenge?await quote(swap):null;
 let challengeEvidence=null;
 const sender=c.generateKeyPairSync('ml-dsa-65'),authority=c.generateKeyPairSync('ml-dsa-65'),keys=Array.from({length:4},()=>c.generateKeyPairSync('ml-dsa-65')),pubs=keys.map(k=>k.publicKey),senderId=keyFingerprint(sender.publicKey);
 const issuedAt=Date.now(),scope={network:'localnet',audience:witnessAudience(pubs),epoch:c.randomBytes(16).toString('hex'),cutoff:issuedAt+4000,maxOrders:1,authority:keyFingerprint(authority.publicKey)};
 const resolveSender=id=>id===senderId?sender.publicKey:null;
 const journal=new GhostJournal(':memory:',{scope,authorityPrivateKey:authority.privateKey,resolveSender});resources.push(journal);
 const order=prepareSettlementOrder(swap.bytes,swap.approval,sender.privateKey,{scope,witnessPublicKeys:pubs,issuedAt,expiresAt:issuedAt+60000});const receipt=journal.admit(order.ticket);
 await sleep(Math.max(0,scope.cutoff-Date.now())+5);journal.freeze();const transcript=journal.transcript();
 const votes=keys.slice(0,3).map(k=>{const w=new GhostWitness(':memory:',{privateKey:k.privateKey,witnessPublicKeys:pubs,authorityPublicKey:authority.publicKey});resources.push(w);return w.vote(scope,transcript);});
 const proof={scope,transcript,authorityPublicKey:authority.publicKey,witnessPublicKeys:pubs,votes,receipt};const release=order.releaseOpening(proof);
 const settlement=new SettlementJournal(join(dir,'reservations.sqlite'));resources.push(settlement);
 const plan=settlement.reserve({...proof,openings:[{ticket:order.ticket,release}],resolveSender,resolveApproval:(id,t)=>id===senderId&&t===receipt.ticketId?swap.approval:null});
 const entry=plan.entries[0];check(plan.entries.length===1&&entry.transactionBase64===swap.bytes.toString('base64'),'Exact transaction mismatch');
 if(rollback){
  // Only the explicit local negative-test mode deliberately submits an expected failure.
  const assertLocal=(expected,actual)=>{check(!childError&&child.exitCode===null&&child.signalCode===null,'Local validator exited');validateLocalGenesis(expected,actual);};
  const initial=(await call('simulateTransaction',[entry.transactionBase64,{...simOptions,accounts:{encoding:'base64',addresses:[accounts.destination]}}]))?.value;
  check(initial?.err===null&&initial.logs?.includes('Program '+guardId+' success'),'Original guarded order did not simulate successfully: '+JSON.stringify(initial));
  const initialOutput=readQuote(initial,SPL_TOKEN);
  const next=(await call('getLatestBlockhash',[{commitment:'confirmed'}]))?.value;
  const independent=buildRaydiumFixtureSwap({payer:competitor,accounts:competingAccounts,blockhash:next?.blockhash});
  await verifyRaydiumAccounts(independent.policy,{call,expectedGenesisHash:genesis});
  console.log('Reserved guarded order; finalizing independent synthetic 1 USDC trade.');
  const competition=await submitLocalOnce({call,swap:independent,expectedGenesis:genesis,verify:verifyRaydiumLedger,assertLocal});
  const before=await verifyRaydiumAccounts(ordinary.policy,{call,expectedGenesisHash:genesis,minContextSlot:competition.slot,includeStateCommitment:true});
  check(before.stateRoot!==stateGuard.root&&before.source===snapshot.source&&before.destination===snapshot.destination,'Independent trade did not change only the external pool state');
  const options={...simOptions,minContextSlot:before.slot};
  const fresh=(await call('getLatestBlockhash',[{commitment:'confirmed',minContextSlot:before.slot}]))?.value;
  const control=buildRaydiumFixtureSwap({payer,accounts,blockhash:fresh?.blockhash});
  const controlResult=(await call('simulateTransaction',[control.bytes.toString('base64'),{...options,accounts:{encoding:'base64',addresses:[accounts.destination]}}]))?.value;
  const stale=(await call('simulateTransaction',[entry.transactionBase64,options]))?.value;
  const diagnostics={state:'local-guard-rollback-precheck',guardProgramId:guardId,guardProgramSha256:guardSha,genesis,approvedStateRoot:stateGuard.root,changedStateRoot:before.stateRoot,competingSignature:competition.signature,competingFinalizedSlot:competition.slot,reservedSignature:entry.transaction.signature,planId:plan.planId,initialOutputRaw:initialOutput.toString(),staleError:stale?.err??null,staleLogs:stale?.logs??[],controlError:controlResult?.err??null,controlLogs:controlResult?.logs??[],realFunds:false};
  writeFileSync(join(dir,'rollback-precheck.json'),JSON.stringify(diagnostics,null,2)+'\n',{mode:0o600});
  assertGuardRejection(stale,guardId);
  const controlOutput=readQuote(controlResult,SPL_TOKEN);
  check(controlOutput>=ordinary.verified.minimumOut,'Ordinary control does not meet the signed minimum');
  const height=await call('getBlockHeight',[{commitment:'confirmed',minContextSlot:before.slot}]);
  check(Number.isSafeInteger(height)&&height<=latest.lastValidBlockHeight,'Reserved order expired; no re-signing authorized');
  const fee=(await call('getFeeForMessage',[swap.msg.toString('base64'),{commitment:'confirmed'}]))?.value;
  check(Number.isSafeInteger(fee)&&fee>0&&fee<=1000000,'Unexpected local negative-test fee');
  assertLocal(genesis,await call('getGenesisHash'));
  const signature=entry.transaction.signature;
  console.log('Submitting expected stale-state failure ONCE to isolated local validator: '+signature);
  const ack=await call('sendTransaction',[entry.transactionBase64,{encoding:'base64',skipPreflight:true,preflightCommitment:'confirmed',maxRetries:0,minContextSlot:before.slot}]);
  check(ack===signature,'Acknowledgement mismatch; reconcile signature without retry');
  let record;const deadline=Date.now()+90000;
  while(Date.now()<deadline){
   const status=(await call('getSignatureStatuses',[[signature],{searchTransactionHistory:true}]))?.value?.[0];
   if(status){
    check(status.err?.InstructionError?.[0]===2&&status.err.InstructionError[1]?.Custom===1,'Unexpected negative-test execution outcome; do not retry');
    if(status.confirmationStatus==='finalized'){record=await call('getTransaction',[signature,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);if(record)break;}
   }
   await sleep(500);
  }
  check(record,'No finalized rejection record; reconcile signature without retry');
  writeFileSync(join(dir,'rollback-ledger.json'),JSON.stringify(record,null,2)+'\n',{mode:0o600});
  const failed=verifyGuardRollback(record,{bytes:swap.bytes,programId:guardId,expectedFee:fee,minSlot:competition.slot+1,accountCount:swap.verified.transaction.resolvedAccounts.length});
  const after=await verifyRaydiumAccounts(ordinary.policy,{call,expectedGenesisHash:genesis,minContextSlot:failed.slot,includeStateCommitment:true});
  const unchanged=assertUnchangedSwapState(before,after,failed.slot);
  const output={...diagnostics,state:'local-guard-rollback-verified',validatorVersion:version?.['solana-core'],sourceSnapshotSlot:fixture.snapshotSlot,programSha256:fixture.programSha256,guardedTransactionBytes:swap.bytes.length,ordinaryControlSimulationPassed:true,ordinaryControlOutputRaw:controlOutput.toString(),staleGuardRejectionCode:1,staleSubmitted:true,staleFinalized:true,signature,...failed,...unchanged,externalOrderingPrevented:false,mevProtectionDemonstrated:false};
  writeFileSync(join(dir,'evidence.json'),JSON.stringify(output,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(output,null,2));
  break rehearsal;
 }
 if(challenge){
  console.log('Reserved Ghost order; testing independent local pool-state change.');
  const latestCompeting=(await call('getLatestBlockhash',[{commitment:'finalized'}]))?.value;
  const competingSwap=buildRaydiumFixtureSwap({payer:competitor,accounts:competingAccounts,blockhash:latestCompeting?.blockhash,challenge:true});
  await verifyRaydiumAccounts(competingSwap.policy,{call,expectedGenesisHash:genesis});
  const competingEvidence=await submitLocalOnce({call,swap:competingSwap,expectedGenesis:genesis,verify:verifyRaydiumLedger,assertLocal:(expected,actual)=>{check(child.exitCode===null&&child.signalCode===null,'Local validator exited');validateLocalGenesis(expected,actual);}});
  const fresh=(await call('getLatestBlockhash',[{commitment:'finalized',minContextSlot:competingEvidence.slot}]))?.value;
  const strict=buildRaydiumFixtureSwap({payer,accounts,blockhash:fresh?.blockhash,minimumOut:baseline});
  const stale=(await call('simulateTransaction',[strict.bytes.toString('base64'),{...simOptions,minContextSlot:competingEvidence.slot}]))?.value;
  check(stale?.err?.InstructionError?.[0]===2&&stale.err.InstructionError[1]?.Custom===6005,'Expected stale strict quote to reject');
  const height=await call('getBlockHeight',[{commitment:'confirmed',minContextSlot:competingEvidence.slot}]);
  check(Number.isSafeInteger(height),'Invalid current block height');
  const post=(await call('simulateTransaction',[entry.transactionBase64,{...simOptions,minContextSlot:competingEvidence.slot,accounts:{encoding:'base64',addresses:[accounts.destination]}}]))?.value;
  const status=height>latest.lastValidBlockHeight?'expired-blockhash':classifyReservedQuote(post);
  const diagnostic={state:'local-ordering-challenge-'+status,genesis,validatorVersion:version?.['solana-core'],baselineOutputRaw:baseline.toString(),competingInputRaw:competingEvidence.input.toString(),competingSignature:competingEvidence.signature,competingFinalizedSlot:competingEvidence.slot,strictQuoteRejectionCode:6005,reservedSignature:entry.transaction.signature,planId:plan.planId,currentBlockHeight:height,lastValidBlockHeight:latest.lastValidBlockHeight,simulationError:post?.err??null,simulationLogs:post?.logs??[],reservedSubmitted:false,externalOrderingPrevented:false,mevProtectionDemonstrated:false,realFunds:false};
  writeFileSync(join(dir,'reserved-quote.json'),JSON.stringify(diagnostic,null,2)+'\n',{mode:0o600});
  if(status!=='success'){
   console.log(JSON.stringify(diagnostic,null,2));
   if(status==='minimum-output-rejected'){
    console.log('Original signed minimum-output bound rejected the changed pool; reserved swap not submitted.');
    break rehearsal;
   }
   throw Error('Reserved order cannot be submitted; inspect reserved-quote.json; no replacement or retry authorized');
  }
  const after=readQuote(post,SPL_TOKEN);
  challengeEvidence={...compareQuotes(baseline,after),competingInputRaw:competingEvidence.input.toString(),competingSignature:competingEvidence.signature,competingFinalizedSlot:competingEvidence.slot,strictQuoteRejectionCode:6005,externalOrderingPrevented:false};
  console.log(JSON.stringify(challengeEvidence,null,2));
 }
 const currentHeight=await call('getBlockHeight',[{commitment:'confirmed'}]);
 check(Number.isSafeInteger(currentHeight)&&currentHeight<=latest.lastValidBlockHeight,'Reserved order blockhash expired; no replacement authorized');
 const sim=(await call('simulateTransaction',[entry.transactionBase64,simOptions]))?.value;
 if(guarded){writeFileSync(join(dir,'guard-positive-simulation.json'),JSON.stringify({error:sim?.err??null,logs:sim?.logs??[],unitsConsumed:sim?.unitsConsumed??null},null,2)+'\n',{mode:0o600});check(sim?.err===null&&sim.logs?.includes('Program '+guardId+' success'),'Guarded swap simulation failed: '+JSON.stringify(sim));}
 check(sim?.err===null,'Raydium positive simulation failed: '+JSON.stringify(sim?.err));
 const fee=(await call('getFeeForMessage',[swap.msg.toString('base64'),{commitment:'confirmed'}]))?.value;check(Number.isSafeInteger(fee)&&fee<=1000000,'Unexpected local fee');
 check(child.exitCode===null&&child.signalCode===null,'Validator exited');validateLocalGenesis(genesis,await call('getGenesisHash'));
 const signature=entry.transaction.signature;console.log('Submitting once to dedicated local validator: '+signature);
 const ack=await call('sendTransaction',[entry.transactionBase64,{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:0}]);check(ack===signature,'Acknowledgement mismatch; reconcile signature, no retry');
 let record;const confirmDeadline=Date.now()+90000;
 while(Date.now()<confirmDeadline){const status=(await call('getSignatureStatuses',[[signature],{searchTransactionHistory:true}]))?.value?.[0];if(status){check(status.err===null,'Swap failed on local ledger');if(status.confirmationStatus==='finalized'){record=await call('getTransaction',[signature,{encoding:'base64',commitment:'finalized',maxSupportedTransactionVersion:0}]);if(record)break;}}await sleep(500);}
 check(record,'No finalized record; reconcile signature, no retry');
 const evidence=verifyRaydiumLedger(record,swap.bytes,swap.approval,swap.policy,{guarded});check(evidence.feeLamports===fee,'Finalized fee differs from quote');
 if(challenge)check(evidence.slot>=challengeEvidence.competingFinalizedSlot&&evidence.output.toString()===challengeEvidence.postCompetitionOutputRaw,'Finalized challenge outcome mismatch');
 let guardEvidence=null;
 if(guarded){
  check(record.meta.logMessages?.includes('Program '+guardId+' success'),'Finalized guard success log missing');
  const changed=await verifyRaydiumAccounts(ordinary.policy,{call,expectedGenesisHash:genesis,minContextSlot:evidence.slot,includeStateCommitment:true});
  check(changed.stateRoot!==stateGuard.root,'Pool commitment did not change');
  const next=(await call('getLatestBlockhash',[{commitment:'confirmed',minContextSlot:changed.slot}]))?.value;
  const stale=buildRaydiumFixtureSwap({payer,accounts,blockhash:next?.blockhash,stateGuard});
  const control=buildRaydiumFixtureSwap({payer,accounts,blockhash:next?.blockhash});
  const options={...simOptions,minContextSlot:changed.slot};
  const staleResult=(await call('simulateTransaction',[stale.bytes.toString('base64'),options]))?.value;
  const controlResult=(await call('simulateTransaction',[control.bytes.toString('base64'),options]))?.value;
  const diagnostics={guardProgramId:guardId,guardProgramSha256:guardSha,approvedStateRoot:stateGuard.root,changedStateRoot:changed.stateRoot,guardedTransactionBytes:swap.bytes.length,staleError:staleResult?.err??null,staleLogs:staleResult?.logs??[],controlError:controlResult?.err??null,controlLogs:controlResult?.logs??[],staleSubmitted:false};
  writeFileSync(join(dir,'guard-stale-simulation.json'),JSON.stringify(diagnostics,null,2)+'\n',{mode:0o600});
  check(staleResult?.err?.InstructionError?.[0]===2&&staleResult.err.InstructionError[1]?.Custom===1&&staleResult.logs?.includes('Program '+guardId+' invoke [1]')&&!staleResult.logs?.some(line=>line.startsWith('Program '+RAYDIUM_CPMM+' invoke')),'Expected stale-state rejection before Raydium invocation: '+JSON.stringify(diagnostics));
  check(controlResult?.err===null,'Unprotected control did not simulate successfully; independent guard effect not isolated: '+JSON.stringify(diagnostics));
  guardEvidence={...diagnostics,staleGuardRejectionCode:1,guardedSwapFinalized:true,ordinaryControlSimulationPassed:true};
 }
 const output={state:guarded?'local-state-guard-verified':challenge?'local-ordering-challenge-finalized':'local-raydium-swap-finalized',...challengeEvidence,...guardEvidence,genesis,validatorVersion:version?.['solana-core'],sourceSnapshotSlot:fixture.snapshotSlot,sourceProgramDeploymentSlot:fixture.programDeploymentSlot,programSha256:fixture.programSha256,pool:accounts.pool,signature,planId:plan.planId,slippageRejectionCode:6005,simulationUnits:sim.unitsConsumed??null,slot:evidence.slot,inputRaw:evidence.input.toString(),outputRaw:evidence.output.toString(),feeLamports:fee,realFunds:false,mevProtectionDemonstrated:false};
 writeFileSync(join(dir,'evidence.json'),JSON.stringify(output,null,2)+'\n',{mode:0o600});console.log(JSON.stringify(output,null,2));
}finally{for(const r of resources.reverse())r.close();stop();if(child.pid&&child.exitCode===null&&child.signalCode===null){await Promise.race([new Promise(r=>child.once('exit',r)),sleep(5000)]);if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');}}
