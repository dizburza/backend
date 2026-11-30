import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db/client.js";
import { organizations } from "../db/schema.js";
import { activeChainKind, normalizeAddress } from "../chains/address.js";
import { chain } from "../chains/index.js";

export class CryptoUtil {
  /**
   * Generate unique username
   * Format: surname3_firstname3_address6
   */
  static generateUniqueUsername(
    surname: string,
    firstname: string,
    walletAddress: string
  ): string {
    const surnamePrefix = surname.toLowerCase().substring(0, 3);
    const firstnameLen = firstname.length;
    const firstnameSuffix = firstname
      .toLowerCase()
      .substring(Math.max(0, firstnameLen - 3));
    const addressPart = walletAddress.toLowerCase().substring(2, 8);

    return `${surnamePrefix}_${firstnameSuffix}_${addressPart}`;
  }

  /**
   * Generate organization slug from name
   */
  static generateSlug(name: string): string {
    return name
      .toLowerCase()
      .trim()
      .replaceAll(/[^\w\s-]/g, "")
      .replaceAll(/\s+/g, "-")
      .replaceAll(/-+/g, "-")
      .substring(0, 50);
  }

  /**
   * Check if slug is available
   */
  static async isSlugAvailable(slug: string): Promise<boolean> {
    const [existing] = await db
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.slug, slug))
      .limit(1);

    return !existing;
  }

  /**
   * Generate unique slug
   */
  static async generateUniqueSlug(name: string): Promise<string> {
    let slug = this.generateSlug(name);
    let counter = 1;

    while (!(await this.isSlugAvailable(slug))) {
      slug = `${this.generateSlug(name)}-${counter}`;
      counter++;
    }

    return slug;
  }

  /**
   * Generate organization hash
   */
  static generateOrganizationHash(data: {
    name: string;
    creatorAddress: string;
    signers: string[];
    timestamp: number;
  }): string {
    const dataString = JSON.stringify(data);
    return "0x" + crypto.createHash("sha256").update(dataString).digest("hex");
  }

  /**
   * Verify that `expectedAddress` produced this signature, on whichever chain
   * this deployment runs. How that is decided differs per chain, so it lives
   * with the adapter. Fails closed: anything unverifiable is a refusal.
   */
  static async verifySignature(
    message: string,
    signature: string,
    expectedAddress: string
  ): Promise<boolean> {
    return (await chain()).verifySignature(message, signature, expectedAddress);
  }

  /**
   * Build the exact text a wallet is asked to sign.
   *
   * The server rebuilds this from the stored challenge rather than trusting a
   * message supplied by the caller, so a captured signature cannot be replayed
   * once its nonce is consumed. The domain line binds the signature to this
   * app, so a signature harvested by another site will not verify here.
   */
  static generateAuthMessage(
    address: string,
    nonce: string,
    issuedAt: Date,
    domain: string
  ): string {
    const account = activeChainKind() === "stellar" ? "Stellar" : "Ethereum";
    return [
      `${domain} wants you to sign in with your ${account} account:`,
      normalizeAddress(address),
      "",
      "Sign this message to authenticate. It will not trigger a transaction or cost gas.",
      "",
      `Nonce: ${nonce}`,
      `Issued At: ${issuedAt.toISOString()}`,
    ].join("\n");
  }
}
