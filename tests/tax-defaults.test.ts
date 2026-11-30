import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { server, sql } from "./helpers/harness.js";
import { ENV } from "../src/config/environment.js";
import { newOrganizationTaxDefaults } from "../src/utils/taxDefaults.util.js";

after(async () => {
  await (await server()).close();
  await sql.end();
});

describe("tax settings for a new organization", () => {
  const env = ENV as { DEFAULT_TAX_STATE_CODE: string };

  it("start off when no state is configured", () => {
    const before = env.DEFAULT_TAX_STATE_CODE;
    env.DEFAULT_TAX_STATE_CODE = "";
    try {
      assert.deepEqual(newOrganizationTaxDefaults(), { taxEnabled: false, defaultTaxStateCode: null });
    } finally {
      env.DEFAULT_TAX_STATE_CODE = before;
    }
  });

  it("start on, in the configured state, when one is set", () => {
    const before = env.DEFAULT_TAX_STATE_CODE;
    env.DEFAULT_TAX_STATE_CODE = "LA";
    try {
      assert.deepEqual(newOrganizationTaxDefaults(), { taxEnabled: true, defaultTaxStateCode: "LA" });
    } finally {
      env.DEFAULT_TAX_STATE_CODE = before;
    }
  });
});
