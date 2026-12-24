# The Window Game 0.12

A static spot paper trading game using individual swaps from a Solana pool. No wallet credentials, account access or real orders.

## Run

Open index.html in a browser or run `python3 -m http.server 8080` from this directory and visit http://localhost:8080. Serve index.html and game.js together from any static HTTPS host. No build process, private keys or backend required. For GitHub Pages, the main branch root contains the entry point.

Paste the case-sensitive Solana token mint and press Load. A direct link can use `?mint=So11111111111111111111111111111111111111112` for wrapped SOL. Wait for the Detroit day snapshot and rolling trade history. Only Play starts the game. Changing coins with a window underway asks before resetting. Refresh clears the paper session.

## Mechanics

- Starting amount defaults to $10. Set a positive whole number of rounds before Play (default 20). Use +20 to extend a running or paused session without resetting it. The session goal stays at $0.50. Each round aims for 0.25% within five minutes and may run into overtime.
- Each interval uses the preceding 300 seconds of pool swaps divided by 20. The fractional part carries forward. The minimum is one trade. All trades count, including unchanged prices.
- Watcher starts in USD unless the user explicitly picks BUY. When below the Detroit open, the first round can seed its high from the latest interval. After a sale the next observation starts from the sale price. A move below the high starts capture. Falling prices update the low. A confirmed rebound buys at the observed price.
- Two adjacent samples use the dynamic interval length, shortened equally if history is sparse. The latest step must point away from the extreme, with distance at least the mean absolute price step over both samples. Both the last swap and the recent USD volume imbalance must agree with the turn. Rolling velocity or its change since the previous swap must also agree. Velocity uses the endpoint percentage move per second with a one-second minimum denominator. Mint inflows to the trader count as buys. Only paced swaps are visible to the watcher.
- BUY uses the available balance and starts RIDE immediately. Each subsequent swap evaluates five equally weighted votes. A current price at least 0.25% above entry, a drop from the ride high of at least 0.25% of entry, and a confirmed downturn each score 20% for YES. Time and velocity each score 20% for NO on the same test of whether all selected rounds have closed. They contribute 40% together through the final sale. Any YES among the first three therefore produces a majority. A 60% or higher score closes at the observed price, keeps the proceeds and resets to WAIT. No automatic exit bypasses the score. The session stops after the selected number of rounds. With Watcher off both actions are manual.
- The five-minute ride clock excludes cash waiting and pauses. An unfinished interval is reviewed on the next swap at each five-minute mark. No timed liquidation occurs. The session clock includes waiting. Peak net uses the highest observed holding price and exit fee, and giveback measures the difference from the actual paper result. Peak-to-sale time excludes pauses. Real execution and slippage are not modeled.
- GeckoTerminal supplies metadata, USD prices and five-minute candles for the first matching ranked Solana pool. The Detroit open uses the first available candle today. Only swaps in that pool count.
- The feed buffers 60 seconds to pace cached swap batches by timestamp. It deduplicates swap IDs and collects missing history when the latest 300 swaps cover less than five minutes. A gap pauses play. Sparse markets may have no recent trade or day snapshot. Mints without an indexed pool cannot load.

## Checks and rollback

Run `node window.cjs` for the isolated mechanics checks. The backup branch `backup/window-before-solana-d0491df` preserves the previous GitHub version. WindowGame.bundle contains the earlier 0.5 and 0.6 history.
