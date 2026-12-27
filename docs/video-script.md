# 3-minute demo video: script (adapted from the build guide, Part 16, to what really works)

Record at 1920x1080 with a large terminal font. Before recording: run `npm run demo` once (it takes about
2 minutes) and keep its output; if testnet is slow during the take, show that run and say "recorded earlier
today". Open the transaction links on stellar.expert so the hashes are not just text.
Never say "this saved eleven million dollars". Say "would have fired" and "could have left".

| Time | On screen | Say (about 130 words a minute) |
|---|---|---|
| 0:00-0:20 | Web app, **Replay Feb 2026** page: the timeline table | "On the twenty-second of February, one trade of about five dollars made a token on Stellar look a hundred times more valuable. Eleven minutes and forty-eight seconds later, the first borrow against that fake price took a million USDC out of a Blend pool. Would your money have left in time?" |
| 0:20-0:55 | Web app, **Arm** page: red demo-wallet banner, "Supply 100 test XLM first", the blue plain-English box, press **Arm Fire Exit**, the log says "Armed ALL + HALF + QUARTER" | "Fire Exit is an emergency exit you sign before you need it. I sign one withdrawal, and two smaller ones as backup. The signature locks the destination: it can only send my money back to me. The watcher keeps it encrypted and cannot change it. This is a demo wallet on Stellar testnet: test money only." |
| 0:55-1:55 | Terminal: `npm run demo`. Show the Alice/Bob table, the price jump, the `[watcher] TRIGGER oracle-jump` and `EXIT FIRED` lines, the scoreboard, then click Alice's exit link on stellar.expert | "This is Stellar testnet, on our own Blend test pool. Alice is armed. Bob is not. Both lent five thousand test dollars. Now the oracle price of wETH jumps a hundred times. The watcher sees it on its next check and sends Alice's exit; it pays the fee. Here is the transaction: her money is back in her wallet. Now the attacker borrows everything. Bob tries to leave. He cannot. The cash is gone." |
| 1:55-2:35 | Terminal: `npm run replay:feb` (no keys, about 15 seconds) | "Is that realistic? This is the real mainnet data from February, through the same detector code, with no keys. Before the attack the biggest move was a fraction of a percent. Then one trade at a hundred times normal. But the watcher reads the pool's oracle, and the oracle only took that price five minutes later, at its next update. The replay says: the watcher fires on that update, and its exit lands six minutes and twenty-seven seconds before the first borrow. A trigger watching the market itself, which we have not built yet, would have had ten minutes and fifty-four seconds." |
| 2:35-2:55 | README: "What is mocked" and "Limits" tables; then `npm test` with 199 passing | "What is mocked: the oracle price and the attacker's delay on testnet, and the wallet is a demo key. What it cannot do: it needs free cash in the pool, and an attacker who borrows within seconds of the price jump beats it. There are a hundred and twenty-one unit tests and CI." |
| 2:55-3:00 | The repository link | "Fire Exit: a way out that you signed before you needed it." |

Upload to YouTube as unlisted. Put the link in README.md (top), AGENTS.md (first line) and the DoraHacks form.
