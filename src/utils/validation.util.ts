import { isValidAddress, isValidSignatureFormat, isValidTxHash } from "../chains/address.js";

export class ValidationUtil {
  // One parameter on purpose: express-validator hands a custom validator a
  // second argument, and it must not land in the chain-kind slot.
  static isValidAddress(address: string): boolean {
    return isValidAddress(address);
  }

  // Same single parameter, for the same reason as isValidAddress.
  static isValidTxHash(hash: string): boolean {
    return isValidTxHash(hash);
  }

  // Single parameter, for the same reason as isValidAddress.
  static isValidSignature(signature: string): boolean {
    return isValidSignatureFormat(signature);
  }

  static isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  static isValidUsername(username: string): boolean {
    const usernameRegex = /^\w{3,20}$/;
    return usernameRegex.test(username);
  }

  static isValidBatchName(batchName: string): boolean {
    const batchNameRegex = /^[a-zA-Z0-9_-]+$/;
    return batchNameRegex.test(batchName);
  }

  static isPositiveAmount(amount: string): boolean {
    try {
      const value = BigInt(amount);
      return value > BigInt(0);
    } catch {
      return false;
    }
  }
}