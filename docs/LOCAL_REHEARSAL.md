# Local-validator integration rehearsal

Status: owner-reported local validator execution passed at v0.7; evidence is recorded in [local-transfer-v0.7.json](../evidence/local-transfer-v0.7.json). This is an end-to-end **single SOL transfer on an isolated local validator**, not a DEX swap, Jito execution or proof of MEV resistance.

## Run

Use Node 24.7+ and a locally installed Agave/Solana CLI. Run a new validator with a new ledger and loopback RPC in a separate terminal:

```sh
solana-test-validator --ledger "$(mktemp -d "$HOME/qg-local-ledger.XXXXXX")" --bind-address 127.0.0.1 --rpc-port 8899
```

Do not stop or reset an existing validator or ledger to run this example. If port 8899 is occupied, identify it and use a dedicated local validator before continuing.

In the repository terminal:

```sh
nvm use 24
npm run check
npm test
GENESIS="$(solana genesis-hash --url http://127.0.0.1:8899)"
npm run rehearse:local -- --execute-local "$GENESIS"
```

Do not replace the RPC URL with an external endpoint or use a tunnel or forwarded public RPC. The script checks the expected genesis and rejects known public cluster identifiers. Only the explicit local flag enables execution. It uses ephemeral in-memory wallets, a local faucet, and a bounded 0.01 test SOL transfer; it does not access the user's wallet files or send to Jito. It constructs the signed legacy transfer from known local parameters, encrypts it using ML-KEM, obtains three ML-DSA witness votes in process, verifies the opening, reserves the exact signed bytes in an in-memory settlement journal, simulates with signature checking, and sends those bytes to local RPC once. It then requires finalized confirmation, fetches the actual transaction in base64 and checks exact bytes, fee, sender debit and recipient credit. Acknowledgement alone cannot produce the success result. Unknown outcome is reported with signature and no retry. The example keeps no durable reservation across separate process runs, and the witnesses are not independent operators.

On success, output includes state local-validator-finalized, genesis, signature, planId, feeLamports, recipientDeltaLamports (10000000), slot, realFunds false and mevProtectionDemonstrated false. Retain only these public rehearsal fields, not keys or unrevealed orders. No real-value operation is authorized. Local RPC and its ledger are trusted for this test.

## Evidence

- Owner terminal output v0.5 at ea249363: 31 passes, 0 failures, 1 expected skip, 2.43s.
- v0.6: 4 new offline tests passed on Node 22.16.0. Local order/witness/settlement/lookup/Raydium/rehearsal subset: 22 passed, 0 failed, 4 native skips. The two changed rehearsal source/test Git blobs were compared exactly against the tested local copies.
- Owner-provided v0.7 terminal output at b2b2d57 confirms Node 24.23.0: 39 passes, zero failures, one expected skip. The local Agave 2.3.0 validator finalized the 10,000,000-lamport transfer at slot 111, with a fee of 5,000 test lamports. The assistant did not independently query that local ledger. No live swap or mainnet submission has occurred. The next execution gate is [RAYDIUM_REHEARSAL.md](RAYDIUM_REHEARSAL.md).

## References

- https://solana.com/developers/cookbook/transactions/mev-protection (marker as extra read-only transfer account)
- https://solana.com/developers/docs/rpc/http/requestairdrop (local faucet)
- https://solana.com/developers/docs/rpc/http/simulatetransaction
- https://solana.com/developers/docs/rpc/http/getfeeformessage
- https://solana.com/developers/docs/rpc/http/gettransaction
- https://solana.com/developers/docs/rpc/http/getsignaturestatuses

## Claude engineering handoff

Use a separate branch from v0.6. Run the actual local rehearsal, record the exact git head, CLI version and finalized ledger evidence. Build a real Raydium CPMM local integration using the upstream source and pinned SBF build/artifact; establish two local test mints, token accounts and a funded test pool, independently verify account ownership and token balances, then construct and sign a genuine exact-input swap compatible with Ghost Guard. Verify transaction size, signature validity, simulation, actual finalized input/output deltas, priority fee, and minimum-output failure. Use an isolated validator only. Test manipulation, duplicate execution, stale blockhash and missing opening cases. Do not use public-chain wallets, paid services, or mainnet broadcasts. Do not weaken the guard just to pass a test. Separately propose enforceable ordering and document whether the DEX allows bypass; a successful swap is not evidence of anti-MEV effectiveness. Keep all new financial execution local and fail closed. Return commits, reproducible commands and evidence; report missing tools or dependencies explicitly.
