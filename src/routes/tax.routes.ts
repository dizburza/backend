import { Router } from "express";
import { body, param } from "express-validator";
import { TaxController } from "../controllers/tax.controller.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import {
  requireOrganizationSigner,
  requireTaxLineSigner,
} from "../middlewares/membership.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import { ValidationUtil } from "../utils/validation.util.js";

const router = Router();

/**
 * A tax line pairs a salary with a name and a wallet address, which is exactly
 * the mapping the directory rate limit exists to protect. Everything here needs
 * a session, and each route is scoped to the person or the employer.
 */

router.get("/me", authenticate, TaxController.myLines);

router.get("/me/statement.pdf", authenticate, TaxController.myStatement);

router.get(
  "/lines/:lineId/receipt.pdf",
  authenticate,
  validate([param("lineId").isUUID().withMessage("Invalid tax line ID")]),
  TaxController.receipt
);

// A batch belongs to an organization, so the signer check reads the path rather
// than the batch, and a batch from another organization simply is not found.
router.get(
  "/organizations/:organizationId/batches/:batchId",
  authenticate,
  validate([
    param("organizationId").isUUID().withMessage("Invalid organization ID"),
    param("batchId").isUUID().withMessage("Invalid batch ID"),
  ]),
  requireOrganizationSigner,
  TaxController.linesForBatch
);

// What would be withheld if these people were paid now. Computes nothing
// durable, but it pairs salaries with addresses, so it is a signer's to read.
router.post(
  "/organizations/:organizationId/preview",
  authenticate,
  validate([
    param("organizationId").isUUID().withMessage("Invalid organization ID"),
    body("addresses").isArray({ min: 1, max: 500 }).withMessage("addresses must be a non-empty array"),
    body("addresses.*").custom(ValidationUtil.isValidAddress).withMessage("Invalid wallet address"),
  ]),
  requireOrganizationSigner,
  TaxController.preview
);

// Records that this line's PAYE was sent to the state authority off platform.
// No transaction happens here, on chain or otherwise.
router.post(
  "/lines/:lineId/remit",
  authenticate,
  validate([
    param("lineId").isUUID().withMessage("Invalid tax line ID"),
    body("reference")
      .isString()
      .trim()
      .isLength({ min: 1, max: 200 })
      .withMessage("reference is required"),
  ]),
  requireTaxLineSigner,
  TaxController.remit
);

export default router;
