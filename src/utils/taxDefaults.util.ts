import { ENV } from "../config/environment.js";

/**
 * Tax settings a new organization starts with. Read when called, not at import,
 * so a deployment's configuration is what decides and tests can change it.
 */
export function newOrganizationTaxDefaults(): {
  taxEnabled: boolean;
  defaultTaxStateCode: string | null;
} {
  const state = ENV.DEFAULT_TAX_STATE_CODE;
  return state
    ? { taxEnabled: true, defaultTaxStateCode: state }
    : { taxEnabled: false, defaultTaxStateCode: null };
}
