import { Address, nativeToScVal, scValToNative } from "@stellar/stellar-sdk";
import { ENV } from "../../config/environment.js";
import { isValidTxHash, normalizeAddress, normalizeTxHash } from "../address.js";
import type { ChainAdapter, ChainTransfer } from "../types.js";
import { createSorobanClient, type SorobanClient } from "./client.js";
import { verifyStellarMessage } from "./message.js";

const stellar = (address: string) => normalizeAddress(address, "stellar");

// A transfer event's data is the amount, or a map holding it when the
// recipient is a muxed account.
function amountOf(native: unknown): bigint | undefined {
  if (typeof native === "bigint") return native;
  if (native && typeof native === "object" && "amount" in native) {
    const amount = (native as { amount: unknown }).amount;
    if (typeof amount === "bigint") return amount;
  }
  return undefined;
}

export function createStellarAdapter(
  client: SorobanClient = createSorobanClient(ENV.STELLAR_RPC_URL, ENV.STELLAR_NETWORK_PASSPHRASE)
): ChainAdapter {
  return {
    kind: "stellar",

    async verifySignature(message, signature, address) {
      return verifyStellarMessage(message, signature, address);
    },

    async getTokenInfo(token) {
      const id = stellar(token);
      const [symbol, decimals, name] = await Promise.all([
        client.readOnly(id, "symbol").then((v) => String(scValToNative(v))).catch(() => "UNKNOWN"),
        client.readOnly(id, "decimals").then((v) => Number(scValToNative(v))),
        client
          .readOnly(id, "name")
          .then((v) => String(scValToNative(v)))
          .catch(() => null),
      ]);
      return { symbol, name, decimals };
    },

    async getBalance(account, token) {
      const [value, ledger] = await Promise.all([
        client.readOnly(stellar(token), "balance", [
          nativeToScVal(Address.fromString(stellar(account)), { type: "address" }),
        ]),
        client.latestLedger().catch(() => undefined),
      ]);
      return { raw: BigInt(scValToNative(value) as bigint), blockNumber: ledger };
    },

    async canReceive(account, token) {
      const id = stellar(account);
      // A contract account holds the token in its own storage, so there is no
      // trustline to be missing.
      if (!id.startsWith("G")) return true;
      try {
        await client.readOnly(stellar(token), "balance", [
          nativeToScVal(Address.fromString(id), { type: "address" }),
        ]);
        return true;
      } catch (error) {
        // The token contract's own "no trustline" error. Anything else is an
        // unreadable node, which must not be reported as a missing trustline.
        if (/Error\(Contract, #13\)/.test(error instanceof Error ? error.message : String(error))) {
          return false;
        }
        throw error;
      }
    },

    async resolveTransfers(txHash, token) {
      if (!isValidTxHash(txHash, "stellar")) return [];

      const tx = await client.getTransaction(normalizeTxHash(txHash));
      if (!tx || !tx.successful) return [];

      const tokenId = stellar(token);
      const transfers: ChainTransfer[] = [];

      tx.events.forEach((event, index) => {
        if (event.contractId !== tokenId) return;
        const [kind, from, to] = event.topics;
        if (!kind || !from || !to || scValToNative(kind) !== "transfer") return;

        const value = amountOf(scValToNative(event.data));
        if (value === undefined) return;

        transfers.push({
          txHash: normalizeTxHash(txHash),
          // Position among the transaction's contract events. Stable for a given
          // transaction, which is all the upsert key needs.
          logIndex: index,
          blockNumber: tx.ledger,
          from: String(scValToNative(from)),
          to: String(scValToNative(to)),
          value,
          timestamp: tx.createdAt,
        });
      });

      return transfers;
    },
  };
}
