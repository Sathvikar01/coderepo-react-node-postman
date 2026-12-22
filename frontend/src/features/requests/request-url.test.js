import { describe, expect, test } from "bun:test";
import {
	composeUrl,
	mergePathVariables,
	mergeQueryRows,
	normalizeRequestUrl,
	parseQuery,
	pathVariableNames,
	requestPatchFromUrl,
	urlTextMatches,
} from "./request-url.js";

const row = (key, value, enabled = true) => ({ id: `${key}-${value}`, key, value, enabled });
const plain = (rows) => rows.map((item) => [item.key, item.value, item.enabled]);

describe("URL text to rows", () => {
	test("reads pairs in order, keeps duplicates and decodes escapes", () => {
		expect(parseQuery("a=1&a=2&q=a%20b+c&flag&=x")).toEqual([
			["a", "1"],
			["a", "2"],
			["q", "a b c"],
			["flag", ""],
			["", "x"],
		]);
	});

	test("keeps variables and half-typed escapes as written", () => {
		expect(parseQuery("id={{order_id}}&x={{ a }}%2&{{key}}=1")).toEqual([
			["id", "{{order_id}}"],
			["x", "{{ a }}%2"],
			["{{key}}", "1"],
		]);
	});

	test("typing a query fills the rows and leaves the URL without it", () => {
		const patch = requestPatchFromUrl("{{base_url}}/orders?status=paid&page=2#top", { query: [] });
		expect(patch.urlTemplate).toBe("{{base_url}}/orders#top");
		expect(plain(patch.query)).toEqual([
			["status", "paid", true],
			["page", "2", true],
		]);
	});

	test("disabled and blank rows stay in place when the URL changes", () => {
		const rows = [row("off", "1", false), row("a", "1"), { id: "blank", key: "", value: "", enabled: true }, row("b", "2"), row("off2", "x", false)];
		const next = mergeQueryRows(rows, [["a", "1"], ["b", "3"], ["c", "4"]]);
		expect(plain(next)).toEqual([
			["off", "1", false],
			["a", "1", true],
			["", "", true],
			["b", "3", true],
			["off2", "x", false],
			["c", "4", true],
		]);
		expect(next[1]).toBe(rows[1]);
		expect(next[3].id).toBe(rows[3].id);
	});

	test("removing a middle pair removes only that row", () => {
		const rows = [row("a", "1"), row("b", "2"), row("c", "3")];
		const next = mergeQueryRows(rows, [["a", "1"], ["c", "3"]]);
		expect(next).toEqual([rows[0], rows[2]]);
	});
});

describe("rows to URL text", () => {
	test("shows enabled rows only and encodes what would break the address", () => {
		const request = { urlTemplate: "{{base_url}}/x#frag", query: [row("a b", "1&2"), row("off", "1", false), row("t", "{{token}}"), row("p", "50%+#"), row("k=y", "v=w")] };
		expect(composeUrl(request)).toBe("{{base_url}}/x?a%20b=1%262&t={{token}}&p=50%25%2B%23&k%3Dy=v=w#frag");
	});

	test("the address reads back as the same rows", () => {
		const request = { urlTemplate: "https://a.test/x", query: [row("q", "a+b c%20&é=1"), row("empty", ""), row("v", "{{a}}{{b}}")] };
		const text = composeUrl(request);
		expect(urlTextMatches(text, request)).toBe(true);
		expect(plain(requestPatchFromUrl(text, { query: [] }).query)).toEqual(plain(request.query));
	});

	test("typed text matches while it means the same request", () => {
		const request = { urlTemplate: "https://a.test/", query: [row("q", "a b")] };
		expect(urlTextMatches("https://a.test/?q=a+b", request)).toBe(true);
		expect(urlTextMatches("https://a.test/?q=a%20b", request)).toBe(true);
		expect(urlTextMatches("https://a.test/?q=ab", request)).toBe(false);
		expect(urlTextMatches("https://a.test/", request)).toBe(false);
	});
});

describe("path variables", () => {
	test("finds whole segments only, not ports, schemes or query text", () => {
		expect(pathVariableNames("http://localhost:8000/orders/:id/items/:item_id?x=/:no#/:frag")).toEqual(["id", "item_id"]);
		expect(pathVariableNames("{{base_url}}/:id")).toEqual(["id"]);
		expect(pathVariableNames("https://a.test/a:b/12:30")).toEqual([]);
		expect(pathVariableNames("https://:host/x")).toEqual([]);
	});

	test("keeps values, carries a value through a rename and drops removed names", () => {
		const first = mergePathVariables(undefined, "{{b}}/orders/:id");
		first[0].value = "42";
		const renamed = mergePathVariables(first, "{{b}}/orders/:ids");
		expect(renamed[0]).toMatchObject({ id: first[0].id, key: "ids", value: "42" });
		expect(mergePathVariables(first, "{{b}}/:id/:other").map((item) => [item.key, item.value])).toEqual([["id", "42"], ["other", ""]]);
		expect(mergePathVariables(first, "{{b}}/orders")).toBeUndefined();
	});
});

test("a saved request with the query inside the URL opens with rows", () => {
	const request = { urlTemplate: "https://a.test/x?a=1&b={{b}}", query: [row("c", "3")] };
	const next = normalizeRequestUrl(request);
	expect(next.urlTemplate).toBe("https://a.test/x");
	expect(plain(next.query)).toEqual([["a", "1", true], ["b", "{{b}}", true], ["c", "3", true]]);
	expect("pathVariables" in next).toBe(false);
});
