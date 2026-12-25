import { PUBLIC_ENV } from "@/lib/env";

export const SOLANA_CLUSTER = PUBLIC_ENV.solanaCluster;

/**
 * Each cluster's public RPC address: what web3.js's clusterApiUrl() returns.
 * Written out here because every page loads this file (the transaction
 * tracker in the site layout reads it), and importing that one function
 * brought the whole chain library (about 300 KB of script) to every visitor.
 */
const PUBLIC_RPC: Record<string, string> = {
  "mainnet-beta": "https://api.mainnet-beta.solana.com",
  devnet: "https://api.devnet.solana.com",
  testnet: "https://api.testnet.solana.com",
};

/** RPC endpoint: an explicit NEXT_PUBLIC_SOLANA_RPC, else the public cluster URL. */
export function chainEndpoint(): string {
  if (PUBLIC_ENV.solanaRpc) return PUBLIC_ENV.solanaRpc;
  const url = PUBLIC_RPC[SOLANA_CLUSTER];
  if (!url) throw new Error(`Unknown Solana cluster: ${SOLANA_CLUSTER}`);
  return url;
}

/** Solana Explorer link for a tx signature, cluster-aware. */
export function explorerTx(signature: string): string {
  const q =
    SOLANA_CLUSTER === "mainnet-beta" ? "" : `?cluster=${SOLANA_CLUSTER}`;
  return `https://explorer.solana.com/tx/${signature}${q}`;
}

/** Solana Explorer link for an address, cluster-aware. */
export function explorerAddress(address: string): string {
  const q =
    SOLANA_CLUSTER === "mainnet-beta" ? "" : `?cluster=${SOLANA_CLUSTER}`;
  return `https://explorer.solana.com/address/${address}${q}`;
}
