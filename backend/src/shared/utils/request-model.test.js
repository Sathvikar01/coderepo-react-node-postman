import { describe, expect, test } from "bun:test";
import { collectRequestReferences } from "../../features/change-impact/reference-extractor.js";
import { sanitizeCapsuleRequest } from "../../features/execution-intelligence/repro-capsule.js";
import { projectFromDomain } from "../../features/projects/project-export.js";
import { parseProject, serializeProject } from "../../features/projects/project-serialize.js";
import { credentialFields, isRequestMethod, mapCredentials, pathVariableNames } from "./request-model.js";
import { requestDefinitionSchema } from "./schemas.js";

// One request of each new type goes through every feature that reads a request.
// A feature that forgets a field fails here.
const file = { fileId: "a".repeat(24), name: "report.csv", contentType: "text/csv", size: 5, sha256: "0".repeat(64) };
const uuid = (n) => `${String(n).padStart(8, "0")}-1111-4111-8111-111111111111`;
const row = (n, key, value, extra = {}) => ({ id: uuid(n), key, value, enabled: true, ...extra });
const base = (n, overrides) => ({
	schemaVersion: 1,
	id: uuid(n),
	folderId: null,
	name: `Request ${n}`,
	method: "POST",
	urlTemplate: "{{base}}/orders/:id",
	pathVariables: [row(n * 10, "id", "{{order}}")],
	query: [],
	headers: [],
	body: { mode: "none" },
	auth: { mode: "none" },
	scripts: { preRequest: "", test: "" },
	assertions: [],
	settings: { timeoutMs: 1000 },
	...overrides,
});
const REQUESTS = {
	formdata: base(1, { body: { mode: "formdata", rows: [row(11, "note", "{{note}}", { type: "text" }), row(12, "file", "", { type: "file", file })] } }),
	binary: base(2, { method: "PURGE", body: { mode: "binary", file } }),
	graphql: base(3, { body: { mode: "graphql", query: "{ a }", variables: '{"n":"{{note}}"}', operationName: "" } }),
	digest: base(4, { auth: { mode: "digest", usernameTemplate: "{{user}}", passwordTemplate: "{{password}}" } }),
	oauth2: base(5, {
		auth: {
			mode: "oauth2",
			grant: "client_credentials",
			authorizationUrlTemplate: "",
			tokenUrlTemplate: "{{base}}/token",
			clientIdTemplate: "app",
			clientSecretTemplate: "{{client_secret}}",
			usernameTemplate: "",
			passwordTemplate: "",
			scopeTemplate: "{{scope}}",
			clientAuth: "header",
		},
	}),
};
const EXPECTED = { formdata: "note", binary: "order", graphql: "note", digest: "password", oauth2: "client_secret" };

describe("the request model in every reader", () => {
	for (const [kind, request] of Object.entries(REQUESTS)) {
		test(`${kind}: schema, project file, references and capsule`, () => {
			const parsed = requestDefinitionSchema.parse(request);
			const project = projectFromDomain({ name: "P", collections: [{ name: "C", description: "", variables: [], auth: { mode: "none" }, folders: [], requests: [parsed] }] });
			const [restored] = parseProject(serializeProject(project)).collections[0].requests;
			for (const field of ["method", "pathVariables", "body", "auth"]) expect(restored[field]).toEqual(parsed[field]);
			const names = JSON.stringify(collectRequestReferences(parsed));
			for (const name of ["base", "order", EXPECTED[kind]]) expect(names).toContain(`"${name}"`);
			const capsule = sanitizeCapsuleRequest(parsed).request;
			expect(capsule).toMatchObject({ method: parsed.method, body: { mode: parsed.body.mode }, auth: { mode: parsed.auth.mode } });
		});
	}

	test("a request without the new fields keeps its exact shape", () => {
		const { pathVariables: _, ...old } = base(9, {});
		expect(requestDefinitionSchema.parse(old)).toEqual(old);
	});

	test("credential fields cover every auth type", () => {
		for (const auth of [REQUESTS.digest.auth, REQUESTS.oauth2.auth, { mode: "bearer", tokenTemplate: "{{t}}" }, { mode: "apiKey", key: "k", valueTemplate: "{{v}}", in: "header" }]) {
			expect(credentialFields(auth).length).toBeGreaterThan(0);
			expect(JSON.stringify(mapCredentials(auth, () => "[REDACTED]"))).toContain("[REDACTED]");
		}
	});

	test("path variable names", () => {
		expect(pathVariableNames("https://a.test:8080/:a/b/:b_1?x=:no#:no")).toEqual(["a", "b_1"]);
		expect(pathVariableNames("{{base}}/x:y/:z")).toEqual(["z"]);
		expect(isRequestMethod("CONNECT")).toBe(false);
	});
});
