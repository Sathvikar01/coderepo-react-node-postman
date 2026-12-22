import express, { Router } from "express";
import { z } from "zod";
import { requireWorkspaceCapability } from "../../shared/middleware/workspace-context.js";
import { LIMITS } from "../../shared/utils/limits.js";
import { fileService } from "./file.service.js";

export const fileRouter = Router();

const checkSchema = z.object({ fileIds: z.array(z.string().regex(/^[a-f\d]{24}$/i)).max(200) }).strict();

function decodeName(value) {
	try {
		return decodeURIComponent(value ?? "");
	} catch {
		return "";
	}
}

// The body is the file itself. The name is percent-encoded, because a header cannot
// hold every character that a file name can.
fileRouter.post("/", requireWorkspaceCapability("execute"), express.raw({ type: () => true, limit: LIMITS.fileBytes }), async (request, response, next) => {
	try {
		const file = await fileService.upload({
			workspaceId: request.workspaceId,
			profileId: request.profileId,
			name: decodeName(request.get("x-file-name")),
			contentType: request.get("content-type"),
			data: Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0),
		});
		response.status(201).json({ data: file });
	} catch (error) {
		next(error);
	}
});

fileRouter.post("/check", express.json({ limit: LIMITS.jsonBodyDefault }), async (request, response, next) => {
	try {
		const { fileIds } = checkSchema.parse(request.body);
		response.json({ data: { missing: await fileService.missing(request.workspaceId, fileIds) } });
	} catch (error) {
		next(error);
	}
});
