import { describe, expect, test } from "bun:test";
import { groupByDay, recentRequests, timeInDay, urlParts } from "./history-view.js";

const now = new Date(2026, 11, 22, 15, 0).getTime();
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();

describe("history list", () => {
	test("groups sends by local day", () => {
		const groups = groupByDay([{ startedAt: at(22, 14) }, { startedAt: at(22, 0, 5) }, { startedAt: at(21, 23, 59) }, { startedAt: at(18, 9) }], now);
		expect(groups.map((group) => [group.label, group.items.length]).slice(0, 2)).toEqual([
			["Today", 2],
			["Yesterday", 1],
		]);
		expect(groups[2].label).toContain("18");
		expect(groupByDay([], now)).toEqual([]);
		expect(groupByDay([{ startedAt: "bad" }, { startedAt: null }], now)[0].items.length).toBeGreaterThan(0);
	});

	test("shows minutes for the last hour and the clock after it", () => {
		expect(timeInDay(at(22, 14, 59), now + 1000)).toBe("1 min ago");
		expect(timeInDay(at(22, 15), now)).toBe("just now");
		expect(timeInDay(at(22, 9, 30), now)).toMatch(/9:30/);
		expect(timeInDay("bad", now)).toBe("—");
	});

	test("leaves out a variable at the start of a URL, but only there", () => {
		expect(urlParts("{{base_url}}/orders?status=paid")).toEqual({ host: "", path: "/orders?status=paid" });
		expect(urlParts("{{base_url}}")).toEqual({ host: "", path: "{{base_url}}" });
		expect(urlParts("https://api.example.test/a/{{id}}").host).toBe("api.example.test");
		expect(urlParts(null)).toEqual({ host: "", path: "" });
	});

	test("lists each recent request one time", () => {
		const send = (name, displayUrl) => ({ method: "GET", name, displayUrl });
		const list = [send("A", "/a"), send("A", "/a"), send("B", "/b"), send("A", "/a?x"), send("No URL", null)];
		expect(recentRequests(list).map((item) => item.displayUrl)).toEqual(["/a", "/b", "/a?x"]);
		expect(recentRequests(list, 1)).toHaveLength(1);
	});
});
