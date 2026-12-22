import { expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { createSchema } from "./collection.controller.js";

const folderId = randomUUID();
const request = (extra = {}) => ({
	schemaVersion: 1,
	id: randomUUID(),
	folderId,
	name: "List orders",
	method: "GET",
	urlTemplate: "{{base_url}}/orders",
	query: [],
	headers: [],
	body: { mode: "none" },
	auth: { mode: "inherit" },
	scripts: { preRequest: "", test: "" },
	assertions: [],
	settings: { timeoutMs: 15000 },
	...extra,
});

test("a new collection needs a name only", () => {
	expect(createSchema.parse({ name: " Orders " })).toEqual({
		name: "Orders",
		description: "",
		variables: [],
		auth: { mode: "none" },
		folders: [],
		requests: [],
	});
	expect(() => createSchema.parse({})).toThrow();
	expect(() => createSchema.parse({ name: "Orders", ownerProfileId: "someone" })).toThrow();
});

test("an import creates folders and requests in the same call", () => {
	const input = { name: "Orders", folders: [{ id: folderId, name: "Refunds" }], requests: [request()] };
	const created = createSchema.parse(input);
	expect(created.folders).toEqual(input.folders);
	expect(created.requests[0].folderId).toBe(folderId);
});

test("an import follows the same rules as an update", () => {
	const folders = [{ id: folderId, name: "Refunds" }];
	expect(() => createSchema.parse({ name: "Orders", requests: [request()] })).toThrow("folder does not exist");
	expect(() => createSchema.parse({ name: "Orders", folders, requests: [request({ auth: { mode: "bearer", tokenTemplate: "literal" } })] })).toThrow(
		"variable reference",
	);
	expect(() => createSchema.parse({ name: "Orders", folders, requests: Array.from({ length: 101 }, () => request()) })).toThrow("at most 100 requests");
	expect(() => createSchema.parse({ name: "Orders", auth: { mode: "inherit" } })).toThrow("cannot inherit");
});
