import { describe, expect, test } from "bun:test";
import { DATA_LIMITS, iterationLabel, parseDataFile } from "./data-file.js";

describe("CSV data file", () => {
	test("reads quotes, line breaks, empty cells and a byte order mark", () => {
		const result = parseDataFile('\uFEFFsku,note,total\r\nA1,"5"" pipe, blue",3\r\n\r\nB2,"two\nlines"\r\n');
		expect(result).toMatchObject({ ok: true, columns: ["sku", "note", "total"], renamed: [] });
		expect(result.rows).toEqual([
			{ sku: "A1", note: '5" pipe, blue', total: "3" },
			{ sku: "B2", note: "two\nlines", total: "" },
		]);
	});

	test("finds the separator", () => {
		expect(parseDataFile("a;b\n1,5;2").rows).toEqual([{ a: "1,5", b: "2" }]);
		expect(parseDataFile("a\tb\n1\t2").rows).toEqual([{ a: "1", b: "2" }]);
		expect(parseDataFile("a\n1\n2").rows).toEqual([{ a: "1" }, { a: "2" }]);
	});

	test("makes valid variable names and says which changed", () => {
		expect(parseDataFile("order id,2nd\n1,2")).toMatchObject({ columns: ["order_id", "_2nd"], renamed: ["order id → order_id", "2nd → _2nd"] });
	});

	test("explains each problem", () => {
		expect(parseDataFile("a,b\n1,2,3").error).toContain("Row 1 has 3 values");
		expect(parseDataFile('a\n"open').error).toContain("not closed");
		expect(parseDataFile("a,,c\n1,2,3").error).toContain("Column 2 has no name");
		expect(parseDataFile("a b,a_b\n1,2").error).toContain('Two columns have the name "a_b"');
		expect(parseDataFile("a,b").error).toContain("no rows");
		expect(parseDataFile("  \n").error).toContain("empty");
		expect(parseDataFile(`a\n${"1\n".repeat(101)}`).error).toContain("101 rows");
		expect(parseDataFile(`a\n${"x".repeat(DATA_LIMITS.rowBytes)}`).error).toContain("larger than 16 KB");
		expect(parseDataFile(`a\n${`${"x".repeat(9000)}\n`.repeat(40)}`).error).toContain("256 KB");
	});
});

describe("JSON data file", () => {
	test("reads objects and turns every value into text", () => {
		const result = parseDataFile('[{"id":1,"on":true},{"id":null,"tags":["a"]}]');
		expect(result.columns).toEqual(["id", "on", "tags"]);
		expect(result.rows).toEqual([
			{ id: "1", on: "true", tags: "" },
			{ id: "", on: "", tags: '["a"]' },
		]);
	});

	test("explains each problem", () => {
		expect(parseDataFile("[{]").error).toContain("not correct");
		expect(parseDataFile('{"a":1}').error).toContain("list of objects");
		expect(parseDataFile("[1]").error).toContain("Row 1 is not an object");
		expect(parseDataFile("[]").error).toContain("no rows");
	});

	test("does not let a column change how objects work", () => {
		const result = parseDataFile('[{"__proto__":"x","a":"1"}]');
		expect(result.rows[0].a).toBe("1");
		expect(({}).x).toBeUndefined();
	});
});

test("names a row by its first column and hides secrets", () => {
	const data = parseDataFile("sku\nA1\n");
	expect(iterationLabel(data, 1)).toBe("Row 1, sku A1");
	expect(iterationLabel(parseDataFile("token\nabc"), 1)).toBe("Row 1, token ••••••");
	expect(iterationLabel(null, 2)).toBe("Iteration 2");
});
