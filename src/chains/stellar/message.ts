import { createHash } from "node:crypto";
import { Keypair, StrKey } from "@stellar/stellar-sdk";

// The prefix keeps a signed message from ever being valid as a transaction
// signature, so a sign-in signature cannot be replayed to move funds.
const PREFIX = "Stellar Signed Message:\n";

// 64 bytes encode to 88 base64 characters ending in two padding signs.
const BASE64_SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;

/**
 * SHA-256 over the prefix and the message, which is what is signed.
 *
 * This follows the signed-message scheme wallets such as Freighter implement
 * (SEP-53), taken from SDK and wallet documentation. It has not yet been
 * checked against a signature from a real wallet.
 */
export function stellarMessageHash(message: string): Buffer {
  return createHash("sha256")
    .update(Buffer.concat([Buffer.from(PREFIX, "utf8"), Buffer.from(message, "utf8")]))
    .digest();
}

/**
 * True only if the account `address` signed `message`. `signature` is base64.
 *
 * Only plain accounts (G addresses) verify. A contract account would need its
 * own `__check_auth` run on chain, which sign-in does not do yet, so those fail
 * closed instead of being waved through.
 */
export function verifyStellarMessage(
  message: string,
  signature: string,
  address: string
): boolean {
  if (!StrKey.isValidEd25519PublicKey(address)) return false;
  if (!BASE64_SIGNATURE.test(signature)) return false;

  try {
    return Keypair.fromPublicKey(address).verify(
      stellarMessageHash(message),
      Buffer.from(signature, "base64")
    );
  } catch {
    return false;
  }
}

/** Counterpart of `verifyStellarMessage`, for tests and scripts. */
export function signStellarMessage(keypair: Keypair, message: string): string {
  return Buffer.from(keypair.sign(stellarMessageHash(message))).toString("base64");
}
