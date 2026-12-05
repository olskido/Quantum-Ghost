# Witnessed batch opening (research alpha)

The v0.3 SDK adds a fixed 3-of-4 quorum of pinned witness public keys. The witness policy fingerprint is used as the epoch scope audience. Each witness must verify the authority's signed frozen transcript and persist its signed vote before returning it. A vote binds the entire frozen batch commitment and scope. A witness refuses a second conflicting commitment for the same scope, including through another handle to its original database.

Use witnessAudience(publicKeys) to derive the scope audience. Use prepareWitnessedGhostOrder and openWitnessedOrder for the quorum-gated APIs. They verify at least three distinct signatures against the pinned policy, and then verify the original ticket and receipt. The lower-level prepareGhostOrder/openReleasedOrder APIs remain research tools and do not require witness votes; do not substitute them for the witnessed APIs. No external listener or network service is included. Keys and scope must be authenticated out of band.

For an identical pinned scope, any two groups of three of four witnesses intersect in at least two identities. If at most one witness is dishonest and honest witnesses cannot lose or roll back their vote state, two conflicting commitments cannot both obtain valid quorums. This is a conditional property of the voting scheme, not a consensus implementation. Distinct public keys do not establish independent operators. A single operator controlling all four keys provides no independent fault tolerance.

The coordinator can still omit or censor orders, choose a different scope (clients must reject unapproved scopes), manipulate admission before the freeze, withhold data, or exploit an order after disclosure. Clients can still withhold openings. There is no automatic witness discovery, transport, persistent client key store, trusted clock, rollback-resistant storage, validator ordering guarantee, DEX settlement or production deployment.

Ed25519 and ML-DSA-65 witness keys are supported explicitly. A post-quantum configuration requires pinned ML-DSA keys, not classical keys. ML-KEM ciphertext and opening data are not Solana transaction signatures.

## Evidence

- Owner terminal output on Node 24.23.0: v0.2, 16 passes, 0 failures, 1 expected skip, including native ML-DSA/ML-KEM opening.
- v0.3: exact reconstructed Git source and test blobs verified on Node 22.16.0; 3 new witness tests passed, 1 native ML-DSA/ML-KEM witness test skipped. Across order and witness suites: 9 passed, 2 skipped, 0 failures.
- No live relay or on-chain transaction performed. Review and native Node 24 test required before merging.
