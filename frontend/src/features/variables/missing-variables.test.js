import { describe, expect, test } from "bun:test";
import { missingVariablesGuide } from "./missing-variables.js";
import { buildVariableScope } from "./variable-scope.js";

const environments = [
	{ _id: "e1", name: "Local" },
	{ _id: "e2", name: "Staging" },
];
const emptyScope = buildVariableScope({});

describe("missingVariablesGuide", () => {
	test("offers the environments when none is active", () => {
		const guide = missingVariablesGuide({ names: ["base_url"], scope: emptyScope, environments });
		expect(guide).toEqual({
			step: "choose",
			text: "{{base_url}} has no value, because no environment is active.",
			choices: [
				{ id: "e1", name: "Local" },
				{ id: "e2", name: "Staging" },
			],
		});
	});

	test("gives no long row of buttons for many environments", () => {
		const many = [1, 2, 3, 4].map((number) => ({ _id: `e${number}`, name: `Env ${number}` }));
		expect(missingVariablesGuide({ names: ["a"], scope: emptyScope, environments: many })).toMatchObject({ step: "choose", choices: [] });
	});

	test("asks to add the variables when the active environment does not have them", () => {
		const guide = missingVariablesGuide({ names: ["a", "b", "c"], scope: emptyScope, environments, activeEnvironmentId: "e1" });
		expect(guide.step).toBe("add");
		expect(guide.text).toBe("{{a}}, {{b}} and {{c}} have no value in Local. Add them to an environment or to the collection.");
		expect(missingVariablesGuide({ names: ["a"], scope: emptyScope }).text).toBe("{{a}} has no value. Add it to an environment or to the collection.");
	});

	test("offers to send again only when every name has a value and the values are loaded", () => {
		const environment = { _id: "e1", name: "Local", variables: [{ key: "a", kind: "text", value: "1", enabled: true }] };
		const scope = buildVariableScope({ environment });
		const input = { environments, activeEnvironmentId: "e1" };
		expect(missingVariablesGuide({ ...input, names: ["a"], scope })).toMatchObject({ step: "send", text: "{{a}} has a value now." });
		expect(missingVariablesGuide({ ...input, names: ["a", "b"], scope }).step).toBe("add");
		expect(missingVariablesGuide({ ...input, names: ["a"], scope: buildVariableScope({ environment, ready: false }) }).step).toBe("add");
	});
});
