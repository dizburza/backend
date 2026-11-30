import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { Account, Keypair, MuxedAccount, StrKey } from "@stellar/stellar-sdk";
import { ethers } from "ethers";
import { server, sql } from "./helpers/harness.js";
import {
  ADDRESS_MAX_LENGTH,
  isValidAddress,
  isValidSignatureFormat,
  normalizeAddress,
  sameAddress,
} from "../src/chains/address.js";
import { ENV } from "../src/config/environment.js";

/**
 * An address is a person's balance and pay history, so the form it is stored in
 * decides whether a lookup finds them. On evm that form is lowercase. A Stellar
 * strkey is case sensitive base32, so lowercasing one does not just change it,
 * it makes it invalid. These tests pin both rules, and that the column is wide
 * enough for the longer chain.
 */

after(async () => {
  await (await server()).close();
  await sql.end();
});

const evmAddress = () => ethers.Wallet.createRandom().address;
const stellarAccount = () => Keypair.random().publicKey();
const stellarContract = () => StrKey.encodeContract(Buffer.alloc(32, 7));

describe("evm addresses", () => {
  it("validate in any case and reject garbage", () => {
    const a = evmAddress();
    assert.equal(isValidAddress(a, "evm"), true);
    assert.equal(isValidAddress(a.toLowerCase(), "evm"), true);
    assert.equal(isValidAddress("0x1234", "evm"), false);
    assert.equal(isValidAddress("", "evm"), false);
    assert.equal(isValidAddress(stellarAccount(), "evm"), false);
  });

  it("normalise to lowercase", () => {
    const a = evmAddress();
    assert.equal(normalizeAddress(a, "evm"), a.toLowerCase());
    assert.equal(normalizeAddress(a.toLowerCase(), "evm"), a.toLowerCase());
  });
});

describe("stellar addresses", () => {
  it("accept accounts and contracts", () => {
    assert.equal(isValidAddress(stellarAccount(), "stellar"), true);
    assert.equal(isValidAddress(stellarContract(), "stellar"), true);
  });

  it("reject a lowercased strkey, which is what the old code would have stored", () => {
    const a = stellarAccount();
    assert.equal(isValidAddress(a.toLowerCase(), "stellar"), false);
  });

  it("normalise to upper case, which restores a lowercased one", () => {
    const a = stellarAccount();
    assert.equal(normalizeAddress(a, "stellar"), a);
    assert.equal(normalizeAddress(a.toLowerCase(), "stellar"), a);
    assert.equal(isValidAddress(normalizeAddress(a.toLowerCase(), "stellar"), "stellar"), true);
  });

  it("reject evm addresses, muxed addresses and garbage", () => {
    assert.equal(isValidAddress(evmAddress(), "stellar"), false);
    const muxed = new MuxedAccount(new Account(stellarAccount(), "0"), "1").accountId();
    assert.ok(muxed.startsWith("M"));
    assert.equal(isValidAddress(muxed, "stellar"), false);
    assert.equal(isValidAddress("G123", "stellar"), false);
    assert.equal(isValidAddress("", "stellar"), false);
  });

  it("fit the column", () => {
    assert.equal(stellarAccount().length, 56);
    assert.equal(stellarContract().length, 56);
    assert.ok(stellarAccount().length <= ADDRESS_MAX_LENGTH);
  });
});

describe("normalizeAddress and sameAddress", () => {
  it("pass a missing value through", () => {
    assert.equal(normalizeAddress(undefined), undefined);
    assert.equal(normalizeAddress(null), undefined);
  });

  it("do not match two missing values", () => {
    assert.equal(sameAddress(undefined, undefined), false);
    assert.equal(sameAddress(null, evmAddress()), false);
  });

  it("match one address spelled two ways", () => {
    const a = evmAddress();
    assert.equal(sameAddress(a, a.toLowerCase()), true);
    assert.equal(sameAddress(a, evmAddress()), false);
  });
});

describe("the active chain", () => {
  it("is evm unless configured, so nothing changes for the current deployment", () => {
    assert.equal(ENV.CHAIN_KIND, "evm");
  });

  it("stops the process on an unknown kind instead of falling back to evm", () => {
    const env = ENV as { CHAIN_KIND: string };
    const before = env.CHAIN_KIND;
    env.CHAIN_KIND = "solana";
    try {
      assert.throws(() => isValidAddress(evmAddress()), /CHAIN_KIND must be one of/);
    } finally {
      env.CHAIN_KIND = before;
    }
  });
});

describe("the schema", () => {
  it("has no address column left at the old width", async () => {
    const stale = await sql`
      select table_name, column_name
      from information_schema.columns
      where table_schema = 'public'
        and data_type = 'character varying'
        and character_maximum_length = 42
    `;
    assert.deepEqual(
      stale.map((r) => `${r.table_name}.${r.column_name}`),
      []
    );
  });

  it("holds a Stellar address in a keyed column", async () => {
    const [col] = await sql`
      select character_maximum_length as len
      from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'wallet_address'
    `;
    assert.equal(Number(col.len), ADDRESS_MAX_LENGTH);
  });
});

describe("sign-in signature format", () => {
  const ed25519 = Buffer.alloc(64, 7).toString("base64");

  it("takes a base64 Ed25519 signature on Stellar and refuses hex", () => {
    assert.equal(isValidSignatureFormat(ed25519, "stellar"), true);
    assert.equal(isValidSignatureFormat("0x" + "ab".repeat(65), "stellar"), false);
    assert.equal(isValidSignatureFormat(ed25519.slice(0, 80), "stellar"), false);
    assert.equal(isValidSignatureFormat(undefined, "stellar"), false);
  });

  it("keeps hex on evm, including a long wrapped smart account signature", () => {
    assert.equal(isValidSignatureFormat("0x" + "ab".repeat(65), "evm"), true);
    assert.equal(isValidSignatureFormat("0x" + "ab".repeat(500), "evm"), true);
    assert.equal(isValidSignatureFormat(ed25519, "evm"), false);
  });
});
