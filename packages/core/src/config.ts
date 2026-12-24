// Network settings. Fire Exit is a TESTNET-ONLY prototype: every function that
// sends a transaction calls assertTestnet() first and refuses anything else.

export interface Net {
  rpcUrl: string;
  passphrase: string;
  horizonUrl?: string;
}

export const TESTNET_PASSPHRASE = 'Test SDF Network ; September 2015';
export const TESTNET_RPC = 'https://soroban-testnet.stellar.org';
export const TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
export const TESTNET_FRIENDBOT = 'https://friendbot.stellar.org';
export const EXPLORER_TX = 'https://stellar.expert/explorer/testnet/tx/';
export const EXPLORER_CONTRACT = 'https://stellar.expert/explorer/testnet/contract/';

export const TESTNET: Net = {
  rpcUrl: TESTNET_RPC,
  passphrase: TESTNET_PASSPHRASE,
  horizonUrl: TESTNET_HORIZON,
};

/** Read the network from environment variables, falling back to public testnet. */
export function netFromEnv(env: Record<string, string | undefined> = {}): Net {
  const net: Net = {
    rpcUrl: env.RPC_URL || TESTNET_RPC,
    passphrase: env.NETWORK_PASSPHRASE || TESTNET_PASSPHRASE,
    horizonUrl: env.HORIZON_URL || TESTNET_HORIZON,
  };
  assertTestnet(net);
  return net;
}

/** Throws unless the network is Stellar testnet. No mainnet transactions, ever. */
export function assertTestnet(net: Net): void {
  if (net.passphrase !== TESTNET_PASSPHRASE) {
    throw new Error('Fire Exit is a testnet-only prototype: refusing network "' + net.passphrase + '"');
  }
}

export const txLink = (hash: string) => EXPLORER_TX + hash;
