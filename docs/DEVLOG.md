# Fire Exit dev log

A running record of what was built, what was tested on Stellar testnet, and every place
where the build guide and reality disagreed. Newest entries at the bottom.
Times are UTC unless stated. Nothing here is invented: outputs are copied from real runs
and the raw files are under `docs/evidence/`.

## Task list

- [x] STEP 1 Setup: workspace, keys script, CI workflow, first commit
- [x] STEP 2 Check A: public TestnetV2 pool supply + withdraw
- [x] STEP 3 Check C: a different account (the watcher) submits Alice's pre-signed exit
- [x] STEP 4 Core library + unit tests (exit, ladder, store, validateEntry, tamper, expiry)
- [x] STEP 5 Watcher (API, loop, ladder firing, alerts) + live forced-trigger run
- [x] STEP 6 Detector + February 2026 replay (real mainnet data, read-only)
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

## 2026-12-24 STEP 2: Check A (public TestnetV2 pool)

- `scripts/check-a-pool.ts` on pool `CCEBVDYM...44HGF` (output: `docs/evidence/check-a-pool-public.txt`):
  status 0 (Active), name "TestnetV2", oracle `CAZOKR2Y...5PKI` (the Blend team's mock oracle; we do not control it).
  XLM reserve: 92.5% utilised, max 95%, about 14.8M test XLM free. USDC 90.9%. wETH and wBTC are above 95%.
  The pool contract IDs in the guide are correct.
- First round trip: supply 100 XLM worked (tx `f1617cf8...`), but the withdraw tx `ea74e225...` FAILED on chain
  with `resource_limit_exceeded`. Diagnostic event: "operation instructions exceeds amount specified",
  used 2,048,216 vs budget 2,048,151 (65 instructions short). Interest accrues between simulation and
  execution, so the simulated CPU budget was slightly too small.
  **Guide vs reality:** the guide's `sendOperation` uses `prepareTransaction` with no margin. Fixed in
  `packages/core/src/chain.ts`: simulate with `{ cpuInstructions: 1_000_000 }` leeway, then
  `rpc.assembleTransaction`. Also added retries for network-level failures ("fetch failed" happened once).
  Output of the failed attempt: `docs/evidence/check-a-roundtrip-public-attempt1-FAILED.txt`.
- Second round trip PASSED (`docs/evidence/check-a-roundtrip-public.txt`): Alice had 100.0033908 XLM left from
  attempt 1, supplied 100 more (tx `aaf6fb785f19a1c62bb678bc2f67456283e680a232cfce11ac8e2aee573a675d`),
  withdrew ALL with amount 10^30 (tx `0725faefc0fd4a9aa7c3bc6f5ee3ffdb2f643dfbed4e1bf6c039c95f2bcdc44e`),
  position back to 0. Over-asking withdraws the whole position, as the guide says.
- Note: SDK 17 XDR objects are property-style (`res.result.results` is not a function). Debug script
  `scripts/tx-info.ts` prints base64 XDR; decode with `stellar xdr decode --type TransactionResult`.

## 2026-12-24 STEP 3: Check C (watcher submits Alice's pre-signed exit) PASSED

Run on the public TestnetV2 pool, XLM reserve. Output: `docs/evidence/check-c-exit-public.txt`.
- Alice supplied 100 XLM: tx `685d4221ae6eb86f211159dd80af47fc2dd9f0714f89a65614844d287d5fa83f`.
- Alice signed ONE entry with a Keypair signer, default SDK 17 credentials (`addressV2`), expiry
  latest ledger + 7 x 15,700 = ledger 6,527,275. Stored to a file and reloaded from the text alone.
- Tamper dry run: same credentials and signature, but `to = Bob` -> simulation REJECTED with
  `Error(Auth, InvalidAction)`.
- The WATCHER account (a different account) was the transaction source and fee payer:
  tx `ec0a3302638d23d76975256f05375a1031c4ac3511238dee5705b00552dd4838` (ledger 6,417,377).
  Alice's position 100.0000055 -> 0. Alice's XLM balance 9899.9483084 -> 9999.948366 (+100.0000576).
  Watcher's balance 10000 -> 9999.9980342 (paid 0.0019658 XLM in fees). Alice did nothing.
- Replay dry run of the same, already-fired entry (`docs/evidence/check-c-replay-public.txt`):
  REJECTED with `Error(Auth, ExistingValue)` (the nonce is used up).
- Guide vs reality: V2 (address-bound) credentials worked first time on testnet; no need for
  `authV2: false`. The guide's fallback list for Check C was not needed.

## 2026-12-24 STEP 4: core library and unit tests

- Added `ladder.ts` (ALL / HALF / QUARTER, zero amounts dropped), `store.ts` (AES-256-GCM, atomic
  write, clear error on a wrong key, `expire()`), `validate.ts`, `trigger.ts`.
- Checked the SDK 17 XDR shape before writing `validateEntry` (the guide flagged this as unsure):
  `entry.rootInvocation.function` is `{ type: 'sorobanAuthorizedFunctionTypeContractFn', contractFn }`,
  `contractFn.functionName` is an `XdrString` (String() gives "submit"), and `scValToNative` on the request
  list gives `[{ address, amount (bigint), request_type (number) }]`. The guide's sketch was right.
- `validateEntry` is stricter than the guide's sketch: exactly 4 arguments, exactly one request, amount > 0,
  optional asset match, refuses source-account credentials, and returns what the entry does so the API
  stores the decoded values rather than trusting the request body.
- Tamper tests verify the real ed25519 signature against the payload the entry's current contents imply
  (`buildAuthorizationEntryPreimage` + SHA-256), the same check the network does. Changing `to`, adding a
  Borrow, changing the pool, or using another network passphrase all break it.
- The guide said the legacy (`authV2: false`) test was unrun: it passes (credential type `address`).
- `npm test`: 5 files, 48 tests passed. `npm run typecheck` clean.
- Windows note: vitest fails to start from Git Bash (`/d/docs/...` path style) with
  "Cannot read properties of undefined (reading 'config')". It works from PowerShell and on Linux CI.
  Use PowerShell (or Windows Terminal) on Windows.

## 2026-12-24 STEP 5: watcher (Milestone 1) PASSED

- `apps/watcher`: `chain.ts` (one interface to the blockchain, a fake in tests; `SerialQueue` so the single
  fee payer sends one transaction at a time), `engine.ts` (tick loop, expiry sweep, trigger -> ladder),
  `fire.ts` (ALL -> HALF -> QUARTER, status written BEFORE sending, other rungs marked removed),
  `api.ts`, `notify.ts` (console + `data/watcher.log`, Telegram optional), `triggers/oracle.ts`
  (OracleJump), `triggers/feed.ts` (reads a pool once per tick for all triggers).
- `packages/core/src/arm.ts`: shared arm() (position -> ladder -> sign -> POST /exits), used by scripts and
  later the web app. `detect.ts` was written now because OracleJump needs it (tests in Step 6).
- Changes from the guide:
  - API listens on 127.0.0.1 only. CORS allows only http://localhost:5173 and http://127.0.0.1:5173.
    Body limit 20 kB, 10 armed exits per owner, duplicate entries refused (409), no stack traces.
  - POST /exits stores the pool, asset, kind and amount DECODED from the signed entry, not from the body.
  - POST /exits refuses an owner with any loan in the pool (pure lenders only), and refuses an entry whose
    dry run fails with an Auth error. Other dry-run errors are kept as a note on the stored exit.
  - The engine checks every watched pool every tick (not only pools with armed exits), so triggers are
    already warm when a lender arms.
  - Disarm (DELETE /exits/:id) is not authenticated: anyone who can reach the local API can disarm.
    Acceptable for a local prototype; listed as a limit.
- Offline watcher tests (`apps/watcher/test/watcher.test.ts`, fake chain): validation, cap, size limit,
  disarm, warm flag after 5 demo ticks, ALL fired first, HALF used when ALL fails, OracleJump fires on a
  100x jump on the next tick, no fire on normal prices. `npm test`: 6 files, 61 tests passed.
- LIVE run (`scripts/milestone1.ts`, output `docs/evidence/step5-milestone1-forced-trigger.txt`,
  watcher log `docs/evidence/step5-watcher-log.txt`), public pool, XLM reserve:
  supply tx `f9d69aca60ff256fa7d11b07231c6efd12f69cec5ced454499b6f9dcd890ab33`; Alice armed ALL + HALF + QUARTER
  (valid until ledger 6,527,413); forced trigger POST /demo/fire; the watcher fired ALL:
  tx `07621fd44cd593ec6b3acbea8f7233d0d0d7151fbf98297ee9ebdf4910160956`. Alice position 100.0000056 -> 0,
  XLM +100.0000867. Stored statuses: ALL=fired, HALF=removed, QUARTER=removed.
  `data/exits.json` holds entries as `iv:tag:ciphertext` hex (checked: not readable base64 XDR).

## 2026-12-24 STEP 6: detector and February 2026 replay

- `packages/core/src/detect.ts`: `judge()` (pure), `PriceWatch` (never stores an outlier), `feedRange(high, low)`.
  Also fires on a zero / NaN price. 10 tests in `packages/core/test/detect.test.ts`, including the guide's six,
  a crash test, and one showing a close-only detector misses the Feb minute while high/low catches it.
- `scripts/fetch-feb.ts` (public MAINNET Horizon, read-only) saved `data/feb2026/ustry_usdc_1m.json`
  (38 minute candles with trades, 21 Feb 18:00 to 22 Feb 00:30), `ustry_usdc_1d.json` (34 daily candles),
  `ustry_usdc_trades_attack_window.json` and `attack_tx.json`. Output: `docs/evidence/step6-fetch-feb.txt`.
  Re-fetched facts match the guide: tx `60fe039e96e88402d175c8de68e80651874ab125880dd384a1636914ba95bef1`,
  ledger 61,340,263, 2026-02-22T00:10:21Z, operation 263454423513071617 (manage_buy_offer),
  0.0501003 USTRY for 5.3475699 USDC = 106.7372828; dust trade 0.0000080 USTRY at 1.057 at 00:10:57.
- `scripts/find-feb-borrows.ts` found the full borrow hashes (the guide only had 8 characters),
  `docs/evidence/step6-find-feb-borrows.txt`, saved in `data/feb2026/evidence.json`:
  first borrow `ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff` (ledger 61,340,384, 00:22:09,
  1,000,196.7040837 USDC), second `3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657`
  (ledger 61,340,408, 00:24:27, 61,249,278.3064502 XLM). Both are contract invocations with submit-shaped
  arguments. Gap trade -> first borrow: 11 min 48 s (computed from the fetched times).
- `npm run replay:feb` (no keys, no network; `docs/evidence/step6-replay-feb.txt`), default parameters, not tuned:
  fires on the 00:10 candle, 9994% from the median 1.0574; worst-case submit 00:11:15 (end of minute + 15 s,
  an assumption); margin **10 min 54 s** before the first borrow. Same as the guide's arithmetic.
- `npm run backtest` (`docs/evidence/step6-backtest.txt`): 33 quiet days, median 1.0569, worst quiet day
  5.13% (10 Feb). False-alarm days: 1 at limits 1-5%, 0 from 6% up. Attack (+9999% vs the daily median)
  caught at every limit. Matches the guide. (9994% in the replay vs 9999% here: different medians,
  minute window vs 33-day daily averages.)
