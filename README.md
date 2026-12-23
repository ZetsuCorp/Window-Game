# The Window Game 0.6

A static spot paper trading game using Coinbase Exchange public USD pairs. No wallet credentials, account access or real orders.

## Run

Open index.html in a browser or run `python3 -m http.server 8080` from this directory and visit http://localhost:8080. Serve index.html and game.js together from any static HTTPS host. No build process, private keys or backend required. For GitHub Pages, the main branch root contains the entry point.

Load a coin by symbol, for example DOGE, or use the query parameter `?coin=DOGE`. Wait for the Detroit day snapshot and rolling trade history. Only Play starts the game. Changing coins with a window underway asks before resetting. Refresh clears the paper session.

## Mechanics

- Paper capital $10. Target $0.50 across 20 rounds. Each round aims for 0.25% within five minutes and may run into overtime.
- Each interval uses the preceding 300 seconds of public matches divided by 20. The fractional part carries forward. The minimum is one trade. All trades count, including unchanged prices.
- The watcher waits in USD above the day's opening price and buys below it. Manual choices override the opening direction. Once an interval completes, the watcher switches on net adverse movement and holds on flat or favorable movement.
- BUY spends up to $10 including the purchase fee. SELL converts held coins to USD. While in USD, a price drop cannot create income. A 0.25% fall from the wait reference allows automatic reentry with the watcher on. With it off, press BUY manually.
- Only a held coin reaching 0.25% above its purchase price closes a round at the target. Earlier sales keep realized gains and losses in that round. Market fills, slippage and minimum order constraints are not modeled. The optional fee defaults to zero.
- Public WebSocket matches and heartbeats are backed by REST trade history. Stale data halts scoring. Thinly traded assets can spend time waiting for a fresh quote.

## Checks and rollback

Run `node tests/window.cjs` using Node 22 or later. The tests exercise the game logic with isolated inputs, without contacting the exchange. The separately supplied Git bundle includes the preserved v0.5 baseline and v0.6 update. To restore the history, run `git clone WindowGame.bundle WindowGame` then `git log --oneline`.
