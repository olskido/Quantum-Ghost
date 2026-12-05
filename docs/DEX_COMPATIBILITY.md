# DEX compatibility and transaction inspection (v0.5)

Status: offline research. No actual DEX swap, live RPC request, validator simulation or relay submission was performed.

## Address lookup tables

Jupiter currently defaults to v0 transactions. Guard now accepts the conservative v0 subset with explicit trusted lookupSnapshot and separately approvedLookupResolutionHash. fetchLookupSnapshot accepts a caller-owned RPC function returning result values. It checks the expected genesis hash, requests finalized getMultipleAccounts with minContextSlot, verifies lookup program ownership, metadata, data length, active state and warm-up. Static accounts are followed by all loaded writable and then all loaded read-only accounts. Duplicate or unresolved addresses and loaded program IDs are rejected. The marker must remain a referenced static read-only account. The conservative 64-account and 1232-byte limits remain.

Inspect returns the resolved accounts, declared signer/writable privileges, decoded instruction data, and lookup resolution hash. The hash binds genesis, ordered table/index/address mappings. An approval process must independently verify resolved addresses and message content; never auto-approve the hash returned by an untrusted provider. Snapshots are trusted RPC results, not on-chain proofs; no freshness guarantee beyond supplied context, and no guarantee that a table remains available at execution. Only active tables warmed up before the snapshot slot are accepted. Use a trusted finalized RPC and independent review before any signing or submission.

Solana's December 2026 SIMD-0741 proposal to remove v0 is not scheduled. Jupiter offers v1 opt-in, but v0 remains its default. V1 is not implemented here; unsupported versions fail closed.

## Raydium CPMM

guardRaydiumSwap checks the upstream swap_base_input layout and fixed mainnet program address; it accepts only a single payer, two compute-budget instructions followed by one exact-input swap, a referenced static Jito marker in the first budget instruction, exactly 13 swap accounts, classic SPL Token (not Token-2022), explicitly pinned account roles and privileges, exact input, positive minimum output, and bounded compute units and priority fee. Amounts use bigint in raw token units. It rejects extra instructions, including wrapping SOL, account creation and tips; this strict profile is a validation prototype and not a complete Jito bundle builder. Independently authenticate pool, token account owners, mints, route, blockhash, program deployment/upgrade state and user policy before approval. The code cannot establish these merely by matching supplied account addresses. It does not check CPI effects, actual balances, on-chain execution or current pricing. Upstream program upgrades may change the layout. No real transaction should be broadcast from this prototype without review and execution evidence.

## References
- https://solana.com/developers/cookbook/transactions/lookup-tables
- https://solana.com/developers/docs/rpc/http/getmultipleaccounts
- https://solana.com/developers/docs/rpc/http/getgenesishash
- https://docs.rs/solana-address-lookup-table-interface/latest/solana_address_lookup_table_interface/state/index.html
- https://solana.com/upgrades/transaction-v0-removal
- https://developers.jup.ag/changelog/2026-10
- https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/instructions/swap_base_input.rs
- https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/lib.rs
- https://docs.jito.wtf/lowlatencytxnsend/

## Verification
Owner terminal evidence at 6a14623 (v0.4): 25 passed, 0 failed, 1 expected skip on Node 24.23.0. New v0.5 six tests pass on local Node 22.16.0; local order/witness/settlement/lookup/Raydium subset: 18 passed, 0 failed, 4 native tests skipped. Changed code and test Git blobs match the locally tested files. Full Node 24 run, reference-library cross-check, real local validator and live DEX tests remain required. The original alpha relay tests are not included in the local subset. No mainnet operations.
