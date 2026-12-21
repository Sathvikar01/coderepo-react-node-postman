import { describe, expect, test } from "bun:test";
import { createGlobalsService } from "./globals.service.js";
import { copySession, createSessionVariableStore } from "./session-variables.js";

const scope = (role) => ({ workspaceId: "w", actorProfileId: "p", role });
const memory = () => {
	let stored = null;
	return {
		find: async () => stored,
		replace: async (workspaceId, expected, input) => {
			if ((stored?.revision ?? 0) !== expected) {
				if (expected === 0) throw Object.assign(new Error("duplicate"), { code: 11000 });
				return null;
			}
			stored = { workspaceId, ...input, revision: expected + 1 };
			return stored;
		},
	};
};
const variable = { id: "a", key: "region", kind: "plain", value: "eu", enabled: true };

describe("global variables", () => {
	test("save with a revision, and a stale save is refused", async () => {
		const recorded = [];
		const service = createGlobalsService({ repository: memory(), record: async (entry) => recorded.push(entry) });
		const editor = scope("EDITOR");
		expect(await service.get(editor)).toMatchObject({ revision: 0, variables: [] });
		expect(await service.replace(editor, 0, [variable])).toMatchObject({ revision: 1 });
		await expect(service.replace(editor, 0, [])).rejects.toMatchObject({ code: "GLOBALS_REVISION_CONFLICT", details: { currentRevision: 1 } });
		expect((await service.forExecution("w")).variables).toEqual([variable]);
		expect(await service.forExecution(null)).toBeNull();
		expect(recorded.map((entry) => entry.action)).toEqual(["globals.updated"]);
		expect(JSON.stringify(recorded)).not.toContain("region");
	});

	test("a viewer can read them but not change them", async () => {
		const service = createGlobalsService({ repository: memory(), record: async () => null });
		const viewer = scope("VIEWER");
		expect((await service.get(viewer)).variables).toEqual([]);
		await expect(service.replace(viewer, 0, [variable])).rejects.toMatchObject({ statusCode: 403 });
	});
});

describe("session values", () => {
	const at = (overrides = {}) => ({ profileId: "p", workspaceId: "w", environmentId: "e1", collectionId: "c1", ...overrides });

	test("belong to one person, one workspace and one environment", () => {
		const store = createSessionVariableStore();
		const session = store.session(at());
		for (const [scopeName, key] of [["environment", "a"], ["globals", "g"], ["collection", "c"]]) expect(session.write(scopeName, key, "v")).toBe(true);
		expect(store.list("p", "w")).toHaveLength(3);
		expect(store.list("q", "w")).toEqual([]);
		expect(store.list("p", "other")).toEqual([]);
		expect(store.session(at({ environmentId: "e2" })).read("environment").size).toBe(0);
		expect(store.session(at({ environmentId: "e2" })).read("globals").get("g")).toBe("v");
		expect(store.session(at({ environmentId: null })).write("environment", "a", "v")).toBe(false);
	});

	test("have a limit for each scope", () => {
		const session = createSessionVariableStore().session(at());
		for (let index = 0; index < 100; index += 1) session.write("globals", `k${index}`, "v");
		expect(session.write("globals", "one_more", "v")).toBe(false);
		expect(session.write("globals", "k1", "changed")).toBe(true);
	});

	test("expire after a time without use and clear by scope", () => {
		let now = 0;
		const store = createSessionVariableStore({ now: () => now });
		store.session(at()).write("globals", "g", "v");
		now = 13 * 60 * 60 * 1000;
		expect(store.list("p", "w")).toEqual([]);
		store.session(at()).write("globals", "g", "v");
		store.session(at()).write("environment", "a", "v");
		expect(store.clear("p", "w", { scope: "environment", scopeId: "e1" })).toBe(1);
		expect(store.list("p", "w").map((entry) => entry.key)).toEqual(["g"]);
	});

	test("a run copy does not change the original", () => {
		const store = createSessionVariableStore();
		const session = store.session(at());
		session.write("globals", "g", "1");
		const copy = copySession(session);
		copy.write("globals", "g", "2");
		expect(copy.read("globals").get("g")).toBe("2");
		expect(session.read("globals").get("g")).toBe("1");
	});
});
