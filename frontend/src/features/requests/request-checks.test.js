import { describe, expect, test } from "bun:test";
import { KEY_NAME_MESSAGE, REFERENCE_MESSAGE, authProblems, grantPatch, seedOverride, sendProblems, timeoutBlur, timeoutEdit } from "./request-checks.js";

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
			request: { auth: { mode: "inherit" } },
			authOverride: { mode: "apiKey", key: "", valueTemplate: "x", in: "query" },
		});
		expect(result.count).toBe(1);
		expect(result.section).toBe("auth");
		expect(sendProblems({ request: { auth: { mode: "none" } }, authOverride: null }).count).toBe(0);
	});

	test("digest credentials follow the same rule as basic", () => {
		expect(Object.keys(authProblems({ mode: "digest", usernameTemplate: "alex", passwordTemplate: "{{pw}}" }, { saved: true }))).toEqual(["usernameTemplate"]);
	});

	test("another OAuth grant does not keep a hidden password", () => {
		const auth = { mode: "oauth2", grant: "password", passwordTemplate: "typed" };
		expect(grantPatch(auth, "client_credentials")).toEqual({ grant: "client_credentials", passwordTemplate: "" });
		expect(grantPatch({ ...auth, passwordTemplate: "{{password}}" }, "authorization_code")).toEqual({ grant: "authorization_code" });
		expect(grantPatch({ ...auth, grant: "authorization_code" }, "password")).toEqual({ grant: "password" });
	});

	test("OAuth 2.0 names the fields that the chosen grant needs", () => {
		const auth = { mode: "oauth2", grant: "authorization_code", tokenUrlTemplate: "", clientIdTemplate: "tracer", clientSecretTemplate: "" };
		expect(Object.keys(authProblems(auth, { saved: true })).sort()).toEqual(["authorizationUrlTemplate", "tokenUrlTemplate"]);
		const literal = { ...auth, authorizationUrlTemplate: "https://a.test", tokenUrlTemplate: "https://a.test", clientSecretTemplate: "abc" };
		expect(authProblems(literal, { saved: true })).toEqual({ clientSecretTemplate: { message: REFERENCE_MESSAGE, empty: false } });
	});
});

describe("path variables", () => {
	test("an empty value stops the send and points to the Params section", () => {
		const request = { auth: { mode: "none" }, pathVariables: [{ id: "a", key: "id", value: " ", enabled: true }, { id: "b", key: "item", value: "{{item}}", enabled: true }] };
		const result = sendProblems({ request, authOverride: null });
		expect(Object.keys(result.path)).toEqual(["a"]);
		expect(result).toMatchObject({ count: 1, section: "params" });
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
