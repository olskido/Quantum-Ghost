# Witnessed transaction settlement planning (v0.4 research)

> **v0.16 research update:** See [REVIEW_REMEDIATION.md](REVIEW_REMEDIATION.md) and the current [README](../README.md). Historical milestones below retain their original version context. Signed tickets now require v2 plaintext commitment and salt at reveal; v1 rejected. Mainnet relay disabled; no production release.

This module is a local transaction binding and reservation prototype, **not an on-chain settlement program or live executor**. It is intentionally limited to the localnet scope label and at most 16 orders. The label is not evidence of a transaction's actual cluster; only synthetic transactions should be used. No code in this module sends transactions.

## Flow

1. An independent approval source verifies the precise signed message, expected fee payer and permitted programs. The existing Guard validates the exact bytes, signatures and referenced read-only Jito marker. It does not independently verify swap economics, CPI behavior or blockhash freshness.
2. The client encrypts a domain-tagged serialization of the already-signed transaction using a fresh ML-KEM key through prepareSettlementOrder.
3. The existing journal freezes the signed receipt order; three pinned witnesses certify the full batch. A client releases its one-time opening after verifying the certificate and its receipt.
4. buildSettlementPlan requires all openings, maps them to authenticated receipt identities, opens each encrypted payload in committed sequence, and revalidates the signed transaction against independently configured approvals resolved by sender and ticket identity. Duplicate signatures and message hashes are rejected.
5. SettlementJournal.reserve atomically records the full plan and all unique transaction signatures, message hashes and ticket IDs. Duplicate scope or transaction reservations fail closed, including after ordinary restart and across epochs using the same database. It persists identifiers, not raw transaction bytes or opening keys. A reservation is not submission or confirmation; there is no retry/reset/broadcast API.

Signed transaction bytes and openings are sensitive pre-execution material. Never log or publish them. The caller must pin the exact expected scope, keys and approvals independently of the coordinator. Do not auto-approve transactions using hashes computed from untrusted revealed bytes. Approval resolvers must be trusted and deterministic. The local clock, SQLite integrity and operator trust are assumptions. Rollback, alternate databases, coordinator bypass, and public submission are not prevented by this module.

## Why not simply submit a batch to Jito?

Jito documents ordered atomic bundles of at most five transactions, but its dontfront rules for multiple marked transactions require contiguous marked transactions at the beginning and signer overlap with the first marked transaction. Independent users generally do not share a signer. The docs also warn that transactions from uncled blocks can be rebroadcast outside the bundle protections. A successful bundle submission is not settlement evidence. Do not add a shared custodian signer just to fit the bundle rule, and do not assume a collection of individual bundles enforces global receipt ordering.

References:
- https://solana.com/developers/docs/defi/mev-protection
- https://docs.jito.wtf/lowlatencytxnsend/
- https://docs.jito.wtf/bundles/
- https://developers.jup.ag/docs/swap

## Next real execution gate

The current prototype proves integrity of a local sequence, not fairness of admission or compliance by a block producer. A usable SDK can separately use Jito for limited anti-sandwich routing. A stronger research path needs enforceable execution constraints (for example an on-chain state transition that binds an expected order commitment and a specified DEX action, or a separately reviewed confidential sequencing service with explicit trust assumptions). Determine whether the program can enforce route and price constraints without custody, and how withheld openings, expiring signed blockhashes, failed swaps, validator behavior, address lookup tables and CPI effects are handled. Prototype against an actual local validator and pinned supported swap instruction layouts before considering any funded test. No program has been compiled or deployed in v0.4.

## Verification

Owner-provided terminal evidence: v0.3 on Node 24.23.0 at 47a8462, 20 passed, zero failed, one expected older-runtime skip. The three non-PQ v0.4 settlement tests passed locally on Node 22.16.0, with two new native end-to-end tests skipped. Across the order, witness and settlement test files, 12 passed, zero failed, four native tests skipped on Node 22. The exact local guard, settlement and settlement test Git blob hashes match the remote files. Native Node 24 verification of v0.4 is pending.
