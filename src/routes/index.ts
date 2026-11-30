import { Router } from "express";
import authRoutes from "./auth.routes.js";
import walletRoutes from "./wallet.routes.js";
import transactionRoutes from "./transaction.routes.js";
import organizationRoutes from "./organization.routes.js";
import payrollRoutes from "./payroll.routes.js";
import proposalRoutes from "./proposal.routes.js";
import taxRoutes from "./tax.routes.js";
import cashLinkRoutes from "./cashlink.routes.js";
import inviteRoutes from "./invite.routes.js";
import userRoutes from "./user.routes.js";
import webhookRoutes from "./webhooks.routes.js";
import balanceRoutes from "./realtime.routes.js";
import eventRoutes from "./events.routes.js";
import { TokenService } from "../services/token.service.js";
import { authenticate } from "../middlewares/auth.middleware.js";
import { chain } from "../chains/index.js";

const router = Router();

/**
 * The token this deployment pays in. Public and unauthenticated: it is the same
 * for everyone and the browser needs its decimals to build a contract call.
 */
router.get("/token", async (_req, res, next) => {
  try {
    const token = await TokenService.getDefault();
    res.json({
      success: true,
      data: {
        address: token.address,
        symbol: token.symbol,
        name: token.name,
        decimals: token.decimals,
        logoUrl: token.logoUrl,
        chainId: token.chainId,
      },
    });
  } catch (error) {
    next(error);
  }
});

/**
 * Whether the signed-in account can receive the payroll token yet. On Stellar
 * that needs a trustline the account adds itself. Always true where it does not.
 */
router.get("/token/setup", authenticate, async (req, res, next) => {
  try {
    const adapter = await chain();
    const token = await TokenService.getDefault();
    const ready = adapter.canReceive
      ? await adapter.canReceive(req.walletAddress as string, token.address)
      : true;
    res.json({ success: true, data: { ready } });
  } catch (error) {
    next(error);
  }
});

// Health check
router.get("/health", (_req, res) => {
  res.json({
    success: true,
    message: "Server is running",
    timestamp: new Date().toISOString(),
  });
});

// Mount routes
router.use("/auth", authRoutes);
router.use("/wallet", walletRoutes);
router.use("/transactions", transactionRoutes);
router.use("/organizations", organizationRoutes);
router.use("/payroll", payrollRoutes);
router.use("/proposals", proposalRoutes);
router.use("/tax", taxRoutes);
router.use("/cashlinks", cashLinkRoutes);
router.use("/invites", inviteRoutes);

router.use("/users", userRoutes);
router.use("/webhooks", webhookRoutes);
router.use("/balances", balanceRoutes);
router.use("/events", eventRoutes);

export default router;