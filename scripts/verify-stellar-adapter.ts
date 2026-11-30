// Read-only check of the Stellar adapter against the public testnet RPC, using
// contracts and a transaction from stellar-contract/scripts/payroll-demo.sh.
// Not part of the test suite: tests must never reach a chain.
//
//   CHAIN_KIND=stellar npx tsx scripts/verify-stellar-adapter.ts <token> <treasury> <executeTxHash>
import { createStellarAdapter } from "../src/chains/stellar/adapter.js";

const [token, treasury, txHash] = process.argv.slice(2);
if (!token || !treasury || !txHash) {
  console.error("usage: verify-stellar-adapter.ts <token> <treasury> <executeTxHash>");
  process.exit(2);
}

const adapter = createStellarAdapter();

console.log("token info   ", await adapter.getTokenInfo(token));
console.log("treasury bal ", await adapter.getBalance(treasury, token));

const transfers = await adapter.resolveTransfers(txHash, token);
console.log(`transfers    ${transfers.length}`);
for (const t of transfers) {
  console.log(`  #${t.logIndex} ledger ${t.blockNumber} ${t.timestamp?.toISOString()} ${t.from} -> ${t.to} ${t.value}`);
}

console.log("unknown hash ", await adapter.resolveTransfers("0".repeat(64), token));
console.log("bad hash     ", await adapter.resolveTransfers("0xnope", token));
