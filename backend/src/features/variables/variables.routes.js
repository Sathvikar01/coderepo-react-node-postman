import { Router } from "express";
import { z } from "zod";
import { variablesSchema } from "../../shared/utils/schemas.js";
import { globalsService } from "./globals.service.js";
import { SESSION_SCOPES, sessionVariables } from "./session-variables.js";

export const variablesRouter = Router();

const replaceSchema = z.object({ expectedRevision: z.number().int().min(0), variables: variablesSchema }).strict();
const clearSchema = z
	.object({
		scope: z.enum(SESSION_SCOPES).optional(),
		scopeId: z
			.string()
			.regex(/^[a-f\d]{24}$/i)
			.optional(),
		key: z.string().max(64).optional(),
	})
	.strict();

const handle = (operation) => async (request, response, next) => {
	try {
		response.json({ data: await operation(request) });
	} catch (error) {
		next(error);
	}
};

variablesRouter.get("/globals", handle((request) => globalsService.get(request.workspaceScope)));
variablesRouter.put(
	"/globals",
	handle((request) => {
		const { expectedRevision, variables } = replaceSchema.parse(request.body);
		return globalsService.replace(request.workspaceScope, expectedRevision, variables);
	}),
);
// Session values belong to the caller. Nobody else in the workspace can read them.
variablesRouter.get("/session", handle((request) => sessionVariables.list(request.profileId, request.workspaceId)));
variablesRouter.post(
	"/session/clear",
	handle((request) => ({ removed: sessionVariables.clear(request.profileId, request.workspaceId, clearSchema.parse(request.body ?? {})) })),
);
