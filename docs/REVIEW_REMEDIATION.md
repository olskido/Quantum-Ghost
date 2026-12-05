# v0.16 remediation of review at 1035063

Review source: owner pasted Claude's independent review summary. Original report and exact F-1 proof of concept are on owner's machine, not accessible in assistant environment. This is a remediation tracker, not a completed audit. Preserve the original report privately before temporary scratchpad cleanup.

## Package-release blockers

| Finding | Remediation | Verification |
|---|---|---|
| F-1 medium: equivocal opening | Ticket v2 requires signed salted plaintext commitment, old v1 fails closed; generic and witnessed opening verify decrypted bytes against commitment. | New deterministic hash and signature tests; wrong-salt regression in both reveal APIs; native valid-ciphertext/wrong-commitment quorum test. Node 24 suite and original exact reviewer PoC rerun pending. |
| F-5: generic relay | submitProtected retained solely as fail-closed compatibility stub. No injected or default transport invoked, even allowMainnet. | Three existing relay tests replaced with no-I/O rejection cases. Actual mainnet guarded landing remains unimplemented. |
| F-2, F-3, F-4, F-6 | Document limits in README and threat model, keep Rust and economic policy unchanged. | Design issues remain production blockers. |
| F-7 | Pin cargo-build-sbf 2.3.0 and platform tools v1.57; rebuild helper checks wrapper, lock and ELF hashes. | Reviewer found wrapper 4.5.0 gives different ELF; helper run pending. Independent environment provenance remains pending. |
| F-11 | Replace stale README with current scope, evidence and limitations; label historical docs. | Documentation review pending. |

## Wire change

QG/TICKET/2 includes header.version=2 and mandatory lowercase 64-hex plaintextCommitment, included in canonical signed bytes and resulting ticket identity. Commitment = SHA-256(ASCII QG/PLAINTEXT/2 followed by NUL, then 32 random secret salt bytes, then exact plaintext bytes). Payload 1..16384 bytes. High-level prepare copies bytes, generates fresh random salt and keeps it private with the ephemeral KEM key. Release contains salt as 64 lowercase hex characters; verification checks it and recomputes commitment after authenticated decryption, before returning payload. Never log openings or salt before release. Low-level createTicket needs a caller-supplied commitment; a dishonest sender can commit to garbage and abort its order, but a successful opening must match the signed commitment. Raw sealOrder/openOrder are still recipient-targeted AEAD and do not by themselves provide key commitment. No silent v1 fallback. New epochs and fresh local test DBs required. Test vector: salt 0x01 repeated 32, plaintext UTF-8 "order A", digest 0177f2c9344535b26c2e9ab589125714a573d7b15272a93686806028936ae76f (independently calculated Python SHA-256).

Original PoC must be adapted to v2 signed header and supplied opening salt so it attempts two accepted distinct plaintexts for the same ticket, not merely triggers legacy-format rejection. Require at most one successful distinct plaintext; confirm a valid opening still works and settlement independently pins transaction message. A commitment mismatch after a valid AEAD decryption is the meaningful rejection. The exact original script is not included or claimed reproduced; new native test independently covers a valid encryption with a signed inconsistent commitment after three real ML-DSA votes.

## Production-only blockers

- F-2 exact pre-state pinning means multiple swaps sharing a changed pool pre-state cannot all succeed. Document at most one guarded order per pool per batch; generic reservation API does not enforce this. Need redesign, explicit economic acceptance, live rejection and fee costs.
- F-3 lamports are in the tested v1 root. Any lamport change can invalidate it, including dust; changing root semantics requires new Rust/JS hashes, fixtures, pinned ELF, adversarial rollback and independent review. Not changed in v0.16. Dust swaps remain possible even with a revised root.
- F-4 full batch requires all valid reveals; one withheld/invalid opening can block progress. Need liveness policy.
- F-5 no production protected relay; strict four-instruction profile has no tip instruction, and a working landing path is not verified.
- F-6 short finalized-state sample ignores finality lag, signing, cutoff, witnesses, reveal and landing. Reviewer reports surrounding historical activity and failed transactions; exact calculations not independently checked here. Do not use sampled matching windows as fill/rejection probabilities.
- F-7 toolchain provenance and truly independent environment rebuild.
- F-8 reviewer reports one Rust advisory and three warnings, including curve25519-dalek; obtain full IDs, assess reachability, remediate and rebuild before production. No assertion that advisory is harmless or fixed.
- F-9 Ed25519 is permitted for off-chain roles; PQ authentication requires all pinned ML-DSA keys. Solana signatures remain classical. No enforceable PQ-only mode yet.
- F-10 generic guard can accept durable nonce transactions; production requires explicit expiry/nonce policy. 
- F-12 CI action SHAs, CI contract build and cargo audit pending; CI success is not established.
- F-13 ticket IDs include signature; durable per-scope sender/nonce uniqueness still applies. Review semantics before production.
- Independent operators, rollback-resistant storage, guard program identity/upgrade policy, live execution validation, professional third-party audit.

## Release status

Source-only research preview is conditional GO according to reviewer; packaged SDK remains private, pending complete v0.16 native regression, original PoC regression, review of fixes, package-content check and explicit publication approval. Production NO-GO. No Rust source changes, mainnet sends, contract deployment or funds moved. No claim of prevention of all sandwich attacks.

## Assistant focused verification

Executed two new plaintext-commitment tests on Node 22.16.0: 2 pass, zero fail; exact tested source and test Git blobs match (b48bec4ae375362caa1653132fbd93393b81b053 and f58eb2bb5c3070c61d02cdd91c95cf2d9acd06ba). A direct zero-I/O relay-stub test also passed for both opt-in values; source blob 7776f110f8930098648fafbc071e3a0a98327781 matches. This environment lacks Node 24 native ML-KEM and ML-DSA, so the exact native quorum regression, Claude's original PoC, full v0.16 suite and new rebuild wrapper remain pending. Expected native suite 75 pass, 0 fail, one expected skip (76 total), not an observed result. Rust source and Cargo.lock blobs remain identical to v0.15.
