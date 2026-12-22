import { describe, expect, test } from "bun:test";
import { createMoveQueue } from "./move-queue.js";

const collection = (order, revision = 1) => ({ _id: "col-1", revision, order });

function setup({ fail = null } = {}) {
	const log = { saves: [], saved: [], failed: [], release: [] };
	const queue = createMoveQueue({
		delay: 5,
		save: async (aggregate, revision) => {
			log.saves.push([aggregate.order, revision]);
			await new Promise((resolve) => log.release.push(resolve));
			if (fail) throw fail;
			return { ...aggregate, revision: revision + 1 };
		},
		onSaved: (saved, info) => log.saved.push([saved.revision, info]),
		onFailed: (id, error) => log.failed.push([id, error.message]),
	});
	return { log, queue };
}

const later = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

describe("move queue", () => {
	test("joins quick moves into one save of the last order", async () => {
		const { log, queue } = setup();
		queue.push(collection("ab"));
		queue.push(collection("ba"));
		await later();
		log.release.shift()();
		await later(1);
		expect(log.saves).toEqual([["ba", 1]]);
		expect(log.saved).toEqual([[2, { from: 1, pending: false }]]);
	});

	test("saves a move made during a save after it, on the new revision", async () => {
		const { log, queue } = setup();
		queue.push(collection("ab"));
		await later();
		queue.push(collection("ba"));
		log.release.shift()();
		await later();
		expect(log.saves).toEqual([
			["ab", 1],
			["ba", 2],
		]);
		expect(log.saved[0]).toEqual([2, { from: 1, pending: true }]);
		log.release.shift()();
		await later(1);
		expect(log.saved[1]).toEqual([3, { from: 2, pending: false }]);
	});

	test("flush saves at once and gives the revisions", async () => {
		const { log, queue } = setup();
		expect(await queue.flush("col-1")).toBeNull();
		queue.push(collection("ba"));
		const flushed = queue.flush("col-1");
		log.release.shift()();
		expect(await flushed).toEqual({ from: 1, revision: 2 });
		await later();
		expect(log.saves).toHaveLength(1);
	});

	test("reports a failed save once and can save again", async () => {
		const { log, queue } = setup({ fail: new Error("conflict") });
		queue.push(collection("ba"));
		const flushed = queue.flush("col-1");
		log.release.shift()();
		await expect(flushed).rejects.toThrow("conflict");
		expect(log.failed).toEqual([["col-1", "conflict"]]);
		queue.push(collection("ab", 7));
		await later();
		expect(log.saves.at(-1)).toEqual(["ab", 7]);
		log.release.shift()();
		await later(1);
	});
});
