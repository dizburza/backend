import { after, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { organization, server, sql } from "./helpers/harness.js";
import { useChain, type ChainAdapter } from "../src/chains/index.js";
import { PayrollService } from "../src/services/payroll.service.js";

after(async () => {
  await (await server()).close();
  await sql.end();
});
afterEach(() => useChain(null));

const adapter = (cannotReceive: string[]): ChainAdapter => ({
  kind: "evm",
  async verifySignature() {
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
  async canReceive(account) {
    return !cannotReceive.includes(account);
  },
});

describe("who cannot be paid yet", () => {
  it("names the people whose account cannot hold the token", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const ready = ethers.Wallet.createRandom().address.toLowerCase();
    const blocked = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({
      owner,
      employees: [
        { address: ready, name: "Ready Person" },
        { address: blocked, name: "Blocked Person" },
      ],
    });
    useChain(adapter([blocked]));

    const notReady = await PayrollService.recipientsNotReady(org.id, [ready, blocked]);

    assert.deepEqual(notReady, [{ address: blocked, name: "Blocked Person" }]);
  });

  it("reads a recorded batch's recipients", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const blocked = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner, employees: [{ address: blocked, name: "Blocked Person" }] });
    useChain(adapter([blocked]));
    const batchName = `ready-${Date.now()}`;

    await PayrollService.recordBatchCreation({
      batchName,
      organizationId: org.id,
      organizationAddress: org.treasury,
      creatorAddress: owner,
      recipients: [{ walletAddress: blocked, amount: "1000", employeeName: "Blocked Person" }],
    });

    const notReady = await PayrollService.recipientsNotReadyForBatch(batchName);
    assert.equal(notReady.length, 1);
    assert.equal(notReady[0].name, "Blocked Person");
  });

  it("says nobody is blocked on a chain where anyone can receive", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });
    const { canReceive: _drop, ...plain } = adapter([]);
    useChain(plain);

    assert.deepEqual(await PayrollService.recipientsNotReady(org.id, [owner]), []);
  });
});
