import { Router } from "express";
import { PayrollController } from "../controllers/payroll.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import {
  requireBatchSigner,
  requireOrganizationSigner,
} from "../middlewares/membership.middleware.js";
import {
  validate,
  ValidationRules,
} from "../middlewares/validation.middleware.js";
import { body, param } from "express-validator";
import { ValidationUtil } from "../utils/validation.util.js";

const router = Router();

// Create batch
router.post(
  "/batches",
  authenticate,
  requireOrganizationSigner,
  validate(ValidationRules.createBatch),
  PayrollController.recordBatchCreation
);

// Who among these could not receive the token yet. Pairs wallets with names,
// so it is a signer's to ask.
router.post(
  "/organizations/:organizationId/recipient-check",
  authenticate,
  validate([
    param("organizationId").isUUID().withMessage("Invalid organization ID"),
    body("addresses").isArray({ min: 1, max: 100 }).withMessage("addresses must be a non-empty array"),
    body("addresses.*").custom(ValidationUtil.isValidAddress).withMessage("Invalid wallet address"),
  ]),
  requireOrganizationSigner,
  PayrollController.checkRecipients
);

router.get(
  "/batches/:batchName/readiness",
  authenticate,
  requireBatchSigner,
  validate([param("batchName").trim().notEmpty().withMessage("Batch name is required")]),
  PayrollController.batchReadiness
);

// Approve batch
router.post(
  "/batches/:batchName/approve",
  authenticate,
  requireBatchSigner,
  validate([
    param("batchName").trim().notEmpty().withMessage("Batch name is required"),
  ]),
  PayrollController.recordBatchApproval
);

// Revoke batch approval
router.post(
  "/batches/:batchName/revoke",
  authenticate,
  requireBatchSigner,
  validate([
    param("batchName").trim().notEmpty().withMessage("Batch name is required"),
  ]),
  PayrollController.recordBatchApprovalRevocation
);

// Execute batch
router.post(
  "/batches/:batchName/execute",
  authenticate,
  requireBatchSigner,
  validate([
    param("batchName").trim().notEmpty().withMessage("Batch name is required"),
  ]),
  PayrollController.recordBatchExecution
);

// Cancel batch
router.post(
  "/batches/:batchName/cancel",
  authenticate,
  requireBatchSigner,
  validate([
    param("batchName").trim().notEmpty().withMessage("Batch name is required"),
  ]),
  PayrollController.recordBatchCancellation
);

// Get batches for organization
router.get(
  "/organizations/:id/batches",
  authenticate,
  requireOrganizationSigner,
  validate([param("id").isUUID().withMessage("Invalid organization ID")]),
  PayrollController.getBatches
);

// Get batch by name
router.get(
  "/batches/:batchName",
  authenticate,
  requireBatchSigner,
  validate([
    param("batchName").trim().notEmpty().withMessage("Batch name is required"),
  ]),
  PayrollController.getBatchByName
);

export default router;