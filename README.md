# Quantum Ghost

Experimental Solana order-privacy and exact-state validation research toolkit. **Research preview only — no real funds, no production execution path, no public deployment.** Apache-2.0.

Quantum Ghost studies concealment of trading intentions before disclosure using off-chain ML-KEM-768 encryption, authenticated order commitments and a narrow Solana state assertion. It is not an audited anti-MEV service, quantum-safe Solana network, matching engine or deployed independent witness network.

## Components

- Seal: ML-KEM-768, HKDF-SHA256 and AES-256-GCM recipient encryption. Low-level encryption is not sender authentication or key commitment.
- Authenticated orders: v2 signed tickets bind the ciphertext, exact scope, sender, expiry and a salted plaintext commitment. A fresh 32-byte salt remains private until opening. Both generic and witnessed reveal verify the signed commitment after decryption. Old v1 tickets are rejected; use fresh epochs and fresh local journals. Do not downgrade.
- Witnesses: 3-of-4 pinned local keys, persistent sign-once records. ML-DSA-65 or classical Ed25519 explicitly supported; use pinned ML-DSA-65 keys for all off-chain signing roles to study PQ authentication. Four keys on one machine are not independent operators. Solana signatures remain classical.
- Guard: validates exact approved signed legacy/v0 messages, signatures, payer, allowlisted programs, lookup resolution and narrow Raydium policy. Generic guard is not economic approval; durable nonces and arbitrary permitted instructions require separate policy.
- State guard: compiled Rust program checks exact ordered config, pool and vault state immediately before a strictly specified Raydium swap. Local tested property is rejection of changed committed state, not global ordering. The existing ELF is unchanged in v0.16.
- Settlement: local-only full-batch verification and durable transaction reservation; not execution. The API refuses missing openings.
- Relay: historical submitProtected export is a fail-closed stub, even with allowMainnet. No network transport is called. No verified production landing route or Jito tip strategy.

## Quick start

Node.js >=24.7 (maintained Node 24); no external npm dependencies.

```sh
git clone --branch build/authenticated-orders https://github.com/olskido/Quantum-Ghost.git
cd Quantum-Ghost
npm run check
npm test
node examples/seal-demo.js
```

```js
import {generateSealKeyPair, sealOrder, openOrder} from './src/index.js';
const {publicKey, privateKey} = generateSealKeyPair();
const envelope = sealOrder(Buffer.from('local example'), publicKey);
const plaintext = openOrder(envelope, privateKey);
```

The low-level Seal API does not promise committing encryption. For authenticated research use prepareGhostOrder/openReleasedOrder or prepareWitnessedGhostOrder/openWitnessedOrder with pinned keys and scope, as described in [order protocol](docs/ORDER_PROTOCOL.md). Do not pass secrets, wallet keys or live transactions.

## Known limitations — important

- Strict same-pool state pinning makes independently pre-signed swaps sharing the same pre-state incompatible: a successful state-changing first swap invalidates subsequent orders. Use at most one guarded order per pool per experimental batch; this is a documented restriction, not automatically enforced by the generic reservation API. Multi-order timing is synthetic work, not executable same-pool throughput.
- A change to any committed lamports or bytes (including dust deposits) can invalidate a pending order. Failed transactions may still charge fees. Exact state pinning is not a general availability guarantee. The v0.16 patch deliberately keeps the verified contract unchanged; a different hash format requires review, a new binary and new on-chain tests.
- A single missing or invalid opening aborts full-batch settlement. No penalties, partial settlement, independent consensus, enforced fair ordering or production recovery.
- Finalized snapshots compared with later finalized snapshots do not measure actual acceptance: finality lag, signing, cutoff, witness traffic, opening, network transit, competing transactions and landing all matter.
- Jito's marker is not global ordering protection. The strict 4-instruction guarded route has no provision for an extra tip instruction; a working production landing route is unverified.
- Raw Seal recipient encryption is not key-committing on its own; the signed v2 plaintext commitment is enforced only by authenticated opening APIs. The salt must not be exposed until reveal. Low-level createTicket callers must supply a correctly generated plaintext commitment.
- Not audited for financial use. Reviewer reported one Rust advisory and three warnings; reachability and dependency remediation are pending. The current build is reproducible on the owner's machine only.

## Evidence and review

At v0.15, the owner and Claude independently ran the Node 24 suite on the same machine: 72 passed, zero failed, one expected skip. Prior owner validator evidence includes a finalized local guarded swap, independent synthetic interference with a fee-only failed transaction, and seven malformed guard variants rejected before Raydium. The reviewer did not rerun validator tests. Median local storage-reuse single-order work was 345.244 ms, excluding network and real cutoff wait. Two short public pool observations recorded no state changes; neither establishes live acceptance or MEV protection.

Claude's supplied review at 1035063 is conditional GO for an experimental package only after corrections, NO-GO for production. v0.16 implements signed plaintext binding and disables generic submission; new tests and exact attack regression require verification. See [review remediation](docs/REVIEW_REMEDIATION.md), [release review](docs/RELEASE_REVIEW.md), [evidence](evidence/) and [threat model](docs/THREAT_MODEL.md). Historical docs and evidence describe their original versions, not current executable guarantees. CI passing is not established.

## Local contract rebuild

Use exactly cargo-build-sbf **2.3.0** and SBF platform tools **v1.57**. The owner reproduced the existing binary from a fresh git archive with the committed Cargo.lock; Claude reported a different ELF using wrapper 4.5.0 on the same machine. Verify the pinned wrapper, lockfile and binary hash:

```sh
export PATH="$HOME/.local/share/solana/install/active_release/bin:$PATH"
bash scripts/rebuild-state-guard.sh
```

This archives source into a fresh private directory and builds only. Never commit target directories or generated keypairs. Different-machine reproducibility and advisory cleanup remain production gates.

## Distribution

The package is private until deliberate approval and final regression review. No npm release, mainnet deployment, hosted service or real-money execution has occurred. Public source and an experimental SDK can be distributed without paid hosting; production use requires separate engineering and security acceptance.
