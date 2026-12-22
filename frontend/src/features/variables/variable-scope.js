// What a `{{reference}}` means at this moment, for the highlight and its popover.
// Precedence mirrors variableMap in backend/src/features/executions/request-compiler.js:
// globals, then collection, then environment. A value that a script saved for this
// session replaces the stored value of the same scope.

const REFERENCE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const SECRET_NAME = /pass(word|wd|phrase)?$|secret|token|api[_-]?key|credential|authorization|cookie|jwt|private[_-]?key/i;
const MASK = "Hidden";

export const looksSecret = (name) => SECRET_NAME.test(name);

/** Every reference in a text, in order: [{ name, start, end }]. */
export function referencesIn(text) {
	return [...String(text ?? "").matchAll(REFERENCE)].map((match) => ({ name: match[1], start: match.index, end: match.index + match[0].length }));
}

/** True for `{{name}}` alone, also while it is typed. A name is not a secret, so a masked field can show it. */
export const isOneReference = (text) => /^\s*\{\{[^{}]*\}{0,2}\s*$/.test(text ?? "");

/** The references that the caret or the selection touches. */
export function referencesAt(text, start, end = start) {
	return referencesIn(text).filter((reference) => reference.start < Math.max(end, start + 1) && reference.end > start - (start === end ? 1 : 0));
}

/** Splits a text into plain and reference parts, so a layer can draw the marks. */
export function markParts(text) {
	const source = String(text ?? "");
	const parts = [];
	let last = 0;
	for (const reference of referencesIn(source)) {
		if (reference.start > last) parts.push({ text: source.slice(last, reference.start) });
		parts.push({ text: source.slice(reference.start, reference.end), name: reference.name });
		last = reference.end;
	}
	if (last < source.length) parts.push({ text: source.slice(last) });
	return parts;
}

/**
 * Builds the lookup for the active request.
 * `session` rows are { scope, scopeId, key, value }; `aliases` are { alias, configured }.
 */
export function buildVariableScope({ globals = null, collection = null, environment = null, session = [], aliases = [], ready = true } = {}) {
	const configured = new Map(aliases.map((item) => [item.alias, item.configured]));
	const entries = new Map();
	const off = new Map();
	const layers = [
		{ scope: "globals", label: "Global variable", variables: globals?.variables, scopeId: null },
		{ scope: "collection", label: `Collection, ${collection?.name}`, variables: collection?.variables, scopeId: collection?._id ?? undefined },
		{ scope: "environment", label: `Environment, ${environment?.name}`, variables: environment?.variables, scopeId: environment?._id ?? undefined },
	];
	for (const layer of layers) {
		for (const variable of layer.variables ?? []) {
			if (!variable.key) continue;
			if (variable.enabled === false) {
				off.set(variable.key, layer.label);
				continue;
			}
			entries.set(
				variable.key,
				variable.kind === "secretRef"
					? { state: "secret", source: layer.label, configured: configured.get(variable.alias) ?? null }
					: { state: "set", source: layer.label, value: String(variable.value ?? "") },
			);
		}
		for (const row of session) {
			if (row.scope !== layer.scope || (row.scopeId ?? null) !== (layer.scopeId === undefined ? NaN : layer.scopeId)) continue;
			if (row.value === null) entries.delete(row.key);
			else entries.set(row.key, { state: "set", source: `${layer.label}. A script saved it for this session`, value: String(row.value), session: true });
		}
	}
	return {
		ready,
		names: [...entries.keys()].sort((first, second) => first.localeCompare(second)),
		lookup(name) {
			const entry = entries.get(name);
			if (!entry) return { name, state: ready ? "missing" : "unknown", off: off.get(name) ?? null };
			const masked = entry.state === "set" && looksSecret(name) && entry.value !== "";
			return { name, ...entry, ...(masked ? { state: "masked", value: undefined } : {}) };
		},
	};
}

export const EMPTY_SCOPE = buildVariableScope({ ready: false });

/** One line of text for the popover and for screen readers. Secret values never appear here. */
export function describeVariable(entry) {
	switch (entry.state) {
		case "set":
			return entry.value === "" ? "Empty text" : entry.value;
		case "masked":
			return `${MASK}, because the name looks like a secret`;
		case "secret":
			if (entry.configured === false) return "Secret with no value on the server";
			return "Secret value, never shown here";
		case "missing":
			return entry.off ? "Not set: the variable is turned off" : "Not set";
		default:
			return "Loading";
	}
}

/** The half-typed name after `{{`, when the caret is there. Used to offer names. */
export function openReferenceAt(text, caret) {
	const before = String(text ?? "").slice(0, caret);
	const match = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)?$/.exec(before);
	if (!match) return null;
	const after = /^[A-Za-z0-9_]*(\s*\}\})?/.exec(text.slice(caret))[0];
	return { start: match.index, end: caret + after.length, typed: (match[1] ?? "").toLowerCase() };
}

export function suggestNames(names, typed, limit = 8) {
	const starts = names.filter((name) => name.toLowerCase().startsWith(typed));
	const contains = names.filter((name) => !starts.includes(name) && name.toLowerCase().includes(typed));
	return [...starts, ...contains].slice(0, limit);
}
