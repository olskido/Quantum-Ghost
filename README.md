# Quantum Ghost

Experimental Solana anti-MEV developer toolkit. No custody, frontend, hosted service or quantum computer required for local development.

## Scope
- Ghost Seal: off-chain ML-KEM-768 + HKDF-SHA256 + AES-256-GCM envelope for private order transport.
- Ghost Guard: inspect signed legacy/v0 transactions, verify signatures, approved message commitment and Jito read-only protection marker. Initially reject address lookup tables and newer transaction formats.
- Ghost Relay: explicit opt-in submission to the Jito Block Engine, no ordinary RPC fallback, no automatic retries. Acknowledgement is not settlement.
- Confidential ordering and atomic settlement are research goals, not implemented guarantees.

**Research software. Not audited. Do not use with real funds until reviewed and verified.** Jito sees plaintext signed transactions; encryption to a recipient does not hide orders from that recipient or prevent malicious ordering. No blanket MEV resistance or quantum-safe Solana signatures are claimed.

See docs/THREAT_MODEL.md and docs/RESEARCH.md as the implementation develops.
