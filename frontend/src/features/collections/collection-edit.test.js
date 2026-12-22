import { describe, expect, test } from "bun:test";
import {
	addRequest,
	hasRequest,
	moveRequest,
	placeFolder,
	placeId,
	placeRequest,
	removeRequest,
	requestPosition,
	updateRequest,
} from "./collection-edit.js";

const request = (overrides = {}) => ({
	schemaVersion: 1,
	id: "req-1",
	folderId: null,
	name: "Probe",
	method: "GET",
	urlTemplate: "https://example.com",
	query: [],
	headers: [],
	body: { mode: "none" },
	auth: { mode: "none" },
	settings: { timeoutMs: 15000 },
	...overrides,
});

const aggregate = (requests = [request()]) => ({
	name: "Orders",
	description: "",
	variables: [],
	auth: { mode: "none" },
	folders: [],
	requests,
});

describe("collection request membership", () => {
	test("detects whether a tab's source request still exists", () => {
		const collection = aggregate();
		expect(hasRequest(collection, "req-1")).toBe(true);
		expect(hasRequest(collection, "req-missing")).toBe(false);
		expect(hasRequest({ ...collection, requests: [] }, "req-1")).toBe(false);
		expect(hasRequest(null, "req-1")).toBe(false);
	});

	test("updateRequest is a no-op once the source request was removed", () => {
		const without = removeRequest(aggregate(), "req-1");
		const updated = updateRequest(without, request({ name: "Edited" }));
		expect(updated.requests).toHaveLength(0);
		expect(hasRequest(updated, "req-1")).toBe(false);
	});

	test("updateRequest replaces the matching request in place", () => {
		const updated = updateRequest(aggregate(), request({ name: "Edited" }));
		expect(updated.requests).toHaveLength(1);
		expect(updated.requests[0].name).toBe("Edited");
	});

	test("addRequest returns the saved entry with a fresh id", () => {
		const { aggregate: next, request: saved } = addRequest(aggregate([]), request(), null);
		expect(saved.id).not.toBe("req-1");
		expect(hasRequest(next, saved.id)).toBe(true);
	});
});

describe("moving things in the tree", () => {
	const tree = () => ({
		...aggregate([
			request({ id: "a1", folderId: "A" }),
			request({ id: "root1" }),
			request({ id: "a2", folderId: "A" }),
			request({ id: "root2" }),
			request({ id: "lost", folderId: "gone" }),
		]),
		folders: [
			{ id: "A", name: "Alpha" },
			{ id: "B", name: "Beta" },
		],
	});
	const shown = (item) => {
		const inside = (id) => item.requests.filter((entry) => (item.folders.some((folder) => folder.id === entry.folderId) ? entry.folderId : null) === id).map((entry) => entry.id);
		return Object.fromEntries([...item.folders.map((folder) => folder.id), null].map((id) => [id ?? "root", inside(id).join(" ")]));
	};

	test("puts a request before another one, in a folder or in the root", () => {
		expect(shown(placeRequest(tree(), "root2", { folderId: "A", beforeId: "a2" }))).toEqual({ A: "a1 root2 a2", B: "", root: "root1 lost" });
		expect(shown(placeRequest(tree(), "a2", { folderId: null, beforeId: "root1" }))).toEqual({ A: "a1", B: "", root: "a2 root1 root2 lost" });
		expect(shown(placeRequest(tree(), "a1", { folderId: "B" }))).toEqual({ A: "a2", B: "a1", root: "root1 root2 lost" });
	});

	test("gives the same object when nothing moves, so nothing is saved", () => {
		const item = tree();
		expect(placeRequest(item, "a1", { folderId: "A", beforeId: "a2" })).toBe(item);
		expect(placeRequest(item, "a1", { folderId: "A", beforeId: "a1" })).toBe(item);
		expect(placeRequest(item, "lost", { folderId: null })).toBe(item);
		expect(placeRequest(item, "a1", { folderId: "nope" })).toBe(item);
		expect(placeRequest(item, "nope", { folderId: "A" })).toBe(item);
		expect(placeFolder(item, "A", "B")).toBe(item);
	});

	test("steps through folders and the root in the shown order", () => {
		let item = tree();
		const steps = [];
		for (let step = 0; step < 6; step += 1) {
			item = moveRequest(item, "a1", 1);
			steps.push(requestPosition(item, "a1"));
		}
		expect(steps).toEqual(["2 of 2 in Alpha", "1 of 1 in Beta", "1 of 4 in Orders", "2 of 4 in Orders", "3 of 4 in Orders", "4 of 4 in Orders"]);
		expect(moveRequest(item, "a1", 1)).toBe(item);
		for (let step = 0; step < 6; step += 1) item = moveRequest(item, "a1", -1);
		expect(shown(item)).toEqual(shown(tree()));
		expect(moveRequest(item, "a1", -1)).toBe(item);
	});

	test("moves a folder before another one, or last", () => {
		expect(placeFolder(tree(), "B", "A").folders.map((folder) => folder.id)).toEqual(["B", "A"]);
		expect(placeFolder(tree(), "A").folders.map((folder) => folder.id)).toEqual(["B", "A"]);
		expect(placeId(["1", "2", "3"], "3", "1")).toEqual(["3", "1", "2"]);
	});

	test("a save of an older draft does not move the request back", () => {
		const moved = placeRequest(tree(), "a1", { folderId: "B" });
		const saved = updateRequest(moved, request({ id: "a1", folderId: "A", name: "Edited" }));
		expect(saved.requests.find((item) => item.id === "a1")).toMatchObject({ folderId: "B", name: "Edited" });
	});
});
