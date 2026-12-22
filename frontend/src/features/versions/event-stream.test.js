import { describe, expect, test } from "bun:test";
import { startEventStream } from "./event-stream.js";

const tick = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms));
// Timers are coarse on some systems, so a test waits for a state and not for a time.
const until = async (check) => {
	for (let left = 400; !check(); left -= 1) {
		if (left === 0) throw new Error("The expected state did not come.");
		await tick(2);
	}
};

function setup(options = {}) {
	const page = Object.assign(new EventTarget(), { hidden: false });
	const show = (visible) => {
		page.hidden = !visible;
		page.dispatchEvent(new Event("visibilitychange"));
	};
	const calls = [];
	const events = [];
	const open = async (signal, lastEventId) => {
		const call = { lastEventId, ended: false };
		calls.push(call);
		signal.addEventListener("abort", () => (call.ended = true));
		if (options.status) return new Response(null, { status: options.status });
		if (options.slow) await tick(options.slow);
		const body = new ReadableStream({
			start(controller) {
				call.push = (id) => controller.enqueue(new TextEncoder().encode(`id: ${id}\nevent: collection.updated\ndata: {"resourceId":"${id}"}\n\n`));
				call.drop = () => controller.close();
				signal.addEventListener("abort", () => controller.error(new Error("aborted")));
			},
		});
		return new Response(body);
	};
	const stop = startEventStream({ open, page, onEvent: (event) => events.push(event), backoffMs: 5, hiddenMs: 100, ...options });
	return { calls, events, show, stop, live: () => calls.filter((call) => !call.ended).length };
}

describe("workspace event stream", () => {
	test("connects again after a drop and asks only for the missed events", async () => {
		const { calls, events, stop } = setup();
		await until(() => calls[0]?.push);
		calls[0].push("w:1");
		await until(() => events.length === 1);
		calls[0].drop();
		await until(() => calls.length === 2);
		expect(events).toEqual([{ id: "w:1", action: "collection.updated", resourceId: "w:1" }]);
		expect(calls.map((call) => call.lastEventId)).toEqual([null, "w:1"]);
		stop();
	});

	test("a hidden tab gives its connection back and continues when it is visible", async () => {
		const { calls, events, show, stop, live } = setup();
		await until(() => calls[0]?.push);
		calls[0].push("w:1");
		await until(() => events.length === 1);
		show(false);
		await tick();
		show(true);
		await tick(150);
		// A short look at another tab changes nothing.
		expect(calls).toHaveLength(1);
		show(false);
		await until(() => live() === 0);
		await tick(50);
		expect(calls).toHaveLength(1);
		show(true);
		await until(() => calls.length === 2);
		expect(calls[1]).toMatchObject({ lastEventId: "w:1", ended: false });
		stop();
	});

	test("a silent server gives one new connection, not two", async () => {
		const { calls, stop, live } = setup({ watchdogMs: 150 });
		await until(() => calls.length === 2);
		await tick(50);
		expect(calls).toHaveLength(2);
		expect(live()).toBe(1);
		stop();
	});

	test("a stop before the answer leaves no open connection", async () => {
		const { calls, events, stop, live } = setup({ slow: 10 });
		stop();
		await tick(60);
		expect(calls).toHaveLength(1);
		expect(live()).toBe(0);
		expect(events).toEqual([]);
	});

	test("a lost membership ends the stream", async () => {
		const { calls, events } = setup({ status: 403 });
		await until(() => events.length === 1);
		await tick(40);
		expect(calls).toHaveLength(1);
		expect(events).toEqual([{ action: "stream.forbidden", status: 403 }]);
	});
});
