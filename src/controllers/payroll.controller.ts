import { Request, Response } from "express";
import { IndexerService } from "../services/indexer.service.js";
import { PayrollService } from "../services/payroll.service.js";
import { ApiResponse } from "../utils/response.util.js";
import { asyncHandler } from "../middlewares/errorHandler.middleware.js";

export class PayrollController {
  /**
   * POST /api/payroll/batches
   * Record batch creation after frontend calls smart contract
   */
  static readonly recordBatchCreation = asyncHandler(
    async (req: Request, res: Response) => {
      const {
        batchName,
        organizationId,
        organizationAddress,
        creatorAddress,
        recipients,
        proposalId,
      } = req.body;

      const batch = await PayrollService.recordBatchCreation({
        batchName,
        organizationId,
        organizationAddress,
        creatorAddress,
        recipients,
        proposalId: proposalId ?? null,
      });

      ApiResponse.created(res, batch, "Batch payroll recorded successfully");
    }
  );

  /**
   * POST /api/payroll/batches/:batchName/approve
   * Record approval after frontend calls smart contract
   */
  static readonly recordBatchApproval = asyncHandler(
    async (req: Request, res: Response) => {
      const { batchName } = req.params as any;
      const batchNameParam = Array.isArray(batchName) ? batchName[0] : batchName;
      const { signerAddress, signerName } = req.body;

      const batch = await PayrollService.recordBatchApproval(
        batchNameParam,
        signerAddress,
        signerName
      );

      ApiResponse.success(res, batch, "Batch approval recorded successfully");
    }
  );

  /**
   * POST /api/payroll/batches/:batchName/revoke
   * Record approval revocation after frontend calls smart contract
   */
  static readonly recordBatchApprovalRevocation = asyncHandler(
    async (req: Request, res: Response) => {
      const { batchName } = req.params as any;
      const batchNameParam = Array.isArray(batchName) ? batchName[0] : batchName;
      const { signerAddress } = req.body;

      const batch = await PayrollService.recordBatchApprovalRevocation(
        batchNameParam,
        signerAddress
      );

      ApiResponse.success(res, batch, "Batch approval revoked successfully");
    }
  );

  /**
   * POST /api/payroll/batches/:batchName/execute
   * Record execution after frontend calls smart contract
   */
  static readonly recordBatchExecution = asyncHandler(
    async (req: Request, res: Response) => {
      const { batchName } = req.params as any;
      const batchNameParam = Array.isArray(batchName) ? batchName[0] : batchName;
      const { executorAddress, txHash } = req.body;

      const batch = await PayrollService.recordBatchExecution(
        batchNameParam,
        executorAddress,
        txHash
      );

      // The browser reports a hash it has only submitted. Resolving it here is
      // what refreshes balances and history for everyone it paid.
      void IndexerService.indexWhenMined(txHash);

      ApiResponse.success(res, batch, "Batch execution recorded successfully");
    }
  );

  /**
   * GET /api/payroll/organizations/:id/batches
   * Get batches from database
   */
  /** POST /api/payroll/organizations/:organizationId/recipient-check */
  static readonly checkRecipients = asyncHandler(async (req: Request, res: Response) => {
    const { organizationId } = req.params as any;
    const notReady = await PayrollService.recipientsNotReady(organizationId, req.body.addresses);
    ApiResponse.success(res, { notReady });
  });

  /** GET /api/payroll/batches/:batchName/readiness */
  static readonly batchReadiness = asyncHandler(async (req: Request, res: Response) => {
    const { batchName } = req.params as any;
    const notReady = await PayrollService.recipientsNotReadyForBatch(batchName);
    ApiResponse.success(res, { notReady });
  });

  static readonly getBatches = asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params as any;
    const idParam = Array.isArray(id) ? id[0] : id;
    const { status } = req.query;

    const overview = await PayrollService.getBatchesOverview(idParam, status as string | undefined);

    ApiResponse.success(res, overview);
  });

  /**
   * GET /api/payroll/batches/:batchName
   * Get single batch details
   */
  static readonly getBatchByName = asyncHandler(async (req: Request, res: Response) => {
    const { batchName } = req.params as any;
    const batchNameParam = Array.isArray(batchName) ? batchName[0] : batchName;

    const batch = await PayrollService.getBatchByName(batchNameParam);

    if (!batch) {
      ApiResponse.error(res, "Batch not found", 404);
      return;
    }

    ApiResponse.success(res, batch);
  });

  /**
   * POST /api/payroll/batches/:batchName/cancel
   * Record cancellation after frontend calls smart contract
   */
  static readonly recordBatchCancellation = asyncHandler(
    async (req: Request, res: Response) => {
      const { batchName } = req.params as any;
      const batchNameParam = Array.isArray(batchName) ? batchName[0] : batchName;

      const batch = await PayrollService.recordBatchCancellation(batchNameParam);

      ApiResponse.success(
        res,
        batch,
        "Batch cancellation recorded successfully"
      );
    }
  );
}
