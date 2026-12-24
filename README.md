# Fire Exit

[![CI](https://github.com/Johnnn3/fire-exit/actions/workflows/ci.yml/badge.svg)](https://github.com/Johnnn3/fire-exit/actions/workflows/ci.yml)

> **For judges**
>
> - **Live site:** https://fire-exit-blush.vercel.app/ (the Replay and Proof pages work there; the hosted copy
>   has no watcher, so arming an exit (the Arm and Status pages) needs a local run).
> - **No keys, about 2 minutes:** the watcher's detector on the real February 2026 attack data. The watcher we
>   built reads the pool's oracle, which showed the fake price from 00:15:22 UTC: it would have sent the exit
>   by about 00:15:42, **6 min 27 s before the first borrow**. A trigger on the DEX market itself (not built;
>   a next step) would have had 10 min 54 s. Sources: the public write-ups by [BlockSec](https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain) and
>   [Halborn](https://halborn.com/blog/post/explained-the-yieldblox-hack-february-2026); we checked every transaction time ourselves on mainnet Horizon.
>
>   ```
>   git clone https://github.com/Johnnn3/fire-exit.git
>   cd fire-exit
>   npm ci
>   npm run replay:feb
>   ```
>
> - **One-minute live check on Stellar testnet** (the Blend team's public testnet pool, no market deploy):
>   `npm run keys`, then `npm run check:c`. Alice signs her exit; the watcher's key sends it; the money goes
>   back to Alice only, and a tampered copy (to = Bob) is refused. Details: [Option 0](#option-0-about-1-minute-on-the-blend-teams-public-testnet-pool-needs-only-npm-run-keys).
> - **Proof:** every testnet transaction with its saved output and Horizon record:
>   [section 5, Proof it works](#5-proof-it-works-stellar-testnet).

**A pre-signed emergency exit for people who lend on Blend (Stellar).** You sign a withdrawal of your own
money before you need it. A watcher sends it the moment the pool looks attacked. The signature fixes the
destination, so the money can only go back to you.

Stellar Hacks: Full Orbit. **Testnet only. Unaudited prototype. No real money.**
Who it is for: lenders (suppliers) in Blend pools, and the people who run those pools.

Built with AI assistance (Claude Code); every on-chain result comes from a saved real run.

---

## 1. The problem (real numbers, Stellar mainnet, 22 February 2026)

- **00:10:21 UTC.** One trade of 0.0501003 USTRY for 5.3475699 USDC set the USTRY price to
  106.74 USDC, about 100 times its normal 1.057
  ([tx 60fe039e…](https://stellar.expert/explorer/public/tx/60fe039e96e88402d175c8de68e80651874ab125880dd384a1636914ba95bef1)).
- **00:15:22 UTC.** The pool's oracle published that price
  ([tx 56466ad6…](https://stellar.expert/explorer/public/tx/56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51)):
  one of the 49 prices in this update is 106.7373, the trade's price. From here the pool valued USTRY at about
  100 times too much. (The first borrow read this oracle: its contract is in the borrow's footprint.)
- **00:21:51 UTC.** The attacker supplied USTRY as collateral
  ([tx b810ba4a…](https://stellar.expert/explorer/public/tx/b810ba4a8d7547bb024f17b58c32cc644533176206d0f8178d4ba0a545cb7597)),
  18 s before the first borrow.
- **00:22:09 UTC.** The first borrow against that fake price took 1,000,196.70 USDC out of the pool
  ([tx ae721cac…](https://stellar.expert/explorer/public/tx/ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff)).
  **00:24:27 UTC.** The second took 61,249,278.31 XLM
  ([tx 3e81a3f7…](https://stellar.expert/explorer/public/tx/3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657)).
- **11 minutes 48 seconds** passed between the fake trade and the first borrow, and **6 minutes 47 seconds**
  between the oracle update and the first borrow. The borrowed cash was the lenders' cash: the public
  write-ups put the loss at over $10M ([BlockSec](https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain)) and about $10.2M ([Halborn](https://halborn.com/blog/post/explained-the-yieldblox-hack-february-2026)).

Sources. [BlockSec's write-up](https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain) lists the attack's transactions, including the oracle update ("Tx 3, Price
Update") and the attacker's supply ("Supply 1"). [Halborn's write-up](https://halborn.com/blog/post/explained-the-yieldblox-hack-february-2026) explains why the oracle took the
trade's price: the pool's Reflector oracle averages trades over a time window (VWAP), and the attack trade was
the only trade in that window. Neither gives the time of the oracle update. **We checked every transaction
time ourselves**, read-only, on public mainnet Horizon with `npm run fetch:feb`, `scripts/find-feb-borrows.ts`
and `scripts/fetch-oracle-update.ts` (it also checks that the update succeeded and contains the trade's price);
outputs in [step6-fetch-feb.txt](docs/evidence/step6-fetch-feb.txt),
[step6-find-feb-borrows.txt](docs/evidence/step6-find-feb-borrows.txt) and
[step13-oracle-update.txt](docs/evidence/step13-oracle-update.txt). The loss figures are the write-ups'; we
did not compute them.

A lender watching the pool's own price had 6 minutes 47 seconds to withdraw after the oracle update (someone
watching the DEX market itself, almost 12). Nobody watches at a quarter past midnight. **Fire Exit watches for
you, with a withdrawal you already signed.**

## 2. What Fire Exit does: arm, watch, fire

```mermaid
flowchart LR
  L["Lender's wallet"] -- "1. ARM: signs 3 withdrawals<br/>(ALL, HALF, QUARTER), to = lender" --> W["Watcher<br/>(local API)"]
  W -- "checks every rule,<br/>stores the signed entry encrypted" --> S[("exits store<br/>entries AES-256-GCM")]
  P["Blend pool<br/>+ its oracle"] -- "2. WATCH: read every 5 s" --> T["Triggers:<br/>OracleJump · PoolStatus · LiquidityDrain"]
  T -- "attack!" --> W
  W -- "3. FIRE: wraps the signed entry,<br/>pays the fee, tries ALL then HALF then QUARTER" --> P
  P -- "money goes to the lender, nowhere else" --> L
```

1. **Arm.** The lender signs one Soroban *authorisation entry* for
   `pool.submit(from = lender, spender = lender, to = lender, [Withdraw amount])`, plus two smaller ones
   (half, quarter) as backup, because Blend refuses a withdrawal that would push the pool's use of cash past
   its limit. Each entry expires after 7 days (or 30) and can be used once.
2. **Watch.** The watcher reads the pool every 5 seconds and runs three triggers:
   - **OracleJump**: a price from the pool's oracle is more than 25% away from its recent median
     (`packages/core/src/detect.ts`; the same pure function runs in the replay of February).
   - **PoolStatus**: the pool leaves Active (put on ice or frozen, e.g. by its admin).
   - **LiquidityDrain**: new borrowing takes 40% of the free cash within 10 minutes.
3. **Fire.** The watcher puts the signed entry in a transaction it builds and pays for (about 0.002 XLM) and
   sends it. It cannot change the entry: any change breaks the lender's signature.

Why it is safe to hand the watcher this entry: the signature covers the pool, the function, every argument
(`to` = the lender) and the expiry ledger. On testnet we checked that changing `to` to someone else is
rejected (`Error(Auth, InvalidAction)`) and that sending the same entry twice is rejected
(`Error(Auth, ExistingValue)`). The watcher also refuses any entry that is not a pure withdrawal to its own
signer, and refuses lenders who have a loan in the pool (pulling their supply could liquidate them).

## 3. Try it in about two minutes, with no keys

Needs Node 22.12 or newer and npm. Works in Windows PowerShell, macOS and Linux.

```
git clone https://github.com/Johnnn3/fire-exit.git
cd fire-exit
npm ci
npm run replay:feb
```

In a clean clone, `npm ci` took 75 s and `npm run replay:feb` 14 s on our Windows laptop. The replay runs
the watcher's own detector on the real February 2026 data (saved in `data/feb2026/`) and gives two timelines:
**(a)** the watcher we built, which reads the pool's oracle and so can react only after the oracle update (the
headline); **(b)** a trigger on the DEX market itself, which we have **not** built (a next step). No network,
no keys. Real output ([step13-replay-two-timelines.txt](docs/evidence/step13-replay-two-timelines.txt)):

```
FIRE EXIT REPLAY  USTRY/USDC  real mainnet data, 21 Feb 18:00 to 22 Feb 00:30 UTC (38 minutes with trades)
rule: fire if a price is more than 25% from the median of the last 60 normal prices (warm-up 20)

Market prices (Stellar DEX minute candles) through the detector, each minute's high and low:
18:27  high    1.0583  ok  (warming up)
20:02  high    1.0574  ok  (warming up)
20:51  high    1.0574  ok  (0.08% from median)
21:14  high    1.0584  ok  (0.01% from median)
21:59  high    1.0584  ok  (0.00% from median)
23:21  high    1.0574  ok  (0.09% from median)
00:10  high  106.7373  >>> FIRE  9994% away from the median

TIMELINE (UTC; fetched read-only from mainnet Horizon, saved in data/feb2026/evidence.json)
00:10:21  attack trade: 0.0501003 USTRY for 5.3475699 USDC, price 106.7372828   tx 60fe039e96e88402...
00:15:22  oracle update: the pool's oracle publishes 106.7373 (5 min 1 s after the trade)   tx 56466ad66cd5c49a...
00:21:51  attacker supplies collateral (18 s before the first borrow)   tx b810ba4a8d7547bb...
00:22:09  first borrow   tx ae721cacee382bde...
          trade to first borrow: 11 min 48 s;  oracle update to first borrow: 6 min 47 s

(a) HEADLINE: THE WATCHER WE BUILT (its OracleJump trigger reads the pool's oracle)
    oracle price 106.7373 is 9994% from the median 1.0574: FIRE
    oracle update          00:15:22
    + one watcher check    5 s   (TICK_MS, the watcher's default)
    + send and confirm    15 s   (an assumption: our testnet demo exits landed 5 to 10 s after the price jump was confirmed)
    exit by                00:15:42
    margin                 6 min 27 s before the first borrow

(b) UPSIDE, NOT IMPLEMENTED (a next step): a trigger that watched the DEX market itself
    fires on the 00:10 candle, the minute of the trade (00:10:21)
    exit by 00:11:15   (end of that minute, 60 s, + 15 s to send and confirm: assumptions)
    margin  10 min 54 s before the first borrow (4 min 27 s more than (a))

The oracle's own price history was not saved: the detector is warmed up on the market prices (what the oracle
averages), and at the update the oracle price became the trade price, because its averaging window held only
that one trade (Halborn's write-up; BlockSec's lists the update transaction; the price in it matches the trade).
largest move on a non-firing price before the attack: 0.09% from the median
This shows the detector WOULD HAVE FIRED in time. It does not prove every exit would have succeeded:
an exit also needs free cash in the pool at that moment.
```

Also keyless: `npm test` (199 tests) and `npm run backtest` (33 quiet days before the attack: the biggest
daily move was 5.13% from the median; the attack day was 9999%; a 25% limit gave no false alarms).

## 4. Try it live on Stellar testnet

Every live command refuses to run on anything but testnet. Keys are throwaway testnet keys, made and funded
for you by `npm run keys` (Friendbot) and kept in `.env`, which git ignores. No key is ever printed.

### Option 0. About 1 minute, on the Blend team's public testnet pool (needs only `npm run keys`)

No market to deploy, no browser. Fresh throwaway keys are enough:

```
npm run keys             # throwaway testnet keys in .env, funded by Friendbot
npm run check:c          # about 30 s: Alice supplies 100 XLM and signs her exit; the WATCHER's key sends it
npm run check:c-replay   # sending the same signed exit again is refused by the network
```

Real output of `npm run check:c` from a clean clone of this repository with brand-new keys (shortened; full:
[step11-check-c-fresh-clone.txt](docs/evidence/step11-check-c-fresh-clone.txt)):

```
4. Tamper dry run (same signature, to = Bob): REJECTED: simulation failed: HostError: Error(Auth, InvalidAction)
5. Watcher fired the exit     tx 39ee04b237ce11eedd490d941c39eef2504fbb5d03e7cbc22cdaf26c782831ad (ledger 6419654)
6. Alice position after        0
   Alice XLM balance            9899.9545473 -> 9999.9546048 (+100.0000575)
   Watcher XLM balance (fee)    10000 -> 9999.9980343 (-0.0019657)
PASS: the watcher sent Alice's pre-signed exit; the money went back to Alice only.
```

`npm run check:a` is the plain round trip for comparison: Alice supplies and withdraws everything herself.

### A. Arm and fire an exit yourself, in the browser (about 5 minutes)

```
npm run keys                     # makes .env with throwaway testnet keys, funds them with Friendbot
```
Terminal 1 (the watcher, demo mode so the "Fire now" button works):
```
$env:DEMO_MODE='1'; npm run watcher        # Windows PowerShell
DEMO_MODE=1 npm run watcher                # macOS / Linux
```
Terminal 2:
```
npm run web                      # then open http://localhost:5173
```
Press **Use a demo wallet** (a throwaway key made in the browser tab, funded by Friendbot; a red banner says
so), **Supply 100 test XLM first**, **Arm Fire Exit**, then on the Status page **Fire now (demo mode)**. The
exit is sent and paid for by the watcher; the table links to the transaction. This works on this project's
test pool and on the Blend team's public testnet pool, with your own keys.

![Status page after firing](docs/screenshots/web-status-fired.png)

**Hosted copy (Vercel or any static host).** Upload the built site from your computer with
`npm run deploy:web` ([scripts/deploy-web.ts](scripts/deploy-web.ts); log in once with `npx vercel login`). It
refuses uncommitted or unpushed work, builds here, checks that the built page carries the commit hash, then
uploads only `apps/web/dist` to the Vercel project `fire-exit` (another: `npm run deploy:web -- --project <name>`).
The footer then says "build" and the short hash of the GitHub main commit. Or import the GitHub repository in
Vercel with the root folder as it is (`vercel.json` builds only the web app into `apps/web/dist`): the footer
shows the hash only if the project is connected to the repository (Vercel's `VERCEL_GIT_COMMIT_SHA`); a build
from an uploaded copy has no `.git` folder and says "build unknown" (the first live copy said "build dev" for
this reason). Do not deploy a parent folder: Vercel would publish every file in it. A hosted copy opens on
**Replay Feb 2026** (`/`), which works fully in the browser: it runs the detector on the attack data by itself and
shows the false-alarm backtest of the 33 quiet days before it. **Proof** (`/proof`, the real testnet transactions,
with their saved evidence; `/proof#run-5` opens and shows one run) works there too. Both pages are rendered to
HTML at build time (`apps/web/prerender.mjs`), so they show before the JavaScript loads; the `vercel.json`
rewrites serve them, and any other path gets the app, which shows Arm (`/arm`), Status (`/status`) or "Page not
found". Arm and Status need the watcher, which runs on your own
computer (it holds the fee-paying key and only answers pages served from localhost), so the hosted copy says so
and turns arming off.

### B. The two-lender attack demo (one command, after a one-time market deploy)

The attack needs a test market whose price oracle and test tokens you control, so you deploy your own
once with the Blend team's `blend-utils` (MIT). The script clones it next to this folder, at the commit we
tested:

```
npm run keys                     # if you have not already
npm run market:deploy            # one time: deploys YOUR Blend test market (about 10 minutes)
npm run demo                     # the demo: about 2 minutes
```

`npm run demo` starts its own watcher, resets the market (Alice and Bob each lend 5,000 test USDC), arms
Alice, makes the mock oracle's wETH price jump 100 times, lets the attacker wait `ATTACKER_DELAY_SECONDS`
(30; in February the first borrow came 407 s after the oracle update), then has the attacker borrow everything it can. Real output of run 6,
shortened (full: [docs/evidence/step9-demo-run6-delay30.txt](docs/evidence/step9-demo-run6-delay30.txt)):

```
=== 3. ATTACK: the mock oracle price of wETH jumps 100x (4,000 -> 400,000)
   [ 64 s] price jump in ledger 6418228   https://stellar.expert/explorer/testnet/tx/b74f2f4e...
    [watcher] TRIGGER oracle-jump fired on CDO5SS: CCYAGD oracle price 400000 is 9900% away from its median 4000.0000
    [watcher] EXIT FIRED for GB73YI...XW6I (ALL) https://stellar.expert/explorer/testnet/tx/9a2ca8b1...
   [ 69 s] watcher sent Alice's exit (ALL)
=== 5. The attacker borrows all the USDC the pool allows against the fake price
   [ 98 s] attacker borrowed 9203.81 USDC in ledger 6418235
=== 7. Bob tries to withdraw everything
   Bob STUCK: the pool refused (Error(Contract, #1207) = InvalidUtilRate: not enough free cash)
=== 8. Scoreboard
   ALICE (armed)    USDC in pool      0.00   USDC back in her wallet +5000.00
   BOB   (not armed) USDC in pool   5000.03   USDC back in his wallet +0.00   STUCK
   RESULT: Alice got out before the attacker borrowed. Bob, who was not armed, is stuck.
```

`npm run check:status` is a second live check: the pool's admin puts the pool on ice, the PoolStatus trigger
fires Alice's exit, then the admin sets the pool back to Active.

### Environment variables (names only; `npm run keys` fills the secrets; see `.env.example`)

| Name | What it is |
|---|---|
| `NETWORK`, `RPC_URL`, `HORIZON_URL`, `NETWORK_PASSPHRASE`, `FRIENDBOT_URL` | Stellar testnet endpoints (defaults in `.env.example`) |
| `WATCHER_SECRET` | the watcher's key: it pays the fees when it fires an exit |
| `ADMIN_SECRET`, `WHALE_SECRET` | deploy and seed your own test market (`npm run market:deploy`) |
| `ALICE_SECRET`, `BOB_SECRET`, `ATTACKER_SECRET` | the demo's two lenders and the attacker |
| `EXIT_STORE_KEY` | 64 hex characters; encrypts the signed entries in the exit store (AES-256-GCM) |
| `WATCHER_PORT` (8787), `TICK_MS` (5000) | watcher API port (it listens on 127.0.0.1 only) and how often it checks |
| `DEMO_MODE` | `1` enables `POST /demo/fire` and a 5-reading warm-up instead of 20 |
| `ATTACKER_DELAY_SECONDS` | demo: seconds the attacker waits after the price jump (default 30) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | optional alerts; without them alerts go to the console and `data/watcher.log` |
| `WATCH_POOLS`, `EXIT_STORE_FILE`, `BLEND_UTILS_DIR` | optional overrides (pools to watch, store file, where blend-utils goes) |

## 5. Proof it works (Stellar testnet)

Every hash below comes from a run whose full output is saved in [docs/evidence/](docs/evidence/).
Links open stellar.expert. Horizon's record of each of these transactions (ledger, time, source account,
result, operations, and the signed envelope) is saved in [docs/evidence/tx-records/](docs/evidence/tx-records/),
so the proof survives a testnet reset. `npm run verify:evidence` re-checks every hash on Horizon testnet and
prints a table; `npm test` checks offline that each hash appears in the evidence file named in its row and that
each saved envelope hashes to its transaction hash. The headline steps, each with a plain explanation of what it
proves, are also on the web app's **Proof** page (from [data/testnet-proof.json](data/testnet-proof.json), checked
by the same test).

| What | Transaction | Evidence file |
|---|---|---|
| Check A: plain supply to the Blend team's public testnet pool | [aaf6fb78…](https://stellar.expert/explorer/testnet/tx/aaf6fb785f19a1c62bb678bc2f67456283e680a232cfce11ac8e2aee573a675d) | [check-a-roundtrip-public.txt](docs/evidence/check-a-roundtrip-public.txt) |
| Check A: plain withdraw-all from it | [0725faef…](https://stellar.expert/explorer/testnet/tx/0725faefc0fd4a9aa7c3bc6f5ee3ffdb2f643dfbed4e1bf6c039c95f2bcdc44e) | [check-a-roundtrip-public.txt](docs/evidence/check-a-roundtrip-public.txt) |
| **Check C: Alice's pre-signed exit, sent and paid by the watcher** (Alice +100.0000576 XLM; the watcher paid 0.0019658 XLM) | [ec0a3302…](https://stellar.expert/explorer/testnet/tx/ec0a3302638d23d76975256f05375a1031c4ac3511238dee5705b00552dd4838) | [check-c-exit-public.txt](docs/evidence/check-c-exit-public.txt) |
| **Check C again, from a clean clone of this repository with brand-new keys** (`npm run check:c`, 32 s; Alice +100.0000575 XLM, the watcher paid 0.0019657 XLM) | [39ee04b2…](https://stellar.expert/explorer/testnet/tx/39ee04b237ce11eedd490d941c39eef2504fbb5d03e7cbc22cdaf26c782831ad) | [step11-check-c-fresh-clone.txt](docs/evidence/step11-check-c-fresh-clone.txt) |
| Clean clone: the same entry sent again (`npm run check:c-replay`) | rejected in simulation: `Error(Auth, ExistingValue)` | [step11-check-c-replay-fresh-clone.txt](docs/evidence/step11-check-c-replay-fresh-clone.txt) |
| Check C: same signature with `to` = Bob | rejected in simulation: `Error(Auth, InvalidAction)` | [check-c-exit-public.txt](docs/evidence/check-c-exit-public.txt) |
| Check C: the same entry sent a second time | rejected in simulation: `Error(Auth, ExistingValue)` | [check-c-replay-public.txt](docs/evidence/check-c-replay-public.txt) |
| Watcher fires an armed ladder (forced trigger): ALL fired, HALF and QUARTER removed | [07621fd4…](https://stellar.expert/explorer/testnet/tx/07621fd44cd593ec6b3acbea8f7233d0d0d7151fbf98297ee9ebdf4910160956) | [step5-milestone1-forced-trigger.txt](docs/evidence/step5-milestone1-forced-trigger.txt) |
| **Attack demo run 6: mock oracle price jump** | [b74f2f4e…](https://stellar.expert/explorer/testnet/tx/b74f2f4ebe148a1b92c38d1e93d7f41e1aa34725ecebe210f6c395ba5009a0e9) | [step9-demo-run6-delay30.txt](docs/evidence/step9-demo-run6-delay30.txt) |
| **Attack demo run 6: Alice's exit (OracleJump trigger)** | [9a2ca8b1…](https://stellar.expert/explorer/testnet/tx/9a2ca8b168f2d1a1332f957235916dff7f4e603a59ba951c08bf781c092a6382) | [step9-demo-run6-delay30.txt](docs/evidence/step9-demo-run6-delay30.txt) |
| Attack demo run 6: attacker's borrow (after which Bob is refused with #1207) | [c48f2cfb…](https://stellar.expert/explorer/testnet/tx/c48f2cfb43563bfdb078701e140ecbdcf36d060356c83c60c821b4f7b419c50d) | [step9-demo-run6-delay30.txt](docs/evidence/step9-demo-run6-delay30.txt) |
| Attack demo run 7, from a clean clone with new keys and a newly deployed market (`npm run market:deploy`): Alice's exit | [5c670b28…](https://stellar.expert/explorer/testnet/tx/5c670b286ecc8fbb6d8a644315cfd69cabe65056a4708830f63bc2ca38c5ff67) | [step10-fresh-clone-demo.txt](docs/evidence/step10-fresh-clone-demo.txt) |
| Attack demo run 4: Alice's exit | [4e3b69d9…](https://stellar.expert/explorer/testnet/tx/4e3b69d9aadf5cc2f3f7bac73e6f0909fa97dbb6f7550ba2ca9bf4cd3aef4859) | [step7-demo-run4-delay30.txt](docs/evidence/step7-demo-run4-delay30.txt) |
| Attack demo run 5, attacker delay 0 (failure case): attacker borrows first, all of Alice's rungs fail | [705864a4…](https://stellar.expert/explorer/testnet/tx/705864a4f57a314979a2a74dab77e21dc00aad318be2a243e6ffb3c0d1daa86e) | [step7-demo-run5-delay0-failure-case.txt](docs/evidence/step7-demo-run5-delay0-failure-case.txt) |
| PoolStatus live: the admin puts the pool on ice | [0c692361…](https://stellar.expert/explorer/testnet/tx/0c692361d4b741374b26a34e0a5cea319ee86eb66df7558fced3f82ae90d09c9) | [step9-pool-status-live.txt](docs/evidence/step9-pool-status-live.txt) |
| PoolStatus live: Alice's exit, about 9 s later, while the pool is on ice | [977c826d…](https://stellar.expert/explorer/testnet/tx/977c826de005f99b12451aded2b51d6134725386656002b694beda4aec76e8e6) | [step9-pool-status-live.txt](docs/evidence/step9-pool-status-live.txt) |
| PoolStatus live: the admin sets the pool back to Active | [5037d02b…](https://stellar.expert/explorer/testnet/tx/5037d02b5db2b2e7aacae8ea781f36ecf948f48016d7ee87725d481fcefdcaf8) | [step9-pool-status-live.txt](docs/evidence/step9-pool-status-live.txt) |
| Web app (headless browser test): demo wallet supplies 100 XLM | [341a661c…](https://stellar.expert/explorer/testnet/tx/341a661ccfe236b1a67e71122efc81456ac9be2d73c4192ca51ddcb6f8aff937) | [step8-web-e2e.txt](docs/evidence/step8-web-e2e.txt) |
| Web app: armed, then "Fire now": ALL fired | [593bcd2e…](https://stellar.expert/explorer/testnet/tx/593bcd2e9aba240e81449e5da9fbe68c0673001f891f6847179308ae808a8875) | [step8-web-e2e.txt](docs/evidence/step8-web-e2e.txt) |

Seven attack-demo runs in total (the seventh from a clean clone with brand-new keys and a freshly deployed
market: [step10-fresh-clone-demo.txt](docs/evidence/step10-fresh-clone-demo.txt)): with a 30 s attacker delay (runs 1, 2, 4, 6, 7) Alice's exit landed every time,
5 to 10 s after the price jump was confirmed, and Bob was stuck every time. With no delay (runs 3 and 5) the
attacker borrowed first and both lenders were stuck: see Limits.

**Contract IDs (testnet).** This project's test market, deployed with blend-utils by our admin key:

| Contract | ID |
|---|---|
| Blend pool "TestnetV2" (ours) | `CDO5SSYS5ZJR532H3L6COTVTBN34EIYOBS53C4DAUWDEWA4PAFZNQQZ4` |
| Mock price oracle | `CAZZKHGK7S465NFVQWTACGXM3AAFF62BX7CVNRPIUTQ2OUQIAKHQT2Z3` |
| Test USDC | `CAWZKGTWHRDDXUXU7QFWX6EDWQOGTGTZ3BY3WFDRRM5MVYV2C2E3KRSR` |
| Test wETH | `CCYAGDLZQDLIOOMF6ITLPNSXBG243STIODH6XFBXVS7SPFPWRVXS5D3O` |
| XLM (native asset contract) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Backstop v2 / pool factory v2 | `CBVV4ZQ5YRQEMRKE6U4FVEMS6BZF6MINS3W3GDDQGVZPUIUXOW7YNXNH` / `CDORUFKWT6PBM7T5Y24SKS3HCXUTQ3CMFNA47IX5XPVCSTFZ6TSALHA4` |
| Blend team's public testnet pool (Checks A and C) | `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF` |

All IDs: [data/testnet.addresses.json](data/testnet.addresses.json).

## 6. What is mocked, what is real

| Part | Real or mocked |
|---|---|
| Blend pool, backstop, tokens, signatures, auth checks, fees | **Real** Blend v2 contracts and Soroban auth on Stellar testnet |
| The February 2026 attack data (replay, backtest) | **Real** mainnet data, read-only from public Horizon |
| The price jump in the live demo | **Mocked**: an admin-controlled mock oracle (`set_price_stable`); on mainnet the jump would come from a manipulated market |
| The attacker's delay | **Mocked**: a setting (`ATTACKER_DELAY_SECONDS`, default 30 s; in February the first borrow came 407 s after the oracle update, 708 s after the trade) |
| The money | Test tokens only. No mainnet transaction is ever sent |
| The wallet in the web app | **Demo keypair by default**: a throwaway key made in the browser tab (red banner). A "Connect Varial wallet (experimental)" button exists but was **not tested** with a real wallet pop-up; with no wallet installed it gives up after 10 s and says so. Its Disarm signing (`signMessage`) is untested too |
| "Fire now" button | Demo mode only (`DEMO_MODE=1`); real fires come from the triggers |

## 7. Limits (honest)

- **It needs free cash in the pool.** If borrowers have already taken the cash, no exit works: Blend refuses
  it with `#1207 InvalidUtilRate`. The HALF and QUARTER rungs help only when some cash is left.
- **It must be faster than the attacker.** It needs one watcher check (5 s) plus one ledger (about 5 s). An
  attacker who borrows before the exit lands wins: in demo runs 3 and 5 (no attacker delay) the borrow landed
  1 and 3 ledgers after the price jump, before the watcher's exit, and both lenders were stuck.
- **One fee payer, one transaction at a time.** The watcher sends exits one after another from one account.
  Many armed lenders in one pool means a queue.
- **Our trigger reads the pool's oracle price, so it can fire no earlier than the oracle updates**; an oracle
  that smooths prices (an average over a long time) could hide a jump or delay it. In February the oracle
  took the attack price 5 min 1 s after the trade (section 1).
- **Whoever runs the watcher can send your signed exit at any time before it expires.** They cannot steal (the
  money can only go to you), but they can end your position early.
- **The detector looks for price jumps.** A slow manipulation that stays under 25% would not trigger it.
  The 25% limit was tested on one asset (USTRY/USDC, 33 quiet days + the attack day).
- **LiquidityDrain is a late signal** (the cash is already partly gone) and **PoolStatus** fires only on a
  change it saw (not if the watcher starts while the pool is already frozen).
- **Exits expire** (7 or 30 days): the lender must re-arm. The Status page warns when fewer than 5 days are left.
- **Disarm only deletes the watcher's copy.** A signed entry stays valid on chain until it expires or is used.
  Disarm needs the lender's signature: a SEP-53 signed message `fire-exit:disarm:<id>:<expiry>`, valid for at
  most 5 minutes and accepted once. With the demo wallet this is done and tested (unit tests, and in the web app
  against the real watcher: [step12-signed-disarm-web.txt](docs/evidence/step12-signed-disarm-web.txt)); the Varial button uses the
  wallet SDK's `signMessage`, which was **not tested** with a real wallet. Arming needs no extra signature
  (each exit is itself signed by the lender), and reading the list of exits needs none. The watcher listens on
  127.0.0.1 only, answers only requests addressed to `127.0.0.1:<port>` or `localhost:<port>` (so a web page
  on another site cannot reach it by pointing its own domain name at this computer, "DNS rebinding"), and lets
  only the web page on localhost:5173 read its answers (CORS).
- **Restarts and slow confirmations.** If the watcher stops while sending an exit, on restart an exit left
  "firing" for over 2 minutes is armed again (safe: the network refuses a second use of the same signed exit,
  `Error(Auth, ExistingValue)`). If a sent exit is not confirmed within about 60 s, it is shown as
  "unconfirmed" with its hash, not as failed; the watcher re-checks it every tick until the network says
  SUCCESS ("fired") or FAILED ("failed", then the next rung is tried). If it is still not found 5 minutes later,
  its 120 s time limit has passed and it can no longer land: it is recorded as failed and the next rung is
  tried. Both behaviours are tested with a fake chain, not on testnet.
- **A false alarm costs yield, not funds.** If a trigger fires when there is no attack, the lender's position
  is withdrawn to the lender's own account. To keep earning, the lender must supply and arm again (a new
  supply transaction and new signatures). Nothing is lost except the interest missed in between and that fee.
- **Stellar resets its testnet from time to time.** After a reset the stellar.expert links, our contracts and
  the public test pool can disappear, and the live commands need a new deploy. The saved outputs in
  [docs/evidence/](docs/evidence/) and the Horizon records in [docs/evidence/tx-records/](docs/evidence/tx-records/)
  are the permanent record (`npm test` checks them offline).
- **Lenders only.** A lender with any loan in the pool is refused.
- **Unaudited prototype.** Do not use it with real money.

## 8. How it is tested

- `npm test`: 199 tests in 22 files (vitest; last run saved in
  [docs/evidence/step15-redesign-tests.txt](docs/evidence/step15-redesign-tests.txt)). 121 tests in 13 files for the
  library, the watcher and the evidence: signing, expiry, tampering (other `to`, an added borrow, other
  pool, mainnet passphrase), the ladder, the exit store (entry encryption), every validation rule, the detector, the
  watcher API (limits, size cap, duplicates, loans, the Host-header guard, signed Disarm), the ladder fallback, restarts and
  unconfirmed sends, all three triggers, the wallet timeout, and the
  evidence (every hash in the proof table is in its evidence file and has a saved Horizon record). 78 tests in 9
  files for the web app (jsdom, watcher mocked): the routes, the replay timeline, page text taken from the README
  and the data files, Proof links and fragments, Status address checks, the hosted notice, and that the
  prerendered pages hydrate without a mismatch.
- `npm run typecheck`: TypeScript strict mode. CI runs both on every push ([.github/workflows/ci.yml](.github/workflows/ci.yml)).
- `npm run replay:feb` and `npm run backtest`: the detector on real mainnet data.
- Live testnet runs, saved in [docs/evidence/](docs/evidence/): Checks A and C, the watcher's forced fire,
  seven attack-demo runs, the PoolStatus check, and headless-browser tests of the web app
  ([screenshots](docs/screenshots/); the redesign, before and after:
  [docs/screenshots/redesign/](docs/screenshots/redesign/)).
- Not done: a Rust policy contract (optional in the plan; skipped).

**Security checks** (24 Dec 2026): no Stellar secret key (`S` + 55 characters) in any tracked file
(`git grep`); `.env` is git-ignored and only `.env.example`, with empty values, is tracked; in the exit store
the signed entries are encrypted (AES-256-GCM), while owner address, pool, amount, status and transaction hash
are plain text (all of them are public on chain anyway); `.vercelignore` keeps `.env`, stores and logs out of
any Vercel upload; the watcher API listens on 127.0.0.1 only, accepts the web app's origin only
(CORS), limits bodies to 20 kB and exits to 10 per owner, and never returns a stack trace. `npm audit`:
6 low-severity reports, all from `elliptic` inside the browser polyfills of the web app (no fix published);
the axios and semver advisories in the Stellar SDKs' pinned versions are fixed with npm `overrides`.

## 9. Project layout and next steps

```
packages/core/     the library: sign and decode exits, validate, ladder, exit store, detector, Blend helpers
apps/watcher/      the watcher: API (Express), engine, triggers, firing the ladder, alerts
apps/web/          the web app (Vite + React): Replay Feb 2026 (/), Proof (/proof), Arm (/arm), Status (/status)
scripts/           keys, market deploy and reset, live checks, the demo, the February fetch, replay and backtest
data/              testnet contract IDs, saved February 2026 mainnet data
docs/              DEVLOG.md (every step and every change from the plan), evidence/, screenshots/
```

Next steps: a MarketJump trigger that watches the Stellar DEX trades an oracle averages would have given about
4 more minutes in February (4 min 27 s in the replay, section 3); test the wallet flow with a real Stellar
wallet; several fee payers; more assets in the backtest; an audit before any mainnet use.

Fire Exit itself uses no AI model and no database: the exits live in one JSON file whose signed entries are encrypted.

Licence: MIT. Dependencies: Stellar JS SDK and Varial SDK (Apache-2.0), Blend SDK (MIT), dotenv
(BSD-2-Clause), Express, cors, React, Vite, vitest, jsdom (tests only), tsx (MIT), TypeScript (Apache-2.0). The web
app's fonts, Archivo, Source Serif 4 and IBM Plex Mono, are bundled in `apps/web/src/fonts/` under the SIL Open
Font License 1.1 (its text is next to them). `npm run market:deploy`
uses Blend's blend-utils (MIT), which it clones next to this folder; it is not copied into this repository.
