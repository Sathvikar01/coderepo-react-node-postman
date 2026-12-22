import { AppError } from "../../shared/errors/app-error.js";
import { LIMITS, utf8Bytes } from "../../shared/utils/limits.js";
import { METHOD_MESSAGE, authTemplates, fillPathVariables, isRequestMethod } from "../../shared/utils/request-model.js";
import { encodeMultipart, safeContentType } from "./multipart.js";

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
export const MANAGED_TRANSPORT_HEADERS = new Set([
	"host",
	"content-length",
	"connection",
	"transfer-encoding",
	"upgrade",
	"accept-encoding",
	"proxy-authorization",
	"proxy-connection",
	"te",
	"trailer",
]);
const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const variablesOf = (scope) => scope?.variables ?? [];

// Variable scope precedence, lowest to highest: globals -> initial (run inputs) ->
// collection -> environment -> variable overlay (run-scope writes, then
// request/script writes). Initial values never shadow a declared secret reference,
// so a run input cannot quietly substitute a secret slot.
function variableMap({ globals, collection, environment, secrets = new Map(), base = null, overlay = null }) {
	const map = new Map();
	const addScope = (scope, name) => {
		for (const variable of variablesOf(scope)) {
			if (variable.enabled === false) continue;
			if (variable.kind === "plain") map.set(variable.key, { value: variable.value ?? "", scope: variable.session ? `${name}-session` : name });
			else if (variable.kind === "secretRef" && secrets.has(variable.key))
				map.set(variable.key, { value: secrets.get(variable.key), scope: `${name}-secret` });
		}
	};
	addScope(globals, "global");
	if (base && base.size > 0) {
		const reserved = new Set(
			[globals, collection, environment]
				.flatMap(variablesOf)
				.filter((variable) => variable.kind === "secretRef")
				.map((variable) => variable.key),
		);
		for (const [key, value] of base) {
			if (value === null || reserved.has(key)) continue;
			map.set(key, { value: String(value), scope: "initial" });
		}
	}
	addScope(collection, "collection");
	addScope(environment, "environment");
	for (const [key, value] of overlay ?? []) {
		if (value === null) map.delete(key);
		else map.set(key, { value: String(value), scope: "script" });
	}
	return map;
}

function substitute(template, map, field, trace, missing) {
	const value = String(template ?? "");
	const result = { output: value, unresolved: false, secretValues: [] };
	if (!value.includes("{{")) return result;
	result.output = value.replace(PLACEHOLDER, (match, name) => {
		const entry = map.get(name);
		if (!entry) {
			missing.add(name);
			missing.fields.add(field);
			result.unresolved = true;
			return match;
		}
		trace.push({ field, variable: name, scope: entry.scope });
		if (entry.scope.endsWith("-secret")) result.secretValues.push(entry.value);
		return entry.value;
	});
	return result;
}

function interpolate(template, map, field, trace, missing) {
	return substitute(template, map, field, trace, missing).output;
}

// Resolves a key or name template (header name, query key, form key, API-key
// name). A secret that lands in a key is added to the redaction values. A key
// with an unknown variable returns null: the caller skips the row, and the
// VARIABLE_UNKNOWN error is raised with the other unknown variables.
function interpolateKey(template, map, field, trace, missing, redactionValues) {
	const result = substitute(template, map, field, trace, missing);
	redactionValues.push(...result.secretValues);
	return result.unresolved ? null : result.output;
}

const HEADER_CONTROL = /[\u0000-\u001f\u007f]/;

function ensureHeaderSafety(name, value) {
	const trimmed = name.trim();
	if (!trimmed || !TOKEN.test(trimmed)) throw new AppError(400, "HEADER_INVALID", "Header names must be valid HTTP tokens.");
	if (/[\r\n]/.test(String(value ?? ""))) throw new AppError(400, "HEADER_INVALID", "Header values cannot contain line breaks.");
}

function addHeader(headers, seen, name, value, { generated = false } = {}) {
	ensureHeaderSafety(name, value);
	const lower = name.toLowerCase();
	if (MANAGED_TRANSPORT_HEADERS.has(lower))
		throw new AppError(400, "HEADER_RESERVED", `The header "${name}" is managed by the transport.`);
	if (seen.has(lower))
		throw new AppError(400, generated ? "AUTH_CONFLICT" : "HEADER_INVALID", `The header "${name}" is defined more than once.`);
	seen.add(lower);
	headers.push({ name, value });
}

function mergeQuery(url, rows, missing, trace, redactionValues) {
	const pairs = [];
	url.searchParams.forEach((value, key) => pairs.push([key, value]));
	for (const row of rows) {
		if (!row.enabled) continue;
		const name = interpolateKey(row.key, row._map, "query.key", trace, missing, redactionValues);
		const value = interpolate(row.value, row._map, "query.value", trace, missing);
		if (name === null || !name.trim()) continue;
		pairs.push([name, value]);
	}
	return pairs;
}

function encodeQuery(pairs) {
	const search = new URLSearchParams();
	for (const [key, value] of pairs) search.append(key, value);
	return search.toString();
}

// `files` maps a file identifier to its stored bytes. It is null when a request is
// only analysed (mock rules, change safety): those callers never send the body.
function fileBytes(reference, files, label) {
	if (files === null) return Buffer.alloc(0);
	if (!reference) throw new AppError(400, "FILE_MISSING", `Choose a file for ${label}.`);
	const stored = files.get(reference.fileId);
	if (!stored)
		throw new AppError(400, "FILE_UNAVAILABLE", `The file "${reference.name}" is not stored in this workspace. Choose it again.`, {
			file: reference.name,
		});
	return stored.data;
}

function buildGraphql(body, map, missing, trace) {
	const query = interpolate(body.query, map, "body.query", trace, missing);
	const variablesText = interpolate(body.variables, map, "body.variables", trace, missing);
	const payload = { query };
	if (missing.size === 0) {
		if (!query.trim()) throw new AppError(400, "GRAPHQL_QUERY_EMPTY", "Write a GraphQL query before you send the request.");
		if (variablesText.trim()) {
			let variables;
			try {
				variables = JSON.parse(variablesText);
			} catch {
				throw new AppError(400, "GRAPHQL_VARIABLES_INVALID", "The GraphQL variables are not valid JSON after variable interpolation.");
			}
			if (variables === null || typeof variables !== "object" || Array.isArray(variables))
				throw new AppError(400, "GRAPHQL_VARIABLES_INVALID", "The GraphQL variables must be a JSON object.");
			payload.variables = variables;
		}
	}
	if (body.operationName?.trim()) payload.operationName = body.operationName.trim();
	return { bytes: Buffer.from(JSON.stringify(payload), "utf8"), contentType: "application/json" };
}

function buildFormData(body, map, missing, trace, redactionValues, files) {
	const parts = [];
	for (const row of body.rows ?? []) {
		if (!row.enabled) continue;
		const name = interpolateKey(row.key, map, "body.rows.key", trace, missing, redactionValues);
		if (row.type === "file") {
			if (name === null || !name.trim()) continue;
			parts.push({ name, filename: row.file?.name ?? "file", contentType: row.file?.contentType, data: fileBytes(row.file, files, `"${name}"`) });
			continue;
		}
		const value = interpolate(row.value, map, "body.rows.value", trace, missing);
		if (name === null || !name.trim()) continue;
		parts.push({ name, data: Buffer.from(value, "utf8") });
	}
	return encodeMultipart(parts);
}

function buildBody(body, map, missing, trace, redactionValues, files) {
	if (!body || body.mode === "none") return { bytes: null, contentType: null };
	if (body.mode === "formdata") return { ...buildFormData(body, map, missing, trace, redactionValues, files), limit: LIMITS.uploadBodyBytes };
	if (body.mode === "binary")
		return { bytes: fileBytes(body.file, files, "the binary body"), contentType: safeContentType(body.file?.contentType), limit: LIMITS.uploadBodyBytes };
	if (body.mode === "graphql") return buildGraphql(body, map, missing, trace);
	if (body.mode === "json") {
		const text = interpolate(body.text, map, "body.text", trace, missing);
		// An empty or whitespace-only JSON editor sends no body, as in Postman.
		if (!text.trim()) return { bytes: null, contentType: null };
		return { bytes: Buffer.from(text, "utf8"), contentType: "application/json", jsonText: text };
	}
	if (body.mode === "text") {
		const text = interpolate(body.text, map, "body.text", trace, missing);
		return { bytes: Buffer.from(text, "utf8"), contentType: body.contentType || "text/plain" };
	}
	const search = new URLSearchParams();
	for (const row of body.rows) {
		if (!row.enabled) continue;
		const name = interpolateKey(row.key, map, "body.rows.key", trace, missing, redactionValues);
		const value = interpolate(row.value, map, "body.rows.value", trace, missing);
		if (name === null || !name.trim()) continue;
		search.append(name, value);
	}
	const text = search.toString();
	return { bytes: Buffer.from(text, "utf8"), contentType: "application/x-www-form-urlencoded" };
}

function effectiveAuth(request, collection) {
	if (request.auth?.mode === "inherit") {
		if (!collection)
			throw new AppError(
				400,
				"INHERIT_WITHOUT_COLLECTION",
				"This request inherits authentication but is not attached to a collection.",
			);
		if (collection.auth?.mode === "inherit")
			throw new AppError(400, "INHERIT_INVALID", "Collection authentication cannot itself inherit.");
		return { auth: collection.auth ?? { mode: "none" }, source: "collection" };
	}
	return { auth: request.auth ?? { mode: "none" }, source: "request" };
}

function unknownVariables(missing) {
	return new AppError(400, "VARIABLE_UNKNOWN", `Unknown variable${missing.size > 1 ? "s" : ""}: ${[...missing].join(", ")}.`, {
		variables: [...missing],
		fields: [...missing.fields],
	});
}

// Path variables are inserted before the address is parsed, and encoded, so a value
// cannot change the host, add a segment or start a query.
function resolveAddress(request, map, trace, missing, redactionValues) {
	return fillPathVariables(request.urlTemplate, request.pathVariables, {
		text: (part) => interpolate(part, map, "url", trace, missing),
		segment: (row) => {
			const result = substitute(row.value, map, "url", trace, missing);
			if (result.unresolved) return "unresolved";
			const value = result.output;
			if (!value.trim())
				throw new AppError(400, "PATH_VARIABLE_EMPTY", `Set a value for the path variable "${row.key}".`, { variable: row.key });
			if (/[/\\]/.test(value) || value === "." || value === "..")
				throw new AppError(400, "PATH_VARIABLE_INVALID", `The path variable "${row.key}" must be one path segment, without slashes.`, {
					variable: row.key,
				});
			redactionValues.push(...result.secretValues);
			return encodeURIComponent(value);
		},
	});
}

/** The authentication that a send uses: the send-only override, the request or its collection. */
export function resolveAuth({ request, collection, authOverride }) {
	const { auth, source } = authOverride ? { auth: authOverride, source: "override" } : effectiveAuth(request, collection);
	return { auth: auth ?? { mode: "none" }, source };
}

/** Resolves every variable in an auth definition, for flows that run before the request is compiled. */
export function resolveAuthTemplates({ auth, globals, collection, environment, secrets, variableOverlay = null, variableBase = null }) {
	const map = variableMap({ globals, collection, environment, secrets, base: variableBase, overlay: variableOverlay });
	const missing = Object.assign(new Set(), { fields: new Set() });
	const resolved = { ...auth };
	for (const [field, value] of authTemplates(auth)) resolved[field] = interpolate(value, map, `auth.${field}`, [], missing);
	if (missing.size > 0) throw unknownVariables(missing);
	return resolved;
}

export function compileRequest({
	request,
	globals = null,
	collection,
	environment,
	authOverride,
	secrets = new Map(),
	variableOverlay = null,
	variableBase = null,
	files = null,
	accessToken = null,
}) {
	const map = variableMap({ globals, collection, environment, secrets, base: variableBase, overlay: variableOverlay });
	const method = String(request?.method ?? "").toUpperCase();
	if (!isRequestMethod(method)) throw new AppError(400, "METHOD_INVALID", METHOD_MESSAGE);
	const missing = Object.assign(new Set(), { fields: new Set() });
	const trace = [];
	const warnings = [];
	const redaction = { values: [], headerNames: new Set(), queryKeys: new Set() };

	const forRow = (rows) => rows.map((row) => ({ ...row, _map: map }));
	const urlTemplate = resolveAddress(request, map, trace, missing, redaction.values);
	let url;
	try {
		url = new URL(urlTemplate);
	} catch {
		if (missing.size > 0) throw unknownVariables(missing);
		throw new AppError(400, "URL_INVALID", "Provide an absolute HTTP or HTTPS URL.");
	}
	const rows = forRow(request.query ?? []);
	const pairs = mergeQuery(url, rows, missing, trace, redaction.values);
	const headerRows = forRow(request.headers ?? []);
	const body = buildBody(request.body, map, missing, trace, redaction.values, files);
	const { auth: resolvedAuth, source } = resolveAuth({ request, collection, authOverride });
	const headers = [];
	const headerNames = new Set();
	let digest = null;
	for (const row of headerRows) {
		if (!row.enabled) continue;
		const name = interpolateKey(row.key, map, "headers.key", trace, missing, redaction.values);
		const value = interpolate(row.value, map, "headers.value", trace, missing);
		if (name === null) continue;
		addHeader(headers, headerNames, name.trim(), value);
	}
	if (request.body?.mode === "formdata") {
		// A form-data Content-Type is useless without the boundary, so a typed one gets it.
		const typed = headers.find((header) => header.name.toLowerCase() === "content-type");
		if (typed && /^multipart\/form-data\s*(?:;|$)/i.test(typed.value)) typed.value = body.contentType;
	}
	if (body.contentType && !headerNames.has("content-type") && body.bytes)
		addHeader(headers, headerNames, "Content-Type", body.contentType, { generated: true });
	if (resolvedAuth.mode === "bearer") {
		const token = interpolate(resolvedAuth.tokenTemplate, map, "auth.tokenTemplate", trace, missing);
		addHeader(headers, headerNames, "Authorization", `Bearer ${token}`, { generated: true });
		redaction.headerNames.add("authorization");
		redaction.values.push(token);
	} else if (resolvedAuth.mode === "basic") {
		const username = interpolate(resolvedAuth.usernameTemplate, map, "auth.usernameTemplate", trace, missing);
		const password = interpolate(resolvedAuth.passwordTemplate, map, "auth.passwordTemplate", trace, missing);
		const encoded = Buffer.from(`${username}:${password}`, "utf8").toString("base64");
		addHeader(headers, headerNames, "Authorization", `Basic ${encoded}`, { generated: true });
		redaction.headerNames.add("authorization");
		redaction.values.push(encoded, `${username}:${password}`, encodeURIComponent(`${username}:${password}`), password);
	} else if (resolvedAuth.mode === "apiKey") {
		const resolvedKey = interpolateKey(resolvedAuth.key, map, "auth.key", trace, missing, redaction.values);
		const key = (resolvedKey ?? "").trim();
		const value = interpolate(resolvedAuth.valueTemplate, map, "auth.valueTemplate", trace, missing);
		if (resolvedKey === null) {
			// Unknown variable in the key name: VARIABLE_UNKNOWN is raised below.
		} else if (resolvedAuth.in === "header") {
			addHeader(headers, headerNames, key, value, { generated: true });
			redaction.headerNames.add(key.toLowerCase());
		} else {
			if (pairs.some(([name]) => name.toLowerCase() === key.toLowerCase()))
				throw new AppError(400, "AUTH_CONFLICT", `The generated API key query "${key}" conflicts with an explicit query field.`);
			pairs.push([key, value]);
			redaction.queryKeys.add(key.toLowerCase());
		}
		redaction.values.push(value);
	} else if (resolvedAuth.mode === "digest") {
		// The Authorization value needs the server's challenge, so it is made after the
		// first response. An explicit header would conflict with it.
		if (headerNames.has("authorization")) throw new AppError(400, "AUTH_CONFLICT", 'The header "Authorization" is defined more than once.');
		const username = interpolate(resolvedAuth.usernameTemplate, map, "auth.usernameTemplate", trace, missing);
		const password = interpolate(resolvedAuth.passwordTemplate, map, "auth.passwordTemplate", trace, missing);
		// The name goes into the header as text. The password is only hashed.
		if (HEADER_CONTROL.test(username)) throw new AppError(400, "AUTH_INVALID", "The Digest username cannot contain line breaks or control characters.");
		digest = { username, password };
		redaction.headerNames.add("authorization");
		redaction.values.push(password);
	} else if (resolvedAuth.mode === "oauth2") {
		for (const [field, value] of authTemplates(resolvedAuth)) interpolate(value, map, `auth.${field}`, trace, missing);
		if (accessToken) {
			addHeader(headers, headerNames, "Authorization", `Bearer ${accessToken}`, { generated: true });
			redaction.values.push(accessToken);
		} else if (headerNames.has("authorization")) {
			throw new AppError(400, "AUTH_CONFLICT", 'The header "Authorization" is defined more than once.');
		}
		redaction.headerNames.add("authorization");
	}

	if (missing.size > 0) throw unknownVariables(missing);

	const query = encodeQuery(pairs);
	url.search = query ? `?${query}` : "";
	const finalUrl = url.toString();
	if (utf8Bytes(urlTemplate) > LIMITS.urlBytes)
		throw new AppError(413, "URL_TOO_LARGE", "The URL template exceeds 8 KiB.", {
			limit: LIMITS.urlBytes,
			actual: utf8Bytes(urlTemplate),
			unit: "bytes",
			scope: "url-template",
		});
	if (utf8Bytes(finalUrl) > LIMITS.urlBytes)
		throw new AppError(413, "URL_TOO_LARGE", "The encoded URL exceeds 8 KiB.", {
			limit: LIMITS.urlBytes,
			actual: utf8Bytes(finalUrl),
			unit: "bytes",
			scope: "url-encoded",
		});
	if (utf8Bytes(query) > LIMITS.queryBytes)
		throw new AppError(413, "QUERY_TOO_LARGE", "The encoded query exceeds 4 KiB.", {
			limit: LIMITS.queryBytes,
			actual: utf8Bytes(query),
			unit: "bytes",
			scope: "query",
		});
	const headerBytes = headers.reduce((total, header) => total + utf8Bytes(header.name) + utf8Bytes(header.value) + 4, 0);
	if (headerBytes > LIMITS.requestHeaderBytes)
		throw new AppError(413, "HEADER_LIMIT", "Request headers exceed 16 KiB.", {
			limit: LIMITS.requestHeaderBytes,
			actual: headerBytes,
			unit: "bytes",
			scope: "request-headers",
		});
	const bodyLimit = body.limit ?? LIMITS.requestBodyBytes;
	if (body.bytes && body.bytes.length > bodyLimit)
		throw new AppError(413, "BODY_TOO_LARGE", `The request body exceeds ${body.limit ? "10 MiB" : "64 KiB"}.`, {
			limit: bodyLimit,
			actual: body.bytes.length,
			unit: "bytes",
			scope: "request-body",
		});

	if (request.body?.mode === "json" && body.bytes) {
		try {
			JSON.parse(body.jsonText);
		} catch {
			throw new AppError(400, "BODY_JSON_INVALID", "The JSON body is not valid after variable interpolation.");
		}
	}

	return {
		method,
		authoredUrl: urlTemplate,
		url: finalUrl,
		headers,
		body: body.bytes,
		authMode: resolvedAuth.mode,
		authSource: source,
		authTemplate: resolvedAuth,
		digest,
		redaction: {
			values: [...new Set(redaction.values.filter(Boolean))],
			headerNames: [...redaction.headerNames],
			queryKeys: [...redaction.queryKeys],
		},
		trace,
		warnings,
		timeoutMs: request.settings?.timeoutMs ?? 15000,
		displayUrl: finalUrl,
	};
}

export function redactUrl(url, redaction) {
	try {
		const parsed = new URL(url);
		for (const key of redaction.queryKeys) {
			for (const name of [...parsed.searchParams.keys()]) {
				if (name.toLowerCase() === key) parsed.searchParams.set(name, "[REDACTED]");
			}
		}
		let output = parsed.toString();
		for (const secret of redaction.values ?? []) {
			if (!secret || secret.length < 3) continue;
			for (const candidate of [secret, encodeURIComponent(secret)]) {
				if (candidate) output = output.split(candidate).join("[REDACTED]");
			}
		}
		return output;
	} catch {
		return url;
	}
}
