import { Keypair, StrKey } from "@stellar/stellar-sdk";

// 64 bytes encode to 88 base64 characters ending in two padding signs.
const BASE64_SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;

/**
 * True only if the account `address` signed `message`. `signature` is base64.
 *
 * Verification is the SDK's own SEP-53 `verifyMessage`: SHA-256 over
 * "Stellar Signed Message:\n" and the message, checked as Ed25519. The prefix
 * keeps a signed message from ever being valid as a transaction signature, so a
 * sign-in signature cannot be replayed to move funds. This was checked to be
 * byte for byte what the SDK's `signMessage` produces, which is what wallets
 * such as Freighter implement.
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
    return Keypair.fromPublicKey(address).verifyMessage(message, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

/** Counterpart of `verifyStellarMessage`, for tests and scripts. */
export function signStellarMessage(keypair: Keypair, message: string): string {
  return Buffer.from(keypair.signMessage(message)).toString("base64");
}
