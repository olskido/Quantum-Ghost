# Quantum Ghost

Experimental Solana anti-MEV developer toolkit. No custody, frontend, hosted service or quantum computer required for local development.

## Scope
- Ghost Seal: off-chain ML-KEM-768 + HKDF-SHA256 + AES-256-GCM envelope for private order transport.
- Ghost Guard: inspect signed legacy/v0 transactions, verify signatures, approved message commitment and Jito read-only protection marker. v0.5 accepts separately approved v0 lookup-table resolutions from trusted finalized snapshots; newer transaction formats still fail closed.
- Ghost Relay: explicit opt-in submission to the Jito Block Engine, no ordinary RPC fallback, no automatic retries. Acknowledgement is not settlement.
- Ghost Execution: experimental signed encrypted-order tickets, persistent replay-safe admission, signed frozen transcripts and client-controlled one-time KEM opening. v0.3 adds local 3-of-4 pinned witness voting, not a deployed independent witness network. v0.4 adds a local witnessed transaction planner and single-use reservation journal. Real settlement and independent witness infrastructure are research goals, not implemented guarantees.

**Research software. Not audited. Do not use with real funds until reviewed and verified.** Jito sees plaintext signed transactions; encryption to a recipient does not hide orders from that recipient or prevent malicious ordering. No blanket MEV resistance or quantum-safe Solana signatures are claimed.

See docs/THREAT_MODEL.md and docs/RESEARCH.md as the implementation develops.

## Quick start

Requires Node.js 24.7 or newer (use a maintained Node 24 release). No external npm dependencies.

```sh
git clone https://github.com/olskido/Quantum-Ghost.git
cd Quantum-Ghost
npm run check
npm test
node examples/seal-demo.js
```

Offline inspection of a serialized signed Solana transaction:

```sh
node examples/inspect.js transaction.bin
```

### Local SDK usage

```js
import {generateSealKeyPair, sealOrder, openOrder} from './src/index.js';
const {publicKey, privateKey} = generateSealKeyPair();
const envelope = sealOrder(Buffer.from('example order'), publicKey);
const plaintext = openOrder(envelope, privateKey);
```

This encrypts bytes to a recipient. It does not establish fair ordering, authenticate the sender, or prevent the recipient reading the order. Use authenticated recipient keys. Do not transmit real orders using this prototype.

The separate `guard` API accepts a fully signed transaction and requires an independently reviewed message hash, expected fee payer and allowed top-level programs. It verifies signatures and a referenced read-only Jito marker. Never derive the approved hash from an untrusted transaction and treat that as approval. It does not implement economic checks or DEX instruction decoding yet.

The separate `submitProtected` API is disabled unless the caller explicitly opts into mainnet. It uses Jito's bundle-only transaction endpoint. It does not decrypt orders or provide fair ordering. A transport failure is an unknown outcome, not permission to retry.

## Verification

Local Node 22.16.0 verification: 9 tests passed, 1 skipped (native ML-KEM unavailable); exact Git blob hashes matched the four source modules and test file. Owner-provided Node 24.23.0 terminal output subsequently confirmed 9 passes, 0 failures, 1 expected older-runtime skip, and the native ML-KEM envelope round trip on the original alpha. The new branch adds 7 tests; 6 passed locally on Node 22.16.0 and the combined native ML-DSA/ML-KEM frozen-opening test was skipped. Owner-provided Node 24.23.0 output then confirmed v0.2: 16 passes, 0 failures and one expected older-runtime skip, including the native signed-order and one-time opening test. No live relay request or on-chain transaction was made. GitHub Actions reported failure and job logs were unavailable at initial inspection; do not treat CI as passing.

## Distribution

Apache-2.0 licensed source. The package is marked private to prevent accidental npm publication before review. No package has been published.

## Next milestones

- Native Node 24 verification of the new ML-DSA/ML-KEM opening workflow and independent cryptographic test vectors.
- Cross-check signed transaction parsing against official Solana tooling and implement safe lookup-table resolution.
- Review the implemented authenticated order commitment, expiry and persistent per-scope replay protection.
- Jupiter and memecoin DEX instruction-aware policy validation.
- Independent witnessed root anchoring, executable settlement constraints and adversarial comparison with Jito alone.
- Local and devnet integration evidence, independent security review.

## Ghost Execution research

Read [ORDER_PROTOCOL.md](docs/ORDER_PROTOCOL.md) before trying the local admission/reveal API. The client keeps a fresh one-time KEM private key until a signed batch transcript is verified against an independently observed root. There is no deployed witness network, matching engine or real settlement in this alpha. See [WITNESSES.md](docs/WITNESSES.md) for the new local quorum API and its trust assumptions. See [DEPLOYMENT.md](docs/DEPLOYMENT.md) for deployment assumptions and costs.

## v0.3 witness verification

On the exact local witness source and tests, Node 22.16.0 passed the 3 new classical witness tests; the native ML-DSA/ML-KEM witnessed-opening test was skipped. Owner-provided Node 24.23.0 terminal output at 47a8462 then confirmed v0.3: 20 passes, 0 failures, 1 expected skip, including the native witnessed opening test. The existing v0.2 native result remains verified. No production settlement or validator-level anti-MEV guarantee has been demonstrated.

## v0.4 transaction binding

See [SETTLEMENT.md](docs/SETTLEMENT.md). This local-only prototype validates exact signed transaction bytes against independently pinned approvals, builds the committed sequence from all openings and atomically reserves unique transaction identifiers. No broadcast path exists in this module. Three new tests passed on Node 22.16.0, with two native end-to-end tests skipped; Owner-provided Node 24.23.0 terminal output at 6a14623 subsequently confirmed 25 passes, 0 failures and 1 expected skip, including native settlement and cross-epoch reservation tests. It does not enforce the sequence on-chain or verify DEX swap economics.

## v0.5 DEX compatibility

See [DEX_COMPATIBILITY.md](docs/DEX_COMPATIBILITY.md). Adds v0 lookup-table account resolution, full instruction inspection, and strict offline Raydium CPMM exact-input policy checks. Six new tests passed on Node 22.16.0; no live RPC, validator or swap verification has occurred. Full Node 24 verification is pending. No real settlement or public package release.

## v0.6 local-validator rehearsal

Owner-provided v0.5 output: 31 passes, 0 failures, 1 expected skip. Added an opt-in single-transfer local-validator integration script using fresh test wallets, actual witnessed opening, exact approved bytes and finalized ledger verification. Four new offline tests passed on Node 22.16.0; native and actual validator execution remain pending. See [LOCAL_REHEARSAL.md](docs/LOCAL_REHEARSAL.md). This is not a DEX swap or demonstrated MEV protection. No mainnet funds moved.

## v0.7 Raydium evidence verification

See [RAYDIUM_EVIDENCE.md](docs/RAYDIUM_EVIDENCE.md). Read-only RPC account-state verification and finalized swap token balance evidence checks are implemented. Four new mocked RPC tests passed on Node 22.16.0; full Node 24 regression and actual local validator/DEX execution remain pending. No real-money operation or demonstrated MEV protection.

## v0.8 actual local transfer accepted; Raydium rehearsal prepared

The owner supplied v0.7 evidence of 39 passed tests, zero failures and a finalized 0.01 local SOL transfer through the native witnessed workflow. See [evidence/local-transfer-v0.7.json](evidence/local-transfer-v0.7.json). v0.8 adds a read-only public Raydium program/pool snapshot, synthetic token fixtures and a dedicated loopback validator swap rehearsal, with negative slippage simulation and finalized ledger reconciliation required. Four new offline tests passed; actual DEX execution remains pending. See [RAYDIUM_REHEARSAL.md](docs/RAYDIUM_REHEARSAL.md). No mainnet transactions or live MEV-resistance claims.

## Local Raydium execution acceptance

Owner terminal output at 1e93f64 confirms 47 passed, zero failed, one expected skip on Node 24.23.0. Agave 4.4.1 passed the genesis-readiness check at finalized bank 9 after 23 checks and produced the required Raydium slippage error 6005. The actual positive swap finalized at slot 51, debiting 1,000,000 raw synthetic USDC units and crediting 17,209,543 raw wSOL units, with a 5,000-test-lamport fee and 24,738 simulated compute units. The program SHA-256 matches the previous failed 4.4.1 rehearsal. Evidence: `evidence/local-raydium-v0.8.json`. This closes the local single-swap execution gate based on owner-provided evidence, not an independent ledger query. It does not establish live Jito execution, independent witnesses, validator-enforced batch order, sandwich resistance, or production readiness. No real funds were used.
