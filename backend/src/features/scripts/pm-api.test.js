import { describe, expect, test } from "bun:test";
import { runSandboxedScript } from "./sandbox.js";

const response = { status: 200, statusText: "OK", headers: [{ name: "Content-Type", value: "application/json" }], body: '{"id":7,"tags":["a","b"],"user":{"name":"Ada"}}', binary: false, truncated: false, responseTime: 42, responseSize: 47 };
function run(source, input = {}) {
	return runSandboxedScript({
		source,
		phase: "test",
		input: { phase: "test", request: { method: "GET", url: "https://a.test", headers: [] }, variables: {}, environment: {}, collection: {}, environmentName: "Local", hasCollection: true, response, ...input },
	});
}
const failures = (source, input) => run(source, input).output.tests.filter((entry) => entry.status === "failed").map((entry) => entry.message);

describe("pm API", () => {
	test("common Postman checks pass", () => {
		const outcome = run(`
			pm.test("status", () => { pm.response.to.have.status(200); pm.response.to.be.ok; pm.response.to.be.success; });
			pm.test("header", () => pm.response.to.have.header("content-type", "application/json"));
			pm.test("json", () => { pm.response.to.have.jsonBody("user.name", "Ada"); pm.response.to.be.json; });
			pm.test("chain", () => {
				const body = pm.response.json();
				pm.expect(body.id).to.be.a("number").and.to.equal(7);
				pm.expect(body).to.have.property("user").that.has.property("name", "Ada");
				pm.expect(body.tags).to.be.an("array").that.includes("a");
				pm.expect(body.tags).to.have.lengthOf(2);
				pm.expect(body.user).to.eql({ name: "Ada" });
				pm.expect(body).to.not.have.property("missing");
				pm.expect([1, 2]).to.have.members([2, 1]);
				pm.expect(body.missing).to.be.undefined;
				pm.expect("").to.be.empty;
				pm.expect(3).to.be.within(1, 3).and.be.oneOf([3, 4]);
				pm.expect(pm.response.responseTime).to.be.below(100);
				pm.expect(() => { throw new Error("x"); }).to.throw();
			});
			pm.test("old matchers", () => pm.expect(1).toBe(1));
		`);
		expect(outcome.error).toBeNull();
		expect(outcome.output.tests.map((entry) => [entry.name, entry.status, entry.message])).toEqual(["status", "header", "json", "chain", "old matchers"].map((name) => [name, "passed", null]));
	});

	test("failures say what was expected", () => {
		expect(failures(`pm.test("a", () => pm.response.to.have.status(201));`)[0]).toContain("status 201 but received 200 OK");
		expect(failures(`pm.test("a", () => pm.expect(1, "count").to.equal(2));`)[0]).toBe("count: expected 1 to equal 2.");
		expect(failures(`pm.test("a", () => pm.expect(1).to.not.equal(1));`)[0]).toBe("expected 1 not to equal 1.");
		expect(failures(`pm.test("a", () => pm.expect.fail("stop"));`)).toEqual(["stop"]);
	});

	test("scopes read in the right order and report scoped writes", () => {
		const outcome = run(
			`
			console.log(pm.variables.get("a"), pm.variables.get("b"), pm.iterationData.get("row"), pm.info.iteration, pm.environment.name);
			pm.globals.set("a", "g2"); console.log(pm.variables.get("a"));
			pm.environment.set("a", "e2"); console.log(pm.variables.get("a"));
			pm.environment.unset("a"); console.log(pm.variables.get("a"));
			pm.variables.set("a", "local"); pm.collectionVariables.set("a", "c2");
			console.log(pm.variables.replaceIn("{{a}}-{{none}}"), btoa("héllo"), atob(btoa("Tracer")));
		`,
			{ variables: { a: "g", b: "e" }, globals: { a: "g" }, environment: { b: "e" }, iterationData: { row: "1" }, info: { iteration: 2 } },
		);
		expect(outcome.error).toBeNull();
		expect(outcome.output.console.map((entry) => entry.message)).toEqual(["g e 1 2 Local", "g2", "e2", "g2", `local-{{none}} ${btoa("héllo")} Tracer`]);
		expect(outcome.output.variables.map(({ op, scope, key }) => [op, scope, key])).toEqual([["set", "globals", "a"], ["set", "environment", "a"], ["unset", "environment", "a"], ["set", undefined, "a"], ["set", "collection", "a"]]);
	});

	test("unavailable features say why", () => {
		expect(run(`pm.sendRequest("https://a.test")`).error.message).toContain("cannot open network connections");
		expect(run(`pm.environment.set("a", 1)`, { environmentName: null }).error.message).toContain("Select an environment first");
	});

	test("the chain gives no way out of the sandbox", () => {
		for (const source of [`pm.expect(1).to.equal["const" + "ructor"]("return this")()`, `pm.expect["const" + "ructor"]("return process")()`, `pm.test.skip["const" + "ructor"]("return this")()`]) {
			const outcome = run(source);
			expect(outcome.ok && outcome.error === null).toBe(false);
		}
	});
});
