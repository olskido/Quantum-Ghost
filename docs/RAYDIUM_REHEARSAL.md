# Raydium local snapshot rehearsal (v0.8)

The owner supplied a successful v0.7 local-validator transfer result; see [recorded evidence](../evidence/local-transfer-v0.7.json). This established finalized ledger execution for a SOL transfer through the complete native witnessed disclosure flow. It did not establish DEX trading or MEV resistance.

## Run the next milestone

From the Quantum-Ghost repository on branch build/authenticated-orders:

```sh
git pull --ff-only
nvm use 24
npm run check
npm test
npm run rehearse:raydium -- --execute-local-fork
```

Use Node 24 and an installed solana-test-validator. The rehearsal uses a dedicated child validator (RPC 8897, websocket 8898, faucet 9911, gossip 19099, dynamic ports 19100-19150) and a new private directory under your home directory. It refuses occupied RPC/faucet/gossip ports, does not reset another ledger or use existing wallet files. On a memory-constrained laptop, you may stop your own previous rehearsal validator with Ctrl+C in its original terminal before running this. No need to change the Solana CLI config.

The public connection to https://api.mainnet-beta.solana.com permits only getGenesisHash and getMultipleAccounts. It fetches the published Raydium SDK demo SOL/USDC CPMM pool, associated accounts, deployed program account and ProgramData at a finalized snapshot. The runner extracts the ELF, records its SHA-256 and deployment slot, and seeds a new local ledger with the copied accounts. This is a snapshot-seeded rehearsal, not a complete mainnet fork. Rent balances are topped up for the older local rent schedule; two synthetic classic SPL token accounts contain local-only balances. The fresh signing key is in memory. Neither your wallet nor real SOL/USDC is required.

The command requires actual Raydium slippage rejection (6005) on an intentionally impossible minimum-output simulation. It then encrypts an independently constructed signed 1 synthetic USDC exact-input swap with a fixed local test minimum of 100,000 wSOL raw units. Three in-process ML-DSA witnesses approve disclosure; the local reservation database records the exact transaction. Only the dedicated loopback RPC may receive it, once, with no automatic retry. A successful result requires finalized exact transaction bytes, fee reconciliation, sender/recipient token deltas and matching vault deltas. The local validator is stopped after the attempt, and its log and ledger remain available in the printed directory. The test keys and signatures are not mainnet trading credentials.

Expected result: state local-raydium-swap-finalized, slippageRejectionCode 6005, inputRaw 1000000, positive outputRaw, realFunds false, mevProtectionDemonstrated false. Do not label a simulated response as a successful finalized swap.

## Limitations

The new offline builder and public RPC boundary passed four unit tests under Node 22.16.0; the local test subset produced 30 passes and four native-crypto skips. The three source/runner/test Git blob hashes match the local copies. The actual public snapshot fetch, Agave 2.3.0 compatibility with the currently deployed CPMM ELF, local validator startup, slippage simulation and finalized DEX swap are unverified until the owner runs the command. A free public RPC may rate-limit or reject a large ProgramData read. If any stage fails, preserve its exact error and the validator log; do not weaken the validation gates or pay for an endpoint just to pass.

The rehearsal deliberately stops before claiming live anti-MEV protection. There are no independent witness operators, on-chain ordering enforcement or protection against external DEX users bypassing the local batch. No mainnet transaction or paid infrastructure is authorized.

## Upstream sources

- https://github.com/raydium-io/raydium-sdk-V2-demo/blob/master/src/cpmm/swap.ts (published SOL/USDC pool ID)
- https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/instructions/swap_base_input.rs
- https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/error.rs
- https://solana.com/developers/docs/rpc/http/getmultipleaccounts
- https://docs.anza.xyz/cli/examples/test-validator

## Owner v0.8 result and blocker

Owner terminal evidence at b93eca5: Node 24.23.0, 43 passes, zero failures, one expected skip. The public snapshot fetch and dedicated Agave 2.3.0 validator startup succeeded. The negative swap simulation returned InstructionError [2, UnsupportedProgramId], not the required Raydium custom error 6005. No positive swap submission occurred. Root cause is not yet established: inspect local cpmm.so ELF flags and validator logs before changing runtime or fixture. In Agave v2.3.0 both --bpf-program and --upgradeable-program select the upgradeable loader, so changing that flag alone is not a demonstrated fix. The runner now records failure.json containing simulation logs and ELF metadata without relaxing any execution gate.

## Controlled runtime comparison

The owner inspected the failed ELF: ELF64, little endian, machine 0x107, flags 0. The original ledger log contains initialization warnings but no specific verifier cause. Agave v2.3.0 svm/src/program_loader.rs maps loading errors into FailedVerification cache tombstones, discarding the underlying error. No root cause has been established. As of December 3, 2026 Anza's feature gate tracker lists v4.4.1 as the mainnet version floor. Compare with the official v4.4.1 release in a separate extracted directory, prepending its bin to PATH only for this rehearsal. Do not replace other installed Solana tools, change CLI configuration, or disable verification. The runner now captures actual runtime logs using --log. New public snapshot runs may differ in slot and binary; compare recorded ELF hashes before attributing a change exclusively to the runtime. Keep all execution local. If the newer runtime fails, retain failure.json and validator.log.

References: https://github.com/anza-xyz/agave/blob/v2.3.0/svm/src/program_loader.rs ; https://github.com/anza-xyz/agave/wiki/Feature-Gate-Tracker-Schedule ; https://github.com/anza-xyz/agave/releases/tag/v4.4.1

## Agave 4.4.1 result and genesis-readiness correction

The owner supplied a second failed rehearsal: the new validator actually reported 4.4.1 despite a transient shell `Text file busy` on the version command. Negative simulation returned [2, UnsupportedProgramId] with explicit `Program is not deployed` after the CPMM invocation. ELF SHA-256 c383e1c5b1f578f3d1bf42f12360fca67225b9adda0f3b6c293ad0d6b966818d, deployment slot 463522946, flags 0, length 793824. No swap was submitted. Changing the runtime alone did not resolve the failure. Agave 4.4.1's test-validator library explicitly waits for genesis-loaded programs to become available (test-validator/src/lib.rs, wait_for_upgradeable_programs_deployed). Our runner now waits for finalized slot >=8, then performs a bounded simulation-only readiness probe with fresh blockhashes. Only the exact observed deployment-not-ready error is retried; all other failures fail closed, and the required Raydium slippage code remains unchanged. A fresh transaction is constructed after readiness. Four new readiness tests passed on Node 22.16.0 against mocked RPC, with matching source/test blob hashes. Full native suite and actual fix remain unverified. No mainnet execution or funds movement.

## Local Raydium execution acceptance

Owner terminal output at 1e93f64 confirms 47 passed, zero failed, one expected skip on Node 24.23.0. Agave 4.4.1 passed the genesis-readiness check at finalized bank 9 after 23 checks and produced the required Raydium slippage error 6005. The actual positive swap finalized at slot 51, debiting 1,000,000 raw synthetic USDC units and crediting 17,209,543 raw wSOL units, with a 5,000-test-lamport fee and 24,738 simulated compute units. The program SHA-256 matches the previous failed 4.4.1 rehearsal. Evidence: `evidence/local-raydium-v0.8.json`. This closes the local single-swap execution gate based on owner-provided evidence, not an independent ledger query. It does not establish live Jito execution, independent witnesses, validator-enforced batch order, sandwich resistance, or production readiness. No real funds were used.
