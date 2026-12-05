# v0.9 local ordering challenge

Run from build/authenticated-orders with Node 24 and the previously working Agave 4.4.1:

```sh
git pull --ff-only
nvm use 24
export PATH="$HOME/qg-tools/agave-4.4.1/solana-release/bin:$PATH"
npm run check
npm test
npm run challenge:local
```

The script creates a fresh dedicated snapshot-seeded local validator, no mainnet signing or sending. Public RPC is restricted to read-only snapshot retrieval. The original single-swap mode remains available. In challenge mode only, a separate generated local payer is seeded with 1,000 synthetic USDC and test SOL. The original 1 synthetic USDC order is quoted on the initial pool, sealed, witnessed and reserved. A fixed unrelated local swap then finalizes before the reserved order; the program checks the exact competing swap ledger deltas. A new simulation with the initial exact quote as minimum must fail with the actual Raydium slippage code 6005. A separate simulation of the original reserved order, whose pre-approved loose minimum remains unchanged, must report a smaller output. The reserved order is submitted once, and actual finalized token deltas must match that smaller quote. No transaction retry on unknown outcome. A failed or unchanged quote is not success.

Expected state: local-ordering-challenge-finalized, with baselineOutputRaw, postCompetitionOutputRaw, outputLossRaw, outputLossBpsFloor, competingFinalizedSlot, strictQuoteRejectionCode 6005, externalOrderingPrevented false, mevProtectionDemonstrated false, realFunds false. Baseline and post-change quotes come from actual local program simulations; no synthetic numbers are reported as measured. The 1,000 synthetic USDC stress size is a fixed test assumption, not an optimized attack amount or production guidance.

This is a negative control / external ordering experiment, not a full sandwich attack or Jito performance benchmark. The trusted local simulator sees signed plaintext for the baseline; confidentiality from that simulator is not tested. The competing transaction is explicitly scheduled by the test, not a searcher observing an encrypted order. No back-run or attacker profit optimization is implemented. The local off-chain reservation does not lock an external DEX pool. A tighter minimum can reject an adverse fill, but cannot guarantee inclusion or prevent all MEV. Jito DontFront governs positions in a bundle, not arbitrary other transactions on the chain. See https://docs.jito.wtf/lowlatencytxnsend/ and https://solana.com/developers/docs/defi/mev-protection.

Next security design gate: choose between an isolated protected batch market with on-chain admission/sequence and external Raydium swaps with explicitly limited guarantees. A wrapper alone cannot prevent direct public Raydium calls. Do not claim global ordering enforcement, deployed independent witnesses, or quantum-safe Solana transaction signatures. Claude should independently review the architecture, threat model and test evidence before any live submission.

Verification in assistant environment: four new helper tests passed on Node 22.16.0, source and test Git blob hashes matched. The additional fixture regression, full Node 24 suite and actual challenge have not yet run. The assistant lacks a local validator. v0.8 owner evidence remains 47 passes, zero failures, one expected skip and a finalized Raydium swap. No paid infrastructure or real funds authorized.

## Owner regression and diagnostic fix

Owner output at 94722a6: 54 tests passed, zero failed, one expected skip. The actual challenge reached the post-competing-swap reserved-order simulation and stopped with the generic Quote simulation failed error. The earlier strict quote rejection gate was passed by control flow; no reserved order submission or finalized output comparison occurred. Exact underlying simulation error was not retained. The runner now fetches a confirmed blockhash before signing, retains lastValidBlockHeight, records current height, RPC error and logs in reserved-quote.json, and never re-signs an already approved order. An explicit Raydium 6005 rejection of the original loose bound is recorded as a safe refusal rather than a finalized swap. Expiry and unexpected errors stop execution. One new classifier test passed locally on Node 22.16.0; exact source and test blob hashes match. Full native suite and real rerun remain pending. Owner has Cargo 1.99.0 and cargo-build-sbf 4.5.0 (platform-tools v1.57); the draft guard can now be compiled locally, but no build evidence yet.
