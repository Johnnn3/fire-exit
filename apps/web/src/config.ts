// Web app settings. Testnet only. Contract IDs come from the committed addresses file.
import { TESTNET, type Net } from '@fire-exit/core';
import addresses from '../../../data/testnet.addresses.json';

export const NET: Net = TESTNET;
export const WATCHER_URL: string = import.meta.env.VITE_WATCHER_URL ?? 'http://127.0.0.1:8787';
export const FRIENDBOT = 'https://friendbot.stellar.org';

export interface PoolChoice {
  id: string;
  label: string;
}

export const POOLS: PoolChoice[] = [
  { id: addresses.ids.TestnetV2, label: 'Fire Exit test market (our own Blend pool, mock oracle)' },
  { id: 'CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF', label: 'Public Blend TestnetV2 pool (Blend team)' },
];

/** Readable names for the reserve tokens we know about. */
export const ASSET_NAMES: Record<string, string> = {
  [addresses.ids.XLM]: 'XLM',
  [addresses.ids.USDC]: 'USDC (test market)',
  [addresses.ids.wETH]: 'wETH (test market)',
  [addresses.ids.wBTC]: 'wBTC (test market)',
  CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU: 'USDC (Blend testnet)',
  CAZAQB3D7KSLSNOSQKYD2V4JP5V2Y3B4RDJZRLBFCCIXDCTE3WHSY3UE: 'wETH (Blend testnet)',
  CAP5AMC2OHNVREO66DFIN6DHJMPOBAJ2KCDDIMFBR7WWJH5RZBFM3UEI: 'wBTC (Blend testnet)',
};
export const assetName = (id: string) => ASSET_NAMES[id] ?? id.slice(0, 6) + '...';
