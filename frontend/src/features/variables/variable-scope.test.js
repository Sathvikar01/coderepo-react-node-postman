import { describe, expect, test } from "bun:test";
import { buildVariableScope, describeVariable, isOneReference, markParts, openReferenceAt, referencesAt, suggestNames } from "./variable-scope.js";

const plain = (key, value, enabled = true) => ({ id: key, key, kind: "plain", value, enabled });
const secret = (key, alias) => ({ id: key, key, kind: "secretRef", alias, enabled: true });
const scope = buildVariableScope({
	globals: { variables: [plain("base", "global"), plain("only_global", "g")] },
	collection: { _id: "c1", name: "Orders", variables: [plain("base", "collection"), plain("page", "1")] },
	environment: { _id: "e1", name: "Local", variables: [plain("base", "environment"), secret("key", "ALIAS"), plain("off", "x", false), plain("access_token", "plain-secret")] },
	aliases: [{ alias: "ALIAS", configured: true }],
	session: [
		{ scope: "environment", scopeId: "e1", key: "order_id", value: "ord_1" },
		{ scope: "environment", scopeId: "other", key: "foreign", value: "no" },
		{ scope: "globals", scopeId: null, key: "session_token", value: "abc" },
		{ scope: "collection", scopeId: "c1", key: "page", value: null },
	],
});

describe("variable scope", () => {
	test("the closest scope wins, as on the server", () => {
		expect(scope.lookup("base")).toMatchObject({ state: "set", value: "environment", source: "Environment, Local" });
		expect(scope.lookup("only_global")).toMatchObject({ value: "g", source: "Global variable" });
	});

	test("session values count only in their own environment and collection", () => {
		expect(scope.lookup("order_id")).toMatchObject({ value: "ord_1", session: true });
		expect(scope.lookup("foreign").state).toBe("missing");
		expect(scope.lookup("page").state).toBe("missing");
	});

	test("a secret value never appears in the entry or its text", () => {
		for (const name of ["key", "access_token", "session_token"]) {
			const entry = scope.lookup(name);
			expect(["secret", "masked"]).toContain(entry.state);
			expect(JSON.stringify(entry) + describeVariable(entry)).not.toMatch(/plain-secret|abc/);
		}
		expect(describeVariable(buildVariableScope({ environment: { _id: "e", name: "L", variables: [secret("k", "X")] }, aliases: [{ alias: "X", configured: false }] }).lookup("k"))).toContain("no value");
	});

	test("missing and turned-off variables say so", () => {
		expect(describeVariable(scope.lookup("nope"))).toBe("Not set");
		expect(describeVariable(scope.lookup("off"))).toContain("turned off");
		expect(buildVariableScope({ ready: false }).lookup("x").state).toBe("unknown");
	});
});

describe("references in a text", () => {
	const text = "{{base}}/orders/{{ id }}?x={{bad";
	test("marks keep the text exactly", () => {
		expect(markParts(text).map((part) => part.text).join("")).toBe(text);
		expect(markParts(text).filter((part) => part.name).map((part) => part.name)).toEqual(["base", "id"]);
	});
	test("the caret finds the reference it touches, a selection finds all", () => {
		expect(referencesAt(text, 3).map((item) => item.name)).toEqual(["base"]);
		expect(referencesAt(text, 12)).toEqual([]);
		expect(referencesAt(text, 0, text.length).map((item) => item.name)).toEqual(["base", "id"]);
	});
	test("an open reference offers names and replaces the whole token", () => {
		expect(openReferenceAt(text, text.length)).toEqual({ start: 27, end: 32, typed: "bad" });
		expect(openReferenceAt("a{{ba}}b", 5)).toEqual({ start: 1, end: 7, typed: "ba" });
		expect(openReferenceAt("{{base}} x", 10)).toBeNull();
		expect(suggestNames(["base", "database", "id"], "ba")).toEqual(["base", "database"]);
	});

	test("a masked field shows a lone reference, and nothing that can hold a secret", () => {
		for (const text of ["{{orders_token}}", " {{ token }} ", "{{", "{{tok", "{{tok}"]) expect(isOneReference(text)).toBe(true);
		for (const text of ["", null, "abc", "s3cret{{x}}", "{{x}}s3cret", "{{a}}{{b}}", "{x}"]) expect(isOneReference(text)).toBe(false);
	});
});
