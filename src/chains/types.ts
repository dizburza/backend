import type { ChainKind } from "./address.js";

export type TokenInfo = {
  symbol: string;
  name: string | null;
  decimals: number;
};

/**
 * One movement of the payroll token, in the shape history is stored in. `logIndex`
 * has to be stable for a given transfer, since `(txHash, logIndex)` is the
 * upsert key that lets three discovery paths record the same transfer safely.
 */
export type ChainTransfer = {
  txHash: string;
  logIndex: number;
  /** Block number on evm, ledger sequence on Stellar. */
  blockNumber: number;
  from: string;
  to: string;
  value: bigint;
  /** When the chain already knows it. Otherwise it is looked up from `blockNumber`. */
  timestamp?: Date;
  /** What the network charged, in the chain's smallest unit. Not what a user paid. */
  fee?: string;
  gasUsed?: string;
};

/**
 * Everything the backend asks a chain, and nothing more. The payroll routes
 * record what the browser reports and never read batch state back from the
 * chain, so the surface is small: sign-in, token metadata, a balance, and
 * turning a transaction hash into the transfers it contains.
 */
export interface ChainAdapter {
  readonly kind: ChainKind;

  /** True only if `address` produced `signature` over `message`. Fails closed. */
  verifySignature(message: string, signature: string, address: string): Promise<boolean>;

  /** Symbol, name and decimals, read from the token itself. */
  getTokenInfo(token: string): Promise<TokenInfo>;

  getBalance(
    account: string,
    token: string
  ): Promise<{ raw: bigint; blockNumber?: number }>;

  /**
   * Whether `account` can be sent `token` at all. Absent on chains where any
   * address can receive. On Stellar an account needs a trustline first, and a
   * transfer to one without it fails the whole transaction.
   */
  canReceive?(account: string, token: string): Promise<boolean>;

  /**
   * The transfers of `token` inside one transaction. Empty when the transaction
   * is not found yet, failed, or moved no tokens. Never throws for "not mined".
   */
  resolveTransfers(txHash: string, token: string): Promise<ChainTransfer[]>;

  /** Block time for chains whose transfers do not carry a timestamp. */
  blockTime?(blockNumber: number): Promise<Date | undefined>;
}
