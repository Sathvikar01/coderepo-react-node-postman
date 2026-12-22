import { createHash, randomUUID } from "node:crypto";
import http from "node:http";
import express from "express";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { initConfig } from "../../shared/config/index.js";
import { LIMITS } from "../../shared/utils/limits.js";
import { requestDefinitionSchema } from "../../shared/utils/schemas.js";
import { demoRouter } from "../demo/demo.routes.js";
import { oauthCallbackRouter } from "../oauth/oauth2.routes.js";
import { createOAuth2Service, oauth2Service } from "../oauth/oauth2.service.js";
import { createSessionVariableStore } from "../variables/session-variables.js";
import { createOperationRegistry } from "./active-registry.js";
import { digestAuthorization, selectDigestChallenge } from "./digest-auth.js";
import { createExecutionService } from "./execution.service.js";
import { encodeMultipart } from "./multipart.js";
import { compileRequest } from "./request-compiler.js";

process.env.MONGODB_URI ||= "mongodb://127.0.0.1:27017/request_desk_types_test";
process.env.EXECUTION_FINGERPRINT_KEY ||= "types-test-fingerprint-key-0123456789";
process.env.JWT_SECRET ||= "types-test-jwt-secret";
process.env.DEMO_LOCAL_TOKEN ||= "demo-local-token-for-tests";

const SECRET = process.env.DEMO_LOCAL_TOKEN;
const seenLengths = [];
let server;
let origin;

beforeAll(async () => {
	initConfig();
	const app = express();
	app.use((request, response, next) => {
		seenLengths.push(request.headers["content-length"]);
		next();
	});
	app.use("/demo", express.json(), demoRouter);
	app.use("/api/v1/oauth2/callback", oauthCallbackRouter);
	app.use((error, request, response, next) => response.status(error.statusCode ?? 500).json({ error: { code: error.code } }));
	server = http.createServer(app);
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	origin = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => server.close());

const row = (key, value, extra = {}) => ({ id: randomUUID(), key, value, enabled: true, ...extra });
const draft = (overrides = {}) => ({
	schemaVersion: 1,
	id: randomUUID(),
	folderId: null,
	name: "Request",
	method: "GET",
	urlTemplate: `${origin}/demo/v1/examples/echo`,
	query: [],
	headers: [],
	body: { mode: "none" },
	auth: { mode: "none" },
	scripts: { preRequest: "", test: "" },
	assertions: [],
	settings: { timeoutMs: 5000 },
	...overrides,
});

const policy = {
	async validate(url) {
		const parsed = new URL(url);
		return {
			scheme: "http",
			originalHostname: parsed.hostname,
			authority: parsed.host,
			port: Number(parsed.port),
			pathAndQuery: `${parsed.pathname}${parsed.search}`,
			ip: "127.0.0.1",
			family: 4,
			isIpLiteral: true,
			policyVersion: "test",
			local: false,
		};
	},
};
const localRuntime = { forExecution: async () => ({ enabled: false, hosts: [] }) };
const secretVariables = (names) => names.map((key) => ({ id: randomUUID(), key, kind: "secretRef", alias: key, enabled: true }));

function harness({ environment = null, globals = null, files = {}, oauth = createOAuth2Service({ policy, localRuntime }) } = {}) {
	const records = new Map();
	const sessions = createSessionVariableStore();
	const service = createExecutionService({
		registry: createOperationRegistry(),
		policy,
		localRuntime,
		oauth,
		sessions,
		history: {
			get: async (profileId, id) => records.get(id) ?? null,
			admit: async (entry) => void records.set(entry.executionId, structuredClone(entry)),
			finalize: async (profileId, id, update) => {
				const next = { ...records.get(id), ...structuredClone(update) };
				records.set(id, next);
				return null;
			},
			reconcileStale: async () => null,
		},
		cookies: { applyToRequest: async ({ headers }) => ({ headers, warnings: [], secretValues: [] }), storeResponseCookies: async () => ({ warnings: [] }) },
		collections: { findById: async () => null },
		environments: { findById: async () => environment },
		environmentSecrets: { resolveSecretAlias: (profileId, alias) => (alias.startsWith("missing") ? null : SECRET) },
		globals: { forExecution: async () => globals },
		files: { forBody: async () => new Map(Object.entries(files)) },
	});
	const send = async (request, { interactive = true, authOverride } = {}) => {
		const executionId = randomUUID();
		const result = await service.send(
			"profile",
			{ executionId, tabId: "tab", draftVersion: 1, request, context: environment ? { environmentId: "a".repeat(24) } : {}, authOverride },
			{ interactive },
		);
		return { ...result, json: result.response?.body?.value ? JSON.parse(result.response.body.value) : null, record: records.get(executionId) };
	};
	return { service, send, records, sessions };
}

const withSecrets = { _id: "a".repeat(24), name: "Local", revision: 1, variables: secretVariables(["secret"]) };
const fileRef = (name, data, contentType = "text/csv") => ({
	fileId: createHash("md5").update(name).digest("hex").slice(0, 24),
	name,
	contentType,
	size: data.length,
	sha256: createHash("sha256").update(data).digest("hex"),
});

describe("path variables", () => {
	test("one segment gets the encoded value", async () => {
		const { send } = harness();
		const result = await send(draft({ urlTemplate: `${origin}/demo/v1/examples/status/:code`, pathVariables: [row("code", "201")] }));
		expect(result.response.status).toBe(201);
		const compiled = compileRequest({ request: draft({ urlTemplate: "https://api.test/a/:name/b", pathVariables: [row("name", "x y?#é")] }) });
		expect(compiled.url).toBe("https://api.test/a/x%20y%3F%23%C3%A9/b");
	});

	test("an empty value, a slash and dot segments are refused", () => {
		const compile = (value) => () => compileRequest({ request: draft({ urlTemplate: "https://api.test/a/:id", pathVariables: [row("id", value)] }) });
		expect(compile("  ")).toThrow('Set a value for the path variable "id"');
		for (const value of ["../admin", "a\\b", "..", "."]) expect(compile(value)).toThrow("one path segment");
	});

	test("a request without path variable rows keeps a literal :name", () => {
		expect(compileRequest({ request: draft({ urlTemplate: "https://api.test/a/:id" }) }).url).toBe("https://api.test/a/:id");
	});

	test("an unknown variable in a value is reported", () => {
		expect(() => compileRequest({ request: draft({ urlTemplate: "https://api.test/a/:id", pathVariables: [row("id", "{{nope}}")] }) })).toThrow("Unknown variable: nope");
	});
});

describe("methods", () => {
	test("a custom method is sent as written", async () => {
		const { send } = harness();
		const result = await send(draft({ method: "PROPFIND", urlTemplate: `${origin}/demo/v1/examples/echo`, body: { mode: "json", text: '{"a":1}' } }));
		expect(result.json.data.method).toBe("PROPFIND");
		expect(result.json.data.body).toEqual({ a: 1 });
	});

	test("unsafe or malformed methods are refused", () => {
		for (const method of ["CONNECT", "TRACE", "get", "A B", "X\r\nY", "", "A".repeat(33)])
			expect(requestDefinitionSchema.safeParse(draft({ method })).success).toBe(false);
		expect(requestDefinitionSchema.safeParse(draft({ method: "PURGE" })).success).toBe(true);
	});

	test("a POST without a body still sends its length", async () => {
		const { send } = harness();
		await send(draft({ method: "POST" }));
		expect(seenLengths.at(-1)).toBe("0");
		await send(draft({ method: "GET" }));
		expect(seenLengths.at(-1)).toBeUndefined();
	});
});

describe("bodies", () => {
	const csv = Buffer.from('id,name\r\n1,"Ä"\r\n');
	const reference = fileRef('re"port.csv', csv);
	const files = { [reference.fileId]: { ...reference, data: csv } };

	test("form-data sends text and file parts", async () => {
		const { send } = harness({ files });
		const request = draft({
			method: "POST",
			urlTemplate: `${origin}/demo/v1/examples/upload`,
			headers: [row("Content-Type", "multipart/form-data")],
			body: { mode: "formdata", rows: [row("title", "Q4", { type: "text" }), row("report", "", { type: "file", file: reference }), row("off", "1", { enabled: false })] },
		});
		expect(requestDefinitionSchema.safeParse(request).success).toBe(true);
		const { json } = await send(request);
		expect(json.data.parts).toEqual([
			{ name: "title", value: "Q4" },
			{ name: "report", filename: "re%22port.csv", contentType: "text/csv", bytes: csv.length, sha256: reference.sha256 },
		]);
	});

	test("a file row without a file or with a deleted file gives a clear error", async () => {
		const { send } = harness();
		const body = (file) => draft({ method: "POST", body: { mode: "formdata", rows: [row("report", "", { type: "file", file })] } });
		expect((await send(body(null))).error.code).toBe("FILE_MISSING");
		const gone = await send(body(reference));
		expect(gone.error).toMatchObject({ code: "FILE_UNAVAILABLE", details: { file: reference.name } });
		expect(gone.effectCertainty).toBe("not_dispatched");
	});

	test("binary sends the bytes of the file with its type", async () => {
		const { send } = harness({ files });
		const uploaded = await send(draft({ method: "POST", urlTemplate: `${origin}/demo/v1/examples/upload`, body: { mode: "binary", file: reference } }));
		expect(uploaded.json.data).toEqual({ kind: "binary", contentType: "text/csv", bytes: csv.length, sha256: reference.sha256 });
	});

	test("the upload limit is larger than the text limit, and both hold", () => {
		const big = Buffer.alloc(LIMITS.uploadBodyBytes + 1);
		const compile = (data) => () =>
			compileRequest({ request: draft({ method: "POST", body: { mode: "binary", file: reference } }), files: new Map([[reference.fileId, { data }]]) });
		expect(compile(Buffer.alloc(LIMITS.requestBodyBytes * 2))).not.toThrow();
		expect(compile(big)).toThrow("10 MiB");
		expect(() => compileRequest({ request: draft({ method: "POST", body: { mode: "text", text: "x".repeat(LIMITS.requestBodyBytes + 1), contentType: "text/plain" } }) })).toThrow("64 KiB");
	});

	test("multipart names cannot break out of the header, and the bytes are stable", () => {
		const parts = [{ name: 'a"\r\nX-Evil: 1', filename: "f\r\n.txt", contentType: "text/plain\r\nX: 1", data: Buffer.from("x") }];
		const text = encodeMultipart(parts).bytes.toString("utf8");
		expect(text).not.toContain("\r\nX-Evil");
		expect(text).not.toContain("\r\nX: 1");
		expect(encodeMultipart(parts).bytes.equals(encodeMultipart(parts).bytes)).toBe(true);
	});

	test("GraphQL sends query, variables and operation name", async () => {
		const { send } = harness({ environment: { ...withSecrets, variables: [{ id: randomUUID(), key: "order", kind: "plain", value: "ord_1002", enabled: true }] } });
		const body = { mode: "graphql", query: 'query One($id: ID) {\n  orders(id: $id) { id }\n}', variables: '{"id":"{{order}}"}', operationName: "One" };
		const { json } = await send(draft({ method: "POST", urlTemplate: `${origin}/demo/v1/graphql`, body }));
		expect(json.data.orders.map((order) => order.id)).toEqual(["ord_1002"]);
		expect(json.extensions.received).toMatchObject({ operationName: "One", variables: { id: "ord_1002" } });
		expect((await send(draft({ method: "POST", body: { ...body, variables: "[1]" } }))).error.code).toBe("GRAPHQL_VARIABLES_INVALID");
		expect((await send(draft({ method: "POST", body: { ...body, query: " " } }))).error.code).toBe("GRAPHQL_QUERY_EMPTY");
	});
});

describe("digest", () => {
	test("matches the RFC 7616 examples", () => {
		const headers = ["SHA-256", "MD5"].map((algorithm) => ({
			name: "WWW-Authenticate",
			value: `Digest realm="http-auth@example.org", qop="auth, auth-int", algorithm=${algorithm}, nonce="7ypf/xlj9XXwfDPEoM4URrv/xwf94BcCAzFZH4GiTo0v", opaque="FQhe/qaU925kfnzjCev0ciny7QMkPqMAFRtzCUYo5tdS"`,
		}));
		const answer = (list) =>
			digestAuthorization({
				challenge: selectDigestChallenge(list),
				username: "Mufasa",
				password: "Circle of Life",
				method: "GET",
				uri: "/dir/index.html",
				cnonce: "f2/wE4q74E6zIJEtWaHKaf5wv/H5QzzpXusqGemxURZJ",
			});
		expect(answer(headers)).toContain('response="753927fa0e85d155564e2e272a28d1802ca10daf4496794697cf8db5856cb6c1"');
		expect(answer(headers.slice(1))).toContain('response="8ca523f5e9506fed4657c9700eebdbec"');
	});

	test("answers the challenge with a second request", async () => {
		const { send } = harness({ environment: withSecrets });
		const auth = { mode: "digest", usernameTemplate: "tracer", passwordTemplate: "{{secret}}" };
		const result = await send(draft({ urlTemplate: `${origin}/demo/v1/auth/digest?x=1`, auth }));
		expect(result.json.data).toEqual({ authenticated: true, kind: "digest" });
		expect(JSON.stringify(result.record)).not.toContain(SECRET);
		const wrong = await send(draft({ urlTemplate: `${origin}/demo/v1/auth/digest`, auth }), { authOverride: { ...auth, passwordTemplate: "wrong" } });
		expect(wrong.response.status).toBe(401);
	});

	test("a username cannot add a header line", async () => {
		const { send } = harness({ environment: withSecrets });
		const result = await send(draft({ urlTemplate: `${origin}/demo/v1/auth/digest` }), { authOverride: { mode: "digest", usernameTemplate: "tracer\r\nX-Injected: 1", passwordTemplate: "p" } });
		expect(result).toMatchObject({ effectCertainty: "not_dispatched", error: { code: "AUTH_INVALID" } });
	});

	test("a username outside ASCII gives an answer or a clear error", async () => {
		const { send } = harness({ environment: withSecrets });
		for (const usernameTemplate of ["jürgen", "名前"]) {
			const result = await send(draft({ urlTemplate: `${origin}/demo/v1/auth/digest` }), { authOverride: { mode: "digest", usernameTemplate, passwordTemplate: "p" } });
			expect(result.response?.status ?? result.error?.code).toBe(401);
		}
	});

	test("an echoed Digest hash does not stay in the history", async () => {
		let hash = null;
		const echo = http.createServer((request, response) => {
			hash = request.headers.authorization?.match(/response="([0-9a-f]+)"/)?.[1] ?? null;
			if (!hash) return response.writeHead(401, { "WWW-Authenticate": 'Digest realm="r", nonce="n", qop="auth"' }).end();
			response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ hash }));
		});
		await new Promise((resolve) => echo.listen(0, "127.0.0.1", resolve));
		const { send } = harness({ environment: withSecrets });
		const result = await send(draft({ urlTemplate: `http://127.0.0.1:${echo.address().port}/`, auth: { mode: "digest", usernameTemplate: "tracer", passwordTemplate: "{{secret}}" } }));
		echo.close();
		expect(result.response.status).toBe(200);
		expect(hash).toHaveLength(32);
		expect(JSON.stringify(result.record)).not.toContain(hash);
	});

	test("an explicit Authorization header conflicts", async () => {
		const { send } = harness({ environment: withSecrets });
		const auth = { mode: "digest", usernameTemplate: "tracer", passwordTemplate: "{{secret}}" };
		expect((await send(draft({ auth, headers: [row("Authorization", "x")] }))).error.code).toBe("AUTH_CONFLICT");
	});
});

describe("OAuth 2.0", () => {
	const auth = (overrides = {}) => ({
		mode: "oauth2",
		grant: "client_credentials",
		authorizationUrlTemplate: `${origin}/demo/v1/oauth/authorize`,
		tokenUrlTemplate: `${origin}/demo/v1/oauth/token`,
		clientIdTemplate: "tracer",
		clientSecretTemplate: "{{secret}}",
		usernameTemplate: "",
		passwordTemplate: "",
		scopeTemplate: "orders:read",
		clientAuth: "header",
		...overrides,
	});
	const protectedUrl = () => `${origin}/demo/v1/auth/oauth`;

	test("a saved client secret must be a variable reference", () => {
		expect(requestDefinitionSchema.safeParse(draft({ auth: auth() })).success).toBe(true);
		expect(requestDefinitionSchema.safeParse(draft({ auth: auth({ clientSecretTemplate: "literal" }) })).success).toBe(false);
		expect(requestDefinitionSchema.safeParse(draft({ auth: auth({ grant: "password", passwordTemplate: "literal" }) })).success).toBe(false);
	});

	test("a password left behind by another grant is not saved", () => {
		expect(requestDefinitionSchema.safeParse(draft({ auth: auth({ passwordTemplate: "literal" }) })).success).toBe(false);
		expect(requestDefinitionSchema.safeParse(draft({ auth: auth({ passwordTemplate: "{{secret}}" }) })).success).toBe(true);
	});

	test("a token request that fails after a cancel does not stop the server", async () => {
		const unhandled = [];
		const listen = (error) => unhandled.push(error);
		process.on("unhandledRejection", listen);
		let cancel;
		const oauth = {
			accessToken: async () => {
				cancel();
				throw new Error("late failure");
			},
		};
		const { service } = harness({ environment: withSecrets, oauth });
		const executionId = randomUUID();
		cancel = () => service.cancel("profile", executionId);
		const result = await service.send("profile", { executionId, tabId: "tab", draftVersion: 1, request: draft({ urlTemplate: protectedUrl(), auth: auth() }), context: { environmentId: "a".repeat(24) } }, {});
		await new Promise((resolve) => setTimeout(resolve, 20));
		process.off("unhandledRejection", listen);
		expect(result.outcome).toBe("cancelled");
		expect(unhandled).toEqual([]);
	});

	test("client credentials and password grants get a token once and reuse it", async () => {
		for (const [grant, clientAuth] of [["client_credentials", "header"], ["password", "body"]]) {
			let tokenRequests = 0;
			const oauth = createOAuth2Service({
				localRuntime,
				policy: { validate: (url) => ((tokenRequests += 1), policy.validate(url)) },
			});
			const { send } = harness({ environment: withSecrets, oauth });
			const request = draft({ urlTemplate: protectedUrl(), auth: auth({ grant, clientAuth, usernameTemplate: "tracer", passwordTemplate: "{{secret}}" }) });
			const first = await send(request);
			expect(first.json.data).toEqual({ authenticated: true, kind: "oauth2", grant });
			await send(request);
			expect(tokenRequests).toBe(1);
			const stored = JSON.stringify(first.record);
			expect(stored).not.toContain(SECRET);
			expect(stored).not.toMatch(/Bearer [A-Za-z0-9]/);
		}
	});

	test("a refused token request is explained without the secret, and nothing is sent", async () => {
		const { send } = harness({ environment: withSecrets });
		const result = await send(draft({ urlTemplate: protectedUrl(), auth: auth() }), { authOverride: auth({ clientSecretTemplate: "wrong-secret-value" }) });
		expect(result.error).toMatchObject({ code: "OAUTH_TOKEN_FAILED" });
		expect(result.error.message).toContain("invalid_client");
		expect(result.effectCertainty).toBe("not_dispatched");
		expect(JSON.stringify(result.record)).not.toContain("wrong-secret-value");
	});

	test("sign-in with PKCE works once", async () => {
		const oauth = createOAuth2Service({ policy, localRuntime });
		const { send, service } = harness({ environment: withSecrets, oauth });
		const request = draft({ urlTemplate: protectedUrl(), auth: auth({ grant: "authorization_code", clientSecretTemplate: "" }) });
		expect((await send(request)).error.code).toBe("OAUTH_SIGN_IN_REQUIRED");
		const owner = { profileId: "profile", workspaceId: null };
		const resolved = await service.resolveRequestAuth("profile", { request, context: { environmentId: "a".repeat(24) } });
		const signIn = async () => {
			const { authorizationUrl, browserKey } = oauth.authorize(owner, resolved, `${origin}/api/v1/oauth2/callback`);
			expect(authorizationUrl).not.toContain(browserKey);
			const redirect = await fetch(authorizationUrl, { redirect: "manual" });
			const callback = new URL(redirect.headers.get("location"));
			return { state: callback.searchParams.get("state"), code: callback.searchParams.get("code"), browserKey };
		};
		// A link that another person started must not end in this browser.
		for (const browserKey of [null, "wrong"])
			await expect(oauth.complete({ ...(await signIn()), browserKey })).rejects.toMatchObject({ code: "OAUTH_BROWSER_MISMATCH" });
		expect(oauth.status(owner, resolved)).toEqual({ state: "none" });
		const answer = await signIn();
		expect((await oauth.complete(answer)).state).toBe("valid");
		await expect(oauth.complete(answer)).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });
		expect((await send(request)).json.data).toMatchObject({ authenticated: true, grant: "authorization_code" });
		expect(oauth.status({ ...owner, profileId: "someone-else" }, resolved)).toEqual({ state: "none" });
	});

	test("only a refusal of the provider ends a sign-in, and callers share one renewal", async () => {
		let time = Date.now();
		let answer = null;
		let renewals = 0;
		const json = (status, body) => ({ ok: true, state: { status, headers: [{ name: "Content-Type", value: "application/json" }] }, encoded: Buffer.from(JSON.stringify(body)) });
		const transport = async ({ body }) => {
			if (!String(body).includes("refresh_token")) return json(200, { access_token: "first", refresh_token: "keep", expires_in: 60 });
			renewals += 1;
			return answer;
		};
		const oauth = createOAuth2Service({ policy, localRuntime, transport, now: () => time });
		const owner = { profileId: "profile", workspaceId: null };
		const resolved = auth({ grant: "authorization_code", clientSecretTemplate: "" });
		const { state, browserKey } = oauth.authorize(owner, resolved, `${origin}/api/v1/oauth2/callback`);
		await oauth.complete({ state, browserKey, code: "code" });
		time += 120_000;

		answer = { ok: false, error: { kind: "timeout", message: "No answer." } };
		await expect(oauth.accessToken(owner, resolved)).rejects.toMatchObject({ code: "TIMEOUT" });
		answer = json(503, {});
		await expect(oauth.accessToken(owner, resolved)).rejects.toMatchObject({ code: "OAUTH_TOKEN_FAILED" });
		expect(oauth.status(owner, resolved).state).toBe("renewable");

		renewals = 0;
		answer = json(200, { access_token: "second", expires_in: 60 });
		expect(await Promise.all([oauth.accessToken(owner, resolved), oauth.accessToken(owner, resolved)])).toEqual(["second", "second"]);
		expect(renewals).toBe(1);

		time += 120_000;
		answer = json(400, { error: "invalid_grant" });
		await expect(oauth.accessToken(owner, resolved)).rejects.toMatchObject({ code: "OAUTH_SIGN_IN_REQUIRED" });
		expect(oauth.status(owner, resolved)).toEqual({ state: "none" });
	});

	test("one profile cannot push out the sign-ins of another", async () => {
		const oauth = createOAuth2Service({ policy, localRuntime });
		const start = (profileId) => oauth.authorize({ profileId, workspaceId: null }, auth({ grant: "authorization_code" }), `${origin}/api/v1/oauth2/callback`);
		const other = start("other");
		const first = start("busy");
		for (let index = 0; index < 250; index += 1) start("busy");
		const refused = (started) => oauth.complete({ ...started, error: "access_denied" });
		await expect(refused(first)).rejects.toMatchObject({ code: "OAUTH_STATE_INVALID" });
		await expect(refused(other)).rejects.toMatchObject({ code: "OAUTH_SIGN_IN_FAILED" });
	});

	test("the callback page needs the cookie of the browser that started the sign-in", async () => {
		const start = () => oauth2Service.authorize({ profileId: "p", workspaceId: null }, auth({ grant: "authorization_code" }), `${origin}/api/v1/oauth2/callback`);
		const open = async ({ state }, cookie) => {
			const response = await fetch(`${origin}/api/v1/oauth2/callback?state=${state}&error=access_denied`, { headers: cookie ? { cookie } : {} });
			return { text: await response.text(), cleared: response.headers.get("set-cookie") };
		};
		expect((await open(start())).text).toContain("started in another browser");
		const started = start();
		const name = `tracer_oauth_${started.state.slice(0, 16)}`;
		const page = await open(started, `a=1; ${name}=${started.browserKey}`);
		expect(page.text).toContain("did not allow the sign-in");
		expect(page.cleared).toContain(`${name}=;`);
	});

	test("a script address cannot be used for sign-in", () => {
		const oauth = createOAuth2Service({ policy, localRuntime });
		expect(() => oauth.authorize({ profileId: "p" }, auth({ authorizationUrlTemplate: "javascript:alert(1)" }), "http://localhost/api/v1/oauth2/callback")).toThrow("http:// or https://");
	});
});

describe("globals and session values", () => {
	const plain = (key, value) => ({ id: randomUUID(), key, kind: "plain", value, enabled: true });
	const echoQuery = (result) => result.json.data.query;

	test("globals have the lowest precedence", async () => {
		const { send } = harness({ environment: { ...withSecrets, variables: [plain("b", "environment")] }, globals: { variables: [plain("a", "global"), plain("b", "global")] } });
		const result = await send(draft({ query: [row("a", "{{a}}"), row("b", "{{b}}")] }));
		expect(echoQuery(result)).toEqual({ a: "global", b: "environment" });
		expect(result.compileTrace.map((entry) => entry.scope)).toEqual(["global", "environment"]);
	});

	test("pm.environment.set keeps a value for the next send of the same person only", async () => {
		const environment = { ...withSecrets, variables: [plain("token", "old")] };
		const { send, sessions } = harness({ environment });
		const setter = draft({ scripts: { preRequest: "", test: 'pm.environment.set("token", pm.response.json().data.method); pm.globals.set("g", 1);' } });
		await send(setter);
		const reader = draft({ query: [row("t", "{{token}}"), row("g", "{{g}}")] });
		expect(echoQuery(await send(reader))).toEqual({ t: "GET", g: "1" });
		expect(environment.variables[0].value).toBe("old");
		expect(sessions.list("someone-else", null)).toEqual([]);
		// Automatic sends (repro, rehearsal) do not see session values.
		const automatic = await send(draft({ query: [row("t", "{{token}}")] }), { interactive: false });
		expect(echoQuery(automatic)).toEqual({ t: "old" });
		expect(sessions.clear("profile", null, { scope: "environment", scopeId: "a".repeat(24), key: "token" })).toBe(1);
		expect(echoQuery(await send(draft({ query: [row("t", "{{token}}")] })))).toEqual({ t: "old" });
	});

	test("a pre-request write applies to the same send, and a secret reference stays read-only", async () => {
		const { send } = harness({ environment: { ...withSecrets } });
		const result = await send(
			draft({ query: [row("x", "{{x}}")], scripts: { preRequest: 'pm.environment.set("x", "now"); pm.environment.set("secret", "stolen");', test: "" } }),
		);
		expect(echoQuery(result)).toEqual({ x: "now" });
		expect(result.warnings.map((warning) => warning.code)).toContain("SCRIPT_VARIABLE_RESERVED");
	});
});
