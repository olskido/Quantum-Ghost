# Raydium evidence verification (v0.7)

No actual swap or local validator evidence has been supplied yet. This is a read-only verifier intended to accompany the existing local rehearsal and Claude's real Raydium integration. It does not construct a pool, sign or broadcast a transaction, run a validator, or establish fair execution.

- verifyRaydiumAccounts queries a trusted RPC with an independently pinned genesis and finalized minimum context slot; checks the CPMM program and classic SPL Token executable flags, canonical CPMM authority, PoolState layout, configuration and observation binding, directional vaults and mints, swap status and opening time, mint decimals, initialized token accounts, payer ownership and available input balance. It accepts the specific 637-byte CPMM layout; other layouts fail closed. This is not a full semantic validator of all Raydium state or upgradeable program code. RPC data and clock are trusted, and balances may change after inspection.
- verifyRaydiumLedger validates a supplied successful transaction record against the exact approved signed bytes and Raydium policy. It checks the precise user input debit, minimum output credit, corresponding classic SPL Token vault deltas and reported transaction fee. The record alone does not establish finality; fetchRaydiumLedger requests it from a trusted RPC with finalized commitment and pinned genesis. Neither function submits transactions.
- These checks do not demonstrate resistance to post-disclosure MEV, prevent external users from bypassing ordering, validate actual pricing, or prove program immutability. The witness and settlement prototype remains local-only.

## Verification
Four new tests passed on Node 22.16.0 against synthetic RPC/account fixtures, including wrong network, stale context, substituted vault, wrong token owner, insufficient balance, invalid ledger bytes and missing finality record. The local subset of 30 tests returned 26 passes, 0 failures and 4 expected native-crypto skips. Both new source/test Git blob hashes match the tested local copies. Full Node 24 v0.7 regression, v0.6 actual local-validator rehearsal, a real CPMM swap and independent review remain outstanding.

## Upstream references
- https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/states/pool.rs
- https://github.com/raydium-io/raydium-cp-swap/blob/master/programs/cp-swap/src/instructions/swap_base_input.rs
- https://github.com/raydium-io/raydium-idl/blob/master/raydium_cpmm/raydium_cp_swap.json
- https://github.com/raydium-io/raydium-docs-v1/blob/main/reference/program-addresses.mdx
- https://solana.com/developers/docs/rpc/http/getmultipleaccounts
- https://solana.com/developers/docs/rpc/http/gettransaction

## Execution acceptance
First obtain the real local-validator transfer output from docs/LOCAL_REHEARSAL.md. Then use the upstream Raydium program and local funded test pool to independently verify the account snapshot, build a reviewed transaction, run the existing witnessed local workflow and verify the actual finalized ledger via this new module. Record exact program/fixture versions, git head, validator version, local genesis, successful and rejected swap evidence. Do not send a mainnet transaction or use real funds. Claude should use a separate branch and avoid modifying main.
