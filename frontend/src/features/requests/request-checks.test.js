import { describe, expect, test } from "bun:test";
import { KEY_NAME_MESSAGE, REFERENCE_MESSAGE, authProblems, seedOverride, sendProblems, timeoutBlur, timeoutEdit } from "./request-checks.js";

const bounds = { min: 100, max: 30000 };

describe("timeout field", () => {
	test("above the max commits the max and shows it", () => {
		expect(timeoutEdit("50000", bounds)).toEqual({ text: "30000", commit: 30000 });
	});

	test("below the min stays uncommitted while typing, then clamps on blur", () => {
		expect(timeoutEdit("5", bounds)).toEqual({ text: "5", commit: null });
		expect(timeoutBlur("5", 2000, bounds)).toBe(100);
	});

	test("in range commits whole milliseconds", () => {
		expect(timeoutEdit("2500", bounds)).toEqual({ text: "2500", commit: 2500 });
		expect(timeoutEdit("2500.6", bounds)).toEqual({ text: "2501", commit: 2501 });
	});

	test("an empty field commits nothing and reverts on blur", () => {
		expect(timeoutEdit("", bounds)).toEqual({ text: "", commit: null });
		expect(timeoutBlur("", 2000, bounds)).toBe(2000);
	});
});

describe("auth problems", () => {
	test("saved credentials must hold a variable reference", () => {
		expect(authProblems({ mode: "bearer", tokenTemplate: "abc123" }, { saved: true })).toEqual({
			tokenTemplate: { message: REFERENCE_MESSAGE, empty: false },
		});
		expect(authProblems({ mode: "bearer", tokenTemplate: "{{orders_token}}" }, { saved: true })).toEqual({});
		expect(
			Object.keys(authProblems({ mode: "basic", usernameTemplate: "{{user}}", passwordTemplate: "" }, { saved: true })),
		).toEqual(["passwordTemplate"]);
	});

	test("send-only overrides may hold literal values but an API key needs a name", () => {
		expect(authProblems({ mode: "bearer", tokenTemplate: "abc123" }, { saved: false })).toEqual({});
		expect(authProblems({ mode: "apiKey", key: "  ", valueTemplate: "secret", in: "header" }, { saved: false })).toEqual({
			key: { message: KEY_NAME_MESSAGE, empty: true },
		});
	});

	test("sendProblems counts saved and override problems", () => {
		const result = sendProblems({
			auth: { mode: "inherit" },
			authOverride: { mode: "apiKey", key: "", valueTemplate: "x", in: "query" },
		});
		expect(result.count).toBe(1);
		expect(sendProblems({ auth: { mode: "none" }, authOverride: null }).count).toBe(0);
	});
});

describe("seedOverride", () => {
	test("copies the request auth", () => {
		const auth = { mode: "bearer", tokenTemplate: "{{orders_token}}" };
		const seeded = seedOverride(auth, null);
		expect(seeded).toEqual(auth);
		expect(seeded).not.toBe(auth);
	});

	test("copies the collection auth when the request inherits", () => {
		const collectionAuth = { mode: "apiKey", key: "X-Key", valueTemplate: "{{key}}", in: "header" };
		expect(seedOverride({ mode: "inherit" }, collectionAuth)).toEqual(collectionAuth);
		expect(seedOverride({ mode: "inherit" }, null)).toEqual({ mode: "none" });
	});
});
