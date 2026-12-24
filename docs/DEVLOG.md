# Fire Exit dev log

A running record of what was built, what was tested on Stellar testnet, and every place
where the build guide and reality disagreed. Newest entries at the bottom.
Times are UTC unless stated. Nothing here is invented: outputs are copied from real runs
and the raw files are under `docs/evidence/`.

## Task list

- [x] STEP 1 Setup: workspace, keys script, CI workflow, first commit
- [ ] STEP 2 Check A: public TestnetV2 pool supply + withdraw
- [ ] STEP 3 Check C: a different account (the watcher) submits Alice's pre-signed exit
- [ ] STEP 4 Core library + unit tests (exit, ladder, store, validateEntry, tamper, expiry)
- [ ] STEP 5 Watcher (API, loop, ladder firing, alerts) + live forced-trigger run
- [ ] STEP 6 Detector + February 2026 replay (real mainnet data, read-only)
- [ ] STEP 7 Two-lender attack demo on our own Blend market
- [ ] STEP 8 Web app (Arm, Status, Replay) + wallet check B
- [ ] STEP 9 Extra triggers (LiquidityDrain, PoolStatus)
- [ ] STEP 10 Docs, security checklist, fresh-clone test

## 2026-12-24 STEP 1: setup

- Machine: Windows 11 Home 64-bit, Node v24.19.0, npm 11.17.0, git 2.55.0, Stellar CLI 30.1.0. No Rust, no `gh`.
- Installed versions (from npm): `@stellar/stellar-sdk` 17.5.0, `@blend-capital/blend-sdk` 4.0.0,
  TypeScript 7.1, vitest 5.1, tsx 4.23, express 5.3.
- Guide vs reality:
  - The guide tests on Node 22; this machine has Node 24. Both satisfy "22.12 or newer". CI uses Node 22.
  - `make-keys.ts` (guide 3.5) was changed: it saves new keys to `.env` *before* calling Friendbot
    (so a network error cannot lose a key), checks the real balance on Horizon instead of trusting
    Friendbot's status code, refuses a non-testnet passphrase, and also makes a `WHALE` key
    (needed by blend-utils in guide Part 5).
  - Added `assertTestnet()` in `packages/core/src/config.ts`: every sender refuses any network
    other than Stellar testnet.
  - npm 11 prints "allow-scripts" warnings for esbuild's postinstall. Harmless: tsx and vitest run.
- Result: `npm test` 4 passed, `npm run typecheck` clean, `npm run keys` funded 6 accounts
  (10,000 test XLM each). Output: `docs/evidence/step1-keys.txt` (public keys only).
