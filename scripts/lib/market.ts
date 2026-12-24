// Our own Blend test market (deployed with blend-utils mock-example, guide Part 5), and a
// re-runnable "reset" that puts it in the demo's starting state:
//   - oracle prices normal
//   - the attacker has no debt and holds a SMALL wETH collateral (0.5 wETH)
//   - Alice and Bob each have 5,000 USDC supplied (pure lenders, no loans)
import { existsSync, readFileSync } from 'node:fs';
import { Asset, Operation, type Keypair } from '@stellar/stellar-sdk';
import { RequestType } from '@blend-capital/blend-sdk';
import {
  sendOperation, sendClassic, balances, positionOf, poolSnapshot, submitOp, setPricesOp, NORMAL, fromStroops,
  type Net,
} from '@fire-exit/core';

export const ADDRESSES_FILE = 'data/testnet.addresses.json';
export const LENDER_USDC = 5_000_0000000n; // 5,000 USDC each for Alice and Bob
export const ATTACKER_WETH = 5000000n; // 0.5 wETH: at the normal price it can only borrow ~1,600 USDC

export interface Market {
  pool: string;
  usdc: string;
  weth: string;
  xlm: string;
  oracle: string;
  admin: string;
  usdcAsset: Asset;
  wethAsset: Asset;
}

export function loadMarket(net: Net, admin: Keypair): Market {
  if (!existsSync(ADDRESSES_FILE)) {
    throw new Error(ADDRESSES_FILE + ' is missing. Deploy your own test market first: npm run market:deploy');
  }
  const ids = JSON.parse(readFileSync(ADDRESSES_FILE, 'utf8')).ids;
  const usdcAsset = new Asset('USDC', admin.publicKey());
  const wethAsset = new Asset('wETH', admin.publicKey());
  if (usdcAsset.contractId(net.passphrase) !== ids.USDC || wethAsset.contractId(net.passphrase) !== ids.wETH) {
    throw new Error('The market in ' + ADDRESSES_FILE + ' was deployed by a different ADMIN key (its test tokens and mock oracle are not yours to control). Deploy your own: npm run market:deploy');
  }
  return { pool: ids.TestnetV2, usdc: ids.USDC, weth: ids.wETH, xlm: ids.XLM, oracle: ids.oraclemock, admin: admin.publicKey(), usdcAsset, wethAsset };
}

const code = (a: Asset) => a.getCode() + ':' + a.getIssuer();

/** Make sure `who` can hold the market's USDC and wETH (a classic trustline each). */
async function ensureTrustlines(net: Net, m: Market, who: Keypair) {
  const b = await balances(net, who.publicKey());
  const missing = [m.usdcAsset, m.wethAsset].filter((a) => b[code(a)] === undefined);
  if (missing.length) await sendClassic(net, missing.map((asset) => Operation.changeTrust({ asset })), who);
}

/** The admin issues the test tokens, so a payment from the admin mints them. */
async function topUpWallet(net: Net, m: Market, admin: Keypair, who: string, asset: Asset, want: bigint) {
  const have = BigInt(Math.round(((await balances(net, who))[code(asset)] ?? 0) * 1e7));
  if (have >= want) return;
  const amount = (Number(want - have) / 1e7).toFixed(7);
  await sendClassic(net, [Operation.payment({ destination: who, asset, amount })], admin);
}

export interface ResetLog {
  (line: string): void;
}

export async function resetMarket(net: Net, m: Market, keys: { admin: Keypair; alice: Keypair; bob: Keypair; attacker: Keypair }, log: ResetLog = console.log) {
  const { admin, alice, bob, attacker } = keys;
  const snap = await poolSnapshot(net, m.pool);
  if (snap.status > 1) throw new Error('pool ' + m.pool + ' is ' + snap.statusName + ' (status ' + snap.status + '), not Active');

  log('oracle prices -> normal: ' + (await sendOperation(net, setPricesOp(m.oracle, NORMAL), admin)).hash);
  for (const k of [alice, bob, attacker]) await ensureTrustlines(net, m, k);

  // 1. clear the attacker's debt from an earlier run, so the pool has free cash again
  const atk = attacker.publicKey();
  const atkPos = await positionOf(net, m.pool, atk, m.usdc);
  if (atkPos.liabilities > 0n) {
    const repay = atkPos.liabilities + atkPos.liabilities / 100n + 1_0000000n; // a little extra for interest; Blend refunds the excess
    await topUpWallet(net, m, admin, atk, m.usdcAsset, repay);
    const r = await sendOperation(net, submitOp(m.pool, atk, [{ request_type: RequestType.Repay, address: m.usdc, amount: repay }]), attacker);
    log('attacker repaid ' + fromStroops(atkPos.liabilities).toFixed(2) + ' USDC of old debt: ' + r.hash);
  }

  // 2. the attacker's small wETH collateral
  const atkWeth = (await positionOf(net, m.pool, atk, m.weth)).collateral;
  if (atkWeth < ATTACKER_WETH) {
    const need = ATTACKER_WETH - atkWeth;
    await topUpWallet(net, m, admin, atk, m.wethAsset, need);
    const r = await sendOperation(net, submitOp(m.pool, atk, [{ request_type: RequestType.SupplyCollateral, address: m.weth, amount: need }]), attacker);
    log('attacker posted ' + fromStroops(need) + ' wETH collateral: ' + r.hash);
  }

  // 3. Alice and Bob: 5,000 USDC supplied each
  for (const [name, k] of [['Alice', alice], ['Bob', bob]] as const) {
    const have = (await positionOf(net, m.pool, k.publicKey(), m.usdc)).supply;
    if (have < LENDER_USDC) {
      const need = LENDER_USDC - have;
      await topUpWallet(net, m, admin, k.publicKey(), m.usdcAsset, need);
      const r = await sendOperation(net, submitOp(m.pool, k.publicKey(), [{ request_type: RequestType.Supply, address: m.usdc, amount: need }]), k);
      log(name + ' supplied ' + fromStroops(need).toFixed(2) + ' USDC: ' + r.hash);
    }
  }
}

export async function marketSummary(net: Net, m: Market, who: Record<string, string>) {
  const snap = await poolSnapshot(net, m.pool);
  const usdc = snap.reserves.find((r) => r.asset === m.usdc)!;
  const lines = [
    'pool ' + m.pool + ' "' + snap.name + '" status ' + snap.status + ' (' + snap.statusName + ')',
    'USDC reserve: supplied ' + usdc.supplied.toFixed(2) + ', borrowed ' + usdc.borrowed.toFixed(2) + ', free ' + usdc.free.toFixed(2) +
      ', utilisation ' + (usdc.utilisation * 100).toFixed(1) + '% (max ' + (usdc.maxUtilisation * 100).toFixed(0) + '%)',
  ];
  for (const [name, pub] of Object.entries(who)) {
    const p = await positionOf(net, m.pool, pub, m.usdc);
    const wallet = (await balances(net, pub))[code(m.usdcAsset)] ?? 0;
    lines.push(name.padEnd(8) + ' USDC in pool ' + fromStroops(p.supply).toFixed(2).padStart(10) + '   USDC debt ' + fromStroops(p.liabilities).toFixed(2).padStart(10) + '   USDC in wallet ' + wallet.toFixed(2).padStart(10));
  }
  return lines;
}
