// Reads a Postman Collection (v2.0 and v2.1) or a Postman environment.
// Postman lets each folder have its own authentication and scripts. Tracer has
// them on the collection and the request only, so each request gets what it would
// have inherited from its folders.

import { mergePathVariables, parseQuery, splitUrl } from "../requests/request-url.js";
import { IMPORT_LIMITS, ImportProblem, createFolders, isRecord, listOf, shorten, splitCollection, textOf } from "./collection-builder.js";

const GRANTS = {
	client_credentials: "client_credentials",
	password_credentials: "password",
	password: "password",
	authorization_code: "authorization_code",
	authorization_code_with_pkce: "authorization_code",
};
const TEXT_TYPES = { xml: "application/xml", html: "text/html", javascript: "application/javascript", text: "text/plain" };
const describe = (value) => textOf(isRecord(value) ? value.content : value);

/** v2.1 stores the auth fields as a list of rows, v2.0 as an object. */
function authFields(auth) {
	const source = auth[auth.type];
	if (Array.isArray(source)) return new Map(source.filter(isRecord).map((row) => [textOf(row.key), textOf(row.value)]));
	return new Map(Object.entries(isRecord(source) ? source : {}).map(([key, value]) => [key, textOf(value)]));
}

function convertAuth(auth, where, context) {
	if (!isRecord(auth) || !auth.type || auth.type === "noauth") return { mode: "none" };
	const fields = authFields(auth);
	const read = (key) => fields.get(key) ?? "";
	switch (auth.type) {
		case "bearer":
			return { mode: "bearer", tokenTemplate: context.secret(read("token"), "access_token") };
		case "basic":
		case "digest":
			return {
				mode: auth.type,
				usernameTemplate: context.secret(read("username"), "username"),
				passwordTemplate: context.secret(read("password"), "password"),
			};
		case "apikey": {
			const key = context.template(read("key")).trim().slice(0, 256) || "X-API-Key";
			return { mode: "apiKey", key, valueTemplate: context.secret(read("value"), "api_key"), in: read("in") === "query" ? "query" : "header" };
		}
		case "oauth2": {
			const grant = GRANTS[read("grant_type") || "authorization_code"];
			// A collection can hold only a token that someone fetched before.
			if (!grant || !read("accessTokenUrl")) {
				if (!grant) context.note("auth-unsupported", where);
				return { mode: "bearer", tokenTemplate: context.secret(read("accessToken"), "access_token") };
			}
			const secret = read("clientSecret");
			return {
				mode: "oauth2",
				grant,
				authorizationUrlTemplate: context.template(read("authUrl")),
				tokenUrlTemplate: context.template(read("accessTokenUrl")),
				clientIdTemplate: context.template(read("clientId")),
				clientSecretTemplate: secret || grant === "client_credentials" ? context.secret(secret, "client_secret") : "",
				usernameTemplate: context.template(read("username")),
				passwordTemplate: grant === "password" ? context.secret(read("password"), "password") : "",
				scopeTemplate: context.template(read("scope")),
				clientAuth: read("client_authentication") === "body" ? "body" : "header",
			};
		}
		default:
			context.note("auth-unsupported", where);
			return { mode: "none" };
	}
}

function convertUrl(url, where, context) {
	const source = isRecord(url) ? url : { raw: textOf(url) };
	let raw = textOf(source.raw);
	if (!raw) {
		const host = Array.isArray(source.host) ? source.host.map(textOf).join(".") : textOf(source.host);
		const path = Array.isArray(source.path)
			? source.path.map((part) => (isRecord(part) ? textOf(part.value) : textOf(part))).join("/")
			: textOf(source.path);
		raw = `${source.protocol ? `${textOf(source.protocol)}://` : ""}${host}${source.port ? `:${textOf(source.port)}` : ""}${path ? `/${path.replace(/^\//, "")}` : ""}`;
	}
	const { base, query, fragment } = splitUrl(raw.trim());
	const decode = (row) => {
		const [pair] = parseQuery(`${textOf(row.key)}=${textOf(row.value)}`);
		return pair ? { ...row, key: pair[0], value: pair[1] } : row;
	};
	const list = Array.isArray(source.query)
		? source.query.filter(isRecord).map((row) => (/[&=#]/.test(textOf(row.key) + textOf(row.value)) ? row : decode(row)))
		: parseQuery(query).map(([key, value]) => ({ key, value }));
	const urlTemplate = context.template(base) + fragment;
	const known = new Map(listOf(source.variable).filter(isRecord).map((row) => [textOf(row.key ?? row.id), context.template(row.value)]));
	const pathVariables = mergePathVariables([], urlTemplate)?.map((row) => ({ ...row, value: known.get(row.key) ?? "" }));
	return { urlTemplate, query: context.rows(list, where, { secretNames: true }), ...(pathVariables ? { pathVariables } : {}) };
}

function convertBody(body, headers, where, context) {
	if (!isRecord(body) || body.disabled === true) return { mode: "none" };
	switch (body.mode) {
		case "raw": {
			const text = context.template(body.raw);
			if (!text) return { mode: "none" };
			const declared = headers.find((row) => row.enabled && row.key.trim().toLowerCase() === "content-type")?.value ?? "";
			const language = textOf(body.options?.raw?.language).toLowerCase();
			if (language === "json" || /\bjson\b/i.test(declared)) return { mode: "json", text };
			if (!language && /^\s*[[{]/.test(text)) return { mode: "json", text };
			return { mode: "text", text, contentType: declared.slice(0, 200) || TEXT_TYPES[language] || "text/plain" };
		}
		case "urlencoded":
			return { mode: "urlencoded", rows: context.rows(Array.isArray(body.urlencoded) ? body.urlencoded : [], where, { secretNames: true }) };
		case "formdata": {
			const files = new Set();
			const rows = context.rows(
				listOf(body.formdata)
					.filter(isRecord)
					.map((row) => {
						if (row.type === "file") files.add(row.key);
						return row.type === "file" ? { ...row, value: "" } : row;
					}),
				where,
				{ secretNames: true },
			);
			if (files.size > 0) context.note("files", where);
			return { mode: "formdata", rows: rows.map((row) => (files.has(row.key) ? { ...row, type: "file", file: null } : { ...row, type: "text" })) };
		}
		case "file":
			context.note("files", where);
			return { mode: "binary", file: null };
		case "graphql": {
			const graphql = isRecord(body.graphql) ? body.graphql : {};
			return {
				mode: "graphql",
				query: context.template(graphql.query),
				variables: context.template(isRecord(graphql.variables) ? JSON.stringify(graphql.variables, null, 2) : graphql.variables),
				operationName: textOf(graphql.operationName).slice(0, 200),
			};
		}
		default:
			return { mode: "none" };
	}
}

function scriptSource(events, listen) {
	return listOf(events)
		.filter((event) => isRecord(event) && event.listen === listen && event.disabled !== true && isRecord(event.script))
		.map((event) => (Array.isArray(event.script.exec) ? event.script.exec.map(textOf).join("\n") : textOf(event.script.exec)))
		.filter((text) => text.trim())
		.join("\n\n");
}

/** Scripts of the collection and the folders run before the script of the request. Each copy gets its own block. */
function convertScripts(chain, events, where, context) {
	const convert = (listen) => {
		const own = scriptSource(events, listen);
		const parents = chain
			.map(({ name, events: parentEvents }) => ({ name, text: scriptSource(parentEvents, listen) }))
			.filter(({ text }) => text);
		if (parents.length === 0) return context.script(own, where);
		context.note("script-parents", where);
		const blocks = parents.map(({ name, text }) => `// From "${shorten(name)}"\n{\n${text}\n}`);
		return context.script([...blocks, ...(own ? [own] : [])].join("\n\n"), where);
	};
	return { preRequest: convert("prerequest"), test: convert("test") };
}

export function isPostmanCollection(data) {
	return isRecord(data) && isRecord(data.info) && Array.isArray(data.item);
}

export function isPostmanEnvironment(data) {
	return isRecord(data) && Array.isArray(data.values) && typeof data.name === "string";
}

export function importPostmanCollection(data, context) {
	const title = shorten(data.info.name) || "Imported collection";
	const variables = context.variables(data.variable);
	const auth = convertAuth(data.auth, title, context);
	const folders = createFolders(context);
	const requests = [];

	const visit = (items, { path, chain, inheritedAuth }) => {
		if (path.length > IMPORT_LIMITS.depth) throw new ImportProblem("This collection has too many folders inside folders.");
		for (const item of listOf(items)) {
			if (!isRecord(item)) continue;
			const name = shorten(item.name);
			if (Array.isArray(item.item)) {
				if (describe(item.description)) context.note("descriptions", name);
				const nextPath = [...path, name || "Untitled folder"];
				folders.idFor(nextPath);
				visit(item.item, {
					path: nextPath,
					chain: [...chain, { name: name || "Untitled folder", events: item.event }],
					inheritedAuth: isRecord(item.auth) ? item.auth : inheritedAuth,
				});
				continue;
			}
			if (!item.request) continue;
			const source = isRecord(item.request) ? item.request : { method: "GET", url: item.request };
			const where = name || "Untitled request";
			if (describe(source.description)) context.note("descriptions", where);
			if (listOf(item.response).length > 0) context.note("examples", where);
			const ownAuth = isRecord(source.auth) ? source.auth : inheritedAuth;
			const requestAuth = ownAuth ? convertAuth(ownAuth, where, context) : { mode: "inherit" };
			const sendsAuthorization = !["none", "apiKey"].includes(requestAuth.mode === "inherit" ? auth.mode : requestAuth.mode);
			const headerRows = Array.isArray(source.header)
				? source.header
				: textOf(source.header)
						.split(/\r?\n/)
						.filter((line) => line.includes(":"))
						.map((line) => ({ key: line.slice(0, line.indexOf(":")).trim(), value: line.slice(line.indexOf(":") + 1).trim() }));
			const headers = context.headers(headerRows, where, { authorization: sendsAuthorization });
			const request = context.request({
				name: where,
				method: source.method,
				...convertUrl(source.url, where, context),
				headers,
				body: convertBody(source.body, headers, where, context),
				auth: requestAuth,
				scripts: convertScripts(chain, item.event, where, context),
			});
			if (request) requests.push({ ...request, folderId: folders.idFor(path) });
		}
	};
	visit(data.item, { path: [], chain: [{ name: title, events: data.event }], inheritedAuth: null });

	return splitCollection(
		{
			name: title,
			description: describe(data.info.description).slice(0, IMPORT_LIMITS.description),
			auth,
			variables: context.withSecrets(variables),
			folders: folders.folders,
			requests,
		},
		context,
	);
}

export function importPostmanEnvironment(data, context) {
	return {
		name: shorten(data.name) || "Imported environment",
		global: data._postman_variable_scope === "globals",
		variables: context.variables(data.values),
	};
}
