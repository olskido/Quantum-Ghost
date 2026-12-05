# Atomic Raydium state guard — research prototype

> **v0.16 research update:** See [REVIEW_REMEDIATION.md](REVIEW_REMEDIATION.md) and the current [README](../README.md). Historical milestones below retain their original version context. Signed tickets now require v2 plaintext commitment and salt at reveal; v1 rejected. Mainnet relay disabled; no production release.

Status: successful owner-reported local validator execution, independent synthetic rollback, seven negative simulations and same-machine locked binary reproduction. Independent reviewer did not rerun validator tests. Not deployed to a public network. No custody, PDA vault, token authority or CPI. Existing three-instruction Raydium SDK route is unchanged by default. This prototype is deliberately opt-in and must not be used for real funds.

## Guarantee under test

A trader approves a commitment to a particular finalized CPMM pool snapshot. The signed transaction has exactly four top-level instructions: ComputeBudget limit, ComputeBudget price, Ghost State Guard, Raydium swap_base_input. The guard reads the real Instructions sysvar, checks its own position and the following Raydium instruction and checks that the four relevant accounts are the exact ones referenced by that swap. It verifies the owner and a hash of account address, owner, lamports, length and entire data for configuration, pool, input vault and output vault, in that order. The guarded swap must fail if the approved state has changed. Solana transactions execute atomically, so there is no other transaction interleaved between this assertion and its following swap.

A lamport-only state change (including a dust deposit) can invalidate this exact root. Independently pre-signed same-pool swaps using the same pre-state conflict after the first state-changing swap. At most one guarded order per pool is the documented research restriction, not a generic API enforcement. This enforces an exact state precondition for the trader's signed route, NOT FIFO ordering of external trades. Another trader can move the pool first and cause rejection, rather than forcing a worse fill. It does not ensure inclusion, fairness, pool exclusivity, independent witness consensus, code immutability or quantum-safe chain signatures. Strict state pinning can cause frequent rejection in active pools; an adversary may intentionally cause denial of service. Fees can still be charged for a failed transaction. Slippage limits remain necessary. It is not a complete price model or proof of finality. The on-chain program has no funds management authority and does not verify PQ witnesses. Users who sign a direct swap without the guard are outside this guarantee.

## Commitment encoding

SHA-256 for each leaf over the literal ASCII QG/STATE/ACCOUNT/1, 32 raw address bytes, 32 raw owner bytes, lamports as little-endian u64, data length as little-endian u32 and exact account data. Root is SHA-256 of ASCII QG/STATE/ROOT/1 followed by four ordered leaves. No JSON encoding or base58 inside hashes. Duplicate account addresses are rejected. The client takes independently reviewed account bytes from a coherent finalized snapshot and must not silently refresh the signed commitment after a state change. The program accepts a 32-byte root and reads the actual accounts at execution.

The JavaScript helper in src/state-commitment.js passed two unit tests in Node 22.16.0 (source and test Git blobs match). Cross-language vector for index i=0..3: address = byte(i+1) repeated 32 times, owner = byte(8 if i<2 else 9) repeated 32 times, lamports = 100+i, data = [i,42]. Expected root bbbdb79ac4ff68bd86c1178aa2c49ca3af9d5a869cb499e02b0561815a501475.

## Mandatory next integration gates

1. Run the current v0.9 local ordering challenge and record actual results. Do not claim it passed without evidence.
2. In a separate branch, compile programs/state-guard using a pinned SBF toolchain and generate a Cargo.lock; the assistant container has neither cargo nor cargo-build-sbf. Record toolchain and ELF SHA-256. Review source against pinned Solana APIs and test cross-language vector.
3. Extend the strict SDK policy with an explicit four-instruction guarded mode, separate from the existing three-instruction policy. Pin guard program identity and trusted local ELF, exact guard account metas and root, same Raydium roles/amounts/priority fee, no extra instructions, approved message digest, size and blockhash expiry. Do not relax default policy. Use a fresh local validator seeded with the existing Raydium fixture and compiled guard. No production program address.
4. With fixed initial snapshot, prove valid guarded swap finalizes and balances reconcile. Then modify pool through the existing fixed synthetic competing local swap; simulate the original guarded transaction and require guard error at index 2 (custom 1), with no successful Raydium invocation. Compare with the loose minimum-only control. Verify failed actual local transaction rolls back state, except allowed fee, with no output tokens. Do not auto-refresh a commitment.
5. Reject substituted vault/config, wrong account order/owner, incorrect root, extra instruction, wrong program ID and missing guard; measure transaction bytes, compute usage, stale rejection rate. Record exact program and fixture versions, genesis, signatures and ledger evidence. All execution local with synthetic funds and no real keys.
6. Claude independent review of guard, Rust dependencies, on-chain instruction introspection, account privileges, failure semantics, program identity pinning and limits. No live deploy or real-money execution until explicit owner approval and release gates.

The prototype is intentionally not a new DEX and does not require custody or new liquidity. A genuinely protected batch venue would require a separate design and liquidity decision. This is a narrower practical guard for the existing public DEX route.

References: https://solana.com/docs/core/instructions/instruction-introspection ; https://solana.com/developers/docs/core/transactions ; https://docs.rs/solana-program/2.3.0/solana_program/

## Owner compilation acceptance and v0.10 rehearsal

The owner supplied successful optimized release compilation output for ghost-state-guard v0.1.0 from the unchanged Rust source at 308e0cb. Their active cargo-build-sbf is Solana 2.3.0 (default tools v1.48 / Rust 1.84.1); selecting --tools-version v1.57 fixed the Edition 2024 dependency issue. Build finished in 55.67 seconds, with two entrypoint macro unexpected_cfgs warnings and no compilation errors. Binary hash and generated Cargo.lock have not yet been supplied; this is owner terminal evidence rather than an independent reproducible build.

v0.10 adds an explicit guarded fixture mode with a random local-only program ID, hash-checked locally compiled ELF, a finalized state commitment from the verified pool/config/vault snapshot, independently checked signed instruction sequence and root, native witnessed order settlement, and finalized swap balance reconciliation. After the first successful guarded swap changes the pool, a newly signed test-only simulation with the old root must fail at Ghost instruction index 2 with custom code 1 and no Raydium invocation. An ordinary swap with the same new blockhash and minimum must simulate successfully against the changed state to isolate the guard's effect. No stale test is submitted or re-signing of the reserved order is allowed. This is the initial atomic guard verification, not the separate independently competing trade/failed-transaction rollback gate. No mainnet sends, deployments or real money.

Run from the owner repository with the same Agave 4.4.1 local validator and Node 24:

```sh
git pull --ff-only
nvm use 24
export PATH="$HOME/qg-tools/agave-4.4.1/solana-release/bin:$PATH"
npm run check
npm test
export QG_GUARD_ELF="$PWD/programs/state-guard/target/deploy/ghost_state_guard.so"
test -f "$QG_GUARD_ELF"
export QG_GUARD_SHA256="$(sha256sum "$QG_GUARD_ELF" | cut -d' ' -f1)"
sha256sum "$QG_GUARD_ELF" programs/state-guard/Cargo.lock
npm run rehearse:state-guard
```

The two added SDK regression tests and the complete new rehearsal have not yet been executed by the owner; expected native total 58 tests, 57 pass and one expected skip. The assistant verified the documented commitment vector independently via Python SHA-256, not the complete SDK or SBF execution. Generated target directories (including keypairs) are ignored; retain the lockfile for a reproducible build and never upload keypairs. Success state local-state-guard-verified requires exact finalized guarded swap, changed commitment, stale guard rejection, successful ordinary control simulation. Failures leave local logs and simulation diagnostics. Mainnet execution and security claims remain gated.

## v0.10 accepted local evidence; v0.11 independent rollback gate

Owner terminal at d2a5ac9 confirmed 57 pass, zero failures, one expected skip, and a successful guarded swap with stale-state simulation rejection and successful ordinary control. See evidence/local-state-guard-v0.10.json (recorded at 776e5d9). Guarded transaction 747 bytes; 31,353 simulated compute units; actual local swap 1 synthetic USDC to 0.017210034 local wSOL. ELF SHA-256 70fda69201b04353fc312badc72da885581a19df01f6aba3d01bf00c0ff78702; Cargo.lock SHA-256 1df9ad83532c70081c186b666b340e02a21136c021af06b56d21bcdafc49b2d1. Lockfile contents and reproducible build remain pending. Stale commitment was caused by the successful guarded swap, not an independent trade, and the rejected simulation was never submitted.

v0.11 adds a separate explicit local challenge. Before interference, the exact reserved witnessed guarded transaction must simulate successfully. A different freshly generated synthetic payer executes a fixed 1 test-USDC trade and finalizes. The committed pool state must change while the original user's source/destination amounts remain unchanged. A plain control with the same input/minimum must still simulate successfully; the original reserved bytes must fail at Ghost instruction index 2, custom error 1, before Raydium. Only then does the isolated negative-test branch deliberately send those exact original bytes once using skipPreflight:true and maxRetries:0. This is necessary to obtain finalized failed-transaction evidence, not a normal production submission option. No replacement, re-signing or retry. Dedicated loopback RPC and pinned local genesis only. Both synthetic payers receive bounded 1 test SOL; the oversized genesis mint goes to an unrelated fresh address to avoid unsafe JSON integer precision when verifying fees. The failed transaction must finalize with exact original bytes, unchanged non-payer lamport balances, only the expected fee debited from the payer, unchanged pool commitment and unchanged four relevant token balances in finalized snapshots. No real funds, no public sends. No Rust changes or rebuild required. Three new pure verifier tests passed on Node 22.16.0; the tested source and test Git blob hashes were verified identical. Full Node 24 and actual local validator challenge pending, expected 60 pass and one expected skip. Any failure, expired blockhash, unexpected simulation outcome or insufficient evidence must stop the challenge.

Run:
```sh
cd ~/Quantum-Ghost
git pull --ff-only
nvm use 24
export PATH="$HOME/qg-tools/agave-4.4.1/solana-release/bin:$PATH"
export QG_GUARD_ELF="$PWD/programs/state-guard/target/deploy/ghost_state_guard.so"
export QG_GUARD_SHA256=70fda69201b04353fc312badc72da885581a19df01f6aba3d01bf00c0ff78702
npm run check && npm test && npm run challenge:guard
```

Acceptance state local-guard-rollback-verified. This is independent pool-state interference with a scheduled local test and finalized fee-only rejection, not a live searcher or complete sandwich-resistance test. Still pending: actual adversarial rollback evidence, broader malicious substitution tests on-chain, realistic rejection/latency benchmark, immutable deployment policy and independent review. Guard does not enforce global FIFO or prevent outsiders from directly trading on Raydium. See official sendTransaction docs https://solana.com/docs/rpc/http/sendtransaction .
