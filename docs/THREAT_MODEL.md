# Threat model

> **v0.16 research update:** See [REVIEW_REMEDIATION.md](REVIEW_REMEDIATION.md) and the current [README](../README.md). Historical milestones below retain their original version context. Signed tickets now require v2 plaintext commitment and salt at reveal; v1 rejected. Mainnet relay disabled; no production release.

Status: experimental, unaudited. No mainnet transaction or deployment has been performed.

## What is protected
Seal provides recipient-targeted authenticated encryption of bytes, not proof of sender identity. Pin and authenticate recipient public keys independently. Ciphertext is off-chain; a recipient with the private key can decrypt before execution. Replay prevention, expiry, chain binding, sender authentication and encrypted settlement require an authenticated order protocol and are not provided by Seal itself. Do not send real orders to an untrusted recipient. No forward secrecy is claimed against compromise of a recipient's long-lived key.

Guard verifies signatures, an independently approved exact message hash, expected fee payer, top-level program allowlist, supported wire format and a referenced static read-only Jito marker. It does NOT interpret swaps, amounts, token mints, CPI behavior, fees, tips, slippage, durable nonces or blockhash validity. Integrators must validate these independently before authorizing a message; computing approval from untrusted bytes is not a valid review. v0.5 permits v0 address lookup tables only with independently approved resolved-address hashes from a trusted finalized snapshot. The lookup snapshot is not a cryptographic state proof. Legacy/v0 transactions only, conservative 1232-byte cap. The separate Raydium policy module validates a narrow exact-input instruction profile against pinned account addresses and amounts; it does not establish on-chain account ownership, CPI behavior, or execution. See DEX_COMPATIBILITY.md.

Relay is disabled in v0.16, including explicit mainnet opt-in. The historical endpoint constant is not a verified landing path. The strict guarded instruction sequence has no tip instruction, and no production landing strategy is established.

Signed ticket v2 binds a salted plaintext commitment to the exact ciphertext and scope. Both reveal APIs reject decrypted plaintext inconsistent with that signed commitment. Raw Seal alone remains non-key-committing. A malicious sender can still withhold an opening or submit an invalid commitment, aborting the entire batch.

Strict state pinning means swaps against the same unchanged pre-state conflict after one state-changing swap succeeds. At most one guarded order per pool per experimental batch is recommended and not enforced by generic reservation. Lamport dust can invalidate a root and failed transactions can charge fees. Finalized-state observation windows do not measure finality lag or full admission-to-landing acceptance.

## Research gates
1. Authenticated order schema with expiry, nonce, route constraints and replay-safe state.
2. Enforce ordering commitment before disclosure, with independent participants or explicit trust model; do not conflate recipient encryption with threshold encryption.
3. Prove settlement cannot be reordered or exploited after decryption; define liveness, censorship and rollback behavior.
4. Validate against actual DEX integration, loaded addresses and CPI effects.
5. Measure leakage, latency, fill rates, MEV exposure and failure costs against baseline Jito routing.
6. Independent cryptographic and Solana security review before production.

This code does not provide quantum-resistant Solana transaction signatures, hide confirmed transactions, prevent all MEV, guarantee fills, or guarantee better prices.
