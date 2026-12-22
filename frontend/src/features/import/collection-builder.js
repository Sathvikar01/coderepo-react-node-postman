// Rules that every file import shares. An imported file is untrusted: each value
// is copied into a known shape, cut to the limits the server enforces, and any
// credential is replaced by a `{{variable}}`. Everything that changes on the way
// becomes a note, so the user knows what to check.

import { NO_BODY_METHODS, isRequestMethod } from "../requests/request-model.js";
import { looksSecret, referencesIn } from "../variables/variable-scope.js";
import { importedRequestDefinition } from "./import-draft.js";

export const IMPORT_LIMITS = {
	fileBytes: 5 * 1024 * 1024,
	requests: 100,
	folders: 20,
	collectionBytes: 1_900_000,
	name: 80,
	description: 1000,
	rows: 100,
	keyBytes: 256,
	valueBytes: 8192,
	urlBytes: 8192,
	scriptBytes: 32 * 1024,
	requestBytes: 126 * 1024,
	variables: 100,
	variableBytes: 60 * 1024,
	depth: 32,
};

// The client writes these headers itself and refuses a request that sets them.
const RESERVED_HEADERS = new Set(["host", "connection", "accept-encoding", "content-length", "transfer-encoding"]);
const REFERENCE = /\{\{\s*([$\w. -]{1,100}?)\s*\}\}/g;
const SCRIPT_VARIABLE = /(\b(?:environment|collectionVariables|globals|variables)\s*\.\s*(?:get|set|unset|has)\s*\(\s*)(["'`])([^"'`\n]+)\2/g;

/** What each note tells the user: what changed, and what to do about it. */
export const NOTE_TEXT = {
	secrets: ["warn", "Secret values were left out", "Tracer made an empty variable for each one. Add the values before you send."],
	"secrets-kept": ["info", "Secret values are now variables", "Each one is saved as a plain variable that this workspace can read."],
	"auth-unsupported": ["warn", "Authentication type is not available", "Open these requests and set the authentication again."],
	"auth-header": ["info", "Authorization header turned off", "The Auth tab already sends this header."],
	"dynamic-variable": ["warn", "Generated values such as {{$guid}} are not available", "They are now normal variables. Set them in a pre-request script."],
	"script-api": ["warn", "Scripts use functions that Tracer does not have", "Check the Scripts tab of these requests."],
	"script-legacy": ["warn", "Scripts use the old Postman style", "Rewrite them with pm.test and pm.response."],
	"script-size": ["warn", "Scripts were too long and were left out", "A script can have 32 KB."],
	"script-parents": ["info", "Collection and folder scripts were copied", "Each request now has its own copy."],
	files: ["warn", "Files must be chosen again", "An imported file does not contain the attached files."],
	"body-method": ["info", "Body removed", "GET and HEAD requests cannot have a body."],
	"body-size": ["warn", "Body was too large and was left out", "A saved request can have 128 KB."],
	"value-size": ["warn", "Long values were left out", "A value can have 8 KB."],
	rows: ["warn", "Lists were cut to 100 rows", "The other rows were left out."],
	"header-duplicate": ["info", "Repeated headers turned off", "Only the first header with the same name is on."],
	"header-reserved": ["info", "Automatic headers removed", "Tracer sets Host, Connection and Content-Length itself."],
	examples: ["info", "Saved responses were left out", "Send the request, then save the response as an example."],
	descriptions: ["info", "Request and folder descriptions were left out", "Tracer keeps a description for the collection only."],
	folders: ["info", "Folders inside folders were joined", "For example, Orders and Refunds became Orders / Refunds."],
	split: ["info", "The file became more than one collection", "A collection can have 100 requests and 20 folders."],
	variables: ["warn", "Some variables were left out", "A collection can have 100 variables."],
	"renamed-variable": ["info", "Variables renamed", "Tracer names use letters, digits and underscores."],
	skipped: ["warn", "Some items could not be read and were left out", ""],
	cookies: ["warn", "Cookie parameters were left out", "Add them to a Cookie header."],
	"remote-reference": ["warn", "Links to other files were not followed", "Combine the files into one, then import again."],
	servers: ["info", "The file has more than one server", "The base URL uses the first one."],
	"server-relative": ["warn", "The file has no full server address", "Set the base URL variable before you send."],
};

const encoder = new TextEncoder();
export const byteLength = (text) => encoder.encode(text).length;
export const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
export const listOf = (value) => (Array.isArray(value) ? value : []);
export const textOf = (value) => (typeof value === "string" ? value : value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));

export function shorten(text, limit = IMPORT_LIMITS.name) {
	const clean = textOf(text).replace(/\s+/g, " ").trim();
	return clean.length <= limit ? clean : `${clean.slice(0, limit - 1).trimEnd()}…`;
}

/** Adds " (2)", " (3)"… until the name is free, and keeps it inside the name limit. */
export function uniqueName(name, taken) {
	const base = shorten(name) || "Untitled";
	let candidate = base;
	for (let index = 2; taken.has(candidate.toLocaleLowerCase()); index += 1) {
		const suffix = ` (${index})`;
		candidate = `${shorten(base, IMPORT_LIMITS.name - suffix.length)}${suffix}`;
	}
	taken.add(candidate.toLocaleLowerCase());
	return candidate;
}

export class ImportProblem extends Error {}

export function createImportContext({ keepSecrets = false } = {}) {
	const notes = new Map();
	const names = new Map();
	const usedNames = new Set();
	const secrets = new Map();

	function note(code, item = "") {
		const entry = notes.get(code) ?? { code, count: 0, items: [] };
		if (!item || !entry.items.includes(item)) entry.count += 1;
		if (item && !entry.items.includes(item)) entry.items.push(item);
		notes.set(code, entry);
	}

	/** The Tracer spelling of a variable name. The same source name always gives the same result. */
	function variableName(source) {
		const raw = textOf(source).trim();
		if (names.has(raw)) return names.get(raw);
		let clean = raw.replace(/^\$/, "").replace(/[^A-Za-z0-9_]+/g, "_").slice(0, 60) || "variable";
		if (/^\d/.test(clean)) clean = `_${clean}`;
		const base = clean;
		for (let index = 2; usedNames.has(clean.toLowerCase()); index += 1) clean = `${base}_${index}`;
		usedNames.add(clean.toLowerCase());
		names.set(raw, clean);
		if (raw.startsWith("$")) note("dynamic-variable", `{{${raw}}}`);
		else if (raw !== clean) note("renamed-variable", `${raw} → ${clean}`);
		return clean;
	}

	const template = (value) => textOf(value).replace(REFERENCE, (_, name) => `{{${variableName(name)}}}`);

	/** Replaces a literal credential by a variable. A value that already uses a variable stays. */
	function secret(value, name) {
		const text = template(value);
		if (referencesIn(text).length > 0) return text;
		const known = [...secrets].find(([, entry]) => entry.value === text && (text !== "" || entry.source === name));
		if (known) return `{{${known[0]}}}`;
		const base = name.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^(?=\d)/, "_").slice(0, 60);
		let free = base;
		for (let index = 2; usedNames.has(free.toLowerCase()); index += 1) free = `${base}_${index}`;
		usedNames.add(free.toLowerCase());
		secrets.set(free, { value: text, source: name });
		return `{{${free}}}`;
	}

	function limitedValue(text, where) {
		if (byteLength(text) <= IMPORT_LIMITS.valueBytes) return text;
		note("value-size", where);
		return "";
	}

	function rows(list, where, { secretNames = false } = {}) {
		const all = listOf(list)
			.filter(isRecord)
			.map((row) => {
				const key = template(row.key).slice(0, IMPORT_LIMITS.keyBytes);
				let value = limitedValue(template(row.value), where);
				if (secretNames && value && looksSecret(key) && referencesIn(value).length === 0) {
					// Keep the scheme, so that the variable holds the token only.
					const scheme = key.toLowerCase() === "authorization" ? (value.match(/^[A-Za-z]+\s+(?=\S)/)?.[0] ?? "") : "";
					value = scheme + secret(value.slice(scheme.length), key.toLowerCase());
				}
				return { key, value, enabled: row.disabled !== true && row.enabled !== false };
			})
			.filter((row) => row.key || row.value);
		if (all.length > IMPORT_LIMITS.rows) note("rows", where);
		return all.slice(0, IMPORT_LIMITS.rows);
	}

	function headers(list, where, { authorization = false } = {}) {
		const seen = new Set();
		return rows(list, where, { secretNames: true }).filter((row) => {
			const name = row.key.trim().toLowerCase();
			if (RESERVED_HEADERS.has(name)) {
				note("header-reserved", where);
				return false;
			}
			if (!row.enabled) return true;
			if (seen.has(name)) {
				row.enabled = false;
				note("header-duplicate", where);
			} else if (name === "authorization" && authorization) {
				row.enabled = false;
				note("auth-header", where);
			} else seen.add(name);
			return true;
		});
	}

	function script(source, where) {
		const text = textOf(source)
			.replace(/\bpostman\.(set|get|clear)(Environment|Global)Variable\s*\(/g, (_, action, scope) => {
				const method = action === "clear" ? "unset" : action;
				return `pm.${scope === "Global" ? "globals" : "environment"}.${method}(`;
			})
			.replace(SCRIPT_VARIABLE, (_, call, quote, name) => `${call}${quote}${variableName(name)}${quote}`);
		if (!text.trim()) return "";
		if (byteLength(text) > IMPORT_LIMITS.scriptBytes) {
			note("script-size", where);
			return "";
		}
		if (/\bpm\.(sendRequest|visualizer|vault|cookies|execution|require)\b|\bsetNextRequest\b|\bCryptoJS\b|\brequire\s*\(|\b(cheerio|xml2Json)\b/.test(text))
			note("script-api", where);
		if (/\btests\s*\[|\bresponseBody\b|\bresponseCode\b|\bpostman\./.test(text)) note("script-legacy", where);
		return text;
	}

	/** Checks one request and gives it the exact shape a collection stores. Returns null when it cannot be used. */
	function request(input) {
		const name = shorten(input.name) || "Untitled request";
		const method = textOf(input.method || "GET").trim().toUpperCase();
		if (!isRequestMethod(method) || byteLength(input.urlTemplate) > IMPORT_LIMITS.urlBytes) {
			note("skipped", name);
			return null;
		}
		let body = input.body ?? { mode: "none" };
		if (NO_BODY_METHODS.includes(method) && body.mode !== "none") {
			note("body-method", name);
			body = { mode: "none" };
		}
		let result = importedRequestDefinition({ ...input, name, method, body });
		if (byteLength(JSON.stringify(result)) > IMPORT_LIMITS.requestBytes) {
			note("body-size", name);
			result = { ...result, body: { mode: "none" } };
		}
		if (byteLength(JSON.stringify(result)) > IMPORT_LIMITS.requestBytes) {
			note("skipped", name);
			return null;
		}
		return result;
	}

	/** Variables of one scope. `secretType` marks rows that the source file calls secret. */
	function variables(list) {
		const seen = new Set();
		const result = [];
		let bytes = 0;
		for (const row of listOf(list).filter(isRecord)) {
			const source = textOf(row.key ?? row.id).trim();
			if (!source) continue;
			const key = variableName(source);
			if (seen.has(key.toLowerCase())) continue;
			seen.add(key.toLowerCase());
			let value = limitedValue(template(row.value), key);
			if (value && (row.type === "secret" || looksSecret(key)) && referencesIn(value).length === 0) {
				if (keepSecrets) note("secrets-kept", key);
				else {
					note("secrets", key);
					value = "";
				}
			}
			bytes += byteLength(value) + 160;
			if (result.length >= IMPORT_LIMITS.variables || bytes > IMPORT_LIMITS.variableBytes) {
				note("variables", key);
				continue;
			}
			result.push({ id: crypto.randomUUID(), key, kind: "plain", value, enabled: row.disabled !== true && row.enabled !== false });
		}
		return result;
	}

	/** One variable for each credential that was replaced, after the variables of the file. */
	function withSecrets(list) {
		const known = new Set(list.map((row) => row.key.toLowerCase()));
		const added = [];
		for (const [key, entry] of secrets) {
			if (known.has(key.toLowerCase())) continue;
			if (entry.value) note(keepSecrets ? "secrets-kept" : "secrets", key);
			added.push({
				id: crypto.randomUUID(),
				key,
				kind: "plain",
				value: keepSecrets ? limitedValue(entry.value, key) : "",
				enabled: true,
			});
		}
		const room = Math.max(0, IMPORT_LIMITS.variables - added.length);
		for (const row of list.slice(room)) note("variables", row.key);
		return [...list.slice(0, room), ...added];
	}

	const listNotes = () =>
		[...notes.values()]
			.map((entry) => {
				const [tone, title, help] = NOTE_TEXT[entry.code];
				return { ...entry, tone, title, help };
			})
			.sort((a, b) => Number(b.tone === "warn") - Number(a.tone === "warn"));

	return { note, notes: listNotes, variableName, template, secret, rows, headers, script, request, variables, withSecrets };
}

/** Cuts one long list of requests into groups that a single collection can hold. */
function chunkRequests(requests) {
	const chunks = [];
	let bytes = 0;
	for (const request of requests) {
		const size = byteLength(JSON.stringify(request));
		const current = chunks.at(-1);
		if (!current || current.length >= IMPORT_LIMITS.requests || bytes + size > IMPORT_LIMITS.collectionBytes) {
			chunks.push([request]);
			bytes = size;
		} else {
			current.push(request);
			bytes += size;
		}
	}
	return chunks;
}

/** A collection has fixed limits, so a large file becomes several collections. A folder stays together when it fits. */
export function splitCollection(collection, context) {
	const folderIds = new Set(collection.folders.map((folder) => folder.id));
	const groups = [
		...chunkRequests(collection.requests.filter((request) => !folderIds.has(request.folderId))).map((requests) => ({ folder: null, requests })),
		...collection.folders.flatMap((folder) => {
			const chunks = chunkRequests(collection.requests.filter((request) => request.folderId === folder.id));
			return (chunks.length > 0 ? chunks : [[]]).map((requests) => ({ folder, requests }));
		}),
	];
	const parts = [];
	for (const { folder, requests } of groups) {
		const size = byteLength(JSON.stringify(requests));
		let part = parts.at(-1);
		const full =
			!part ||
			part.requests.length + requests.length > IMPORT_LIMITS.requests ||
			part.folders.length + (folder ? 1 : 0) > IMPORT_LIMITS.folders ||
			part.bytes + size > IMPORT_LIMITS.collectionBytes;
		if (full) {
			part = { folders: [], requests: [], bytes: 0 };
			parts.push(part);
		}
		// A folder that was cut in two needs its own identifier in each collection.
		const target = folder ? { ...folder, id: crypto.randomUUID() } : null;
		if (target) part.folders.push(target);
		part.requests.push(...requests.map((request) => ({ ...request, folderId: target?.id ?? null })));
		part.bytes += size;
	}
	if (parts.length === 0) parts.push({ folders: [], requests: [] });
	if (parts.length > 1) context.note("split", collection.name);
	const taken = new Set();
	return parts.map(({ folders, requests }) => ({
		name: uniqueName(collection.name, taken),
		description: collection.description,
		auth: collection.auth,
		variables: collection.variables.map((row) => ({ ...row, id: crypto.randomUUID() })),
		folders,
		requests,
	}));
}

/** Gives every group of requests a folder, with unique names. The same path always gives the same folder. */
export function createFolders(context) {
	const folders = [];
	const known = new Map();
	const taken = new Set();
	return {
		folders,
		idFor(path) {
			if (path.length === 0) return null;
			const key = JSON.stringify(path);
			if (known.has(key)) return known.get(key);
			if (path.length > 1) context.note("folders", path.join(" / "));
			let label = path.join(" / ");
			// Keep the end of a long path: the last folder says the most.
			if (label.length > IMPORT_LIMITS.name) label = `… / ${path.at(-1)}`;
			const folder = { id: crypto.randomUUID(), name: uniqueName(label, taken) };
			folders.push(folder);
			known.set(key, folder.id);
			return folder.id;
		},
	};
}
