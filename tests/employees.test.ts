import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";
import { organization, server, sql } from "./helpers/harness.js";
import { Keypair } from "@stellar/stellar-sdk";
import { ENV } from "../src/config/environment.js";
import { PayrollService } from "../src/services/payroll.service.js";
import { EmployeeInviteService } from "../src/services/employee-invite.service.js";

after(async () => {
  await (await server()).close();
  await sql.end();
});

const person = (n: number, walletAddress?: string) => ({
  surname: `Staff${n}`,
  firstname: "Test",
  email: `staff${n}-${Date.now()}@example.test`,
  jobRole: "Engineer",
  salary: "250000",
  walletAddress,
});

describe("adding staff with a known wallet", () => {
  it("makes them a joined employee at that address and sends no invitation", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });
    const wallet = ethers.Wallet.createRandom().address;

    const results = await EmployeeInviteService.seed(org.id, [person(1, wallet)], owner);

    assert.equal(results.added, 1);
    assert.equal(results.invitesSent, false, "nothing to claim, so nothing is mailed");
    const [row] = await sql`
      select address, status from organization_members
      where organization_id = ${org.id} and role = 'employee'`;
    assert.equal(row.address, wallet.toLowerCase());
    assert.equal(row.status, "joined");
  });

  it("still seeds a row with no wallet as an invitation waiting to be claimed", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });

    const results = await EmployeeInviteService.review(org.id, [person(2)]);

    assert.equal(results.added, 1);
    assert.equal(results.details[0].walletAddress, "");
  });

  it("reports a malformed wallet against its own row", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });

    const results = await EmployeeInviteService.review(org.id, [person(3, "not-a-wallet")]);

    assert.equal(results.failed, 1);
    assert.equal(results.details[0].message, "Not a valid wallet address");
  });

  it("reads a wallet column from an uploaded file in any position", () => {
    const wallet = ethers.Wallet.createRandom().address;
    const rows = EmployeeInviteService.parseCsv(
      `wallet,surname,firstname,email,jobRole,salary\n${wallet},Eze,Chi,chi@example.test,PM,100`
    );
    assert.equal(rows[0].walletAddress, wallet);
    assert.equal(rows[0].surname, "Eze");
  });

  it("shows the entered name on the roster before the person has an account", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });
    const wallet = ethers.Wallet.createRandom().address;

    await EmployeeInviteService.seed(org.id, [person(4, wallet)], owner);
    const { employees } = await PayrollService.getOrganizationEmployees(org.id);

    assert.equal(employees[0].firstname, "Test");
    assert.equal(employees[0].surname, "Staff4");
  });

  it("records a batch for staff who have no user account, whatever id the browser sent", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });
    const wallet = ethers.Wallet.createRandom().address;
    await EmployeeInviteService.seed(org.id, [person(5, wallet)], owner);
    const [member] = await sql`
      select id from organization_members where organization_id = ${org.id} and role = 'employee'`;

    const batch = await PayrollService.recordBatchCreation({
      batchName: `b-${Date.now()}`,
      organizationId: org.id,
      organizationAddress: org.treasury,
      creatorAddress: owner,
      recipients: [
        { userId: member.id, walletAddress: wallet, amount: "1000", employeeName: "Test Staff5" },
      ],
    });

    assert.equal(batch.recipients.length, 1);
    assert.equal(batch.recipients[0].userId, null);
  });

  it("lists recorded batches in the shape the payroll page reads", async () => {
    const owner = ethers.Wallet.createRandom().address.toLowerCase();
    const org = await organization({ owner });
    const wallet = ethers.Wallet.createRandom().address;

    await PayrollService.recordBatchCreation({
      batchName: `list-${Date.now()}`,
      organizationId: org.id,
      organizationAddress: org.treasury,
      creatorAddress: owner,
      recipients: [{ walletAddress: wallet, amount: "1000", employeeName: "Test Staff6" }],
    });
    const overview = await PayrollService.getBatchesOverview(org.id);

    assert.equal(overview.totalBatches, 1);
    assert.equal(overview.batches.length, 1);
    assert.equal(overview.stats.pending, 1);
    assert.equal(overview.organization.slug, org.slug);
  });

  it("counts the creator's approval on Stellar, so a quorum of one is already met", async () => {
    const env = ENV as { CHAIN_KIND: string };
    const before = env.CHAIN_KIND;
    env.CHAIN_KIND = "stellar";
    try {
      const owner = Keypair.random().publicKey();
      const org = await organization({ owner, quorum: 1 });
      const wallet = Keypair.random().publicKey();

      const batch = await PayrollService.recordBatchCreation({
        batchName: `auto-${Date.now()}`,
        organizationId: org.id,
        organizationAddress: org.treasury,
        creatorAddress: owner,
        recipients: [{ walletAddress: wallet, amount: "1000", employeeName: "Test Staff7" }],
      });

      assert.equal(batch.approvalCount, 1);
      assert.equal(batch.status, "approved");
    } finally {
      env.CHAIN_KIND = before;
    }
  });
});
