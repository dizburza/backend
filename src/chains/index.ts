import { activeChainKind } from "./address.js";
import type { ChainAdapter } from "./types.js";

export type { ChainAdapter, ChainTransfer, TokenInfo } from "./types.js";

let loaded: Promise<ChainAdapter> | null = null;

// Imported on demand. The evm adapter builds an ethers provider when it is
// loaded, which a Stellar deployment has no RPC_URL for, and the reverse.
async function load(): Promise<ChainAdapter> {
  switch (activeChainKind()) {
    case "evm":
      return (await import("./evm/adapter.js")).evmAdapter;
    case "stellar":
      return (await import("./stellar/adapter.js")).createStellarAdapter();
  }
}

/** The adapter for the configured chain, created once. */
export function chain(): Promise<ChainAdapter> {
  loaded ??= load();
  return loaded;
}

/** Swap the adapter. For tests, which must never reach a real chain. */
export function useChain(adapter: ChainAdapter | null): void {
  loaded = adapter ? Promise.resolve(adapter) : null;
}
