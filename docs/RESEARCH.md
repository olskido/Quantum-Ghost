# Primary references and design decisions

- https://nodejs.org/api/crypto.html — native ML-KEM keypair generation, encapsulate and decapsulate introduced in Node 24.7. Use the platform crypto implementation, no custom KEM.
- https://csrc.nist.gov/pubs/fips/203/final — ML-KEM standard. Initial envelope uses ML-KEM-768 plus HKDF-SHA256 and AES-256-GCM. Protocol composition is experimental, not a certified product.
- https://docs.jito.wtf/lowlatencytxnsend/ — bundleOnly=true, skip preflight, base64 submission, acknowledgement and dontfront marker limitations. Direct JSON-RPC is sufficient; no external SDK needed.
- https://solana.com/developers/docs/core/transactions/transaction-structure — signed message wire structure and size constraints. Conservative legacy/v0 subset first.
- https://github.com/paulmillr/noble-post-quantum — possible browser implementation, not integrated.
- https://github.com/arcium-hq/examples — confidential execution research, not assumed post-quantum or production-ready for Ghost.
- https://github.com/shutter-network/shutter-api — encrypted ordering research, not assumed Solana-compatible or post-quantum.
- https://github.com/jito-labs/jito-js-rpc — reference transport implementation.
- https://github.com/solana-foundation/solana-web3.js — independent wire-format reference; cross-check the strict parser before release.

No dependencies downloaded, no external project code copied. No claim of novelty or full MEV protection. Planned comparison: baseline direct RPC, Jito-only, and future encrypted settlement, measuring confirmation latency, ordering, success rate, and execution price under controlled test scenarios.
