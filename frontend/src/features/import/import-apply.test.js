import { describe, expect, test } from "bun:test";
import { applyImport, countImport, mergeGlobals } from "./import-apply.js";

const collection = (name, count = 1) => ({ name, folders: [], requests: Array.from({ length: count }, (_, id) => ({ id })) });
const row = (key, value = "") => ({ key, value });
const results = [
	{ kind: "collection", collections: [collection("Shop", 2), collection("Shop (2)")] },
	{ kind: "environment", environment: { name: "Local", global: false, variables: [row("a")] } },
	{ kind: "environment", environment: { name: "Globals", global: true, variables: [row("b"), row("c")] } },
];

function api(overrides = {}) {
	return {
		collectionNames: ["shop"],
		environmentNames: ["Local"],
		createCollection: async (input) => input,
		createEnvironment: async (input) => input,
		addGlobals: async (variables) => ({ added: variables.length }),
		...overrides,
	};
}

describe("import", () => {
	test("counts what the button and the message show", () => {
		expect(countImport(results)).toEqual({ collections: 2, requests: 3, environments: 1, globals: 2 });
	});

	test("gives each item a free name and saves in order", async () => {
		const saved = await applyImport(results, api());
		expect(saved.collections.map((entry) => entry.name)).toEqual(["Shop (2)", "Shop (2) (2)"]);
		expect(saved.environments.map((entry) => entry.name)).toEqual(["Local (2)"]);
		expect(saved.globals).toEqual({ added: 2 });
		expect(saved.error).toBeNull();
	});

	test("stops at the first failure and says what was not saved", async () => {
		let calls = 0;
		const createCollection = async (input) => {
			calls += 1;
			if (calls === 2) throw new Error("This workspace has reached the 50 collection limit.");
			return input;
		};
		const saved = await applyImport(results, api({ createCollection }));
		expect(saved.collections).toHaveLength(1);
		expect(saved.environments).toHaveLength(0);
		expect(saved.error).toBe("Shop (2) (2) was not imported. This workspace has reached the 50 collection limit.");
	});

	test("does not overwrite a global that exists", () => {
		const merged = mergeGlobals([row("Token", "mine")], [row("token", "theirs"), row("new", "1")]);
		expect(merged.variables).toEqual([row("Token", "mine"), row("new", "1")]);
		expect(merged).toMatchObject({ added: 1, skipped: 1 });
		expect(mergeGlobals([row("a"), row("b")], [row("c"), row("d")], 3)).toMatchObject({ added: 1, skipped: 1 });
	});
});
