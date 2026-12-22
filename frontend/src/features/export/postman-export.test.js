import { describe, expect, test } from "bun:test";
import { collectionAggregateSchema } from "../../../../backend/src/shared/utils/schemas.js";
import { readImport } from "../import/import-file.js";
import { importedRequestDefinition } from "../import/import-draft.js";
import { postmanFileName, toPostmanCollection } from "./postman-export.js";

const FOLDER = { id: crypto.randomUUID(), name: "Orders" };
const request = (name, extra = {}) => ({ ...importedRequestDefinition({ name, urlTemplate: "https://api.test/items", auth: { mode: "inherit" }, ...extra }), ...(extra.folderId ? { folderId: extra.folderId } : {}) });
const file = { fileId: "a".repeat(24), name: "photo.png", contentType: "image/png", size: 3, sha256: "b".repeat(64) };
const row = (key, value, extra = {}) => ({ key, value, enabled: true, ...extra });

const collection = {
	name: "Shop API",
	description: "All orders",
	auth: { mode: "bearer", tokenTemplate: "{{token}}" },
	folders: [FOLDER],
	variables: [
		{ id: crypto.randomUUID(), key: "base", kind: "plain", value: "https://api.test", enabled: true },
		{ id: crypto.randomUUID(), key: "token", kind: "plain", value: "live-token-1", enabled: true },
		{ id: crypto.randomUUID(), key: "vault", kind: "secretRef", alias: "ORDERS", enabled: true },
	],
	requests: [
		request("Path and query", {
			folderId: FOLDER.id,
			urlTemplate: "{{base}}:8080/orders/:id#top",
			query: [row("expand", "a b"), row("debug", "1", { enabled: false })],
			pathVariables: [row("id", "{{order_id}}")],
			headers: [row("Accept", "text/csv"), row("X-Api-Key", "live-token-2")],
		}),
		request("Digest", { auth: { mode: "digest", usernameTemplate: "{{user}}", passwordTemplate: "{{pass}}" } }),
		request("Key", { auth: { mode: "apiKey", key: "k", valueTemplate: "{{key}}", in: "query" } }),
		request("Client", {
			auth: { mode: "oauth2", grant: "password", tokenUrlTemplate: "https://id.test/token", clientIdTemplate: "app", clientSecretTemplate: "{{client_secret}}", usernameTemplate: "ada", passwordTemplate: "{{pass}}", scopeTemplate: "read", clientAuth: "body" },
		}),
		request("Json", { method: "POST", body: { mode: "json", text: '{"a":{{n}}}' } }),
		request("Xml", { method: "PURGE", body: { mode: "text", text: "<a/>", contentType: "application/xml" } }),
		request("Form", { method: "POST", body: { mode: "urlencoded", rows: [row("a", "1")] } }),
		request("Upload", { method: "POST", body: { mode: "formdata", rows: [row("note", "hi", { type: "text" }), row("photo", "", { type: "file", file })] } }),
		request("Binary", { method: "PUT", body: { mode: "binary", file } }),
		request("Graph", { method: "POST", body: { mode: "graphql", query: "query A { me }", variables: "{}", operationName: "A" } }),
		request("Open", { auth: { mode: "none" }, scripts: { preRequest: "pm.variables.set('a', 1);", test: "pm.test('own', () => {});" } }),
	],
};

const strip = (value) => JSON.parse(JSON.stringify(value, (key, entry) => (["id", "folderId", "file"].includes(key) ? undefined : entry)));

describe("collection export", () => {
	test("an exported collection comes back the same", async () => {
		const { file: exported } = toPostmanCollection(collection);
		const result = await readImport(JSON.stringify(exported));
		expect(result.ok).toBe(true);
		const [back] = result.collections;
		collectionAggregateSchema.parse(back);
		expect(back.name).toBe("Shop API");
		expect(back.auth).toEqual(collection.auth);
		const byName = (list) => Object.fromEntries(strip(list).map((entry) => [entry.name, entry]));
		const expected = byName(collection.requests);
		// The literal key became a variable.
		expected["Path and query"].headers[1].value = "{{x_api_key}}";
		expect(byName(back.requests)).toEqual(expected);
		expect(back.requests.find((entry) => entry.name === "Path and query").folderId).toBe(back.folders[0].id);
	});

	test("leaves every secret value out of the file", () => {
		const { file: exported, secrets } = toPostmanCollection(collection);
		expect(JSON.stringify(exported)).not.toContain("live-token");
		expect(JSON.stringify(exported)).not.toContain("ORDERS");
		expect(secrets.sort()).toEqual(["token", "vault", "x_api_key"]);
	});

	test("gives Postman the parts of a URL", () => {
		const { file: exported } = toPostmanCollection({
			...collection,
			requests: [
				request("Full", { urlTemplate: "https://api.shop.test:8443/v1/orders", query: [row("a", "1")] }),
				request("Variable", { urlTemplate: "{{base}}/orders" }),
				request("Bare", { urlTemplate: "" }),
			],
		});
		const urls = Object.fromEntries(exported.item.filter((item) => item.request).map((item) => [item.name, item.request.url]));
		expect(urls.Full).toMatchObject({ raw: "https://api.shop.test:8443/v1/orders?a=1", protocol: "https", host: ["api", "shop", "test"], port: "8443", path: ["v1", "orders"] });
		expect(urls.Variable).toMatchObject({ raw: "{{base}}/orders", host: ["{{base}}"], path: ["orders"] });
		expect(urls.Bare).toEqual({ raw: "" });
	});

	test("writes checks as tests that give the same answer", () => {
		const check = (values) => ({ id: crypto.randomUUID(), enabled: true, path: "", expected: "", valueType: "string", min: null, max: null, name: `${values.target} ${values.operator}`, ...values });
		const assertions = [
			check({ target: "status", operator: "equals", expected: "200" }),
			check({ target: "status", operator: "range", min: 200, max: 299 }),
			check({ target: "header", operator: "contains", path: "content-type", expected: "json" }),
			check({ target: "body", operator: "contains", expected: 'a"b' }),
			check({ target: "json", operator: "equals", path: "data[0].total", expected: "3", valueType: "number" }),
			check({ target: "json", operator: "exists", path: "data[9].id", name: "missing" }),
			check({ target: "status", operator: "equals", expected: "500", enabled: false, name: "off" }),
		];
		const { file: exported } = toPostmanCollection({ ...collection, requests: [{ ...request("Checks"), assertions }] });
		const script = exported.item.at(-1).event.find((event) => event.listen === "test").script.exec.join("\n");
		const results = {};
		const text = '{"data":[{"total":3}],"note":"a\\"b"}';
		const pm = {
			test: (name, run) => {
				try {
					run();
					results[name] = true;
				} catch {
					results[name] = false;
				}
			},
			expect: (actual) => ({
				to: {
					equal: (value) => expect(actual).toBe(value),
					include: (value) => expect(actual).toContain(value),
				},
			}),
			response: { code: 200, text: () => 'x a"b', json: () => JSON.parse(text), headers: { has: () => true, get: () => "application/json" } },
		};
		new Function("pm", script)(pm);
		expect(results).toEqual({ "status equals": true, "status range": true, "header contains": true, "body contains": true, "json equals": true, missing: false });
	});

	test("makes a safe file name", () => {
		expect(postmanFileName("Shop / API: v2")).toBe("shop-api-v2.postman_collection.json");
		expect(postmanFileName("../..")).toBe("collection.postman_collection.json");
	});
});
