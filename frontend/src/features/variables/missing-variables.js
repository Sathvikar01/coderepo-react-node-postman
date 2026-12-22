const MAX_BUTTONS = 3;

const quote = (names) => {
	const shown = names.map((name) => `{{${name}}}`);
	return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};

/**
 * What to do when a send stopped because variables have no value.
 * step "send": they have a value now. step "choose": no environment is active, so pick one.
 * step "add": the active environment does not have them.
 */
export function missingVariablesGuide({ names, scope, environments = [], activeEnvironmentId = null }) {
	const verb = names.length === 1 ? "has" : "have";
	if (names.length > 0 && scope.ready && names.every((name) => scope.lookup(name).state !== "missing"))
		return { step: "send", text: `${quote(names)} ${verb} a value now.`, choices: [] };
	const active = environments.find((item) => item._id === activeEnvironmentId);
	if (!active && environments.length > 0) {
		return {
			step: "choose",
			text: `${quote(names)} ${verb} no value, because no environment is active.`,
			choices: environments.length <= MAX_BUTTONS ? environments.map(({ _id, name }) => ({ id: _id, name })) : [],
		};
	}
	return { step: "add", text: `${quote(names)} ${verb} no value${active ? ` in ${active.name}` : ""}. Add ${names.length === 1 ? "it" : "them"} to an environment or to the collection.`, choices: [] };
}
