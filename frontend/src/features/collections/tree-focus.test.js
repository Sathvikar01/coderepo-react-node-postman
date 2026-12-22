import { describe, expect, test } from "bun:test";
import { treeStop } from "./tree-focus.js";

const nodes = [{ id: "c1" }, { id: "r1" }, { id: "r2", current: true }];

describe("treeStop", () => {
	test("keeps the last focused row", () => {
		expect(treeStop(nodes, "r1")).toBe("r1");
	});

	test("uses the open request when the last focused row is gone", () => {
		expect(treeStop(nodes, "deleted")).toBe("r2");
		expect(treeStop(nodes, null)).toBe("r2");
	});

	test("uses the first row when no request is open, and nothing for an empty tree", () => {
		expect(treeStop([{ id: "c1" }, { id: "c2" }], null)).toBe("c1");
		expect(treeStop([], "r1")).toBeNull();
	});
});
