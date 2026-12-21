import { createHash, createHmac, randomBytes } from "node:crypto";
import { AppError } from "../../shared/errors/app-error.js";
import { digestAuthorization, selectDigestChallenge } from "../executions/digest-auth.js";
import { datasetToken, tokensMatch } from "./demo.service.js";

// Demo targets for the request types that need a server that answers them: Digest,
// OAuth 2.0, file upload and GraphQL. The user name and client ID are "tracer". The
// password and client secret are the demo token of the seeded environment.
const DEMO_USER = "tracer";
const REALM = "tracer-demo";
const CODE_LIFE_MS = 5 * 60 * 1000;
const TOKEN_LIFE_S = 600;
const CALLBACK_PATH = "/api/v1/oauth2/callback";
// Signed values need no storage, and a restart makes them invalid.
const signingKey = randomBytes(32);
const sign = (value) => createHmac("sha256", signingKey).update(value).digest("base64url");

function seal(kind, data, lifeMs) {
	const payload = Buffer.from(JSON.stringify({ ...data, kind, until: Date.now() + lifeMs })).toString("base64url");
	return `${payload}.${sign(payload)}`;
}

function open(kind, sealed) {
	const [payload, signature] = String(sealed ?? "").split(".");
	if (!payload || !tokensMatch(signature, sign(payload))) return null;
	const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
	return data.kind === kind && data.until > Date.now() ? data : null;
}

const secrets = () => [datasetToken("local"), datasetToken("staging")].filter(Boolean);
const isDemoSecret = (value) => secrets().some((secret) => tokensMatch(value, secret));

export function digestExample(request, response, next) {
	const header = request.get("authorization") ?? "";
	const field = (name) => new RegExp(`(?:^|[\\s,])${name}="?([^",]*)`).exec(header)?.[1] ?? "";
	const nonce = open("nonce", field("nonce"));
	if (header.startsWith("Digest ") && nonce && field("username") === DEMO_USER && field("uri") === request.originalUrl) {
		const challenge = selectDigestChallenge([
			{ name: "WWW-Authenticate", value: `Digest realm="${REALM}", nonce="${field("nonce")}", algorithm=SHA-256, qop="auth"` },
		]);
		const expected = (password) =>
			digestAuthorization({ challenge, username: DEMO_USER, password, method: request.method, uri: request.originalUrl, cnonce: field("cnonce") });
		const responseOf = (value) => /response="([^"]*)"/.exec(value)?.[1];
		if (secrets().some((secret) => tokensMatch(field("response"), responseOf(expected(secret)))))
			return response.json({ data: { authenticated: true, kind: "digest" } });
	}
	response.set("WWW-Authenticate", `Digest realm="${REALM}", nonce="${seal("nonce", {}, CODE_LIFE_MS)}", algorithm=SHA-256, qop="auth"`);
	next(new AppError(401, "TARGET_AUTH_REQUIRED", "Digest authentication is required."));
}

export function oauthAuthorize(request, response, next) {
	const { client_id: clientId, redirect_uri: redirectUri, state, code_challenge: challenge, response_type: type } = request.query;
	try {
		const target = new URL(String(redirectUri));
		// The demo sends the browser only to an OAuth callback of a local Tracer.
		const local = ["localhost", "127.0.0.1"].includes(target.hostname) || target.host === request.get("host");
		if (!local || !["http:", "https:"].includes(target.protocol) || target.pathname !== CALLBACK_PATH || clientId !== DEMO_USER || type !== "code" || !challenge) throw new Error("invalid");
		target.searchParams.set("code", seal("code", { challenge: String(challenge), redirectUri: String(redirectUri) }, CODE_LIFE_MS));
		target.searchParams.set("state", String(state ?? ""));
		response.redirect(302, target.toString());
	} catch {
		next(new AppError(400, "OAUTH_REQUEST_INVALID", 'This demo accepts the client ID "tracer" with a PKCE sign-in from a local Tracer.'));
	}
}

export function oauthToken(request, response) {
	const form = request.body ?? {};
	const fail = (status, error, description) => response.status(status).json({ error, error_description: description });
	const basic = /^Basic (.+)$/.exec(request.get("authorization") ?? "");
	const [basicId, basicSecret] = basic ? Buffer.from(basic[1], "base64").toString("utf8").split(":").map(decodeURIComponent) : [];
	const clientId = basicId ?? form.client_id;
	const clientSecret = basicSecret ?? form.client_secret;
	const isPublicSignIn = form.grant_type === "authorization_code" || form.grant_type === "refresh_token";
	if (clientId !== DEMO_USER || (clientSecret ? !isDemoSecret(clientSecret) : !isPublicSignIn))
		return fail(401, "invalid_client", "Use the client ID tracer and the demo token as the client secret.");
	if (form.grant_type === "password" && (form.username !== DEMO_USER || !isDemoSecret(form.password)))
		return fail(400, "invalid_grant", "The username or password is not correct.");
	if (form.grant_type === "authorization_code") {
		const code = open("code", form.code);
		const challenge = createHash("sha256").update(String(form.code_verifier ?? "")).digest("base64url");
		if (!code || code.redirectUri !== form.redirect_uri || code.challenge !== challenge) return fail(400, "invalid_grant", "The sign-in code is not valid.");
	}
	if (form.grant_type === "refresh_token" && !open("refresh", form.refresh_token)) return fail(400, "invalid_grant", "The refresh token is not valid.");
	if (!["client_credentials", "password", "authorization_code", "refresh_token"].includes(form.grant_type)) return fail(400, "unsupported_grant_type", "This grant is not supported.");
	response.set("Cache-Control", "no-store").json({
		access_token: seal("access", { grant: form.grant_type }, TOKEN_LIFE_S * 1000),
		token_type: "Bearer",
		expires_in: TOKEN_LIFE_S,
		scope: form.scope || "orders:read",
		...(isPublicSignIn ? { refresh_token: seal("refresh", {}, 60 * 60 * 1000) } : {}),
	});
}

export function oauthExample(request, response, next) {
	const token = open("access", /^Bearer (.+)$/.exec(request.get("authorization") ?? "")?.[1]);
	if (!token) return next(new AppError(401, "TARGET_AUTH_INVALID", "A valid OAuth access token is required."));
	response.json({ data: { authenticated: true, kind: "oauth2", grant: token.grant } });
}

const describe = (bytes) => ({ bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });

export function uploadExample(request, response) {
	const contentType = request.get("content-type") ?? "";
	const bytes = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
	const boundary = /^multipart\/form-data;.*boundary="?([^";]+)/i.exec(contentType)?.[1];
	if (!boundary) return response.json({ data: { kind: "binary", contentType, ...describe(bytes) } });
	const parts = [];
	const delimiter = Buffer.from(`--${boundary}`);
	let start = bytes.indexOf(delimiter);
	while (start !== -1 && parts.length < 100) {
		const end = bytes.indexOf(delimiter, start + delimiter.length);
		if (end === -1) break;
		const part = bytes.subarray(start + delimiter.length + 2, end - 2);
		const split = part.indexOf("\r\n\r\n");
		const head = part.subarray(0, split).toString("utf8");
		const content = part.subarray(split + 4);
		const filename = /filename="([^"]*)"/.exec(head)?.[1];
		parts.push({
			name: /\bname="([^"]*)"/.exec(head)?.[1] ?? "",
			...(filename === undefined ? { value: content.toString("utf8").slice(0, 1000) } : { filename, contentType: /content-type: *(.+)/i.exec(head)?.[1] ?? null, ...describe(content) }),
		});
		start = end;
	}
	response.json({ data: { kind: "form-data", parts } });
}

export function graphqlExample(request, response) {
	const { query, variables = {}, operationName = null } = request.body ?? {};
	if (typeof query !== "string" || !query.trim()) return response.status(400).json({ errors: [{ message: "Send a GraphQL query." }] });
	const orders = [
		{ id: "ord_1001", customer: "Avery Chen", status: "processing" },
		{ id: "ord_1002", customer: "Sam Rivera", status: "shipped" },
	];
	const wanted = variables?.id;
	response.json({
		data: { orders: wanted ? orders.filter((order) => order.id === wanted) : orders },
		extensions: { received: { operationName, variables, queryLength: query.length } },
	});
}
