# Deployment scope and cost model

## SDK-only
No custom Solana program, no website and no hosting are needed to distribute an open-source local SDK. Existing DEX/relay users pay their own network fees, priority fees, potential Jito tips and any token-account costs. A local SQLite research journal is not a public service. The package stays private until review and deliberate publication.

## Future on-chain settlement
No deployable program currently exists. The official Solana rent documentation gives an October 2026 mainnet/devnet rate of 5,080 lamports per byte, plus 128 bytes per account. Use the live getMinimumBalanceForRentExemption RPC before any funded action. ProgramData includes loader metadata and any allocation headroom. For example, 100 KiB of executable data alone requires about 0.52 SOL at that rate. Deployment can also need a temporary buffer deposit, program account rent, initialization accounts, transaction fees, priority fees and extra balance for upgrades. The temporary buffer may make peak funding higher than final storage. No exact deployment quote is possible before compiling and measuring the chosen program and loader.

References:
- https://solana.com/developers/docs/core/rent
- https://solana.com/developers/docs/programs/deploying
- https://solana.com/developers/docs/core/fees
- https://docs.jito.wtf/lowlatencytxnsend/

No mainnet deployment or real-money test has been authorized or performed.
