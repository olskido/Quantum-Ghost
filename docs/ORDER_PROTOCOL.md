# Ghost Execution — experimental local admission and opening

> **v0.16 research update:** See [REVIEW_REMEDIATION.md](REVIEW_REMEDIATION.md) and the current [README](../README.md). Historical milestones below retain their original version context. Signed tickets now require v2 plaintext commitment and salt at reveal; v1 rejected. Mainnet relay disabled; no production release.

This is a commit/reveal research prototype, not a DEX, matching engine, live relay or enforceable on-chain ordering protocol.

1. Configure a single epoch scope (network label, audience identifier, epoch identifier, cutoff, bounded capacity and pinned authority public-key fingerprint). The scope is signed by each sender as part of the ticket. Distribute the scope and public keys through an authenticated channel.
2. The client calls prepareGhostOrder with an arbitrary **local test payload** and a dedicated signing key (Ed25519 or ML-DSA-65; never a wallet seed). It generates a fresh ML-KEM-768 keypair, encrypts the payload, signs a SHA-256 commitment with a fresh secret 32-byte salt, and retains the one-time private key and salt in memory. Only the signed ciphertext ticket is submitted to the journal.
3. The journal verifies the sender's pinned key, full scope, expiry, ciphertext commitment, signed plaintext commitment field and signature. SQLite commits the ticket, unique sender/nonce and signed receipt atomically. Receipts form a hash chain. A lost acknowledgement can be recovered with getReceipt rather than re-admitting the ticket.
4. At the cutoff, the authority freezes and signs a transcript with the ordered receipt count and root. After restart, the journal retrieves and verifies the persisted transcript. No further admission is allowed.
5. The client verifies the pinned authority, signed transcript, inclusion of its own exact receipt, current ticket lifetime and a root it has independently observed. Only then may it release the one-time decryption key and salt. openReleasedOrder verifies the same evidence, decrypts the envelope and refuses plaintext that does not match the signed v2 commitment.
6. The output is plaintext research data. It is **not** an authorized transaction or permission to broadcast. There is deliberately no automatic connection to Ghost Relay.

## Security boundaries

- Sender-held ephemeral keys conceal payload contents from the coordinator before opening, assuming uncompromised clients, correct native cryptography and no early key disclosure. Length, timing, sender identity and epoch metadata remain visible.
- The independently observed root is a required input, **not** an implemented witness network. A single signing authority can equivocate, censor, manipulate arrival ordering, refuse service, sign conflicting transcripts, or privately create a second journal. Clients must not assume a root returned by that same authority is independent. Comparing signed conflicting receipts or transcripts provides evidence, not prevention.
- A user may withhold an opening. The prototype has no penalties, fairness guarantee, deadline settlement, consensus, atomic auction, or liveness guarantee.
- Once opened, the order may be exploited by the coordinator or other observers. Real Solana settlement must bind ordering and economic execution to the committed batch, or use a precisely documented trusted execution model. Jito's bundle protections are separate and limited.
- The local journal survives ordinary process restarts and rejects duplicate nonces within an exact scope. It is not rollback-resistant against an attacker controlling the database or system clock. The client-held ephemeral opening key is in memory only; client restart loses it. Do not use real funds.
- The signature scheme is selected by the pinned key type, with no silent substitution. Ed25519 is classical, and Solana transaction signatures remain classical. ML-DSA-65 and the new ML-KEM opening workflow need native Node 24 verification before release.
- Revealed ephemeral keys intentionally allow decryption of their corresponding ciphertext. Never reuse or export a wallet key, sender authentication key, authority key, or long-lived recipient key through this flow. Do not log opening material.

## Release gates

Native Node 24 tests; independent review of wire encoding and cryptographic composition; persistent witness quorum or on-chain root anchoring; adversarial equivocation, withholding and timing tests; explicit settlement constraints and DEX instruction-aware validation; measured latency and execution economics. No mainnet release before those gates.
