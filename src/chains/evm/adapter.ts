import { ethers } from "ethers";
import { provider } from "../../config/blockchain.js";
import { ERC20_ABI } from "../../config/abi/erc20ABI.js";
import { getBlockDate } from "../../utils/blockTime.util.js";
import { normalizeAddress } from "../address.js";
import type { ChainAdapter, ChainTransfer } from "../types.js";
import { verifyEvmSignature } from "./signature.js";

const erc20 = new ethers.Interface(ERC20_ABI);
const TRANSFER = "Transfer";

const contractFor = (token: string) => new ethers.Contract(token, ERC20_ABI, provider);

export const evmAdapter: ChainAdapter = {
  kind: "evm",

  verifySignature: verifyEvmSignature,

  async getTokenInfo(token) {
    const contract = contractFor(normalizeAddress(token));
    const [decimals, symbol, name] = await Promise.all([
      contract.decimals() as Promise<bigint>,
      contract.symbol().catch(() => "UNKNOWN") as Promise<string>,
      contract.name().catch(() => null) as Promise<string | null>,
    ]);
    return { symbol, name, decimals: Number(decimals) };
  },

  async getBalance(account, token) {
    const [raw, blockNumber] = await Promise.all([
      contractFor(token).balanceOf(account) as Promise<bigint>,
      provider.getBlockNumber().catch(() => undefined),
    ]);
    return { raw, blockNumber };
  },

  async resolveTransfers(txHash, token) {
    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt || receipt.status !== 1) return [];

    const tokenAddress = normalizeAddress(token);
    const gasUsed = receipt.gasUsed;
    const gasPrice =
      (receipt as { gasPrice?: bigint }).gasPrice ??
      (receipt as { effectiveGasPrice?: bigint }).effectiveGasPrice;
    const fee = gasPrice && gasUsed ? (gasPrice * gasUsed).toString() : undefined;

    const transfers: ChainTransfer[] = [];
    for (const log of receipt.logs) {
      if (normalizeAddress(log.address) !== tokenAddress) continue;

      let decoded: ethers.LogDescription | null = null;
      try {
        decoded = erc20.parseLog({ topics: [...log.topics], data: log.data });
      } catch {
        continue; // not an event this ABI knows about
      }
      if (!decoded || decoded.name !== TRANSFER) continue;

      transfers.push({
        txHash: log.transactionHash,
        logIndex: log.index,
        blockNumber: log.blockNumber,
        from: decoded.args[0] as string,
        to: decoded.args[1] as string,
        value: decoded.args[2] as bigint,
        fee,
        gasUsed: gasUsed?.toString(),
      });
    }
    return transfers;
  },

  blockTime: (blockNumber) => getBlockDate(blockNumber),
};
