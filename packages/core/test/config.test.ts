import { describe, it, expect } from 'vitest';
import { assertTestnet, netFromEnv, TESTNET, TESTNET_PASSPHRASE, txLink } from '../src/index.js';

describe('network config', () => {
  it('defaults to public testnet', () => {
    const net = netFromEnv({});
    expect(net.passphrase).toBe(TESTNET_PASSPHRASE);
    expect(net.rpcUrl).toBe('https://soroban-testnet.stellar.org');
  });

  it('reads overrides from the environment', () => {
    const net = netFromEnv({ RPC_URL: 'http://localhost:8000/rpc' });
    expect(net.rpcUrl).toBe('http://localhost:8000/rpc');
  });

  it('refuses mainnet', () => {
    const mainnet = { ...TESTNET, passphrase: 'Public Global Stellar Network ; September 2015' };
    expect(() => assertTestnet(mainnet)).toThrow(/testnet-only/);
    expect(() => netFromEnv({ NETWORK_PASSPHRASE: mainnet.passphrase })).toThrow(/testnet-only/);
  });

  it('builds explorer links', () => {
    expect(txLink('abc')).toBe('https://stellar.expert/explorer/testnet/tx/abc');
  });
});
