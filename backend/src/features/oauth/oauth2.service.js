import { createHash, randomBytes } from "node:crypto";
import { AppError } from "../../shared/errors/app-error.js";
import { performRequest } from "../executions/http-transport.js";
import { captureBody } from "../executions/response-capture.js";
import { createTargetPolicy } from "../executions/target-policy.js";
import { localRuntimeService } from "../local-runtime/local-runtime.service.js";

// Access tokens stay in the memory of this process. They are never stored, logged
// or sent to the browser, which only learns that a token exists and when it ends.
const TOKEN_LIMIT = 500;
const PENDING_LIMIT = 200;
const PENDING_MS = 10 * 60 * 1000;
const RENEW_BEFORE_MS = 30 * 1000;
const DEFAULT_LIFETIME_MS = 60 * 60 * 1000;
const TOKEN_TIMEOUT_MS = 15000;
const TOKEN_LIMITS = { captureBytes: 64 * 1024, decodedBytes: 64 * 1024, responseHeaderBytes: 32 * 1024, responseHeaderPairs: 200 };
// A bearer token goes into a header, so only the characters of RFC 6750 are accepted.
const TOKEN_TEXT = /^[A-Za-z0-9\-._~+/]+=*$/;
const ERROR_TEXT = /[^\x20-\x7e]/g;

const sha256 = (value) => createHash("sha256").update(value).digest();
const requireField = (value, code, message) => {
	if (!String(value ?? "").trim()) throw new AppError(400, code, message);
};

function cacheKey({ profileId, workspaceId }, auth) {
	const { grant, authorizationUrlTemplate, tokenUrlTemplate, clientIdTemplate, clientSecretTemplate, usernameTemplate, passwordTemplate, scopeTemplate } = auth;
	return sha256(
		JSON.stringify([
			String(profileId),
			String(workspaceId ?? ""),
			grant,
			grant === "authorization_code" ? authorizationUrlTemplate : "",
			tokenUrlTemplate,
			clientIdTemplate,
			clientSecretTemplate ?? "",
			grant === "password" ? [usernameTemplate, passwordTemplate] : [],
			scopeTemplate ?? "",
		]),
	).toString("base64url");
}

function remember(map, key, value, limit) {
	map.delete(key);
	if (map.size >= limit) map.delete(map.keys().next().value);
	map.set(key, value);
}

export function createOAuth2Service({ transport = performRequest, policy = null, localRuntime = localRuntimeService, now = Date.now } = {}) {
	const targetPolicy = policy ?? createTargetPolicy();
	const tokens = new Map();
	const pending = new Map();
	// Two sends at the same time share one token request.
	const inFlight = new Map();

	async function requestToken(owner, auth, parameters, { signal, timeoutMs = TOKEN_TIMEOUT_MS } = {}) {
		requireField(auth.tokenUrlTemplate, "OAUTH_CONFIG_INVALID", "Set the OAuth token URL.");
		requireField(auth.clientIdTemplate, "OAUTH_CONFIG_INVALID", "Set the OAuth client ID.");
		const secrets = [auth.clientSecretTemplate, auth.passwordTemplate, parameters.code, parameters.refresh_token, parameters.code_verifier].filter(Boolean);
		const form = new URLSearchParams(parameters);
		if (auth.scopeTemplate?.trim() && parameters.grant_type !== "authorization_code") form.set("scope", auth.scopeTemplate.trim());
		const headers = [
			{ name: "Accept", value: "application/json" },
			{ name: "Content-Type", value: "application/x-www-form-urlencoded" },
		];
		if (auth.clientSecretTemplate && auth.clientAuth !== "body") {
			const encode = (value) => new URLSearchParams({ value }).toString().slice("value=".length);
			const pair = `${encode(auth.clientIdTemplate)}:${encode(auth.clientSecretTemplate)}`;
			headers.push({ name: "Authorization", value: `Basic ${Buffer.from(pair).toString("base64")}` });
		} else {
			form.set("client_id", auth.clientIdTemplate);
			if (auth.clientSecretTemplate) form.set("client_secret", auth.clientSecretTemplate);
		}
		// The token request goes through the same address policy as every other request.
		const target = await targetPolicy.validate(auth.tokenUrlTemplate, {
			allowLocalDemo: true,
			authoredUrl: auth.tokenUrlTemplate,
			localRuntime: await localRuntime.forExecution(owner.profileId),
		});
		const result = await transport({ target, method: "POST", headers, body: Buffer.from(form.toString()), timeoutMs, signal, limits: TOKEN_LIMITS });
		if (!result.ok)
			throw new AppError(502, result.error.kind === "timeout" ? "TIMEOUT" : "OAUTH_TOKEN_FAILED", `The OAuth token request failed. ${result.error.message}`);
		const capture = await captureBody({
			encoded: result.encoded,
			headers: result.state.headers,
			limits: TOKEN_LIMITS,
			method: "POST",
			status: result.state.status,
			signal,
			deadlineAt: now() + timeoutMs,
		});
		let payload = null;
		try {
			payload = JSON.parse(capture.body?.value ?? "");
		} catch {
			// Reported below: a token answer must be JSON.
		}
		if (result.state.status < 200 || result.state.status > 299 || !payload?.access_token) {
			let reason = [payload?.error, payload?.error_description].filter((part) => typeof part === "string").join(": ");
			for (const secret of secrets) reason = reason.split(secret).join("[REDACTED]");
			reason = reason.replace(ERROR_TEXT, " ").slice(0, 300);
			throw new AppError(
				502,
				"OAUTH_TOKEN_FAILED",
				`The token URL answered ${result.state.status}${reason ? ` (${reason})` : payload ? " without an access token" : " without JSON"}.`,
				{ status: result.state.status },
			);
		}
		if (typeof payload.access_token !== "string" || !TOKEN_TEXT.test(payload.access_token))
			throw new AppError(502, "OAUTH_TOKEN_FAILED", "The token URL returned an access token that cannot be used in a header.");
		if (payload.token_type && String(payload.token_type).toLowerCase() !== "bearer")
			throw new AppError(502, "OAUTH_TOKEN_FAILED", "The token URL returned a token type other than bearer.");
		const lifetime = Number(payload.expires_in);
		return {
			accessToken: payload.access_token,
			refreshToken: typeof payload.refresh_token === "string" ? payload.refresh_token : null,
			scope: typeof payload.scope === "string" ? payload.scope.slice(0, 500) : null,
			expiresAt: now() + (Number.isFinite(lifetime) && lifetime > 0 ? lifetime * 1000 : DEFAULT_LIFETIME_MS),
		};
	}

	async function obtain(owner, auth, key, options) {
		const current = tokens.get(key);
		let token;
		if (current?.refreshToken) {
			token = await requestToken(owner, auth, { grant_type: "refresh_token", refresh_token: current.refreshToken }, options).catch((error) => {
				if (auth.grant === "authorization_code") {
					tokens.delete(key);
					throw new AppError(401, "OAUTH_SIGN_IN_REQUIRED", "The OAuth session ended. Open the Auth tab and sign in again.", { reason: error.message });
				}
				return null;
			});
			if (token) token.refreshToken ??= current.refreshToken;
		}
		if (!token) {
			if (auth.grant === "authorization_code")
				throw new AppError(401, "OAUTH_SIGN_IN_REQUIRED", "This request needs an OAuth sign-in. Open the Auth tab and choose Sign in.");
			if (auth.grant === "password") requireField(auth.usernameTemplate, "OAUTH_CONFIG_INVALID", "Set the OAuth username.");
			token = await requestToken(
				owner,
				auth,
				auth.grant === "password"
					? { grant_type: "password", username: auth.usernameTemplate, password: auth.passwordTemplate }
					: { grant_type: "client_credentials" },
				options,
			);
		}
		remember(tokens, key, token, TOKEN_LIMIT);
		return token;
	}

	const describe = (token) =>
		token ? { state: token.expiresAt > now() ? "valid" : token.refreshToken ? "renewable" : "expired", expiresAt: new Date(token.expiresAt).toISOString(), scope: token.scope } : { state: "none" };

	return {
		/** A usable access token. `auth` holds resolved values. Server-side use only. */
		async accessToken(owner, auth, options = {}) {
			const key = cacheKey(owner, auth);
			const current = tokens.get(key);
			if (!options.renew && current && current.expiresAt - RENEW_BEFORE_MS > now()) return current.accessToken;
			if (!inFlight.has(key)) inFlight.set(key, obtain(owner, auth, key, options).finally(() => inFlight.delete(key)));
			return (await inFlight.get(key)).accessToken;
		},
		status: (owner, auth) => describe(tokens.get(cacheKey(owner, auth))),
		clear: (owner, auth) => tokens.delete(cacheKey(owner, auth)),
		/** Starts a sign-in with PKCE. The returned address is opened in the user's browser. */
		authorize(owner, auth, redirectUri) {
			requireField(auth.clientIdTemplate, "OAUTH_CONFIG_INVALID", "Set the OAuth client ID.");
			requireField(auth.tokenUrlTemplate, "OAUTH_CONFIG_INVALID", "Set the OAuth token URL.");
			let url;
			try {
				url = new URL(auth.authorizationUrlTemplate);
			} catch {
				throw new AppError(400, "OAUTH_CONFIG_INVALID", "Set the OAuth sign-in URL as a full address.");
			}
			if (!["http:", "https:"].includes(url.protocol) || url.username || url.password)
				throw new AppError(400, "OAUTH_CONFIG_INVALID", "The OAuth sign-in URL must start with http:// or https:// and hold no credentials.");
			const state = randomBytes(32).toString("base64url");
			const verifier = randomBytes(48).toString("base64url");
			for (const [key, entry] of pending) if (entry.expiresAt <= now()) pending.delete(key);
			remember(pending, state, { owner, auth, redirectUri, verifier, expiresAt: now() + PENDING_MS }, PENDING_LIMIT);
			url.searchParams.set("response_type", "code");
			url.searchParams.set("client_id", auth.clientIdTemplate);
			url.searchParams.set("redirect_uri", redirectUri);
			if (auth.scopeTemplate?.trim()) url.searchParams.set("scope", auth.scopeTemplate.trim());
			url.searchParams.set("state", state);
			url.searchParams.set("code_challenge", sha256(verifier).toString("base64url"));
			url.searchParams.set("code_challenge_method", "S256");
			return { authorizationUrl: url.toString(), redirectUri };
		},
		/** Ends a sign-in. The state value works once and only for the person who started it. */
		async complete({ state, code, error }) {
			const entry = pending.get(String(state ?? ""));
			pending.delete(String(state ?? ""));
			if (!entry || entry.expiresAt <= now()) throw new AppError(400, "OAUTH_STATE_INVALID", "This sign-in link is not valid or has expired. Start the sign-in again.");
			if (error) throw new AppError(400, "OAUTH_SIGN_IN_FAILED", `The provider did not allow the sign-in (${String(error).replace(ERROR_TEXT, " ").slice(0, 100)}).`);
			if (!code) throw new AppError(400, "OAUTH_SIGN_IN_FAILED", "The provider did not return a sign-in code.");
			const token = await requestToken(entry.owner, entry.auth, {
				grant_type: "authorization_code",
				code: String(code),
				redirect_uri: entry.redirectUri,
				code_verifier: entry.verifier,
			});
			remember(tokens, cacheKey(entry.owner, entry.auth), token, TOKEN_LIMIT);
			return describe(token);
		},
	};
}

export const oauth2Service = createOAuth2Service();
