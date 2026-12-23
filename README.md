# The Window Game 0.8

A static spot paper trading game using individual swaps from a Solana pool. No wallet credentials, account access or real orders.

## Run

Open index.html in a browser or run `python3 -m http.server 8080` from this directory and visit http://localhost:8080. Serve index.html and game.js together from any static HTTPS host. No build process, private keys or backend required. For GitHub Pages, the main branch root contains the entry point.

Paste the case-sensitive Solana token mint and press Load. A direct link can use `?mint=So11111111111111111111111111111111111111112` for wrapped SOL. Wait for the Detroit day snapshot and rolling trade history. Only Play starts the game. Changing coins with a window underway asks before resetting. Refresh clears the paper session.

## Mechanics

- Paper capital $10. Target $0.50 across 20 rounds. Each round aims for 0.25% within five minutes and may run into overtime.
- Each interval uses the preceding 300 seconds of pool swaps divided by 20. The fractional part carries forward. The minimum is one trade. All trades count, including unchanged prices.
- The watcher waits in USD above the day's opening price and buys below it. Manual choices override the opening direction. Once an interval completes, the watcher switches on net adverse movement and holds on flat or favorable movement.
- BUY spends the available balance including the purchase fee. SELL converts held coins to USD. While in USD, a price drop cannot create income. A 0.25% fall from the wait reference allows automatic reentry with the watcher on. With it off, press BUY manually.
- Only a held coin reaching 0.25% above its purchase price closes a round at the observed swap price, including any gain beyond the threshold. At each five-minute boundary the next swap also evaluates an unfinished interval under the same adverse-movement rule. The timer continues through switches. Earlier sales keep realized gains and losses in that round. Market fills, slippage and minimum order constraints are not modeled. The optional fee defaults to zero.
- GeckoTerminal supplies metadata, USD prices and five-minute candles for the first matching ranked Solana pool. The Detroit open uses the first available candle today. Only swaps in that pool count.
- The feed buffers 60 seconds to pace cached swap batches by timestamp. It deduplicates swap IDs and collects missing history when the latest 300 swaps cover less than five minutes. A gap pauses play. Sparse markets may have no recent trade or day snapshot. Mints without an indexed pool cannot load.

## Checks and rollback

Run `node window.cjs` for the isolated mechanics checks. The backup branch `backup/window-before-solana-d0491df` preserves the previous GitHub version. WindowGame.bundle contains the earlier 0.5 and 0.6 history.
