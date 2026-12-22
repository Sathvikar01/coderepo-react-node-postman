import { describe, expect, test } from "bun:test";
import { collectionAggregateSchema, variablesSchema } from "../../../../backend/src/shared/utils/schemas.js";
import { IMPORT_LIMITS } from "./collection-builder.js";
import { readImport } from "./import-file.js";

const importJson = (data, options) => readImport(JSON.stringify(data), options);
const noteCodes = (result) => result.notes.map((note) => note.code);
const request = (name, extra = {}) => ({ name, request: { method: "GET", url: "https://api.test/items", ...extra } });
const collection = (item, extra = {}) => ({
	info: { name: "Shop", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
	item,
	...extra,
});

/** The server must accept every imported collection as it is. */
async function imported(data, options) {
	const result = await importJson(data, options);
	expect(result.error).toBeUndefined();
	for (const entry of result.collections) collectionAggregateSchema.parse(entry);
	return result;
}

describe("Postman collections", () => {
	test("keeps folders, order, query rows, path variables and headers", async () => {
		const result = await imported(
			collection(
				[
					request("Root"),
					{
						name: "Orders",
						item: [
							request("Get order", {
								url: {
									raw: "{{base-url}}/orders/:id?expand=items&debug=1#top",
									query: [
										{ key: "expand", value: "items" },
										{ key: "debug", value: "1", disabled: true },
									],
									variable: [{ key: "id", value: "{{order_id}}" }],
								},
								header: [
									{ key: "Accept", value: "application/json" },
									{ key: "accept", value: "text/plain" },
									{ key: "Host", value: "api.test" },
								],
							}),
							{ name: "Refunds", item: [request("Refund", { method: "PURGE" })] },
						],
					},
				],
				{ variable: [{ key: "base-url", value: "https://api.test" }] },
			),
		);
		const [shop] = result.collections;
		expect(shop.folders.map((folder) => folder.name)).toEqual(["Orders", "Orders / Refunds"]);
		expect(shop.requests.map((entry) => [entry.name, entry.method])).toEqual([
			["Root", "GET"],
			["Get order", "GET"],
			["Refund", "PURGE"],
		]);
		const order = shop.requests[1];
		expect(order.folderId).toBe(shop.folders[0].id);
		expect(order.urlTemplate).toBe("{{base_url}}/orders/:id#top");
		expect(order.query.map((row) => [row.key, row.value, row.enabled])).toEqual([
			["expand", "items", true],
			["debug", "1", false],
		]);
		expect(order.pathVariables.map((row) => [row.key, row.value])).toEqual([["id", "{{order_id}}"]]);
		expect(order.headers.map((row) => [row.key, row.enabled])).toEqual([
			["Accept", true],
			["accept", false],
		]);
		expect(shop.variables.map((row) => [row.key, row.value])).toEqual([["base_url", "https://api.test"]]);
		expect(noteCodes(result)).toEqual(expect.arrayContaining(["renamed-variable", "folders", "header-duplicate", "header-reserved"]));
	});

	test("reads every body type", async () => {
		const bodies = {
			json: { mode: "raw", raw: '{"id": {{order_id}}}', options: { raw: { language: "json" } } },
			xml: { mode: "raw", raw: "<a/>", options: { raw: { language: "xml" } } },
			form: { mode: "urlencoded", urlencoded: [{ key: "a", value: "1" }] },
			upload: {
				mode: "formdata",
				formdata: [
					{ key: "note", value: "hi", type: "text" },
					{ key: "photo", type: "file", src: "/home/me/a.png" },
				],
			},
			binary: { mode: "file", file: { src: "/home/me/a.bin" } },
			graphql: { mode: "graphql", graphql: { query: "query { me }", variables: '{"a":1}' } },
		};
		const result = await imported(collection(Object.entries(bodies).map(([name, body]) => request(name, { method: "POST", body }))));
		const byName = Object.fromEntries(result.collections[0].requests.map((entry) => [entry.name, entry.body]));
		expect(byName.json).toEqual({ mode: "json", text: '{"id": {{order_id}}}' });
		expect(byName.xml).toEqual({ mode: "text", text: "<a/>", contentType: "application/xml" });
		expect(byName.form.rows).toMatchObject([{ key: "a", value: "1", enabled: true }]);
		expect(byName.upload.rows).toMatchObject([
			{ key: "note", value: "hi", type: "text" },
			{ key: "photo", value: "", type: "file", file: null },
		]);
		expect(byName.binary).toEqual({ mode: "binary", file: null });
		expect(byName.graphql).toEqual({ mode: "graphql", query: "query { me }", variables: '{"a":1}', operationName: "" });
		expect(result.notes.find((note) => note.code === "files").items).toEqual(["upload", "binary"]);
		// The paths on the computer of the author are private.
		expect(JSON.stringify(result.collections)).not.toContain("/home/me");
	});

	test("never keeps a literal credential unless the user asks for it", async () => {
		const data = collection(
			[
				request("Bearer", { auth: { type: "bearer", bearer: [{ key: "token", value: "live-token-1" }] } }),
				request("Same", { auth: { type: "bearer", bearer: [{ key: "token", value: "live-token-1" }] } }),
				request("Header", { header: [{ key: "Authorization", value: "Bearer live-token-2" }] }),
				request("Key header", { header: [{ key: "X-Api-Key", value: "live-token-7" }] }),
				request("Query", { url: "https://api.test/items?api_key=live-token-3" }),
				request("Reference", { auth: { type: "bearer", bearer: [{ key: "token", value: "{{token}}" }] } }),
				request("Form", { method: "POST", body: { mode: "urlencoded", urlencoded: [{ key: "client_secret", value: "live-token-8" }] } }),
				request("Parts", { method: "POST", body: { mode: "formdata", formdata: [{ key: "refresh_token", value: "live-token-9", type: "text" }] } }),
			],
			{
				auth: { type: "basic", basic: { username: "ada", password: "live-token-4" } },
				variable: [
					{ key: "token", value: "live-token-5" },
					{ key: "vault", value: "live-token-6", type: "secret" },
				],
			},
		);
		const result = await imported(data);
		expect(JSON.stringify(result)).not.toContain("live-token");
		const [shop] = result.collections;
		const [bearer, same, header, keyHeader, query, reference, form, parts] = shop.requests;
		expect(bearer.auth).toEqual({ mode: "bearer", tokenTemplate: "{{access_token}}" });
		expect(same.auth).toEqual(bearer.auth);
		// The collection sends Basic, so the header of the request would be a second Authorization header.
		expect(header.headers[0]).toMatchObject({ value: "Bearer {{authorization}}", enabled: false });
		expect(keyHeader.headers[0].value).toBe("{{x_api_key}}");
		expect(query.query[0]).toMatchObject({ key: "api_key", value: "{{api_key}}" });
		expect(reference.auth.tokenTemplate).toBe("{{token}}");
		expect(form.body.rows[0]).toMatchObject({ key: "client_secret", value: "{{client_secret}}" });
		expect(parts.body.rows[0]).toMatchObject({ key: "refresh_token", value: "{{refresh_token}}", type: "text" });
		expect(shop.auth).toEqual({ mode: "basic", usernameTemplate: "{{username}}", passwordTemplate: "{{password}}" });
		expect(shop.variables.every((row) => row.value === "")).toBe(true);
		expect(result.notes.find((note) => note.code === "secrets").count).toBe(10);

		const kept = await imported(data, { keepSecrets: true });
		const values = Object.fromEntries(kept.collections[0].variables.map((row) => [row.key, row.value]));
		expect(values).toMatchObject({ access_token: "live-token-1", token: "live-token-5", password: "live-token-4", vault: "live-token-6" });
		// A request still points to the variable, so a shared collection has one place to clean.
		expect(JSON.stringify(kept.collections[0].requests)).not.toContain("live-token");
	});

	test("copies folder authentication and scripts to the requests", async () => {
		const script = (listen, ...exec) => ({ listen, script: { exec } });
		const result = await imported(
			collection(
				[
					{
						name: "Admin",
						auth: { type: "digest", digest: [{ key: "username", value: "{{user}}" }, { key: "password", value: "{{pass}}" }] },
						event: [script("test", "const a = 1;")],
						item: [
							{ ...request("Users"), event: [script("test", "const a = 2;", 'pm.environment.set("user-id", a);')] },
							request("Open", { auth: { type: "noauth" } }),
						],
					},
					{ ...request("Old"), event: [script("prerequest", 'postman.setEnvironmentVariable("x", 1);', "pm.sendRequest('https://a.test');")] },
				],
				{ event: [script("prerequest", "console.log('all');")] },
			),
		);
		const [old, users, open] = result.collections[0].requests;
		expect(users.auth).toEqual({ mode: "digest", usernameTemplate: "{{user}}", passwordTemplate: "{{pass}}" });
		expect(open.auth).toEqual({ mode: "none" });
		expect(old.auth).toEqual({ mode: "inherit" });
		expect(users.scripts.test).toBe('// From "Admin"\n{\nconst a = 1;\n}\n\nconst a = 2;\npm.environment.set("user_id", a);');
		expect(() => new Function("pm", users.scripts.test)).not.toThrow();
		expect(old.scripts.preRequest).toContain('pm.environment.set("x", 1)');
		expect(noteCodes(result)).toEqual(expect.arrayContaining(["script-parents", "script-api"]));
	});

	test("reads OAuth 2.0 and reports a type that it cannot send", async () => {
		const oauth = (rows) => ({ type: "oauth2", oauth2: Object.entries(rows).map(([key, value]) => ({ key, value })) });
		const result = await imported(
			collection([
				request("Client", { auth: oauth({ grant_type: "client_credentials", accessTokenUrl: "https://id.test/token", clientId: "app", clientSecret: "shh", scope: "read" }) }),
				request("Token only", { auth: oauth({ accessToken: "{{token}}" }) }),
				request("AWS", { auth: { type: "awsv4", awsv4: [{ key: "secretKey", value: "shh" }] } }),
			]),
		);
		const [client, token, aws] = result.collections[0].requests;
		expect(client.auth).toMatchObject({ mode: "oauth2", grant: "client_credentials", clientIdTemplate: "app", clientSecretTemplate: "{{client_secret}}", scopeTemplate: "read" });
		expect(token.auth).toEqual({ mode: "bearer", tokenTemplate: "{{token}}" });
		expect(aws.auth).toEqual({ mode: "none" });
		expect(result.notes.find((note) => note.code === "auth-unsupported").items).toEqual(["AWS"]);
		expect(JSON.stringify(result)).not.toContain("shh");
	});

	test("splits a large file and keeps each folder together", async () => {
		const folders = Array.from({ length: 25 }, (_, folder) => ({
			name: `Folder ${folder}`,
			item: Array.from({ length: folder === 0 ? 130 : 2 }, (_, index) => request(`R${folder}-${index}`)),
		}));
		const result = await imported(collection(folders));
		expect(result.collections.map((entry) => entry.name)).toEqual(["Shop", "Shop (2)", "Shop (3)"]);
		expect(result.collections.flatMap((entry) => entry.requests)).toHaveLength(130 + 48);
		expect(noteCodes(result)).toContain("split");
		for (const entry of result.collections) {
			const ids = new Set(entry.folders.map((folder) => folder.id));
			expect(entry.requests.every((item) => ids.has(item.folderId))).toBe(true);
		}
	});

	test("cuts values that are too large and never breaks on odd input", async () => {
		const big = "x".repeat(200_000);
		const result = await imported(
			collection([
				request("Big body", { method: "POST", body: { mode: "raw", raw: big } }),
				request("Big header", { header: [{ key: "X-Big", value: big }] }),
				request("Many rows", { header: Array.from({ length: 150 }, (_, index) => ({ key: `X-${index}`, value: "1" })) }),
				request("Bad method", { method: "GET /etc" }),
				request("Body on GET", { body: { mode: "raw", raw: "hi" } }),
				{ name: "Text only", request: "https://api.test/plain" },
				null,
				"text",
				{ name: "No request" },
				request("x".repeat(200), { url: null, header: "A: 1\nB: 2", body: null }),
			]),
		);
		const names = result.collections[0].requests.map((entry) => entry.name);
		expect(names).not.toContain("Bad method");
		expect(names).toContain("Text only");
		expect(names.at(-1)).toHaveLength(IMPORT_LIMITS.name);
		expect(noteCodes(result)).toEqual(expect.arrayContaining(["body-size", "value-size", "rows", "skipped", "body-method"]));
	});
});

describe("Postman environments", () => {
	test("reads values, disabled rows and secrets", async () => {
		const data = {
			name: "Staging",
			_postman_variable_scope: "environment",
			values: [
				{ key: "base-url", value: "https://staging.test", enabled: true },
				{ key: "page", value: 2, enabled: false },
				{ key: "apiKey", value: "live-token", type: "secret" },
			],
		};
		const result = await importJson(data);
		variablesSchema.parse(result.environment.variables);
		expect(result).toMatchObject({ ok: true, kind: "environment", format: "Postman environment", environment: { name: "Staging", global: false } });
		expect(result.environment.variables.map((row) => [row.key, row.value, row.enabled])).toEqual([
			["base_url", "https://staging.test", true],
			["page", "2", false],
			["apiKey", "", true],
		]);
		expect((await importJson(data, { keepSecrets: true })).environment.variables[2].value).toBe("live-token");
		expect((await importJson({ ...data, _postman_variable_scope: "globals" })).environment.global).toBe(true);
	});
});

const OPENAPI = `
openapi: 3.0.3
info: { title: Pet Shop, description: Pets }
servers:
  - url: https://{region}.pets.test/v1/
    variables: { region: { default: eu } }
  - url: https://us.pets.test
security: [{ token: [] }]
paths:
  /pets/{pet-id}/photo.{ext}:
    parameters:
      - { name: pet-id, in: path, required: true, schema: { type: string, example: p1 } }
    put:
      tags: [Photos]
      operationId: setPhoto
      security: [{ key: [] }]
      requestBody:
        content:
          multipart/form-data:
            schema: { type: object, properties: { caption: { type: string, example: Rex }, file: { type: string, format: binary } } }
  /pets:
    get:
      tags: [Pets]
      summary: List pets
      security: []
      parameters:
        - $ref: "#/components/parameters/Limit"
        - { name: q, in: query, schema: { type: string } }
        - { name: X-Trace, in: header, required: true, schema: { enum: [on, off] } }
        - { name: session, in: cookie }
    post:
      tags: [Pets]
      summary: Add a pet
      requestBody: { $ref: "#/components/requestBodies/Pet" }
components:
  parameters:
    Limit: { name: limit, in: query, required: true, schema: { type: integer, default: 20 } }
  requestBodies:
    Pet: { content: { application/json: { schema: { $ref: "#/components/schemas/Pet" } } } }
  schemas:
    Base: { type: object, properties: { id: { type: string, readOnly: true }, name: { type: string } } }
    Pet:
      allOf:
        - $ref: "#/components/schemas/Base"
        - type: object
          properties:
            age: { type: integer, minimum: 1 }
            parent: { $ref: "#/components/schemas/Pet" }
            tags: { type: array, items: { type: string, enum: [good, bad] } }
  securitySchemes:
    token: { type: oauth2, flows: { clientCredentials: { tokenUrl: https://id.pets.test/token, scopes: {} } } }
    key: { type: apiKey, in: header, name: X-API-Key }
`;

describe("OpenAPI", () => {
	test("reads YAML with references, examples, folders and authentication", async () => {
		const result = await readImport(OPENAPI);
		expect(result.error).toBeUndefined();
		const [pets] = result.collections;
		collectionAggregateSchema.parse(pets);
		expect(result.format).toBe("OpenAPI 3.0.3");
		expect(pets.folders.map((folder) => folder.name)).toEqual(["Photos", "Pets"]);
		expect(pets.variables.map((row) => [row.key, row.value])).toEqual([
			["base_url", "https://eu.pets.test/v1"],
			["client_id", ""],
			["client_secret", ""],
			["api_key", ""],
		]);
		const [photo, list, add] = pets.requests;
		expect(photo).toMatchObject({
			name: "setPhoto",
			method: "PUT",
			urlTemplate: "{{base_url}}/pets/:pet-id/photo.{{ext}}",
			pathVariables: [{ key: "pet-id", value: "p1" }],
			auth: { mode: "apiKey", key: "X-API-Key", valueTemplate: "{{api_key}}", in: "header" },
			body: { mode: "formdata", rows: [{ key: "caption", value: "Rex", type: "text" }, { key: "file", value: "", type: "file", file: null }] },
		});
		expect(list.auth).toEqual({ mode: "none" });
		expect(list.query.map((row) => [row.key, row.value, row.enabled])).toEqual([
			["limit", "20", true],
			["q", "", false],
		]);
		expect(list.headers).toMatchObject([{ key: "X-Trace", value: "on", enabled: true }]);
		expect(add.auth).toEqual({ mode: "inherit" });
		const body = JSON.parse(add.body.text);
		expect(body).toMatchObject({ name: "string", age: 1, tags: ["good"], parent: { age: 1 } });
		expect(body.id).toBeUndefined();
		expect(noteCodes(result)).toEqual(expect.arrayContaining(["servers", "cookies", "files"]));
	});

	test("does not use a base URL name that the active environment already has", async () => {
		const result = await readImport(OPENAPI, { takenNames: ["BASE_URL"] });
		expect(result.collections[0].requests[1].urlTemplate).toBe("{{pet_shop_base_url}}/pets");
	});

	test("asks for OpenAPI 3 when the file is Swagger 2.0", async () => {
		expect((await importJson({ swagger: "2.0", paths: {} })).error).toContain("Swagger 2.0");
	});

	test("does not follow links to other files and survives endless schemas", async () => {
		const wide = Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`f${index}`, { $ref: "#/components/schemas/Node" }]));
		const result = await importJson({
			openapi: "3.1.0",
			info: { title: "Loop" },
			paths: {
				"/a": { post: { requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Node" } } } } } },
				"/b": { $ref: "https://evil.test/paths.yaml" },
				"/c": { get: { parameters: [{ $ref: "#/components/parameters/Self" }] } },
			},
			components: { schemas: { Node: { type: "object", properties: wide } }, parameters: { Self: { $ref: "#/components/parameters/Self" } } },
		});
		const [loop] = result.collections;
		collectionAggregateSchema.parse(loop);
		expect(loop.requests.map((entry) => entry.name)).toEqual(["POST /a", "GET /c"]);
		expect(noteCodes(result)).toEqual(expect.arrayContaining(["remote-reference", "server-relative"]));
	});
});

describe("format detection", () => {
	test("reads cURL text as a draft", async () => {
		const result = await readImport("  curl https://api.test/items");
		expect(result).toMatchObject({ ok: true, kind: "curl", parsed: { ok: true } });
	});

	test("explains what is wrong with a file", async () => {
		expect((await readImport("hello")).error).toContain("Tracer cannot read this");
		expect((await readImport('{"info":')).error).toContain("This JSON is not");
		expect((await readImport("openapi: 3.0.0\npaths: [")).error).toContain("This YAML is not correct");
		expect((await importJson({ requests: [], order: [] })).error).toContain("v1");
		expect((await importJson({ hello: 1 })).error).toContain("Tracer cannot read this");
		expect((await importJson(collection([]))).error).toContain("no requests");
		expect((await readImport("x".repeat(IMPORT_LIMITS.fileBytes + 1))).error).toContain("5 MB");
	});

	test("stops a YAML file that repeats itself without end", async () => {
		const lines = ["openapi: 3.0.0", "a0: &a0 [x, x, x, x, x, x, x, x, x, x]"];
		for (let index = 1; index < 9; index += 1) lines.push(`a${index}: &a${index} [${Array(10).fill(`*a${index - 1}`).join(", ")}]`);
		const started = performance.now();
		expect((await readImport(lines.join("\n"))).ok).toBe(false);
		expect(performance.now() - started).toBeLessThan(2000);
	});
});
