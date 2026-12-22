// Reads an OpenAPI 3 description. Each operation becomes one request: the first
// tag gives the folder, and the examples or the schema give the first values.

import { PATH_VARIABLE_NAME } from "../requests/request-url.js";
import { IMPORT_LIMITS, ImportProblem, createFolders, isRecord, listOf, shorten, splitCollection, textOf } from "./collection-builder.js";

const METHODS = ["get", "post", "put", "patch", "delete", "head", "options"];
const SCHEMA_DEPTH = 6;
// A schema can point to itself in many places. The budget keeps the example small.
const SCHEMA_NODES = 400;
const IGNORED_HEADERS = new Set(["accept", "content-type", "authorization"]);

const FORMAT_VALUES = {
	date: "2026-01-31",
	"date-time": "2026-01-31T12:00:00Z",
	time: "12:00:00Z",
	email: "user@example.com",
	uuid: "3fa85f64-5717-4562-b3fc-2c963f66afa6",
	uri: "https://example.com",
	url: "https://example.com",
	hostname: "example.com",
	ipv4: "192.0.2.1",
	ipv6: "2001:db8::1",
	byte: "c3RyaW5n",
	password: "",
};

function createResolver(document, context) {
	return function resolve(value) {
		let current = value;
		for (let hops = 0; isRecord(current) && typeof current.$ref === "string"; hops += 1) {
			const reference = current.$ref;
			if (!reference.startsWith("#/") || hops > 20) {
				if (!reference.startsWith("#/")) context.note("remote-reference", shorten(reference));
				return {};
			}
			let target = document;
			for (const part of reference.slice(2).split("/")) {
				let key = part;
				try {
					key = decodeURIComponent(part);
				} catch {
					// Keep the text as it is written.
				}
				key = key.replaceAll("~1", "/").replaceAll("~0", "~");
				target = target !== null && typeof target === "object" && Object.hasOwn(target, key) ? target[key] : undefined;
			}
			current = target;
		}
		return isRecord(current) ? current : {};
	};
}

const typeOf = (schema) => {
	const type = Array.isArray(schema.type) ? schema.type.find((entry) => entry !== "null") : schema.type;
	return type ?? (schema.properties ? "object" : schema.items ? "array" : undefined);
};

/** Builds a value that fits the schema. Uses the examples of the author when there are any. */
function sampleValue(input, resolve, state = { nodes: 0 }, depth = 0) {
	state.nodes += 1;
	const schema = resolve(input);
	for (const key of ["example", "default", "const"]) if (schema[key] !== undefined) return schema[key];
	if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0];
	if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
	const deep = depth >= SCHEMA_DEPTH || state.nodes > SCHEMA_NODES;
	const next = (value) => sampleValue(value, resolve, state, depth + 1);
	if (Array.isArray(schema.allOf) && !deep) {
		const parts = [...schema.allOf.map(next), ...(schema.properties ? [next({ ...schema, allOf: undefined })] : [])];
		return parts.every(isRecord) ? Object.fromEntries(parts.flatMap((part) => Object.entries(part))) : parts[0];
	}
	const choice = listOf(schema.oneOf)[0] ?? listOf(schema.anyOf)[0];
	if (choice && !deep) return next(choice);
	switch (typeOf(schema)) {
		case "object": {
			if (deep) return {};
			const entries = Object.entries(isRecord(schema.properties) ? schema.properties : {});
			return Object.fromEntries(entries.filter(([, value]) => resolve(value).readOnly !== true).map(([key, value]) => [key, next(value)]));
		}
		case "array":
			return deep || !schema.items ? [] : [next(schema.items)];
		case "integer":
		case "number":
			return typeof schema.minimum === "number" ? schema.minimum : 0;
		case "boolean":
			return true;
		case "string":
			return FORMAT_VALUES[schema.format] ?? "string";
		default:
			return deep ? null : "";
	}
}

/** The first example of a parameter or a media type, or a value that fits its schema. */
function exampleOf(entry, resolve) {
	if (entry.example !== undefined) return entry.example;
	const [named] = Object.values(isRecord(entry.examples) ? entry.examples : {});
	const example = resolve(named);
	if (example.value !== undefined) return example.value;
	return entry.schema ? sampleValue(entry.schema, resolve) : undefined;
}

/** Parameters show a value only when the author gave one. An invented "string" would be sent by mistake. */
function parameterValue(parameter, resolve) {
	const schema = resolve(parameter.schema);
	const given = parameter.example ?? resolve(Object.values(isRecord(parameter.examples) ? parameter.examples : {})[0]).value ?? schema.example ?? listOf(schema.examples)[0] ?? schema.default ?? listOf(schema.enum)[0];
	const value = given ?? (Array.isArray(schema.enum) ? schema.enum[0] : "");
	return Array.isArray(value) ? value.map(textOf).join(",") : textOf(value);
}

function convertServer(document, context, title) {
	const servers = listOf(document.servers).filter(isRecord);
	if (servers.length > 1) context.note("servers", title);
	const [server] = servers;
	const variables = isRecord(server?.variables) ? server.variables : {};
	const url = textOf(server?.url)
		.replace(/\{([^{}]+)\}/g, (whole, name) => (Object.hasOwn(variables, name) ? textOf(variables[name]?.default) : whole))
		.replace(/\/+$/, "");
	if (/^https?:\/\//i.test(url)) return url;
	context.note("server-relative", title);
	return `http://localhost${url.startsWith("/") ? url : ""}`;
}

/** `/orders/{id}` becomes `/orders/:id`. A name inside a longer segment becomes a variable. */
function convertPath(path, values, context) {
	const pathVariables = [];
	const segments = path.split("/").map((segment) => {
		const whole = segment.match(/^\{([^{}]+)\}$/)?.[1];
		if (whole) {
			let key = whole.replace(/[^A-Za-z0-9_.-]/g, "_");
			if (!PATH_VARIABLE_NAME.test(key)) key = `_${key}`;
			if (!pathVariables.some((row) => row.key === key)) pathVariables.push({ key, value: values.get(whole) ?? "", enabled: true });
			return `:${key}`;
		}
		return segment.replace(/\{([^{}]+)\}/g, (_, name) => `{{${context.variableName(name)}}}`);
	});
	return { path: segments.join("/"), pathVariables };
}

function convertBody(operation, where, context, resolve) {
	const content = resolve(operation.requestBody).content;
	if (!isRecord(content)) return { mode: "none" };
	const types = Object.keys(content);
	const pick = (test) => types.find((type) => test(type.toLowerCase().split(";")[0].trim()));
	const isJson = (type) => type === "application/json" || type.endsWith("+json");
	const type =
		pick(isJson) ??
		pick((entry) => entry === "multipart/form-data") ??
		pick((entry) => entry === "application/x-www-form-urlencoded") ??
		types[0];
	if (!type) return { mode: "none" };
	const name = type.toLowerCase().split(";")[0].trim();
	const media = resolve(content[type]);
	const example = exampleOf(media, resolve);
	if (isJson(name)) return { mode: "json", text: typeof example === "string" ? example : JSON.stringify(example ?? {}, null, 2) };
	if (name === "multipart/form-data" || name === "application/x-www-form-urlencoded") {
		const schema = resolve(media.schema);
		const properties = isRecord(schema.properties) ? schema.properties : {};
		const values = isRecord(example) ? example : {};
		const isFile = (key) => {
			const property = Object.hasOwn(properties, key) ? resolve(properties[key]) : {};
			const item = typeOf(property) === "array" ? resolve(property.items) : property;
			return item.format === "binary" || Boolean(item.contentMediaType && !item.contentEncoding);
		};
		const rows = context.rows(
			[...new Set([...Object.keys(properties), ...Object.keys(values)])].map((key) => ({ key, value: isFile(key) ? "" : textOf(values[key]) })),
			where,
		);
		if (name !== "multipart/form-data") return { mode: "urlencoded", rows };
		if (rows.some((row) => isFile(row.key))) context.note("files", where);
		return { mode: "formdata", rows: rows.map((row) => (isFile(row.key) ? { ...row, type: "file", file: null } : { ...row, type: "text" })) };
	}
	if (name.startsWith("text/") || name.endsWith("xml") || name.endsWith("yaml"))
		return { mode: "text", text: typeof example === "string" ? example : "", contentType: name.slice(0, 200) };
	context.note("files", where);
	return { mode: "binary", file: null };
}

/** Uses the first listed scheme that Tracer can send. An empty requirement means that no login is needed. */
function convertSecurity(requirements, schemes, where, context, resolve) {
	const list = listOf(requirements).filter(isRecord);
	if (list.length === 0) return { mode: "none" };
	for (const name of list.flatMap((entry) => Object.keys(entry))) {
		const scheme = Object.hasOwn(schemes, name) ? resolve(schemes[name]) : {};
		const kind = textOf(scheme.scheme).toLowerCase();
		if (scheme.type === "http" && kind === "bearer") return { mode: "bearer", tokenTemplate: context.secret("", "access_token") };
		if (scheme.type === "http" && (kind === "basic" || kind === "digest"))
			return { mode: kind, usernameTemplate: context.secret("", "username"), passwordTemplate: context.secret("", "password") };
		if (scheme.type === "apiKey" && (scheme.in === "header" || scheme.in === "query") && scheme.name)
			return { mode: "apiKey", key: textOf(scheme.name).slice(0, 256), valueTemplate: context.secret("", "api_key"), in: scheme.in };
		if (scheme.type === "oauth2" && isRecord(scheme.flows)) {
			const { clientCredentials, authorizationCode, password } = scheme.flows;
			const flow = [
				["client_credentials", clientCredentials],
				["authorization_code", authorizationCode],
				["password", password],
			].find(([, value]) => isRecord(value) && value.tokenUrl);
			if (!flow) continue;
			const [grant, details] = flow;
			const scopes = list.find((entry) => Object.hasOwn(entry, name))[name];
			return {
				mode: "oauth2",
				grant,
				authorizationUrlTemplate: textOf(details.authorizationUrl),
				tokenUrlTemplate: textOf(details.tokenUrl),
				clientIdTemplate: context.secret("", "client_id"),
				clientSecretTemplate: context.secret("", "client_secret"),
				usernameTemplate: grant === "password" ? context.secret("", "username") : "",
				passwordTemplate: grant === "password" ? context.secret("", "password") : "",
				scopeTemplate: listOf(scopes).map(textOf).join(" "),
				clientAuth: "header",
			};
		}
	}
	if (list.some((entry) => Object.keys(entry).length === 0)) return { mode: "none" };
	context.note("auth-unsupported", where);
	return { mode: "none" };
}

export const isOpenApi = (data) => isRecord(data) && (typeof data.openapi === "string" || data.swagger !== undefined);

export function importOpenApi(document, context, { takenNames = [] } = {}) {
	if (!/^3\./.test(textOf(document.openapi)))
		throw new ImportProblem("This file uses Swagger 2.0. Tracer reads OpenAPI 3. Convert the file, for example with editor.swagger.io, then import it again.");
	const resolve = createResolver(document, context);
	const title = shorten(document.info?.title) || "Imported API";
	// A variable of the active environment wins over the collection, so a second `base_url` would send requests to the wrong server.
	const taken = new Set(takenNames.map((name) => name.toLowerCase()));
	const slug = title.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toLowerCase().slice(0, 40);
	const baseName = context.variableName(taken.has("base_url") ? `${slug || "api"}_base_url` : "base_url");
	const schemes = isRecord(document.components?.securitySchemes) ? document.components.securitySchemes : {};
	const auth = convertSecurity(document.security, schemes, title, context, resolve);
	const folders = createFolders(context);
	const requests = [];

	for (const [path, entry] of Object.entries(isRecord(document.paths) ? document.paths : {})) {
		const pathItem = resolve(entry);
		for (const method of METHODS) {
			const operation = pathItem[method];
			if (!isRecord(operation)) continue;
			const name = shorten(operation.summary) || shorten(operation.operationId) || shorten(`${method.toUpperCase()} ${path}`);
			if (operation.description) context.note("descriptions", name);
			// An operation can replace a parameter of its path.
			const parameters = new Map(
				[...listOf(pathItem.parameters), ...listOf(operation.parameters)].map(resolve).filter((row) => row.name).map((row) => [`${row.in} ${row.name}`, row]),
			);
			const inside = (place) => [...parameters.values()].filter((row) => row.in === place);
			if (inside("cookie").length > 0) context.note("cookies", name);
			const values = new Map(inside("path").map((row) => [textOf(row.name), parameterValue(row, resolve)]));
			const converted = convertPath(path, values, context);
			const toRow = (row) => ({ key: textOf(row.name), value: parameterValue(row, resolve), enabled: row.required === true });
			const own = operation.security === undefined ? { mode: "inherit" } : convertSecurity(operation.security, schemes, name, context, resolve);
			const request = context.request({
				name,
				method,
				urlTemplate: `{{${baseName}}}${converted.path.startsWith("/") ? "" : "/"}${converted.path}`,
				pathVariables: converted.pathVariables,
				query: context.rows(inside("query").map(toRow), name),
				headers: context.headers(inside("header").filter((row) => !IGNORED_HEADERS.has(textOf(row.name).toLowerCase())).map(toRow), name),
				body: convertBody(operation, name, context, resolve),
				auth: JSON.stringify(own) === JSON.stringify(auth) ? { mode: "inherit" } : own,
			});
			const tag = shorten(listOf(operation.tags)[0]);
			if (request) requests.push({ ...request, folderId: folders.idFor(tag ? [tag] : []) });
		}
	}
	const base = { id: crypto.randomUUID(), key: baseName, kind: "plain", value: convertServer(document, context, title), enabled: true };
	return splitCollection(
		{
			name: title,
			description: textOf(document.info?.description).slice(0, IMPORT_LIMITS.description),
			auth,
			variables: context.withSecrets([base]),
			folders: folders.folders,
			requests,
		},
		context,
	);
}
