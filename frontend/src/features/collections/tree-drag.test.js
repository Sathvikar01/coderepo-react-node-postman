import { describe, expect, test } from "bun:test";
import { dropTarget, orderCollections, stepTarget } from "./tree-drag.js";

const orders = {
	_id: "c1",
	name: "Orders",
	folders: [
		{ id: "A", name: "Alpha" },
		{ id: "B", name: "Beta" },
	],
	requests: [
		{ id: "a1", folderId: "A" },
		{ id: "a2", folderId: "A" },
		{ id: "r1", folderId: null },
		{ id: "r2", folderId: null },
	],
};
const users = { _id: "c2", name: "Users", folders: [], requests: [{ id: "u1", folderId: null }] };
const collections = [orders, users];
const at = (kind, id, collectionId = "c1") => ({ kind, id, collectionId });
const inside = (item, folderId) => item.requests.filter((entry) => entry.folderId === folderId).map((entry) => entry.id).join(" ");

describe("drop target", () => {
	test("a request goes before or after the row under the pointer", () => {
		const after = dropTarget(at("request", "r1"), at("request", "a1"), "after", collections);
		expect(after.mark).toEqual({ id: "a1", place: "after" });
		expect(inside(after.edit(orders), "A")).toBe("a1 r1 a2");
		const before = dropTarget(at("request", "r2"), at("request", "r1"), "before", collections);
		expect(inside(before.edit(orders), null)).toBe("r2 r1");
	});

	test("a request goes into a folder or the collection root", () => {
		const folder = dropTarget(at("request", "r1"), at("folder", "B"), "before", collections);
		expect(folder.mark).toEqual({ id: "B", place: "into" });
		expect(inside(folder.edit(orders), "B")).toBe("r1");
		const root = dropTarget(at("request", "a1"), at("collection", "c1"), "after", collections);
		expect(inside(root.edit(orders), null)).toBe("r1 r2 a1");
	});

	test("shows no target when the drop changes nothing", () => {
		expect(dropTarget(at("request", "a1"), at("request", "a1"), "after", collections)).toBeNull();
		expect(dropTarget(at("request", "a1"), at("request", "a2"), "before", collections)).toBeNull();
		expect(dropTarget(at("request", "a2"), at("folder", "A"), "after", collections)).toBeNull();
		expect(dropTarget(at("folder", "A"), at("folder", "B"), "before", collections)).toBeNull();
		expect(dropTarget(at("collection", "c1"), at("collection", "c1"), "after", collections)).toBeNull();
	});

	test("a request or folder stays in its collection", () => {
		expect(dropTarget(at("request", "a1"), at("request", "u1", "c2"), "after", collections)).toBeNull();
		expect(dropTarget(at("folder", "A"), at("collection", "c2", "c2"), "after", collections)).toBeNull();
	});

	test("a folder lands between folders, and last over the root requests", () => {
		const ids = (target) => target.edit(orders).folders.map((folder) => folder.id).join("");
		expect(ids(dropTarget(at("folder", "A"), at("folder", "B"), "after", collections))).toBe("BA");
		const last = dropTarget(at("folder", "A"), at("request", "r1"), "before", collections);
		expect(last.mark).toEqual({ id: "B", place: "after" });
		expect(ids(last)).toBe("BA");
		expect(ids(dropTarget(at("folder", "B"), at("collection", "c1"), "before", collections))).toBe("BA");
	});

	test("a collection lands before or after another collection", () => {
		expect(dropTarget(at("collection", "c1"), at("collection", "c2", "c2"), "after", collections).order).toEqual(["c2", "c1"]);
	});
});

describe("keyboard step", () => {
	test("stops at both ends", () => {
		expect(stepTarget(at("collection", "c1"), -1, collections)).toBeNull();
		expect(stepTarget(at("folder", "B"), 1, collections)).toBeNull();
		expect(stepTarget(at("request", "a1"), -1, collections)).toBeNull();
		expect(stepTarget(at("request", "r2"), 1, collections)).toBeNull();
	});

	test("moves each kind of row by one", () => {
		expect(stepTarget(at("collection", "c1"), 1, collections).order).toEqual(["c2", "c1"]);
		expect(stepTarget(at("folder", "B"), -1, collections).edit(orders).folders[0].id).toBe("B");
		expect(inside(stepTarget(at("request", "a2"), 1, collections).edit(orders), "B")).toBe("a2");
	});
});

test("the saved order skips deleted collections and puts new ones last", () => {
	expect(orderCollections([orders, users], ["gone", "c2", "c2"]).map((item) => item._id)).toEqual(["c2", "c1"]);
	expect(orderCollections(null, null)).toEqual([]);
});
