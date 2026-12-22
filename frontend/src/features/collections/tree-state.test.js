import { describe, expect, test } from "bun:test";
import { readTree } from "./tree-state.js";

const storageWith = (value) => ({ getItem: (key) => (key === "tracer:tree:w1" ? value : null) });
const EMPTY = { open: {}, closedFolders: {} };

describe("readTree", () => {
	test("reads the state of this workspace only", () => {
		const storage = storageWith(JSON.stringify({ open: { c1: true, c2: false }, closedFolders: { f1: true } }));
		expect(readTree("w1", storage)).toEqual({ open: { c1: true }, closedFolders: { f1: true } });
		expect(readTree("w2", storage)).toEqual(EMPTY);
	});

	test("ignores data that it did not write", () => {
		for (const value of ["{", "null", "[]", '"text"', '{"open":{"c1":"yes"},"closedFolders":null}']) expect(readTree("w1", storageWith(value))).toEqual(EMPTY);
	});
});
