import { StrKey } from "@stellar/stellar-sdk";
import { ethers } from "ethers";
import { ENV } from "../config/environment.js";

export type ChainKind = "evm" | "stellar";

/**
 * Widest address any supported chain produces. A Stellar strkey is 56
 * characters, an EVM address 42. The schema column is sized from this.
 */
export const ADDRESS_MAX_LENGTH = 56;

const KINDS: readonly ChainKind[] = ["evm", "stellar"];

// A typo here would otherwise fall through to evm and lowercase every Stellar
// address in the database, so an unknown value stops the process instead.
export function activeChainKind(): ChainKind {
  const kind = ENV.CHAIN_KIND as ChainKind;
  if (!KINDS.includes(kind)) {
    throw new Error(`CHAIN_KIND must be one of ${KINDS.join(", ")}, got "${ENV.CHAIN_KIND}"`);
  }
  return kind;
}

/** Strict check. Use it on input from outside, never to canonicalise. */
export function isValidAddress(address: string, kind: ChainKind = activeChainKind()): boolean {
  if (typeof address !== "string") return false;
  if (kind === "stellar") {
    // G is an account, C is a contract. Muxed M addresses are not accepted.
    return StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address);
  }
  return ethers.isAddress(address);
}

/**
 * The form an address is stored and compared in. It does not validate, so it is
 * safe on a value that is only being looked up, as the old `toLowerCase()` was.
 *
 * evm stores lowercase. A Stellar strkey is case sensitive base32 and only valid
 * in upper case, so lowercasing one corrupts it.
 */
export function normalizeAddress(address: string, kind?: ChainKind): string;
export function normalizeAddress(
  address: string | null | undefined,
  kind?: ChainKind
): string | undefined;
export function normalizeAddress(
  address: string | null | undefined,
  kind: ChainKind = activeChainKind()
): string | undefined {
  if (address === null || address === undefined) return undefined;
  return kind === "stellar" ? address.toUpperCase() : address.toLowerCase();
}

/**
 * Transaction hashes are 32 bytes on both chains. evm writes them with a 0x
 * prefix, Stellar as bare hex. Like addresses, the answer depends only on the
 * chain kind, so it lives here and not on the adapter.
 */
export function isValidTxHash(hash: string, kind: ChainKind = activeChainKind()): boolean {
  if (typeof hash !== "string") return false;
  return kind === "stellar" ? /^[0-9a-fA-F]{64}$/.test(hash) : /^0x[0-9a-fA-F]{64}$/.test(hash);
}

/**
 * The shape of a sign-in signature, checked before anything is verified. A
 * wallet on evm gives hex, which may be long when a smart account wraps it. An
 * Ed25519 signature is 64 bytes, which is 88 characters of base64.
 */
export function isValidSignatureFormat(signature: unknown, kind: ChainKind = activeChainKind()): boolean {
  if (typeof signature !== "string") return false;
  return kind === "stellar" ? /^[A-Za-z0-9+/]{86}==$/.test(signature) : /^0x[0-9a-fA-F]+$/.test(signature);
}

/** Hex is stored lowercase on both chains. */
export function normalizeTxHash(hash: string): string {
  return hash.toLowerCase();
}

/** Same address, whatever case each side arrived in. */
export function sameAddress(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const left = normalizeAddress(a);
  const right = normalizeAddress(b);
  return left !== undefined && left === right;
}
