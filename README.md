# The Window Game 0.9

A static spot paper trading game using individual swaps from a Solana pool. No wallet credentials, account access or real orders.

## Run

Open index.html in a browser or run `python3 -m http.server 8080` from this directory and visit http://localhost:8080. Serve index.html and game.js together from any static HTTPS host. No build process, private keys or backend required. For GitHub Pages, the main branch root contains the entry point.

Paste the case-sensitive Solana token mint and press Load. A direct link can use `?mint=So11111111111111111111111111111111111111112` for wrapped SOL. Wait for the Detroit day snapshot and rolling trade history. Only Play starts the game. Changing coins with a window underway asks before resetting. Refresh clears the paper session.

## Mechanics

- Paper capital $10. Target $0.50 across 20 rounds. Each round aims for 0.25% within five minutes and may run into overtime.
- Each interval uses the preceding 300 seconds of pool swaps divided by 20. The fractional part carries forward. The minimum is one trade. All trades count, including unchanged prices.
- Watcher starts in USD unless the user explicitly picks BUY. When below the Detroit open, the first round can seed its high from the latest interval. After a sale the next observation starts from the sale price. A 0.25% drawdown starts capture. Falling prices update the low. A confirmed rebound buys at the observed price.
- Two adjacent samples use the dynamic interval length, shortened equally if history is sparse. The latest step must point away from the extreme, with distance at least the mean absolute price step over both samples. Both the last swap and the recent USD volume imbalance must agree with the turn. Rolling velocity or its change since the previous swap must also agree. Velocity uses the endpoint percentage move per second with a one-second minimum denominator. Mint inflows to the trader count as buys. Only paced swaps are visible to the watcher.
- After a +0.25% rise, the watcher follows the peak until a confirmed downturn completes the round. Earlier confirmed declines on adverse interval reviews can switch to cash without ending the round. An unfinished interval is reviewed on the next swap at each five-minute mark. These signals estimate turns and can miss them. Paper execution uses the observed swap price, never a past extreme.
- BUY spends the available balance including the purchase fee. SELL converts held coins to USD. While in USD, a price drop cannot create income. With Watcher off the initial direction follows the day open unless overridden. Reentry is manual and the first observed rise of at least 0.25% closes the round. Earlier sales keep realized gains and losses in that round. Market fills, slippage and minimum order constraints are not modeled. The optional fee defaults to zero.
- GeckoTerminal supplies metadata, USD prices and five-minute candles for the first matching ranked Solana pool. The Detroit open uses the first available candle today. Only swaps in that pool count.
- The feed buffers 60 seconds to pace cached swap batches by timestamp. It deduplicates swap IDs and collects missing history when the latest 300 swaps cover less than five minutes. A gap pauses play. Sparse markets may have no recent trade or day snapshot. Mints without an indexed pool cannot load.

## Checks and rollback

Run `node window.cjs` for the isolated mechanics checks. The backup branch `backup/window-before-solana-d0491df` preserves the previous GitHub version. WindowGame.bundle contains the earlier 0.5 and 0.6 history.
