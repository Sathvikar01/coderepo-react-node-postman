import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { passWheel, wheelPixels } from "./pass-wheel.js";

const realStyle = globalThis.getComputedStyle;
beforeEach(() => {
	globalThis.getComputedStyle = (node) => ({ overflowY: node.overflow ?? "visible" });
});
afterEach(() => {
	globalThis.getComputedStyle = realStyle;
});

/** page > pane > (tabs, body). Only the parts that passWheel reads. */
function pane({ bodyHeight = 900, pageScrolls = false, pageTop = 0 } = {}) {
	const moved = [];
	const page = { clientHeight: 500, scrollHeight: pageScrolls ? 1500 : 500, overflow: "auto", parentElement: null, scrollTop: pageTop };
	const root = { scrollTop: 0, clientHeight: 400, scrollHeight: 400, parentElement: page, querySelectorAll: () => [tabs, body] };
	const tabs = { clientHeight: 40, scrollHeight: 40, parentElement: root };
	const body = { scrollTop: 0, clientHeight: 300, scrollHeight: bodyHeight, overflow: "auto", parentElement: root, scrollBy: ({ top }) => moved.push(top) };
	const wheel = (target, more = {}) => passWheel({ currentTarget: root, target, deltaY: 120, deltaMode: 0, ...more });
	return { body, moved, tabs, wheel };
}

describe("passWheel", () => {
	test("a wheel over the tabs scrolls the body", () => {
		const { moved, tabs, wheel } = pane();
		wheel(tabs);
		expect(moved).toEqual([120]);
	});

	test("leaves a wheel over the body to the browser", () => {
		const { body, moved, wheel } = pane();
		wheel(body);
		expect(moved).toEqual([]);
	});

	test("continues to the body when the page is at its end", () => {
		const { moved, tabs, wheel } = pane({ pageScrolls: true, pageTop: 1000 });
		wheel(tabs);
		expect(moved).toEqual([120]);
	});

	test("does nothing when the page scrolls, when the body is short, or for zoom and sideways scroll", () => {
		const long = pane({ pageScrolls: true });
		long.wheel(long.tabs);
		const short = pane({ bodyHeight: 300 });
		short.wheel(short.tabs);
		const zoom = pane();
		zoom.wheel(zoom.tabs, { ctrlKey: true });
		zoom.wheel(zoom.tabs, { shiftKey: true });
		expect([long.moved, short.moved, zoom.moved]).toEqual([[], [], []]);
	});
});

test("wheelPixels reads lines and pages", () => {
	expect(wheelPixels({ deltaY: 3, deltaMode: 1 }, 300)).toBe(48);
	expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 300)).toBe(300);
});
