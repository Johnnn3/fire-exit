// The words on the pages, in one typed module so components only render them.
// Numbers, hashes, times and links are NOT here: they come from the saved data files (data/feb2026/*.json,
// data/testnet-proof.json) through the replay code. The limits and "how it works" facts are taken from the
// README; apps/web/test/content.test.ts checks that each lead sentence still appears there.

export const APP = {
  name: 'Fire Exit',
  /** the one-line description used since the first version */
  description: 'A pre-signed emergency exit for Blend lenders.',
  status: 'Testnet prototype, unaudited',
};

export const HERO = {
  /** the only new claim-like line of the redesign; it promises nothing */
  headline: 'Get your money out before the attacker borrows it.',
  /** the word of the headline drawn in exit green (presentation only: the text is unchanged) */
  accent: 'out',
  /** README, first paragraph */
  lines: [
    'You sign a withdrawal of your own money before you need it.',
    'A watcher sends it the moment the pool looks attacked.',
    'The signature fixes the destination, so the money can only go back to you.',
  ],
  seeReplay: 'See the February replay',
  checkProof: 'Check the proof',
};

export const HOSTED = {
  bar: 'Hosted copy: Replay and Proof work here. Arm and Status need the watcher on your computer.',
  action: 'Run it locally',
  /** the full explanation the old yellow notice gave */
  full: 'This is the hosted copy. The Replay page works here, and the Proof page lists the real testnet transactions, each with its saved evidence. Arm and Status need the Fire Exit watcher, which runs on your own computer because it holds the key that pays the fees. To try them, run the app locally:',
  commands: ['npm run keys', 'npm run watcher', 'npm run web'],
};

/** Placeholders filled from the data files and code constants, never typed: {limit} {tick} {quietDays} {pair} {tradeToOracle}. */
export type Vars = Record<string, string>;
export const fill = (text: string, vars: Vars) => text.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/** README section 2, "What Fire Exit does: arm, watch, fire". */
export const HOW_IT_WORKS = [
  {
    title: 'Arm',
    lead: 'The lender signs one Soroban authorisation entry',
    text: ' for pool.submit(from = lender, spender = lender, to = lender, [Withdraw amount]), plus two smaller ones (half, quarter) as backup, because Blend refuses a withdrawal that would push the pool\'s use of cash past its limit.',
    note: 'Each entry expires after 7 days (or 30) and can be used once.',
  },
  {
    title: 'Watch',
    lead: 'The watcher reads the pool every {tick} seconds and runs three triggers:',
    text: '',
    note: '',
    triggers: [
      ['OracleJump', 'a price from the pool\'s oracle is more than {limit} away from its recent median'],
      ['PoolStatus', 'the pool leaves Active (put on ice or frozen, e.g. by its admin).'],
      ['LiquidityDrain', 'new borrowing takes 40% of the free cash within 10 minutes.'],
    ] as [string, string][],
  },
  {
    title: 'Fire',
    lead: 'The watcher puts the signed entry in a transaction it builds and pays for (about 0.002 XLM) and sends it.',
    text: ' It cannot change the entry: any change breaks the lender\'s signature.',
    note: 'It tries ALL, then HALF, then QUARTER; the money goes to the lender, nowhere else.',
  },
];

/** README section 7, "Limits (honest)": the bold lead of each point and its full text, as written there (markdown removed). */
export const LIMITS: { lead: string; text: string }[] = [
  { lead: 'It needs free cash in the pool.', text: ' If borrowers have already taken the cash, no exit works: Blend refuses it with #1207 InvalidUtilRate. The HALF and QUARTER rungs help only when some cash is left.' },
  { lead: 'It must be faster than the attacker.', text: ' It needs one watcher check ({tick} s) plus one ledger (about 5 s). An attacker who borrows before the exit lands wins: in demo runs 3 and 5 (no attacker delay) the borrow landed 1 and 3 ledgers after the price jump, before the watcher\'s exit, and both lenders were stuck.' },
  { lead: 'Our trigger reads the pool\'s oracle price, so it can fire no earlier than the oracle updates', text: '; an oracle that smooths prices (an average over a long time) could hide a jump or delay it. In February the oracle took the attack price {tradeToOracle} after the trade.' },
  { lead: 'Whoever runs the watcher can send your signed exit at any time before it expires.', text: ' They cannot steal (the money can only go to you), but they can end your position early.' },
  { lead: 'The detector looks for price jumps.', text: ' A slow manipulation that stays under {limit} would not trigger it. The {limit} limit was tested on one asset ({pair}, {quietDays} quiet days + the attack day).' },
  { lead: 'One fee payer, one transaction at a time.', text: ' The watcher sends exits one after another from one account. Many armed lenders in one pool means a queue.' },
  { lead: 'LiquidityDrain is a late signal', text: ' (the cash is already partly gone) and PoolStatus fires only on a change it saw (not if the watcher starts while the pool is already frozen).' },
  { lead: 'Exits expire', text: ' (7 or 30 days): the lender must re-arm. The Status page warns when fewer than 5 days are left.' },
  { lead: 'Disarm only deletes the watcher\'s copy.', text: ' A signed entry stays valid on chain until it expires or is used. Disarm needs the lender\'s signature: a SEP-53 signed message fire-exit:disarm:<id>:<expiry>, valid for at most 5 minutes and accepted once. With the demo wallet this is done and tested (unit tests, and in the web app against the real watcher: step12-signed-disarm-web.txt); the Varial button uses the wallet SDK\'s signMessage, which was not tested with a real wallet. Arming needs no extra signature (each exit is itself signed by the lender), and reading the list of exits needs none. The watcher listens on 127.0.0.1 only, answers only requests addressed to 127.0.0.1:<port> or localhost:<port> (so a web page on another site cannot reach it by pointing its own domain name at this computer, "DNS rebinding"), and lets only the web page on localhost:5173 read its answers (CORS).' },
  { lead: 'Restarts and slow confirmations.', text: ' If the watcher stops while sending an exit, on restart an exit left "firing" for over 2 minutes is armed again (safe: the network refuses a second use of the same signed exit, Error(Auth, ExistingValue)). If a sent exit is not confirmed within about 60 s, it is shown as "unconfirmed" with its hash, not as failed; the watcher re-checks it every tick until the network says SUCCESS ("fired") or FAILED ("failed", then the next rung is tried). If it is still not found 5 minutes later, its 120 s time limit has passed and it can no longer land: it is recorded as failed and the next rung is tried. Both behaviours are tested with a fake chain, not on testnet.' },
  { lead: 'A false alarm costs yield, not funds.', text: ' If a trigger fires when there is no attack, the lender\'s position is withdrawn to the lender\'s own account. To keep earning, the lender must supply and arm again (a new supply transaction and new signatures). Nothing is lost except the interest missed in between and that fee.' },
  { lead: 'Stellar resets its testnet from time to time.', text: ' After a reset the stellar.expert links, our contracts and the public test pool can disappear, and the live commands need a new deploy. The saved outputs in docs/evidence/ and the Horizon records in docs/evidence/tx-records/ are the permanent record (npm test checks them offline).' },
  { lead: 'Lenders only.', text: ' A lender with any loan in the pool is refused.' },
  { lead: 'Unaudited prototype.', text: ' Do not use it with real money.' },
];

/** The Arm page's signing explanation, as a checklist. Every fact of the old paragraph is kept. */
export const SIGNING = {
  does: [
    'Signs three withdrawals of your own position (all, half, a quarter) and gives them to the watcher.',
    'If the watcher sees an attack (an oracle price far from normal), it sends one and pays the fee.',
  ],
  cannot: [
    'Send your money anywhere but back to your own address: nobody can redirect it or add a borrow.',
  ],
  stop: [
    'You cannot un-sign. "Disarm" deletes them from the watcher, and they expire on their own.',
  ],
  who: 'Lenders only: if you have a loan in this pool, arming is refused.',
};

/** One line per Proof run, readable while its card is closed; checked against data/testnet-proof.json. */
export const PROOF_RUNS: Record<string, { fragment: string; short: string; summary: string; outcome: 'success' | 'fail'; outcomeText: string }> = {
  'check-c': { fragment: 'check-c', short: 'Check C', summary: 'Someone else sent Alice\'s exit; funds went only to Alice.', outcome: 'success', outcomeText: 'Exit succeeded' },
  run6: { fragment: 'run-6', short: 'run 6', summary: 'Alice exited. Bob, not armed, was stuck.', outcome: 'success', outcomeText: 'Exit succeeded' },
  run7: { fragment: 'run-7', short: 'run 7', summary: 'Same result from a clean clone.', outcome: 'success', outcomeText: 'Exit succeeded' },
  'pool-status': { fragment: 'pool-status', short: 'PoolStatus run', summary: 'Pool put on ice; Alice\'s exit sent about 9 s later.', outcome: 'success', outcomeText: 'Exit succeeded' },
  run5: { fragment: 'run-5', short: 'run 5', summary: 'The attacker was faster. Nobody got out.', outcome: 'fail', outcomeText: 'Failed to exit' },
};

/** The Proof page's introduction, from the old Proof tab, split into its parts. */
export const PROOF_PAGE = {
  title: 'Proof it works: real transactions on Stellar testnet',
  lead: 'Each step below is a real testnet transaction from a saved run.',
  terms: [
    { term: 'tx', text: 'opens it on stellar.expert.' },
    { term: 'output', text: 'is the full saved output of the run.' },
    { term: 'record', text: "is Horizon's copy of the transaction, kept in the repository because Stellar resets its testnet from time to time (then the stellar.expert links stop working)." },
  ],
  test: 'A unit test checks that every hash here appears in the output it came from, so none is typed by hand.',
  mocked: "The oracle price jump (an admin sets it) and the attacker's delay (a setting). Test money only.",
};
