// The request stores the URL without its query string in `urlTemplate` and every
// parameter as a row in `query`. The URL field shows both parts as one address.
// These pure helpers convert between the two forms. `{{variable}}` references are
// opaque: they are never encoded, decoded or split.

const REFERENCE = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/g;
// A path variable is a whole path segment, for example /orders/:order_id.
const PATH_VARIABLE = /(?<=[^/:]\/):([A-Za-z_][A-Za-z0-9_.-]*)(?=[/?#]|$)/g;
export const PATH_VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

const newId = () => crypto.randomUUID();

function mapOutsideReferences(text, convert) {
	let output = "";
	let last = 0;
	for (const match of text.matchAll(REFERENCE)) {
		output += convert(text.slice(last, match.index)) + match[0];
		last = match.index + match[0].length;
	}
	return output + convert(text.slice(last));
}

function decodePart(text) {
	return mapOutsideReferences(text, (part) => {
		const spaced = part.replaceAll("+", " ");
		try {
			return decodeURIComponent(spaced);
		} catch {
			// A half-typed escape such as "%2" stays as typed.
			return spaced;
		}
	});
}

// Encodes only the characters that would change how the address is read back.
// Other text stays legible, because the server encodes the final URL.
function encodePart(text, { key = false } = {}) {
	return mapOutsideReferences(String(text ?? ""), (part) =>
		part.replace(key ? /[%&#+\s=]/g : /[%&#+\s]/g, (character) => encodeURIComponent(character)),
	);
}

/** Splits an address into the part before the query, the query text and the fragment. */
export function splitUrl(text) {
	const source = String(text ?? "");
	const hash = source.indexOf("#");
	const fragment = hash === -1 ? "" : source.slice(hash);
	const address = hash === -1 ? source : source.slice(0, hash);
	const mark = address.indexOf("?");
	return {
		base: mark === -1 ? address : address.slice(0, mark),
		query: mark === -1 ? null : address.slice(mark + 1),
		fragment,
	};
}

/** Reads a query string as decoded [key, value] pairs, in order. Duplicate keys stay. */
export function parseQuery(query) {
	if (!query) return [];
	return query
		.split("&")
		.filter((part) => part !== "")
		.map((part) => {
			const equals = part.indexOf("=");
			return equals === -1 ? [decodePart(part), ""] : [decodePart(part.slice(0, equals)), decodePart(part.slice(equals + 1))];
		});
}

const isBlank = (row) => !row.key && !row.value;
const isShown = (row) => row.enabled !== false && !isBlank(row);

/** The address the URL field shows: base, enabled parameters, fragment. */
export function composeUrl({ urlTemplate = "", query = [] }) {
	const { base, query: inline, fragment } = splitUrl(urlTemplate);
	const parts = inline ? [inline] : [];
	for (const row of query) {
		if (!isShown(row)) continue;
		const key = encodePart(row.key, { key: true });
		parts.push(row.value === "" || row.value == null ? key : `${key}=${encodePart(row.value)}`);
	}
	return `${base}${parts.length > 0 ? `?${parts.join("&")}` : ""}${fragment}`;
}

/**
 * Applies the pairs read from the URL to the existing rows. Rows that did not
 * change keep their identity. Disabled rows and blank rows are not in the URL, so
 * they stay where they are.
 */
export function mergeQueryRows(rows, pairs) {
	const shown = rows.filter(isShown);
	const same = (row, pair) => row.key === pair[0] && row.value === pair[1];
	let head = 0;
	while (head < shown.length && head < pairs.length && same(shown[head], pairs[head])) head += 1;
	let tail = 0;
	while (tail < shown.length - head && tail < pairs.length - head && same(shown[shown.length - 1 - tail], pairs[pairs.length - 1 - tail])) tail += 1;

	// Between the unchanged ends, rows and pairs match by position.
	const oldMiddle = shown.length - head - tail;
	const newMiddle = pairs.length - head - tail;
	const target = new Map();
	shown.forEach((row, index) => {
		if (index < head) target.set(row, index);
		else if (index >= shown.length - tail) target.set(row, pairs.length - (shown.length - index));
		else if (index - head < Math.min(oldMiddle, newMiddle)) target.set(row, index);
	});

	const next = [];
	let written = 0;
	const writeUntil = (limit) => {
		for (; written < limit; written += 1) next.push({ id: newId(), key: pairs[written][0], value: pairs[written][1], enabled: true });
	};
	for (const row of rows) {
		if (!isShown(row)) {
			next.push(row);
			continue;
		}
		if (!target.has(row)) continue;
		const index = target.get(row);
		writeUntil(index);
		const [key, value] = pairs[index];
		next.push(same(row, pairs[index]) ? row : { ...row, key, value });
		written = index + 1;
	}
	writeUntil(pairs.length);
	return next;
}

/** Names of the `:name` segments in the path, in order, without duplicates. */
export function pathVariableNames(urlTemplate) {
	const { base } = splitUrl(urlTemplate);
	return [...new Set([...base.matchAll(PATH_VARIABLE)].map((match) => match[1]))];
}

/**
 * Keeps one row per `:name` segment. A renamed segment keeps its value; a removed
 * segment drops its row. Returns undefined when the URL has no path variables, so
 * a request without them stores nothing new.
 */
export function mergePathVariables(rows = [], urlTemplate = "") {
	const names = pathVariableNames(urlTemplate);
	if (names.length === 0) return undefined;
	const known = new Map(rows.map((row) => [row.key, row]));
	const spare = rows.filter((row) => !names.includes(row.key));
	return names.map((name, index) => {
		if (known.has(name)) return known.get(name);
		// The user is typing in the segment at this position: carry its value over.
		const renamed = rows.length === names.length && spare.includes(rows[index]) ? rows[index] : null;
		return { id: renamed?.id ?? newId(), key: name, value: renamed?.value ?? "", enabled: true };
	});
}

/** The change to store after the user edits the address in the URL field. */
export function requestPatchFromUrl(text, request) {
	const { base, query, fragment } = splitUrl(text);
	const urlTemplate = `${base}${fragment}`;
	return {
		urlTemplate,
		query: mergeQueryRows(request.query ?? [], parseQuery(query)),
		pathVariables: mergePathVariables(request.pathVariables, urlTemplate),
	};
}

/** Moves a query string that is stored inside `urlTemplate` into rows. Older saved requests have one. */
export function normalizeRequestUrl(request) {
	const { base, query, fragment } = splitUrl(request.urlTemplate);
	const urlTemplate = `${base}${fragment}`;
	const inline = parseQuery(query).map(([key, value]) => ({ id: newId(), key, value, enabled: true }));
	const pathVariables = mergePathVariables(request.pathVariables, urlTemplate);
	const next = { ...request, urlTemplate, query: [...inline, ...(request.query ?? [])] };
	if (pathVariables) next.pathVariables = pathVariables;
	else delete next.pathVariables;
	return next;
}

/** True when the typed text still says the same as the stored request. */
export function urlTextMatches(text, request) {
	const { base, query, fragment } = splitUrl(text);
	if (`${base}${fragment}` !== request.urlTemplate) return false;
	const pairs = parseQuery(query);
	const shown = (request.query ?? []).filter(isShown);
	return pairs.length === shown.length && shown.every((row, index) => row.key === pairs[index][0] && (row.value ?? "") === pairs[index][1]);
}
