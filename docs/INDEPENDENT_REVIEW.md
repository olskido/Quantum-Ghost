# Independent review packet — v0.12 research release candidate

## Evidence already accepted

The owner provided local terminal evidence, not an independently queried ledger:
- evidence/local-transfer-v0.7.json: finalized synthetic SOL transfer.
- evidence/local-raydium-v0.8.json: actual Raydium CPMM swap, negative minimum-output check.
- evidence/local-ordering-v0.9.json: original signed minimum refused after independent trade; existing Raydium protection.
- evidence/local-state-guard-v0.10.json: actual guarded swap finalized; wrong state rejected before Raydium; ordinary control simulation succeeded.
- evidence/local-guard-rollback-v0.11.json: independent synthetic swap finalized at slot 50; the exact reserved signed transaction finalized as a failure at slot 83; only 5000 test lamports charged, all four tracked token balances and committed pool state unchanged. Initial simulated output 17210034 raw wSOL; ordinary control 16215195 raw wSOL after interference. No real victim loss or live MEV benchmark.
- Last complete owner suite: 60 pass, 0 fail, one expected skip (61 total).
- State guard ELF hash 70fda69201b04353fc312badc72da885581a19df01f6aba3d01bf00c0ff78702. Owner Cargo.lock hash 1df9ad83532c70081c186b666b340e02a21136c021af06b56d21bcdafc49b2d1, contents not yet committed. SBF build 2.3.0 with tools v1.57. No Rust source changes since successful build.

## New local negative-control gate

`npm run check:guard-negative` starts a dedicated loopback validator with hash-pinned local guard ELF. A valid guarded fixture must simulate successfully. Seven individually signed malformed synthetic variants are then simulated: wrong root, swapped guard vaults, duplicate guard account, substituted Instructions sysvar, short root, mismatched swap vault, extra instruction. Each must fail at instruction index 2 with an expected error and actual Ghost invocation/failure logs, before any Raydium invocation. A modified message is never an approved order; it is deliberately a negative-test fixture. The RPC adapter explicitly denies sendTransaction in this mode. Final snapshot must preserve balances and committed pool state. All output includes local simulation latency and compute units, not measured live trading latency. Expected state local-guard-negative-verified, 7 negative probes, 0 submitted transactions. Three new unit tests passed in assistant Node 22.16.0 environment with exact matching Git blobs; full Node 24 suite and validator simulations pending (expected 63 pass, one skip). No new compiled contract.

## Review scope / open findings

1. Verify Rust state guard program and SDK guard policy against actual Solana instruction-sysvar semantics, account aliasing, owners, writable/signer privileges, root canonicalization, CPI/extra instructions and wrong program IDs. The checked Instructions sysvar API rejects substituted account IDs; verify with actual tests, not just assumptions. Guard binds four accounts, not all possible economic dependencies or a price oracle; retain signed minimum output. Check whether time, mint/program upgrades, uncommitted accounts or alternate Raydium instructions affect the stated guarantee.
2. Verify cryptography (ML-KEM-768, ML-DSA-65, HKDF, AES-GCM), domain separation, canonical encodings, fresh randomness, key lifecycle, malicious input limits and replay. The client controls reveal; no threshold decryption or enforced reveal. Generic non-witnessed preparation API is also exported; distinguish it from witnessed settlement. Solana signatures remain Ed25519.
3. Verify witness quorum intersection, identity pinning, equivocation, coordinator censorship, rollback of SQLite, clock trust, missing openings, crash recovery, denial of service and replay. Four keys on one laptop are not independently operated. SettlementJournal reserves but does not enforce global execution order.
4. Review relay separately. submitProtected is a generic Jito relay with an explicit allowMainnet opt-in, not a mandatory state-guard/witnessed-settlement gate. It uses caller's approval and general transaction guard; no live relay or finality proof. Witnessed settlement is explicitly localnet-only. Do not advertise the complete witnessed workflow as mainnet ready. Assess whether to restrict/rename the relay export before package release and require a separate, reviewed guarded production route.
5. Verify build reproducibility: retain Cargo.lock, exact toolchain, checksums, source commit, inspect transitive dependencies, repeat build independently. Public deployment identity and upgrade authority are unresolved. Never commit target/ keys or secrets.
6. Evaluate realistic usability: exact full-state pinning can reject legitimate trades and incur fees; active pools may change before the 4-second demo cutoff. Benchmark read-only pool-state survival, measured encryption and relay latency, rejection and expiry rates. Local simulation timing is not evidence of network inclusion or MEV reduction. Assess bounded state/slippage policy separately; do not silently loosen protection.
7. No on-chain global FIFO, no guarantee against every sandwich or front-run, no enforced independent quorum, no audited production implementation, no token or custody required by the tested guard. Distinguish a research SDK preview from financial launch.

## Request to independent reviewer (Claude)

Review the exact PR head independently. Do not trust summaries or test counts without checking code and evidence. Produce findings with severity, file/line, concrete exploit or failure condition, impact, reproducible local test, minimal fix and release-blocking decision. Separate evidence from hypotheses; verify the original source and unchanged ELF/lock provenance. Assess whether the tested property is accurately described as strict on-chain state precondition and whether any claimed privacy/MEV guarantees exceed the architecture. No deployment, signing, broadcasting real funds, credential access or external write actions. Return a release recommendation for (a) experimental open-source SDK, (b) actual production financial use, separately. Treat all critical/high findings, missing reproducible build and missing independent review as blockers for production.

References: https://solana.com/docs/core/instructions/instruction-introspection ; https://docs.rs/solana-instructions-sysvar/latest/solana_instructions_sysvar/fn.load_current_index_checked.html ; https://docs.jito.wtf/lowlatencytxnsend/ .

## v0.13 addendum

Owner v0.12 regression now passed: 63 pass, zero fail, one expected skip, seven actual negative validator simulations rejected before Raydium. Evidence local-guard-negative-v0.12.json. Two bounded benchmark scripts implemented; three pure statistics tests passed on Node 22, actual native benchmark and public read-only pool sample pending. See docs/BENCHMARKS.md. Exact Cargo.lock content and independent build still needed. Review the current head, not only the original v0.12 packet.
