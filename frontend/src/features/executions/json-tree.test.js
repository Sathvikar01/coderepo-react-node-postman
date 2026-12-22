import { expect, test } from "bun:test";
import { openDepthFor } from "./JsonTree.jsx";

test("opens a normal response completely", () => {
	expect(openDepthFor({ data: [{ id: "a", lines: [{ sku: "x", tags: ["new"] }] }], page: { next: null } })).toBe(Number.POSITIVE_INFINITY);
	expect(openDepthFor("text")).toBe(Number.POSITIVE_INFINITY);
});

test("keeps the deep levels of a large response closed", () => {
	const row = { id: 1, name: "a", address: { city: "b", street: "c" } };
	expect(openDepthFor({ data: Array.from({ length: 90 }, () => row) })).toBe(3);
	expect(openDepthFor(Array.from({ length: 900 }, () => row))).toBe(2);
});
