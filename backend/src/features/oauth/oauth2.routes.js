import { Router } from "express";
import { z } from "zod";
import { AppError } from "../../shared/errors/app-error.js";
import { requireWorkspaceCapability } from "../../shared/middleware/workspace-context.js";
import { requestDefinitionSchema } from "../../shared/utils/schemas.js";
import { concreteAuth, contextSchema } from "../executions/execution.controller.js";
import { executionService } from "../executions/execution.service.js";
import { operationRegistry } from "../executions/active-registry.js";
import { PENDING_MS, oauth2Service } from "./oauth2.service.js";

export const oauthRouter = Router();
export const oauthCallbackRouter = Router();

const CALLBACK_PATH = "/api/v1/oauth2/callback";
const inputSchema = z.object({ request: requestDefinitionSchema, context: contextSchema, authOverride: concreteAuth.optional() }).strict();
const authorizeSchema = inputSchema.extend({
	redirectUri: z.url().refine((value) => {
		const url = new URL(value);
		return ["http:", "https:"].includes(url.protocol) && url.pathname === CALLBACK_PATH && !url.search && !url.hash;
	}, "The redirect address must be the OAuth callback of this Tracer server."),
});

const ownerOf = (request) => ({ profileId: String(request.profileId), workspaceId: request.workspaceId });

// The browser that starts a sign-in keeps this key. Only that browser can end the sign-in.
const cookieName = (state) => `tracer_oauth_${String(state ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16)}`;
const cookieOptions = (secure) => ({ httpOnly: true, sameSite: "lax", secure, path: CALLBACK_PATH });

function readCookie(request, name) {
	const pair = (request.get("cookie") ?? "").split(";").find((part) => part.trim().startsWith(`${name}=`));
	return pair ? pair.trim().slice(name.length + 1) : null;
}

// `sends` marks an operation that starts outgoing work. It shares the limit of a normal send.
const handle = (schema, operation, { sends = false } = {}) => async (request, response, next) => {
	try {
		if (sends) operationRegistry.rateLimit(request.profileId, "send");
		const input = schema.parse(request.body);
		const { redirectUri, ...source } = input;
		const auth = await executionService.resolveRequestAuth(request.profileId, source, request.workspaceId);
		if (auth.mode !== "oauth2") throw new AppError(400, "OAUTH_CONFIG_INVALID", "This request does not use OAuth 2.0.");
		response.json({ data: await operation(ownerOf(request), auth, redirectUri, response) });
	} catch (error) {
		next(error);
	}
};

oauthRouter.use(requireWorkspaceCapability("execute"));
oauthRouter.post("/status", handle(inputSchema, (owner, auth) => oauth2Service.status(owner, auth)));
oauthRouter.post(
	"/clear",
	handle(inputSchema, (owner, auth) => {
		oauth2Service.clear(owner, auth);
		return { state: "none" };
	}),
);
oauthRouter.post(
	"/token",
	handle(inputSchema, async (owner, auth) => {
		await oauth2Service.accessToken(owner, auth, { renew: true });
		return oauth2Service.status(owner, auth);
	}, { sends: true }),
);
oauthRouter.post(
	"/authorize",
	handle(
		authorizeSchema,
		(owner, auth, redirectUri, response) => {
			const { state, browserKey, authorizationUrl } = oauth2Service.authorize(owner, auth, redirectUri);
			response.cookie(cookieName(state), browserKey, { ...cookieOptions(redirectUri.startsWith("https:")), maxAge: PENDING_MS });
			return { authorizationUrl, redirectUri };
		},
		{ sends: true },
	),
);

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

function page(title, text) {
	return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} · Tracer</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;display:grid;place-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:0;opacity:.75;max-width:44ch}</style>
<h1>${title}</h1><p>${escapeHtml(text)}</p></html>`;
}

oauthCallbackRouter.get("/", async (request, response) => {
	response.set({
		"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
		"Referrer-Policy": "no-referrer",
		"Cache-Control": "no-store",
	});
	try {
		const { state, code, error } = request.query;
		const name = cookieName(state);
		const browserKey = readCookie(request, name);
		if (browserKey !== null) response.clearCookie(name, cookieOptions(request.secure));
		await oauth2Service.complete({ state, code, error, browserKey });
		response.type("html").send(page("Signed in", "Close this window and go back to Tracer. The request can now be sent."));
	} catch (error) {
		const known = error instanceof AppError;
		response
			.status(known ? error.statusCode : 500)
			.type("html")
			.send(page("Sign-in failed", known ? error.message : "Something went wrong. Go back to Tracer and start the sign-in again."));
	}
});
