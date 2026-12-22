import { Router } from "express";
import { requireWorkspaceCapability, resolveWorkspaceContext } from "../../shared/middleware/workspace-context.js";
import {
	cancelInvestigation,
	cancelMinimization,
	compareExecutionRuns,
	exportInvestigationCapsule,
	exportReproCapsule,
	getInvestigation,
	getMinimization,
	getExecutionReceipt,
	importReproCapsule,
	startInvestigation,
	startMinimization,
} from "./execution-intelligence.controller.js";

export const executionIntelligenceRouter = Router();
// These send requests again, so they need the same rights as a normal send.
const startsWork = [resolveWorkspaceContext, requireWorkspaceCapability("execute")];

executionIntelligenceRouter.get("/receipts/:executionId", getExecutionReceipt);
executionIntelligenceRouter.post("/comparisons", compareExecutionRuns);
executionIntelligenceRouter.post("/capsules/export", exportReproCapsule);
executionIntelligenceRouter.post("/capsules/import", importReproCapsule);
executionIntelligenceRouter.post("/minimizations", ...startsWork, startMinimization);
executionIntelligenceRouter.get("/minimizations/:jobId", getMinimization);
executionIntelligenceRouter.post("/minimizations/:jobId/cancel", cancelMinimization);
executionIntelligenceRouter.post("/investigations", ...startsWork, startInvestigation);
executionIntelligenceRouter.get("/investigations/:investigationId", getInvestigation);
executionIntelligenceRouter.post("/investigations/:investigationId/cancel", cancelInvestigation);
executionIntelligenceRouter.get("/investigations/:investigationId/capsule", exportInvestigationCapsule);
