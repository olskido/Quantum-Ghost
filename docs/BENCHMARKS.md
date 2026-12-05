# Performance and state survival — v0.13

Two bounded research benchmarks, no real-money execution.

## Local workflow benchmark

npm run bench:crypto uses native Node 24 cryptography, 747-byte guarded synthetic messages, fresh per-order ML-KEM keys and ML-DSA-65 signatures. It measures one-order batches (12 measured, one warm-up) and four-order batches (6 measured, one warm-up). Each run builds/signs, opens local file-backed SQLite journal/witness/reservation databases, encrypts/authenticates, admits, waits for a real 1-second cutoff, freezes, collects three local witness votes, releases openings, verifies and reserves exact ordered signed bytes. All fixture accounts, roots and blockhashes are synthetic; never network requests or submission. Six long-lived PQ key generation timings are reported together, separately from batch timings. Each phase reports min, median and p95 by nearest rank, max and mean; the small p95 samples are not robust tail estimates. Active work excludes cutoff sleep, cleanup and uninstrumented overhead. File-backed storage is local, no remote coordination or network latency. Ticket and opening JSON sizes are reported per batch representative first order. Do not infer production throughput or end-to-end latency from this benchmark.

## Public pool state survival

npm run bench:pool reads the existing Raydium demo SOL/USDC CPMM pool through the existing restricted public RPC adapter. It validates cluster, pool role consistency, expected owners, config discriminator, SPL vault mints/authority and exact account encoding. Each of 24 samples requests the four commitment accounts in one finalized RPC context, uses the original on-chain state commitment encoding, and waits at least 2 seconds between requests. It records wall-clock elapsed time, finalized slot, commitment and RPC timing. Repeated finalized slots are excluded from eligible windows; inconsistent same-slot roots or regressing slots invalidate the summary. For each distinct start observation, use the first distinct later observation at or beyond 2, 4 or 8 seconds, within 2.5 seconds overshoot. Count whether all sampled roots in that window match. Empty windows are null, not 0% or 100%. Overlapping windows and one small sample of one pool are not independent or representative. Changes between observations can be missed; finalized RPC lag, commitment differences and network landing delay mean observed survival is not an execution probability. Stop on rate limiting or invalid state; print partial results explicitly marked incomplete, no fallback or aggressive retry. No keys, signed transactions, sends, paid RPC or deployment.

Official RPC references: https://solana.com/developers/docs/rpc/http/getmultipleaccounts and https://solana.com/developers/docs/references/clusters . Public RPC is rate-limited and intended for development, not production.

## Verification status

Owner v0.12: 63 pass, zero fail, one expected skip. Seven actual local negative guard simulations rejected at instruction 2; valid guarded simulation 31353 CU and 3.627 ms, negative probes 1.562–1.907 ms. No transactions submitted. Evidence recorded at evidence/local-guard-negative-v0.12.json. Three new pure statistics tests passed in assistant Node 22.16.0 and both Git blob hashes match the actual tested files. Native benchmark and public sample not yet run; expected complete native suite 66 pass, one skip. No contract source changes.

## Reproducible build gate

Owner has the generated Cargo.lock with recorded SHA256 1df9ad83532c70081c186b666b340e02a21136c021af06b56d21bcdafc49b2d1. Verify that exact hash before committing the lockfile (no target/ or generated keys). The lockfile must be reviewed and an independent pinned SBF build compared against the previously verified ELF hash. A checksum alone is not an independent reproducible build. Review doc: docs/INDEPENDENT_REVIEW.md. Package remains private and PR draft. No production financial use.
