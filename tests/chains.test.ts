import { after, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Address, Keypair, nativeToScVal, StrKey, xdr } from "@stellar/stellar-sdk";
import { ethers } from "ethers";
import { server, sql } from "./helpers/harness.js";
import { chain, useChain } from "../src/chains/index.js";
import type { ChainAdapter, ChainTransfer } from "../src/chains/types.js";
import { createStellarAdapter } from "../src/chains/stellar/adapter.js";
import type { SorobanClient, StellarEvent, StellarTx } from "../src/chains/stellar/client.js";
import { signStellarMessage, verifyStellarMessage } from "../src/chains/stellar/message.js";
import { ENV } from "../src/config/environment.js";
import { CryptoUtil } from "../src/utils/crypto.util.js";
import { IndexerService } from "../src/services/indexer.service.js";

/**
 * Nothing here reaches a chain. The Stellar adapter is driven through a fake
 * client, and the indexer test swaps in a fake adapter, which is the point of
 * having an interface: the backend asks four questions and these tests answer
 * them from memory.
 */

after(async () => {
  useChain(null);
  await (await server()).close();
  await sql.end();
});
afterEach(() => useChain(null));

const TOKEN = StrKey.encodeContract(Buffer.alloc(32, 1));
const OTHER = StrKey.encodeContract(Buffer.alloc(32, 2));
const TREASURY = StrKey.encodeContract(Buffer.alloc(32, 3));
const alice = Keypair.random().publicKey();
const bob = Keypair.random().publicKey();

const addr = (a: string) => new Address(a).toScVal();
const sym = (s: string) => nativeToScVal(s, { type: "symbol" });
const i128 = (n: bigint) => nativeToScVal(n, { type: "i128" });

const transferEvent = (contractId: string, from: string, to: string, amount: bigint): StellarEvent => ({
  contractId,
  topics: [sym("transfer"), addr(from), addr(to), nativeToScVal("tNGN:G", { type: "string" })],
  data: i128(amount),
});
const otherEvent = (contractId: string): StellarEvent => ({
  contractId,
  topics: [sym("batch_executed")],
  data: i128(1n),
});

const fakeClient = (overrides: Partial<SorobanClient> = {}): SorobanClient => ({
  async readOnly() {
    throw new Error("unexpected readOnly");
  },
  async getTransaction() {
    return null;
  },
  async latestLedger() {
    return 500;
  },
  ...overrides,
});

const HASH = "ab".repeat(32);
const when = new Date("2026-11-30T11:45:10Z");
const tx = (events: StellarEvent[], successful = true): StellarTx => ({
  successful,
  ledger: 6003093,
  createdAt: when,
  events,
});

describe("stellar adapter", () => {
  it("reads token info from the token, not from a constant", async () => {
    const calls: string[] = [];
    const adapter = createStellarAdapter(
      fakeClient({
        async readOnly(_id, method) {
          calls.push(method);
          if (method === "symbol") return nativeToScVal("tNGN", { type: "string" });
          if (method === "decimals") return nativeToScVal(7, { type: "u32" });
          return nativeToScVal("tNGN:GISSUER", { type: "string" });
        },
      })
    );
    assert.deepEqual(await adapter.getTokenInfo(TOKEN), {
      symbol: "tNGN",
      name: "tNGN:GISSUER",
      decimals: 7,
    });
    assert.ok(calls.includes("decimals"));
  });

  it("reports an account with no trustline as unable to receive, and a node outage as an error", async () => {
    const account = Keypair.random().publicKey();
    const missing = createStellarAdapter(
      fakeClient({
        async readOnly() {
          throw new Error("HostError: Error(Contract, #13)");
        },
      })
    );
    assert.equal(await missing.canReceive!(account, TOKEN), false);

    const down = createStellarAdapter(
      fakeClient({
        async readOnly() {
          throw new Error("fetch failed");
        },
      })
    );
    await assert.rejects(() => down.canReceive!(account, TOKEN), /fetch failed/);

    const contract = createStellarAdapter(fakeClient({}));
    assert.equal(await contract.canReceive!(TREASURY, TOKEN), true, "contracts need no trustline");
  });

  it("returns a balance as a bigint and the ledger it was read at", async () => {
    const adapter = createStellarAdapter(
      fakeClient({
        async readOnly(id, method) {
          assert.equal(id, TOKEN);
          assert.equal(method, "balance");
          return i128(4_000_000_000n);
        },
      })
    );
    assert.deepEqual(await adapter.getBalance(TREASURY, TOKEN), { raw: 4_000_000_000n, blockNumber: 500 });
  });

  it("turns a transaction into its transfers, with stable indexes and the ledger time", async () => {
    const adapter = createStellarAdapter(
      fakeClient({
        async getTransaction(hash) {
          assert.equal(hash, HASH);
          return tx([
            transferEvent(TOKEN, TREASURY, alice, 400_000_000n),
            transferEvent(TOKEN, TREASURY, bob, 600_000_000n),
            otherEvent(TREASURY),
          ]);
        },
      })
    );
    const out = await adapter.resolveTransfers(HASH.toUpperCase(), TOKEN);
    assert.deepEqual(
      out.map((t) => [t.logIndex, t.from, t.to, t.value]),
      [
        [0, TREASURY, alice, 400_000_000n],
        [1, TREASURY, bob, 600_000_000n],
      ]
    );
    assert.equal(out[0].txHash, HASH, "hash is stored lowercase");
    assert.equal(out[0].blockNumber, 6003093);
    assert.equal(out[0].timestamp?.toISOString(), when.toISOString());
  });

  it("ignores transfers of other tokens", async () => {
    const adapter = createStellarAdapter(
      fakeClient({
        async getTransaction() {
          return tx([transferEvent(OTHER, TREASURY, alice, 5n), transferEvent(TOKEN, TREASURY, bob, 7n)]);
        },
      })
    );
    const out = await adapter.resolveTransfers(HASH, TOKEN);
    assert.equal(out.length, 1);
    assert.equal(out[0].value, 7n);
    assert.equal(out[0].logIndex, 1, "index counts every event, not only the matching ones");
  });

  it("reads the amount out of the map a muxed recipient produces", async () => {
    const data = nativeToScVal({ amount: 9n, to_muxed_id: 1n }, { type: { amount: ["symbol", "i128"], to_muxed_id: ["symbol", "u64"] } });
    const adapter = createStellarAdapter(
      fakeClient({
        async getTransaction() {
          return tx([{ ...transferEvent(TOKEN, TREASURY, alice, 0n), data }]);
        },
      })
    );
    assert.equal((await adapter.resolveTransfers(HASH, TOKEN))[0].value, 9n);
  });

  it("returns nothing for a failed, missing or malformed transaction", async () => {
    const failed = createStellarAdapter(
      fakeClient({ getTransaction: async () => tx([transferEvent(TOKEN, TREASURY, alice, 1n)], false) })
    );
    assert.deepEqual(await failed.resolveTransfers(HASH, TOKEN), []);

    let asked = false;
    const missing = createStellarAdapter(
      fakeClient({
        getTransaction: async () => {
          asked = true;
          return null;
        },
      })
    );
    assert.deepEqual(await missing.resolveTransfers(HASH, TOKEN), []);
    assert.equal(asked, true);

    asked = false;
    assert.deepEqual(await missing.resolveTransfers(`0x${HASH}`, TOKEN), [], "an evm style hash is not a Stellar hash");
    assert.deepEqual(await missing.resolveTransfers("nope", TOKEN), []);
    assert.equal(asked, false, "malformed hashes never reach the network");
  });
});

describe("stellar signed messages", () => {
  const MESSAGE = "dizburza.test wants you to sign in with your Stellar account:\nNonce: 1";

  it("accept the account that signed", () => {
    const kp = Keypair.random();
    assert.equal(verifyStellarMessage(MESSAGE, signStellarMessage(kp, MESSAGE), kp.publicKey()), true);
  });

  it("refuse another account, another message, and a tampered signature", () => {
    const kp = Keypair.random();
    const sig = signStellarMessage(kp, MESSAGE);
    assert.equal(verifyStellarMessage(MESSAGE, sig, Keypair.random().publicKey()), false);
    assert.equal(verifyStellarMessage(`${MESSAGE} `, sig, kp.publicKey()), false);

    const bytes = Buffer.from(sig, "base64");
    bytes[0] ^= 1;
    assert.equal(verifyStellarMessage(MESSAGE, bytes.toString("base64"), kp.publicKey()), false);
  });

  it("refuse malformed signatures and addresses instead of throwing", () => {
    const kp = Keypair.random();
    const sig = signStellarMessage(kp, MESSAGE);
    assert.equal(verifyStellarMessage(MESSAGE, "", kp.publicKey()), false);
    assert.equal(verifyStellarMessage(MESSAGE, "not base64!", kp.publicKey()), false);
    assert.equal(verifyStellarMessage(MESSAGE, sig, "GNOTANADDRESS"), false);
    assert.equal(verifyStellarMessage(MESSAGE, sig, ethers.Wallet.createRandom().address), false);
  });

  it("do not vouch for a contract account", () => {
    const kp = Keypair.random();
    assert.equal(verifyStellarMessage(MESSAGE, signStellarMessage(kp, MESSAGE), TOKEN), false);
  });

  it("are exactly the SEP-53 construction: SHA-256 of the fixed prefix and the message, signed with Ed25519", () => {
    const kp = Keypair.random();
    const digest = createHash("sha256")
      .update(Buffer.concat([Buffer.from("Stellar Signed Message:\n"), Buffer.from(MESSAGE)]))
      .digest();
    const spelledOut = Buffer.from(kp.sign(digest)).toString("base64");
    assert.equal(signStellarMessage(kp, MESSAGE), spelledOut);
    assert.equal(verifyStellarMessage(MESSAGE, spelledOut, kp.publicKey()), true);
  });

  it("are not the same bytes as a bare hash of the message, so they cannot double as a transaction signature", () => {
    const kp = Keypair.random();
    const bare = Buffer.from(kp.sign(Buffer.from(MESSAGE))).toString("base64");
    assert.equal(verifyStellarMessage(MESSAGE, bare, kp.publicKey()), false);
  });
});

const recorder = (): { adapter: ChainAdapter; verified: string[][] } => {
  const verified: string[][] = [];
  return {
    verified,
    adapter: {
      kind: "evm",
      async verifySignature(m, s, a) {
        verified.push([m, s, a]);
        return true;
      },
      async getTokenInfo() {
        return { symbol: "TST", name: null, decimals: 6 };
      },
      async getBalance() {
        return { raw: 0n };
      },
      async resolveTransfers() {
        return [];
      },
    },
  };
};

describe("the chain registry", () => {
  it("hands sign-in verification to whichever adapter is active", async () => {
    const { adapter, verified } = recorder();
    useChain(adapter);
    assert.equal(await CryptoUtil.verifySignature("m", "s", "a"), true);
    assert.deepEqual(verified, [["m", "s", "a"]]);
    assert.equal(await chain(), adapter);
  });

  it("builds the sign-in text for the active chain without lowercasing a Stellar address", () => {
    const text = CryptoUtil.generateAuthMessage(alice, "n", new Date(0), "dizburza.test");
    assert.match(text, /Ethereum account/, "evm is the default and its text is unchanged");

    const env = ENV as { CHAIN_KIND: string };
    env.CHAIN_KIND = "stellar";
    try {
      const stellar = CryptoUtil.generateAuthMessage(alice, "n", new Date(0), "dizburza.test");
      assert.match(stellar, /Stellar account/);
      assert.ok(stellar.includes(alice), "the address survives intact");
    } finally {
      env.CHAIN_KIND = "evm";
    }
  });
});

describe("indexing a transaction through the adapter", () => {
  const fake = (transfers: ChainTransfer[]): ChainAdapter => ({
    ...recorder().adapter,
    async resolveTransfers() {
      return transfers;
    },
  });

  it("records what the adapter resolved, with its own timestamp and fee", async () => {
    const hash = `0x${"cd".repeat(32)}`;
    const from = ethers.Wallet.createRandom().address;
    const to = ethers.Wallet.createRandom().address;
    const stamped = new Date("2026-01-02T03:04:05Z");
    useChain(
      fake([
        { txHash: hash, logIndex: 0, blockNumber: 77, from, to, value: 123n, timestamp: stamped, fee: "9", gasUsed: "3" },
      ])
    );
    try {
      const saved = await IndexerService.indexTransactionByHash(hash);
      assert.equal(saved.length, 1);
      const [row] = await sql`select * from transactions where tx_hash = ${hash}`;
      assert.equal(row.from_address, from.toLowerCase());
      assert.equal(row.amount, "123");
      assert.equal(new Date(row.timestamp).toISOString(), stamped.toISOString(), "not the time of insertion");
      assert.equal(row.fee, "9");
    } finally {
      await sql`delete from transactions where tx_hash = ${hash}`;
    }
  });

  it("works with Stellar shaped data end to end: bare hash, 56 character addresses", async () => {
    const hash = "ef".repeat(32);
    const stamped = new Date("2026-11-30T11:45:10Z");
    const env = ENV as { CHAIN_KIND: string };
    env.CHAIN_KIND = "stellar";
    useChain(
      fake([{ txHash: hash, logIndex: 4, blockNumber: 6003093, from: TREASURY, to: alice, value: 400_000_000n, timestamp: stamped }])
    );
    try {
      const saved = await IndexerService.indexTransactionByHash(hash);
      assert.equal(saved.length, 1);
      const [row] = await sql`select * from transactions where tx_hash = ${hash}`;
      assert.equal(row.from_address, TREASURY, "kept in upper case, still a valid address");
      assert.equal(row.to_address, alice);
      assert.equal(row.from_address.length, 56);
      assert.equal(row.log_index, 4);
      assert.equal(new Date(row.timestamp).toISOString(), stamped.toISOString());
    } finally {
      env.CHAIN_KIND = "evm";
      await sql`delete from transactions where tx_hash = ${hash}`;
      await sql`delete from balances where address in (${TREASURY}, ${alice})`;
    }
  });

  it("is idempotent: the same transaction indexed twice is one row", async () => {
    const hash = `0x${"12".repeat(32)}`;
    const from = ethers.Wallet.createRandom().address;
    const to = ethers.Wallet.createRandom().address;
    useChain(fake([{ txHash: hash, logIndex: 0, blockNumber: 1, from, to, value: 5n }]));
    try {
      await IndexerService.indexTransactionByHash(hash);
      await IndexerService.indexTransactionByHash(hash);
      const rows = await sql`select 1 from transactions where tx_hash = ${hash}`;
      assert.equal(rows.length, 1);
    } finally {
      await sql`delete from transactions where tx_hash = ${hash}`;
    }
  });

  it("keeps asking until a freshly submitted transaction is in a ledger", async () => {
    const hash = `0x${"34".repeat(32)}`;
    const from = ethers.Wallet.createRandom().address;
    const to = ethers.Wallet.createRandom().address;
    let asks = 0;
    useChain({
      ...recorder().adapter,
      async resolveTransfers() {
        asks += 1;
        return asks < 3 ? [] : [{ txHash: hash, logIndex: 0, blockNumber: 1, from, to, value: 7n }];
      },
    });
    try {
      assert.equal(await IndexerService.indexWhenMined(hash, 5, 1), 1);
      assert.equal(asks, 3);
      useChain({ ...recorder().adapter, async resolveTransfers() { return []; } });
      assert.equal(await IndexerService.indexWhenMined(`0x${"56".repeat(32)}`, 2, 1), 0, "gives up quietly");
    } finally {
      await sql`delete from transactions where tx_hash = ${hash}`;
    }
  });

  it("refuses a hash that is not valid for the active chain without asking the adapter", async () => {
    let asked = false;
    useChain({
      ...recorder().adapter,
      async resolveTransfers() {
        asked = true;
        return [];
      },
    });
    assert.deepEqual(await IndexerService.indexTransactionByHash("ab".repeat(32)), [], "bare hex is not an evm hash");
    assert.equal(asked, false);
  });
});

// A reminder of what the fake events are made of, so a failure here is not
// mistaken for a failure in the adapter.
describe("fixtures", () => {
  it("are real ScVals", () => {
    assert.ok(addr(alice) instanceof xdr.ScVal);
    assert.ok(i128(1n) instanceof xdr.ScVal);
  });
});
