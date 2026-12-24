# How to run Fire Exit

Needs Node 22.12+ and npm (and git for the market deploy). Works in Windows PowerShell, macOS and Linux.
Stellar **testnet only**: every live command refuses any other network. No key is needed for the replay.

## 1. Keyless (no .env, no network except npm)

    npm ci
    npm test                  # 121 unit tests
    npm run replay:feb        # the real February 2026 attack data: our watcher (it reads the pool's oracle) exits 6 min 27 s
                              # before the first borrow; a DEX-market trigger (not built, a next step) would have had 10 min 54 s
    npm run backtest          # 33 quiet days before the attack: false alarms per limit

## 1b. Live testnet in about 1 minute (public Blend testnet pool, no market deploy)

    npm run keys              # throwaway testnet keys, funded by Friendbot
    npm run check:c           # about 30 s: Alice signs her exit, the watcher's key sends it, the money goes back to Alice
    npm run check:c-replay    # the same signed exit sent again is refused (Error(Auth, ExistingValue))
    npm run check:a           # plain supply + withdraw-all by Alice herself, for comparison

Evidence (no keys; reads Horizon testnet):

    npm run verify:evidence   # re-checks every hash in the README proof table on Horizon testnet
    npm run snapshot:evidence # saves Horizon's record of each one to docs/evidence/tx-records/<hash>.json

## 2. Live testnet: the attack demo (THE one command is `npm run demo`)

    npm run keys              # makes .env with throwaway testnet keys and funds them (Friendbot); prints public keys only
    npm run market:deploy     # one time, about 10 minutes: deploys your own Blend test market with blend-utils (cloned to ../blend-utils)
    npm run demo              # about 2 minutes: Alice (armed) gets out, Bob (not armed) is stuck

`npm run demo` starts its own watcher (DEMO_MODE=1) and resets the market itself.
`npm run setup:testnet` runs that reset alone. `npm run check:status` is the live PoolStatus check.

## 3. Live testnet: the web app

    npm run keys
    $env:DEMO_MODE='1'; npm run watcher     # terminal 1 (PowerShell); macOS/Linux: DEMO_MODE=1 npm run watcher
    npm run web                             # terminal 2, then open http://localhost:5173

Use a demo wallet -> Supply 100 test XLM first -> Arm Fire Exit -> Status -> Fire now (demo mode).

## Environment variables (names only; never commit values; `.env` is git-ignored)

    NETWORK, RPC_URL, HORIZON_URL, NETWORK_PASSPHRASE, FRIENDBOT_URL
    WATCHER_SECRET, ADMIN_SECRET, WHALE_SECRET, ALICE_SECRET, BOB_SECRET, ATTACKER_SECRET   (filled by npm run keys)
    EXIT_STORE_KEY                                                                         (filled by npm run keys)
    WATCHER_PORT, TICK_MS, DEMO_MODE, ATTACKER_DELAY_SECONDS
    TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID    (optional alerts)
    WATCH_POOLS, EXIT_STORE_FILE, BLEND_UTILS_DIR   (optional overrides)

## Rules for agents working in this repo

- Never print, log or commit a secret key. Keys live only in `.env`.
- Testnet only. Never send a mainnet transaction (mainnet Horizon is read for the February data only).
- Every number or hash in README.md must come from a saved run in `docs/evidence/`.
- Run `npm run typecheck` and `npm test` before committing. Log changes from the plan in `docs/DEVLOG.md`.
- Under Git Bash on Windows, vitest can fail to start because of `/d/...` paths: run `npm test` from PowerShell.
