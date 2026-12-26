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
- [x] STEP 7 Two-lender attack demo on our own Blend market
- [x] STEP 8 Web app (Arm, Status, Replay); wallet check B NOT run (needs a human), demo keypair used
- [x] STEP 9 Extra triggers (LiquidityDrain, PoolStatus) + live checks
- [x] STEP 10 Docs, security checklist, fresh-clone test (from a local clone; the GitHub push, green CI and a clone from GitHub wait for the sign-in)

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
  (Superseded on 2026-12-24, accuracy round: this margin is measured from the DEX trade, but the watcher reads the
  pool's oracle, which took the price only at 00:15:22. Our watcher's margin is 6 min 27 s; 10 min 54 s is now the
  labelled upside of a not-built DEX-market trigger. See the accuracy-round entries at the end.)
- `npm run backtest` (`docs/evidence/step6-backtest.txt`): 33 quiet days, median 1.0569, worst quiet day
  5.13% (10 Feb). False-alarm days: 1 at limits 1-5%, 0 from 6% up. Attack (+9999% vs the daily median)
  caught at every limit. Matches the guide. (9994% in the replay vs 9999% here: different medians,
  minute window vs 33-day daily averages.)

## 2026-12-24 STEP 7: own Blend market and the two-lender attack demo

- Cloned blend-utils (MIT licence, commit b05242df, 18 Dec 2025) NEXT TO the project (D:\docs\blend-utils),
  built it with `npx tsc` (its `npm run build` uses `rm -rf`, which does not work in Windows cmd), backed up its
  `testnet.contracts.json`, wrote its `.env` from our ADMIN and WHALE throwaway keys with a script (values never printed).
- `node lib/v2/testing-scripts/mock-example.js testnet` worked on the FIRST run on public testnet, even though it
  pins the older `@stellar/stellar-sdk` 14.0.0-rc.3. The only error was "Asset already deployed" for native XLM
  (expected: the XLM wrapper exists on testnet). Output: `docs/evidence/step7-blend-utils-mock-example.txt`.
  New contract IDs copied to `data/testnet.addresses.json`. Our pool `CDO5SSYS5ZJR532H3L6COTVTBN34EIYOBS53C4DAUWDEWA4PAFZNQQZ4`
  is Active (status 0), admin = our ADMIN key, oracle = our mock `CAZZKHGK7S465NFVQWTACGXM3AAFF62BX7CVNRPIUTQ2OUQIAKHQT2Z3`.
- `packages/core/src/oracle.ts` (`set_price_stable`, NORMAL / ATTACK prices) works: the watcher read 4000 then 400000.
- `scripts/lib/market.ts` + `npm run setup:testnet`: re-runnable reset (trustlines, mint test USDC/wETH from the admin,
  attacker repays any old debt, Alice and Bob supply 5,000 USDC each, normal prices). Output: `docs/evidence/step7-setup-testnet.txt`.
- **Change from the guide:** the attacker posts 0.5 wETH collateral, not 100. With 100 wETH ($400,000 at the normal
  price) the attacker could drain the pool WITHOUT any price manipulation, so the demo would prove nothing.
  0.5 wETH ($2,000) can borrow only ~1,600 USDC at the normal price, but the whole pool at 100x.
- **Change from the guide:** `npm run demo` is truly one command: it starts its own watcher (DEMO_MODE=1, its own
  store `data/demo-exits.json`) and stops it at the end. The attacker borrows "as much as the pool allows"
  (computed from the pool: 99.5% of max utilisation minus current borrows), not a fixed 9,000.
- Demo runs (all on testnet, outputs in `docs/evidence/`):
  - run 1 (`step7-demo-run1-delay30.txt`, 91 s): Alice out +5,000 USDC, exit tx
    `e52e22866e809e478bd427c8a73a1ac1710753047f4f170133522a9c52cef416`; attacker borrowed 9,203.75 USDC; Bob STUCK
    (`Error(Contract, #1207)` = InvalidUtilRate in blend-sdk's error list), 796.25 USDC free cash left.
  - run 2 (`step7-demo-run2-delay30.txt`, 114 s): same result; the reset repaid the attacker's old debt first.
  - run 4 (`step7-demo-run4-delay30.txt`, 118 s, copied to `docs/demo-run.txt`): same result. Price jump
    `33ec4b48045cea6b47556405f7a100f226895d77f4ad3a4376665f0a83ba49ad`, Alice exit
    `4e3b69d9aadf5cc2f3f7bac73e6f0909fa97dbb6f7550ba2ca9bf4cd3aef4859`, attacker borrow
    `50a550be0e9afba39f271258086b3a60e325d18dea5c688dc884195c627120e8`.
  - runs 3 and 5 with `ATTACKER_DELAY_SECONDS=0` (failure case, `step7-demo-run3-...` and `step7-demo-run5-...`):
    the attacker borrowed 13,930.01 USDC before the watcher's next tick. Alice's rungs all failed with #1207
    (in run 3 the ALL rung's simulation passed but the tx failed on chain, because the borrow landed first,
    so the watcher paid a fee for nothing). Both lenders stuck. This is the documented limit.
  - Run 3's scoreboard wrongly said "not fired" (it printed before the watcher finished the ladder). Fixed: the
    scoreboard now waits for the watcher's report and lists each rung's error (run 5 shows it).
  - Time from the price-jump transaction to Alice's exit transaction in the 30 s runs, on the demo script's clock:
    10 s, 10 s, 10 s (runs 1, 2, 4) and 5 s (run 6, Step 9): one watcher tick of 5 s + simulate + one ledger,
    always inside the 30 s window. (Corrected on 24 Dec: this line first said "10 to 30 s", which was too loose.)

## 2026-12-24 STEP 8: web app (Arm, Status, Replay)

- `apps/web`: Vite 8 + React 19 (MIT). `vite-plugin-node-polyfills` adds `Buffer` for the Stellar SDK in the browser.
  Three tabs: **Arm** (wallet, pool + asset, free cash, plain-English box, 7 or 30 days, "Arm Fire Exit"),
  **Status** (ARMED / NOT ARMED badge with the UK expiry time, amber warning under 5 days, exits table with
  explorer links, Disarm, watcher info, "Fire now (demo mode)"), **Replay Feb 2026** (runs the watcher's own
  `PriceWatch` in the browser on the saved mainnet candles, limit selectable).
- Wallet: the DEFAULT is a demo keypair made in the browser tab (sessionStorage only) with a red banner
  "Demo wallet: test money only". `wallet.ts` also has "Connect Varial wallet (experimental)"
  (`@stellar/varial-sdk` 7.0.0: `requestAccess`, `getNetworkDetails`, `signAuthEntry`); it refuses any network but
  testnet and verifies every returned signature before sending it to the watcher.
- **Check B (Varial wallet) was NOT run.** It needs a person to install the extension and click "approve" in its
  pop-up, which a headless script cannot do. Fallback used, as the plan allows: the demo keypair. This is a task
  for the user (see the README) and is listed under "What is mocked".
- Watcher API hardening checked by hand: CORS allows only `http://localhost:5173` and `http://127.0.0.1:5173`
  (another origin gets no `Access-Control-Allow-Origin`), body limit 20 kB, binds to 127.0.0.1 only.
- Headless browser test (installed Microsoft Edge driven by playwright-core, script kept outside the repo),
  output `docs/evidence/step8-web-e2e.txt`, screenshots `docs/screenshots/web-*.png`. Real testnet run:
  demo wallet funded by Friendbot, supply 100 XLM tx `341a661ccfe236b1a67e71122efc81456ac9be2d73c4192ca51ddcb6f8aff937`,
  armed ALL + HALF + QUARTER until about 31 Dec 2026, "Fire now" -> ALL fired tx
  `593bcd2e9aba240e81449e5da9fbe68c0673001f891f6847179308ae808a8875`, HALF and QUARTER marked "removed",
  replay page shows "Fires on the 00:10 candle ... 10 min 54 s before the first borrow".
- The browser console showed three 404s. Probed again with every 404 URL logged: one was a missing favicon (fixed:
  inline SVG icon in `index.html`), two are Horizon answering "account not found" for the brand-new demo wallet
  before Friendbot funds it (expected, harmless).
- `npm run build -w apps/web` works (1,309 modules). Web typecheck clean.

## 2026-12-24 STEP 9: extra triggers (LiquidityDrain, PoolStatus)

- `apps/watcher/src/triggers/liquidity.ts` and `status.ts`. Both read the shared `PoolFeed`, so the three
  triggers of a pool cost one pool read per tick. Added to `makeTriggers` after OracleJump.
- **Change from the guide (LiquidityDrain):** the guide fires on any 40% fall of free cash within 10 minutes.
  Then one big honest withdrawal, or our own exits, would set off every other lender's exit: a bank run caused
  by the tool. Ours fires only if free cash fell by 40% of its recent peak AND new borrowing rose by at least
  that much. A withdrawal alone (free cash falls, no borrowing) or a supply-and-borrow loop (borrowing rises,
  free cash does not fall) does not fire. It is a LATE signal: the cash is already partly gone; the ladder takes
  what is left. OracleJump stays the early signal.
- PoolStatus fires when the pool goes from Active (0/1) to On ice (2/3) or Frozen (4/5), not to Setup (6).
  It reacts to a change it saw: if the watcher starts while the pool is already on ice, it does not fire.
- **Engine change:** every trigger is now asked on every tick (each keeps its own history), then the first
  that fired wins. Before, a firing trigger stopped the loop and the later triggers missed readings.
  A trigger that fires on a pool with no armed exits is now logged ONCE (on the change), not on every tick.
- Tests: `apps/watcher/test/triggers.test.ts` (13 unit tests: 40% fires, 39% does not, withdrawal and loop do
  not fire, slow drain over more than 10 min does not fire, peak-based small steps fire, every reserve watched,
  own limits; status changes 0->2/3/4/5 fire once, first reading / 4->1 / 0->6 do not, one shared read) and 4
  engine tests in `watcher.test.ts` (drain fires the ladder, a big withdrawal does not, on-ice fires the ladder,
  logged once with no armed exits). `npm test`: 8 files, 88 tests passed. One earlier run had 2 files not run
  because a vitest worker process aborted (exit code 134) while the machine was busy (47 s run); the immediate
  rerun passed all 8 files in 20 s. Noted, not hidden.
- `scripts/lib/watcher-proc.ts`: the demo's "start a demo-mode watcher" code moved into a shared helper, used by
  `npm run demo` and the new live check.
- **Live PoolStatus check** `npm run check:status` (`docs/evidence/step9-pool-status-live.txt`): Alice armed,
  the pool admin put our test pool on ice (set_status 2, tx `0c692361d4b741374b26a34e0a5cea319ee86eb66df7558fced3f82ae90d09c9`),
  the watcher fired the pool-status trigger and Alice's ALL exit landed about 9 s later while the pool was on ice
  (tx `977c826de005f99b12451aded2b51d6134725386656002b694beda4aec76e8e6`, +5,000.03 USDC), then the admin set the
  pool back to Active (tx `5037d02b5db2b2e7aacae8ea781f36ecf948f48016d7ee87725d481fcefdcaf8`). This also shows
  live that Blend allows withdrawals while a pool is on ice.
- **Demo run 6** after these changes (`docs/evidence/step9-demo-run6-delay30.txt`, 106 s): same result as runs
  1, 2 and 4. Price jump `b74f2f4ebe148a1b92c38d1e93d7f41e1aa34725ecebe210f6c395ba5009a0e9`, Alice exit
  `9a2ca8b168f2d1a1332f957235916dff7f4e603a59ba951c08bf781c092a6382` (5 s after the trigger), attacker borrow
  `c48f2cfb43563bfdb078701e140ecbdcf36d060356c83c60c821b4f7b419c50d`, Bob STUCK (#1207). The new LiquidityDrain
  trigger shows live in the watcher log after the borrow: "free cash of CAWZKG fell from 15000.06 to 796.26 (95%)
  with 9203.81 of new borrowing in 10 min (no armed exits on this pool)". (The 95% includes Alice's own exit;
  the trigger fired because the new borrowing alone, 9,203.81, is over 40% of the 15,000 peak.)
- Rust policy contract: skipped, as the plan says (optional, and not needed for anything judges can check).

## 2026-12-24 STEP 10: docs and quality

- **Gap found: a stranger cannot run the attack demo on OUR market.** Its test tokens and mock oracle obey our
  ADMIN key only; a judge's `npm run keys` makes different keys, and `loadMarket` refuses. Fix:
  `npm run market:deploy` (`scripts/deploy-market.ts`) automates what Step 7 did by hand (clone blend-utils at
  commit b05242df next to the project, `npm ci`, `npx tsc`, write its `.env` from ADMIN and WHALE, run
  mock-example on testnet, copy the IDs to `data/testnet.addresses.json`, check the pool is Active). It refuses
  to deploy twice with the same admin. The error messages of `loadMarket` now point to it.
  Without deploying anything, anyone can still arm and fire an exit through the web app (XLM reserve) on our
  pool or on the Blend team's public pool.
- README.md (guide 15.2 outline), AGENTS.md (one-command run, env var names). Every hash and contract ID in the
  README was checked by a script against `docs/evidence/` and `data/` (17 hashes, 8 IDs, none missing).
  The "$10.97M reported lost" figure is marked as not re-checked by us (it is from the guide's research).
- Security checklist: `git grep` for `S[A-Z2-7]{55}` in tracked files: none. Only `.env.example` is tracked.
  `npm audit` before: 11 (3 high: axios GHSA-6746-99mh-37fc via the Stellar SDK's exact pin 1.20.0;
  2 moderate: axios GHSA-26pv-57r2-4g6r, semver ReDoS via Varial SDK 7.8.4; 6 low: elliptic via
  vite-plugin-node-polyfills). Fixed with scoped npm `overrides` (axios ^1.23.0 under @stellar/stellar-sdk,
  semver ^7.8.6 under @stellar/varial-sdk; `npm update semver` was needed to move the lockfile).
  After: 6 low (elliptic, browser bundle only, no fix published). Typecheck, 88 tests and the web build pass
  with the new versions.
- Dependency licences checked: MIT, Apache-2.0 (Stellar SDK, Varial SDK, TypeScript), BSD-2-Clause (dotenv).
- **Fresh-clone test** (24 Dec, 12:30-12:50). GitHub push still blocked (sign-in needed), so the clone was made
  from the local repository at commit 1fadce0 (the same commits that will be pushed) into an empty folder, and
  only the README was followed:
  - `npm ci`: 75 s, OK. `npm test`: 8 files, 88 tests passed. `npm run typecheck`: clean.
  - `npm run replay:feb` with NO .env: 14 s, same output as in the README (fires on 00:10, margin 10 min 54 s).
  - `npm run keys`: 6 brand-new keys, all funded by Friendbot.
  - `npm run market:deploy`: about 10 minutes (12:35:06-12:44:59), exit 0. Cloned blend-utils b05242df, npm ci,
    tsc, mock-example on testnet; new pool `CBGHZF6ZYGS4KE3ZPCONWZWEJKUETTWKPQUQZRHK4G4Y6BMUCXZUKYFS` Active.
    Output: `docs/evidence/step10-fresh-clone-market-deploy.txt` (local folder path replaced by `<clean-folder>`).
    Running it a second time refuses ("already holds a market deployed by your ADMIN key").
  - `npm run demo` straight after (no setup:testnet): PASS in 141 s. Alice's exit
    `5c670b286ecc8fbb6d8a644315cfd69cabe65056a4708830f63bc2ca38c5ff67`, attacker borrow
    `b50d564f8f74e2fdf3b1eb34a66b02ab7726724e0426acfa3e312aeb8c136490`, Bob STUCK (#1207), LiquidityDrain logged.
    Output: `docs/evidence/step10-fresh-clone-demo.txt`.
  - Gaps fixed from this test: the deploy script's "Next:" hint said setup:testnet was needed (it is not); a Node
    DEP0190 warning (arguments passed with `shell: true`) fixed by passing npm/npx commands as one fixed string.
  - **Not completed: the web app in the clean clone.** `npm run web` started, then Vite's bundler stopped with
    "memory allocation of 4498344 bytes failed": the laptop had 554 MB of 6 GB RAM free and almost no commit
    space left, held by other programs (Fire Exit's own processes were under 100 MB). The same web flow passed
    end-to-end in Step 8 on the same code. To redo: close other programs, then in the clone run the watcher
    (DEMO_MODE=1) and `npm run web`. The earlier vitest worker abort (exit code 134) was most likely the same
    memory shortage.

## 2026-12-24 Hosting the web app on Vercel (user request)

- The user deployed to Vercel and saw nothing. Cause 1: the GitHub repository is public but EMPTY (the push still
  waits for the user's sign-in; GitHub API: "Git Repository is empty"), so Vercel had nothing to build.
  Cause 2 (would bite after the push): the web app is a workspace in `apps/web` and the root has no build script.
  Fix: `vercel.json` (install `npm ci`, build `npm run build -w apps/web`, output `apps/web/dist`).
  Checked: every relative import matches its file name exactly (Linux is case-sensitive; 33 imports, 0 problems);
  the lockfile holds the Linux builds of rolldown, esbuild and lightningcss.
- A hosted page cannot reach the watcher (it runs on the user's computer, and its CORS only allows the local web
  app). The web app now detects a non-local host with no `VITE_WATCHER_URL`: it shows a notice, opens on the
  Replay tab, stops polling the watcher on the Status page, and disables "Arm Fire Exit". Locally nothing changes.
- Tested: production build served by a static server, opened in headless Edge as `fire-exit.test` (a non-local
  name mapped to 127.0.0.1): notice shown, Replay tab works ("Fires on the 00:10 candle ... 10 min 54 s before the
  first borrow"), Status says the hosted copy cannot reach a watcher, Arm button disabled, no page errors. Opened
  as 127.0.0.1: no notice, Arm tab, Arm button present, no page errors.
- **Blank page on the user's Vercel deployment** (`docs-pi-one-86.vercel.app`, project "docs"). Diagnosis by
  fetching it: it served the UNBUILT `index.html` (`<script src="/src/main.tsx">`, which a browser cannot run), so
  nothing rendered. The deployment root was the whole `D:\docs` folder (`/fire-exit/package.json` answered 200)
  with no build step. It also publicly served the private build-guide PDF and `data/exits.json` /
  `data/demo-exits.json`. Both `.env` files answered 404 (not exposed). In the exit store only the signed entry is
  encrypted; owner address, pool, amount, status and tx hash are plain (all public on chain): README wording
  corrected (it said "stored exits are encrypted").
  Fix: `npm run deploy:web` builds the web app and uploads ONLY `apps/web/dist` with the Vercel CLI (the user logs
  in); `.vercelignore` keeps `.env`, stores and logs out of any upload of the project folder; `.vercel` git-ignored.
  The user should delete the "docs" Vercel project.

## 2026-12-24 Pushed to GitHub

- The user removed the saved JOHN-STUDIO login and signed in as Johnnn3 (Git Credential Manager window).
  GitHub `Johnnn3/fire-exit` main = local main (`8083be7`). First CI run on GitHub (ubuntu, Node 22:
  `npm ci`, `npm run typecheck`, `npm test`) on `8083be7`: **success**.
- Commits so far carry the author name JOHN-STUDIO (the git `user.name` on this PC); the code is the same.

## 2026-12-24 Review round, item 2: one-minute live proof without a market deploy

- Order note: within P0 I did item 2 (and then 3) before item 1, because the README "For judges" box of item 1
  points to the commands of item 2 and the records of item 3; this way no commit claims something not yet there.
- `npm run check:a`, `check:c`, `check:c-replay`. check:a and check:c now default to the Blend team's public
  testnet pool and native XLM (`PUBLIC_POOL`, `XLM_CONTRACT` in `scripts/lib/env.ts`), so they need no arguments.
  check:c-replay explains itself if `data/check-c.entry.json` is missing.
- Clean-clone test from GITHUB (commit 9d99eb9) into an empty folder: `npm ci` 81 s; `npm run keys` 6 new keys
  funded; `npm run check:c` PASS in 32 s (exit tx `39ee04b237ce11eedd490d941c39eef2504fbb5d03e7cbc22cdaf26c782831ad`,
  tamper rejected `Error(Auth, InvalidAction)`, Alice +100.0000575 XLM, watcher paid 0.0019657 XLM);
  `npm run check:c-replay` rejected `Error(Auth, ExistingValue)`; `npm run check:a` PASS in 18 s.
  Outputs: `docs/evidence/step11-check-c-fresh-clone.txt`, `step11-check-c-replay-fresh-clone.txt`,
  `step11-check-a-fresh-clone.txt`. README section 4 "Option 0" + two proof-table rows; AGENTS.md section 1b.
- Local test runs: this laptop ran out of memory (Figma, Chrome and VS Code hold most of its 6 GB); my own
  leftover web server and watcher (about 540 MB) were still running from the earlier session and were stopped.
  Tests now run locally with `npm test -- --maxWorkers=2`; CI runs them normally.

## 2026-12-24 Review round, item 3: permanent evidence

- Why: Stellar resets its testnet from time to time; then stellar.expert links and contracts disappear. The saved
  records make the proof independent of the live network.
- `npm run snapshot:evidence` (`scripts/snapshot-evidence.ts`): for every testnet hash in the README proof table
  (and, once it exists, in `data/testnet-proof.json`) it fetches the transaction and its operations from Horizon
  testnet and saves `docs/evidence/tx-records/<hash>.json` (ledger, created_at, source account, successful, fee,
  operations, and the signed envelope and result XDR). Run now: 16 of 16 saved, all `successful: true`.
- `npm run verify:evidence` (`scripts/verify-evidence.ts`): re-checks each hash on Horizon and prints a table
  (hash, ledger, time, ok, saved record, evidence file). Run now: 16 of 16 found and successful.
- `test/evidence.test.ts` (keyless, offline, 5 tests): every proof-table row names an evidence file that exists;
  every hash in a row appears in that row's evidence file; a row without a hash (a rejection) quotes an error
  that appears in its evidence file; every cited hash has a saved record marked testnet and successful; and each
  saved signed envelope hashes (testnet passphrase) to its file name, so a record cannot be hand-edited to fit.
  The proof-table parser is shared (`scripts/lib/proof-table.ts`). Root `vitest.config.ts` and `tsconfig.json`
  now include `test/`. Tests: 93 in 9 files.

## 2026-12-24 Review round, item 1: README "For judges" box and two more limits

- A "For judges" box right under the title: the live site (Replay tab; the hosted copy has no watcher), the
  keyless commands (`git clone`, `cd`, `npm ci`, `npm run replay:feb`; on separate lines because `&&` does not
  work in Windows PowerShell 5.1), the one-minute live check (`npm run keys`, `npm run check:c`, Option 0 of
  section 4), and a link to section 5 "Proof it works". The Proof tab is not mentioned yet: it arrives with
  item 4, which updates this line. No video link (the user will give it later).
- Limits gains: (a) a false alarm withdraws the lender's position to the lender, so they must supply and arm
  again: it costs yield and a fee, not funds; (b) testnet resets can erase links and contracts; the saved
  outputs in docs/evidence/ and the Horizon records in docs/evidence/tx-records/ are the permanent record.

## 2026-12-24 Review round, item 4: a Proof tab

- `data/testnet-proof.json`: the headline testnet steps in five groups (Check C exit, and again from a clean clone;
  attack demo run 6 and run 7: price jump, Alice's exit, attacker's borrow; the PoolStatus live check; the failure
  case, run 5: price jump and the attacker's borrow, with no exit because none succeeded) and nine contract IDs.
  Each step has a label, the hash, the evidence file it came from and a plain "what it proves"; each contract its
  source file. Every number in the explanations was copied from the evidence file.
- Web app: tabs are now Replay Feb 2026, Proof, Arm, Status. Replay stays the default of the hosted copy (a local
  copy still opens on Arm, as before). The Proof tab shows each step with links to stellar.expert (testnet), to the
  saved output on GitHub and to the saved Horizon record; and the contract IDs with stellar.expert links. The
  amber hosted-copy banner now points to the Proof tab (a link that opens it).
- `test/evidence.test.ts` gains 4 tests: the list is testnet-only and every step is in a listed group; every hash
  appears in its named evidence file; every hash has a saved Horizon record; every contract ID appears in its
  source file. Three new records saved (run 7 price jump `5574bf13…` and borrow `b50d564f…`, run 5 price jump
  `490577fa…`): 19 records in all. `snapshot:evidence` now keeps a record already saved (`--force` to re-fetch),
  so re-running it does not rewrite the old ones. Tests: 97 in 9 files.
- Honest-wording fix found while writing run 5's explanation: README Limits said an attacker "who borrows in the
  same ledger as the price jump" wins (runs 3 and 5). The evidence shows the borrow landed 1 ledger (run 3) and 3
  ledgers (run 5) after the jump, before the watcher's exit. The line now says that.
- Checked: production build opened headless as a non-local host: tab order Replay | Proof | Arm | Status, the
  banner link opens Proof, 13 testnet tx links and 13 record links, 9 contract links, no page errors.

## 2026-12-24 Review round, item 5: Replay tab fixes

- (a) The table showed only the last 8 rows while the text said 38 candles. It now shows all of them in a
  scrollable box ("All 38 minutes with trades, oldest first"), scrolled to the end so the FIRE row is in view; the
  verdict column now says "ok (warming up)" or "ok (0.09% from median)" like `npm run replay:feb`.
- (b) The replay runs once by itself when the tab opens (default limit 25%); "Run replay" still re-runs it with
  another limit.
- (c) New panel "Would it have cried wolf? The 33 quiet days before the attack": limit, false-alarm days (with
  dates) and attack caught, the watcher's default limit highlighted, plus the worst quiet day (10 Feb 2026, 5.13%
  from the median) and the attack day (9999%). Every number is read from `data/feb2026/backtest-result.json`.
  That file did not hold the day count, the date range or the default limit, so `scripts/backtest.ts` now writes
  them too (`quietDays`, `firstQuietDay`, `lastQuietDay`, `attackDay`, `defaultLimit` = `DEFAULTS.maxDeviation`,
  `pair`); `npm run backtest` was re-run and the existing numbers came out identical (6 lines added, none changed).
- Checked: production build opened headless as a non-local host: replay ran on open (fires on the 00:10 candle,
  10 min 54 s before the first borrow), 38 rows, FIRE row visible, the panel shows 33 quiet days and the 9 limits,
  25% highlighted, no page errors.

## 2026-12-24 Review round, item 6: the Varial button no longer hangs

- Problem: with no Varial extension installed, `requestAccess()` never returns, so the busy flag kept both wallet
  buttons disabled for good.
- `withTimeout(promise, ms, message)` in `packages/core/src/timeout.ts` (exported from core; it does not cancel the
  call, it stops waiting). The web app wraps `requestAccess()` and `getNetworkDetails()` in a 10 s timeout. On a
  timeout the log says "Varial wallet not found or no answer. Use the demo wallet."; on a refusal it says
  "Varial wallet refused access (...). Use the demo wallet." In both cases both wallet buttons come back.
  Signing (`signAuthEntry`) also gets a timeout, but of 2 minutes, because a person has to read and approve each
  request in the wallet; 10 s would cut off a careful user. The button stays labelled experimental.
- Tests: `packages/core/test/timeout.test.ts` (4: answer in time, refusal passes through, gives up after 10 s
  with the plain message, timer cleared when the answer comes first).
- Checked in headless Edge (no wallet extension) on the production build: right after the click both buttons were
  disabled; after 10.4 s the message appeared and both were enabled again; no page errors.

## 2026-12-24 Review round, item 7: watcher hardening

- (a) DNS-rebinding guard (`apps/watcher/src/api.ts`): before CORS, every request whose Host header is not
  `127.0.0.1:<port>` or `localhost:<port>` (the port it really listens on) gets 403 and a plain message.
  CORS is unchanged. Why: a page on another site can point its own domain name at 127.0.0.1; its requests then
  reach the watcher but carry that other name in Host.
- (b) Stuck "firing" (`ExitStore.recoverStuckFiring`, `Engine.recoverAtStart`, called once in `index.ts` before
  the first tick): an exit still "firing" more than 2 minutes after its last update goes back to "armed" with a
  note. Safe because the network refuses a second use of the same entry (`Error(Auth, ExistingValue)`, proved
  by check-c-replay); if that happens, the failed rung's note now says the exit was already used on chain.
- (c) Unconfirmed sends: core `sendOperation` now throws `UnconfirmedTx` (with the hash) when polling ends
  NOT_FOUND, instead of a plain error; `fireGroup` records "unconfirmed" with the hash and stops that ladder
  (the other rungs stay armed and wait; a trigger firing again skips a ladder with an unconfirmed rung). Every tick
  `Engine.checkUnconfirmed` asks the RPC (`getTransaction`, new `txStatus` in core and in the watcher's `Chain`):
  SUCCESS -> "fired" (other rungs removed); FAILED -> "failed" and the ladder goes on with the next rung.
  Added beyond the request, because without it an exit could stay "unconfirmed" forever: if the hash is still not
  found 5 minutes after it was marked, its 120 s time limit (`TX_TIMEOUT_SECONDS`, now a named constant) has
  passed and it can never land, so it is recorded as failed and the ladder goes on. The Status page shows
  "unconfirmed (sent, checking)" with the hash, an amber explanation, and "sent, not confirmed yet" under recent
  fires (checked in headless Edge against a stub watcher with made-up data; display only).
- (d) README Limits: the Disarm line now says what is true (no signature; 127.0.0.1 only; Host-header guard;
  CORS), plus a line on restarts and unconfirmed sends, which says they are tested with a fake chain only.
- Tests: 7 new in `apps/watcher/test/watcher.test.ts` (Host guard: 5 bad hosts refused, DELETE refused and
  changes nothing; good hosts and CORS unchanged; stuck firing recovered and saved, a recent one left alone;
  ExistingValue note; unconfirmed -> SUCCESS; unconfirmed -> FAILED -> HALF fires; unconfirmed past the time
  limit -> failed -> HALF fires). Tests: 108 in 10 files.

## 2026-12-24 Review round, item 8: CI builds the web app and runs the replay and the backtest

- `.github/workflows/ci.yml`: after `npm test`, CI now also runs `npm run build -w apps/web`,
  `npm run replay:feb` and `npm run backtest`. All three are keyless (no .env, no testnet). A 5-minute job
  timeout guards against a hang. Result on GitHub: the run for ca7fe96 succeeded in 31 s (the run before, without
  the three new steps, took 27 s).

## 2026-12-24 Review round, item 9: accessibility and metadata

- The pool and asset dropdowns on the Arm page had no accessible name: `aria-label="Pool"` and `"Asset"`.
- The log box is `role="log" aria-live="polite"`, and it now stays in the page while empty (collapsed by CSS):
  screen readers announce lines added to a live region only if that region already exists.
- `index.html`: meta description, Open Graph title, description and type.
- Footer: link to the GitHub repository, "Stellar testnet only, unaudited", and the build's short commit hash
  (linked to that commit). `vite.config.ts` injects it with `define` (`__COMMIT__`): Vercel's
  `VERCEL_GIT_COMMIT_SHA` or GitHub's `GITHUB_SHA` if set, else `git rev-parse --short=7 HEAD`, else "dev".
  It is the commit the build was made from; uncommitted changes are not in it.
- Checked: production build opened headless: footer "GitHub: Johnnn3/fire-exit · Stellar testnet only,
  unaudited · build ca7fe96" with the commit link; one combobox named Pool, one named Asset, one log region;
  meta and og tags present; no page errors.

## 2026-12-24 Review round, item 10: Arm and Status load only when opened

- Items 1 to 9 were all green on GitHub CI before this P2 step.
- The web app's main chunk was 1,447 KB, mostly the Stellar and Blend SDKs, which only Arm and Status use.
  `App.tsx` is split: `ArmPage.tsx` and `StatusPage.tsx` (loaded with `React.lazy` inside `Suspense`), `ui.tsx`
  (shared `Log`, `short`, `fmtDate`). The shell, Replay and Proof import only the parts of core that pull in no
  SDK, through two new subpath exports: `@fire-exit/core/config` (txLink, EXPLORER_CONTRACT, TESTNET) and
  `@fire-exit/core/detect` (PriceWatch, DEFAULTS); the web `config.ts` uses the first. The wallet is imported
  as a type only in the shell.
- Result (vite build): main chunk 253 KB (was 1,447 KB); the SDK chunk (1,146 KB) and ArmPage (44 KB) and
  StatusPage (4 KB) load only when their tab opens. Behaviour unchanged.
- Checked in headless Edge: hosted copy (as a non-local name) loads only `index-*.js` until Arm or Status is
  opened; Replay, Proof, Status, Arm and the Varial timeout all work as before; local copy (127.0.0.1) opens on
  Arm, loads the Arm and SDK chunks and reads the pool from testnet ("Pool status: Active"); no page errors.

## 2026-12-24 Review round, item 11: signed Disarm

- `DELETE /exits/:id` now needs `{ expires, signature }`: the lender's signature over
  `fire-exit:disarm:<id>:<expires>` (expires = unix seconds, at most 300 s ahead), signed as a SEP-53 message
  (ed25519 over SHA-256("Stellar Signed Message:\n" + message)), checked against the exit's owner
  (`packages/core/src/disarm.ts`: `disarmMessage`, `disarmAuth`, `checkDisarm`). The watcher keeps each used
  signature until it expires and refuses it a second time (409). Missing, wrong-key, other-exit, expired or
  too-long signatures get 401 and the exit stays armed.
- Demo wallet: `Keypair.signMessage` (the Stellar SDK's SEP-53). Varial: the SDK has `signMessage`, so the
  Varial wallet object uses it (2-minute timeout); the signature is checked in the page against the same SEP-53
  format before it is sent, so a wallet that signs another way gets a plain error. NOT tested with a real wallet;
  the README says so.
- Status page: the Disarm button appears only when the connected wallet is the exit's owner; otherwise it says
  "use the wallet that armed it (Arm page) to disarm". The disarm result goes to its own log under the table.
- Tests: `packages/core/test/disarm.test.ts` (2: the signature is SEP-53, checked by hand with SHA-256; right
  key in time accepted, wrong exit / wrong key / expired / too long / short / missing refused) and 2 new plus
  1 updated in the watcher tests (signed DELETE works; 5 bad cases get 401 and change nothing; a replayed
  signature gets 409). Tests: 112 in 11 files.
- Checked in the real web app against the real local watcher on testnet
  (`docs/evidence/step12-signed-disarm-web.txt`): new demo wallet, supply 100 XLM (tx `169f7160…`), armed; an
  unsigned DELETE got 401; Disarm on the Status page signed and removed only ALL; a second browser without the
  wallet saw no Disarm button.

## 2026-12-24 Review round, item 12: one honest line

- README, under the intro: "Built with AI assistance (Claude Code); every on-chain result comes from a saved
  real run." (The user may delete it.)

## 2026-12-24 Accuracy round, item 1: the oracle update, fetched from mainnet Horizon

- Why: the replay fed the detector the DEX trade prices, but the watcher we built (OracleJump) reads the pool's
  ORACLE. The oracle only carried the attack price after its own update, so the headline margin was measured
  from the wrong moment.
- `scripts/fetch-oracle-update.ts` (read-only, public mainnet Horizon; run once with `npx tsx`). Inputs: two
  hashes from BlockSec's write-up ("Tx 3, Price Update" and "Supply 1"). Everything else it fetches or computes.
  Output: `docs/evidence/step13-oracle-update.txt`; new fields `oracle_update` and `attacker_supply` in
  `data/feb2026/evidence.json`.
- What Horizon says (matches the numbers in the request):
  - oracle update `56466ad6…`: successful, ledger 61340315, 2026-02-22T00:15:22Z, 301 s after the attack trade.
    It is `set_price` on the Reflector contract `CALI2BYU…LE6M` with 49 prices (round time 00:15:00); one of
    them is 106.73728301 (14 decimals), the attack trade's price (106.7372828). We did not map that position to
    USTRY (that needs the oracle's asset list, not on Horizon).
  - the first borrow's signed footprint lists that oracle contract and the pool, so the borrow read this oracle.
  - attacker's supply `b810ba4a…`: successful, ledger 61340381, 00:21:51Z, `submit` on the pool
    `CCCCIQSD…GYFS` with one request of type 2 (supply collateral), same account as the first borrow, 18 s before it.

## 2026-12-24 Accuracy round, item 2: the replay reports two timelines

- `packages/core/src/replay.ts` (`febTimelines`, subpath `@fire-exit/core/replay`, no SDK) computes both from the
  saved data; `scripts/replay-feb.ts` prints them and the web app will use the same code (item 3).
  - (a) HEADLINE, the watcher we built: OracleJump reads the pool's oracle, which carried the attack price only
    from the oracle update. The detector is warmed up on the market minute prices before the attack minute (the
    oracle's own history was not saved) and then given the price in the update (106.7373): it fires. Exit by =
    update 00:15:22 + `WATCHER_TICK_MS` 5 s (the watcher's TICK_MS default) + `SEND_CONFIRM_MS` 15 s (an
    assumption; demo exits landed 5 to 10 s after the jump was confirmed) = 00:15:42: **6 min 27 s** before the
    first borrow.
  - (b) UPSIDE, NOT IMPLEMENTED: a trigger on the DEX market itself fires on the 00:10 candle; exit by end of
    minute + 15 s = 00:11:15: 10 min 54 s (the old headline), 4 min 27 s more than (a).
  - Also printed: the attacker's supply 18 s before the first borrow, and "11 min 48 s" labelled as trade to
    first borrow, not our margin. "Largest quiet move" is now measured before the attack only (0.09%, as before).
- Sources checked by reading both write-ups: Halborn explains the single-trade VWAP window (price about $106);
  BlockSec lists the update and supply hashes; neither gives the update's time, which we took from Horizon.
- `data/feb2026/replay-result.json` has both timelines and the named assumptions. New test
  `packages/core/test/replay.test.ts` (4) pins the numbers to the saved data. Output saved:
  `docs/evidence/step13-replay-two-timelines.txt`. Tests: 116 in 12 files.

## 2026-12-24 Accuracy round, item 3: the new headline everywhere

- Why: the old "fires 10 min 54 s before the first borrow" described a DEX-market trigger we did not build.
  The headline is now (a), our oracle-reading watcher, **6 min 27 s**; (b) 10 min 54 s is shown only as the
  labelled upside ("not implemented, a next step"). "11 min 48 s" stays only where it means trade to first borrow.
- README: the "For judges" box, section 1 (new rows for the oracle update 00:15:22 and the attacker's supply
  00:21:51 with stellar.expert links; "6 minutes 47 seconds between the oracle update and the first borrow"),
  section 3 (the new replay output, verbatim from `docs/evidence/step13-replay-two-timelines.txt`, regenerated
  because the timeline now also prints the oracle-update-to-borrow gap), section 4 and the mocked table (407 s
  after the oracle update, computed by `scripts/run-demo.ts` from evidence.json, not typed), test count 116 in 12 files.
- Web Replay tab: uses the same `febTimelines` as the script. The table gains "00:15:22 UTC, the oracle update:
  the pool's price becomes about 106 USDC (106.7373, ...)" and the supply row, each with its stellar.expert link, and the
  page shows both margins (headline and labelled upside). Both numbers are computed in the page from evidence.json, not typed.
- `apps/web/index.html` og:description, AGENTS.md (replay line, test count), `docs/video-script.md` (narration
  and "88" -> 116 tests), `scripts/run-demo.ts` (closing line and step 4 now quote the gap after the oracle
  update, computed from evidence.json). Superseded note added to the old step-6 entry above.

## 2026-12-24 Accuracy round, items 4 and 5: sources and two new limits (README)

- Item 4, sources next to the claim: links to BlockSec's and Halborn's public write-ups in the "For judges" box
  and in section 1, with what each one says (BlockSec lists the transactions, including the oracle update and
  the attacker's supply; Halborn explains that the attack trade was the only trade in the Reflector oracle's
  VWAP window) and a plain statement that we checked every transaction time ourselves on mainnet Horizon.
- The loss figure: the README said "About $10.97M was reported lost" (from earlier research, marked as not
  re-checked). Next to the new links it now quotes the two write-ups instead: over $10M (BlockSec), about
  $10.2M (Halborn). `evidence.json`'s `loss_note` keeps its old wording (it records what the fetch said then).
- Item 5, Limits: "Our trigger reads the pool's oracle price, so it can fire no earlier than the oracle
  updates; an oracle that smooths prices ... could hide a jump or delay it" (with February's 5 min 1 s from
  the saved data) and "Whoever runs the watcher can send your signed exit at any time before it expires ...".
  Next steps: "a MarketJump trigger that watches the Stellar DEX trades an oracle averages would have given
  about 4 more minutes in February" (4 min 27 s in the replay). Nothing was built for it.

## 2026-12-24 Accuracy round, item 7: the box names both working tabs

- README "For judges": "the Replay and Proof tabs work there" (it named only Replay); Arm and Status need a
  local run. Checked on the built copy served under a non-localhost name: Replay runs by itself, Proof lists
  13 testnet transactions with their records, Status says the hosted copy cannot reach a watcher.

## 2026-12-24 Accuracy round, item 6: the footer's "build dev" on the live site

- Why it said "dev": the live bundle (`assets/index-BvO2si-2.js`, fetched from the site) contains the literal
  `dev`, and it is the round-1 code (it still says "Fires on the"). `vite.config.ts` used Vercel's
  `VERCEL_GIT_COMMIT_SHA` or GitHub's `GITHUB_SHA`, else `git rev-parse`, else "dev". That copy was built on
  Vercel's servers from an uploaded copy of the source: an upload has no `.git` folder, and Vercel sets
  `VERCEL_GIT_COMMIT_SHA` only on deployments from a connected Git repository. Signs that the site is not
  Git-connected: pushes do not redeploy it, and no `.vercel` link exists on this computer.
  Saved: `docs/evidence/step13-footer-dev-diagnosis.txt`.
- Fix: `npm run deploy:web` is now `scripts/deploy-web.ts`. It refuses uncommitted changes and a HEAD that is
  not GitHub main (after `git fetch`), builds HERE where git knows the commit, checks that the built JS contains
  the short hash, and uploads only `apps/web/dist` with `vercel deploy --prod --project fire-exit --yes`
  (`--yes` with `--project`: it never creates a new project by mistake; no link folder to lose when the build
  empties `dist`).
- The label logic moved to `apps/web/commit-label.ts` (tested, `test/commit-label.test.ts`, 5 tests): a host
  variable first, else git with "-dirty" when tracked files changed, else "unknown" instead of "dev". The
  footer links only a clean 7-character hash to its commit.
- Checked: `npm run deploy:web` with uncommitted changes stops ("uncommitted changes. Commit and push first")
  before building. Tests: 121 in 13 files.

## 2026-12-24 Accuracy round, item 9: final clean-clone check

- A new empty folder, `git clone` of GitHub main at `12622ea`, then: `npm ci` exit 0 (1 min 56 s; npm warns
  that esbuild's install script is not covered by allowScripts, and nothing needed it), `npm run typecheck`
  exit 0, `npm test` 121 passed in 13 files, `npm run build -w apps/web` exit 0 (the built page carries
  `12622ea`), `npm run replay:feb` exit 0 and identical to `step13-replay-two-timelines.txt`, `npm run backtest`
  exit 0, `npm run keys` exit 0 (6 new throwaway testnet keys in the clone's git-ignored `.env`), `npm run check:c`
  exit 0: PASS, supply `5f72e5ee…`, exit `4e7eec14…`, tamper refused with `Error(Auth, InvalidAction)`; both
  transactions successful on Horizon testnet (ledgers 6422052 and 6422054).
- Saved: `docs/evidence/step13-clean-clone.txt` (no secret key in it: scanned).

## 2026-12-24 Redesign, step 1 (branch `redesign`): new shell, Replay and Proof pages

Following the redesign brief ("The window"): front end only. No signing, validation, ladder, detector, watcher,
trigger or script logic changed. Not deployed: the live site still serves main.

- Routes on the History API (`apps/web/src/router.tsx`, no router library): `/` Replay, `/proof`, `/arm`,
  `/status`. Back, forward and refresh work; an unknown path says "Page not found". `vercel.json` (and
  `apps/web/public/vercel.json` for a dist-only upload) rewrites every path to `index.html` so deep links load.
- Page words live in `apps/web/src/content.ts`. The limits and "how it works" text are the README's own words, and
  `apps/web/test/content.test.ts` fails if the two drift. Every number, time and hash still comes from the data
  files through `apps/web/src/replayModel.ts` (the same `febTimelines` as `npm run replay:feb`). Two limits had
  been shortened on the old page. They now carry the README's full text: Disarm, including "not tested with a
  real wallet", and Restarts.
- Replay page:
  - The hero has the headline and a "Testnet prototype, unaudited" tag. The 6 min 27 s sign plate keeps its
    caveat, and on a phone it sits right under the headline. Checked by script: the plate and its caveat are
    fully visible without scrolling at 1366x768 and at 390x844.
  - A to-scale incident timeline: horizontal from 768 px, vertical below. Its positions are tested against the
    brief's 2.4 / 37.0 / 39.3 / 81.7 / 83.8 / 99.7 / 8.6 %. The DEX marker ("not implemented") stays off until
    its toggle is switched on. There is a detail strip, plus a list for screen readers.
  - The detector has five native radios, recomputed on change and announced politely. The "All five limits
    catch this spike." sentence is computed.
  - The minute table and the thresholds table are in closed accordions, with the FIRE row and the 5/6/25% rows
    always visible. "What it cannot do" is always open.
- Proof page:
  - One accordion per run, the first one open, each with an outcome word and a step count. Several can be open
    at once; there are Expand all and Collapse all buttons.
  - `/proof#run-5` (and the other fragments) opens the run and scrolls to it. Opening a run puts its fragment
    in the address without scrolling.
  - Each step has a copy button for its hash and named tx / output / record links. The contract IDs (9) are in
    an accordion.
- Hosted notice: one line on Replay and Proof, with "Run it locally" opening the full text and the commands
  (with copy buttons); it is open from the start on Arm and Status. There is no notice in local mode.
- Fonts: four self-hosted woff2 files, latin subset (Archivo variable, Source Serif 4, IBM Plex Mono 400 and 600;
  SIL OFL 1.1, licences in `apps/web/src/fonts/`). Two of them are preloaded by a small plugin in `vite.config.ts`.
- Tests: `apps/web/test/` adds 68 tests (jsdom, a dev dependency, MIT). They cover routes and deep links,
  back/forward and focus, the hosted notice in each mode, the accordions (toggle, several open, ARIA wiring,
  inert when closed, keyboard focus, no scroll on a normal toggle, fragments on load and on hashchange, expand
  and collapse all), every threshold's result and announcement, and the README text. `npm run typecheck` now
  also checks the web app. Total: 189 tests in 19 files.
- Bundle, main page JS: 263.29 kB (81.95 kB gzip) before, 299.25 kB (94.05 kB gzip) after. CSS: 2.46 kB before,
  31.49 kB (7.24 kB gzip) after. Fonts: 85 kB in 4 files. Arm and Status still load on demand; they are not
  restyled yet (next step).
- No horizontal overflow at 320, 390, 768, 1024, 1366 or 1920 px on Replay and Proof. The old Status page
  overflows by 1 px at 390; it is the next step.

## 2026-12-24 Redesign, step 2: Arm and Status pages

Presentation only: every call, state, poll and message of the two pages is kept (signing, `arm()`, the watcher
client, the signed Disarm).

- Arm:
  - A three-step stepper: Wallet, Pool and asset, Review and arm.
  - Readouts: pool status; free cash with its unit and thousands separators; "lent out" against the pool's limit,
    with a bar and the limit marked; the lender's supply.
  - The signing explanation is a checklist: what signing does, what it cannot do, how it stops, who can arm.
  - When "Arm Fire Exit" is off, the reason is shown right above it and linked with `aria-describedby`.
  - A failed pool read is shown in the step itself, as well as in the log.
- Status:
  - The H1 is "Your exits".
  - In the hosted copy: an informational empty state. It is not a red error, and no watcher request is made.
  - Locally: a labelled address field with inline validation (`aria-invalid` and a message linked to the field).
    The ARMED / NOT ARMED badge shows only for a valid address. The exits table stacks under 640 px. Watcher
    readouts, pool cards, "Fire now (demo mode)" and recent fires are all kept.
- Fixes found while testing:
  - Focus now moves to the H1 even when Arm or Status is still loading. Before, it stayed on the nav link the
    first time.
  - The nav's sliding underline caused a 1 px overflow at 390 px; it is now clipped.
  - The empty activity log shared the class name of the empty state; that class was renamed.
- Local end-to-end run on Stellar testnet: the new build against the real watcher. Saved:
  `docs/evidence/step14-redesign-local-e2e.txt`.
  - Deep link `/arm`, with the disabled reason shown. Demo wallet funded by Friendbot.
  - Supply `0f4704a9…`, successful on Horizon testnet (ledger 6424806). Armed ALL + HALF + QUARTER.
  - An unsigned DELETE was refused (HTTP 401). The signed Disarm from Status removed ALL.
  - A viewer without the wallet, at 390 px, gets the validation message and no Disarm button.
- Every exit state (armed, unconfirmed, fired, failed) and the demo and last-error panels were checked with a
  stand-in watcher (Playwright route): no overflow at 320, 390, 768 or 1366 px.
- Tests: `apps/web/test/status.test.tsx` and `hosted.test.tsx` add 6 tests (watcher mocked). Total: 195 tests in
  21 files.

## 2026-12-24 Redesign, step 3: checks, speed, prerendered pages

Presentation only, as in steps 1 and 2: no change to signing, validation, the ladder, the detector, the watcher, the
triggers or the scripts.

- Accessibility, from an axe-core run (WCAG 2.0, 2.1 and 2.2, A and AA) on every page at 390 and 1366 px and a
  keyboard pass:
  - Links that open a new tab: the visible text now comes first in the accessible name ("GitHub repository (opens
    in a new tab)"), so a voice user can say what they see (WCAG 2.5.3, label in name).
  - Timeline: "Previous event" and "Next event" buttons under the detail strip. They step through the markers one
    by one. Some markers sit close together on the true-scale axis and are smaller than 24 px apart; these full-size
    buttons are the equivalent control that WCAG 2.5.8 allows. axe still flags the markers themselves
    (`target-size`); that is the only rule it reports.
  - Text contrast checked by hand on every colour pair: all at least 4.5:1 (lowest 5.17:1); borders of controls at
    least 3:1. Replay has 33 keyboard stops (Tab then leaves the page and comes back to the skip link); each one
    shows the focus ring.
- Proof: a shared link such as `/proof#run-5` now scrolls once the run has opened, so the run lands at the top
  (before, the page was still too short and it stopped part-way).
- Speed. Measured on this laptop with the network slowed to 1.6 Mbps and 150 ms, and the CPU 4x slower (close to
  Lighthouse's phone settings; median of 3 loads, compressed files). These are local measurements, not a Lighthouse
  score, which was not run.
  - The redesign as first built was slower than the old page: largest paint about 3.8 s against 2.0 s (390 px) and
    2.5 s (1366 px) before, because nothing showed until all the JavaScript had run.
  - `/` and `/proof` are now rendered to HTML at build time (`apps/web/prerender.mjs`, `src/entry-server.tsx`,
    `vite.ssr.config.ts`) and React takes them over without re-rendering (`hydrateRoot`). The HTML is the hosted
    copy's. A small script in `index.html` hides it, before it paints, if it is not the page asked for (`/arm`,
    `/status`) or when the page runs locally (where Arm and Status work); the app then renders the right page.
    `vercel.json` serves `/proof` from `proof/index.html`.
  - Closed accordion panels are not laid out (`content-visibility: hidden`); sections below the first screen are
    laid out when they come near (`content-visibility: auto`).
  - Archivo and Source Serif 4 use `font-display: optional`: if they are not there in time on a first visit, the
    page keeps the system font instead of swapping and moving the text. IBM Plex Mono still swaps.
  - Result: largest paint 1.75 s (390) and 1.80 s (1366) on `/`, 1.60 s and 1.58 s on `/proof`; layout shift 0.
  - Clicks, measured with the browser's Event Timing API (what INP uses), CPU 4x slower, real clicks on every
    control of Replay and Proof. Replay: at most 136 ms at 390 px and 104 ms at 1366 px. Proof: the run panels
    are now memoised, so opening or closing one re-renders only the headers (script time at most 28 ms a click);
    most clicks take 56 to 152 ms. Some spikes remain at 390 px, up to 408 ms, mostly the first click on a page and
    "Collapse all"; they are layout and paint time, not script, and did not repeat on a second load in the same
    browser. INP proper is a field measure: it was not measured on a real phone.
- Checked again after these changes, on the built site in a headless browser:
  - The 6 min 27 s plate and its caveat are on the first screen at 1366x768 and 390x844.
  - No console errors, no hydration warnings, on `/`, `/proof`, `/proof/`, `/proof#run-5`, `/arm`, `/status` and
    `/nope`. With JavaScript off, `/` shows the headline and the plate, and `/proof` the six runs.
  - Reduced motion, a failed pool read, back, forward, refresh, a trailing slash and an unknown path all behave.
  - Every fact, number and link of the old pages is still on the new ones (checked by script against the old
    build), except the footer's commit link, which depends on how the copy was built. All 53 external links
    answer HTTP 200.
- Tests: `apps/web/test/prerender.test.tsx` checks that the prerendered `/` and `/proof` contain their page and
  hydrate with no mismatch.
- Tests: 199 in 22 files (121 for the library, watcher and evidence; 78 for the web app). Saved:
  `docs/evidence/step15-redesign-tests.txt`. The README's counts come from that file.
- Screenshots before and after, at 390 and 1366 px (and the whole page for Replay and Proof), are in
  `docs/screenshots/redesign/`. Both sets show the hosted copy, from the build of main at 0cabdd8 and from this
  branch.
- README: routes, the prerendered pages, the bundled fonts (SIL Open Font License 1.1), jsdom, and the test counts.
- Not changed: the footer still says "build unknown" when the copy is built without git (an uploaded folder).
  `npm run deploy:web` and a Vercel project connected to GitHub already put the commit hash there.

## 2026-12-26 Restyle: "night and signal" (branch `restyle`, on top of the redesign)

At the owner's request, a new look taken from the general style of a landing page they liked (another Stellar
hackathon project): a dark hero with a glowing emblem, a big tight headline with one word in colour, pill buttons, a
row of small badges, small uppercase section labels, chunky cards with a hard shadow and a drawing, and a dark
call-to-action panel. Only the style ideas were used: no code, text, picture, logo, colour set or font of that site.
This replaces the brief's "paper and ink" art direction (no gradients; Archivo and Source Serif 4). Everything
else in the brief still holds, and this is still presentation only: no change to signing, validation, the ladder,
the detector, the watcher, the triggers or the scripts, and every word, number, hash and link still comes from the
same source files.

- Colours: night bands (header, hosted bar, hero, page titles, incident panel, footer) over light pages. Exit-sign
  green (#2fdc8a) for the main buttons and the sign, fire orange for small accents, amber for caveats, vermilion for
  the attack. Links are deep green and underlined.
- Font: Plus Jakarta Sans (one variable file, 26 kB, SIL Open Font License 1.1) for headings and text, in place of
  Archivo and Source Serif 4 (55 kB together). IBM Plex Mono stays for hashes and times. Three font files in all,
  one preloaded.
- Replay:
  - The hero is a dark band. The headline is unchanged; "out" is drawn in exit green.
  - The 6 min 27 s result is a lit exit sign with its caveat attached under it, framed (from 1024 px) by faint rings.
  - Under the buttons, the names of the three triggers (taken from "How it works").
  - "How it works": three cards (01, 02, 03) with a hard shadow and a drawing each: a signed exit and its three
    rungs, a calm price then a spike past the limit, money leaving through the exit door. The drawings are
    decoration (hidden from screen readers, no text in them).
  - Each section has a small label above its title (the section index's own label, hidden from screen readers as
    it repeats the title).
  - At the end, a dark panel leads to Proof, with the Proof page's own title and lead.
- Proof, Arm, Status and "Page not found": the title, tag and lead sit in a dark band. On Arm and Status, the
  hosted-copy notice and the demo-wallet warning now come right under that band (they came above the title).
- Cards, accordions and tables have rounder corners; an open accordion, a done Arm step and the main detector result
  get a hard shadow instead of a coloured left edge (so opening one no longer moves its content sideways).
- Speed, measured on this laptop as before (1.6 Mbps, 150 ms, CPU 4x slower; local, not Lighthouse):
  - This machine's own load varied a lot during these runs: the same build measured anywhere from 1.6 s to 3.2 s
    (median of 3 loads). So the builds were compared by loading them alternately (A, B, A, B...), 8 loads each.
  - The glow effects cost first-paint time on a slowed phone: Replay at 390 px showed in 1.91 s with them and
    1.56 s with them switched off (median of 8). Under 1024 px the corner ring is now hidden and the sign's blurred
    glow is a plain 1 px outline; the soft gradients stay. Desktop was not affected (redesign 1.85 s, restyle
    1.88 s at 1366 px).
  - The final build against the redesign, loaded alternately, Replay at 390 px: 1.75 s against 1.79 s (median of
    8). Slow outliers (up to 5 s) hit both builds, and even the page with its JavaScript removed, so they come from
    this machine. Proof, measured earlier on this build with a one-frame hydration delay that was then removed
    (below): 1.36 s (390 px) and 1.49 s (1366 px), median of 7; a later alternating Proof run was spoiled by the
    machine's load (both builds 2 to 7 s). Layout shift 0 everywhere.
  - Clicks (Event Timing, CPU 4x slower) are as in the redesign: 56 to 136 ms on a second load of Proof at 390 px,
    with the same slower first page in a fresh browser.
  - Tried and dropped: starting React's takeover one frame later (to let the page paint first). No measurable gain.
- Test: the prerender test now compares the headline's text, not the raw HTML (the accent word is its own element).
- Screenshot script fix: a full-page capture does not scroll, so the sections the browser skips while off-screen
  (`content-visibility`) came out blank. The redesign's full-page "after" screenshots had this fault; the script now
  renders every section for those pictures.
- Checked on the built site: the 6 min 27 s sign and its caveat are on the first screen at 1366x768 and 390x844; no
  sideways overflow at 320, 390, 768, 1024, 1366 or 1920 px; no hydration warnings on any page; with JavaScript off,
  `/` and `/proof` still show their content; every fact and link of the old pages is still there (same result as
  the redesign); axe: no new violation (only the timeline markers' `target-size`, as before). axe cannot judge text
  over the glow gradients, so every colour pair was computed by hand: all text at least 4.5:1 (lowest 5.27:1), control
  borders and focus rings at least 3:1.
- Tests: 199 in 22 files, all passing.
- Screenshots: `docs/screenshots/redesign/after/` now shows this look (the `before/` set is unchanged).
