// Writes a collection as a Postman Collection v2.1 file, which most API tools
// can read. Saved credentials are already `{{variable}}` references. A variable
// that holds a secret keeps its name and loses its value.

import { splitUrl } from "../requests/request-url.js";
import { looksSecret, referencesIn } from "../variables/variable-scope.js";

const SCHEMA = "https://schema.getpostman.com/json/collection/v2.1.0/collection.json";
const GRANTS = { client_credentials: "client_credentials", password: "password_credentials", authorization_code: "authorization_code" };
const LANGUAGES = [
	[/json/i, "json"],
	[/html/i, "html"],
	[/xml/i, "xml"],
	[/javascript/i, "javascript"],
];

const row = ({ key, value, enabled }) => ({ key, value, ...(enabled === false ? { disabled: true } : {}) });
const fields = (values) => Object.entries(values).map(([key, value]) => ({ key, value, type: "string" }));
const isSecretText = (key, value) => looksSecret(key) && Boolean(value) && referencesIn(value).length === 0;

/** A literal secret in a header or a query field stays in Tracer. The file gets a variable with the same name. */
function safeRow(entry, blanked) {
	if (!isSecretText(entry.key, entry.value)) return row(entry);
	const name = entry.key.replace(/[^A-Za-z0-9_]+/g, "_").toLowerCase();
	blanked.add(name);
	return row({ ...entry, value: `{{${name}}}` });
}

function exportAuth(auth) {
	switch (auth?.mode) {
		case "bearer":
			return { type: "bearer", bearer: fields({ token: auth.tokenTemplate }) };
		case "basic":
		case "digest":
			return { type: auth.mode, [auth.mode]: fields({ username: auth.usernameTemplate, password: auth.passwordTemplate }) };
		case "apiKey":
			return { type: "apikey", apikey: fields({ key: auth.key, value: auth.valueTemplate, in: auth.in }) };
		case "oauth2":
			return {
				type: "oauth2",
				oauth2: fields({
					grant_type: GRANTS[auth.grant],
					authUrl: auth.authorizationUrlTemplate,
					accessTokenUrl: auth.tokenUrlTemplate,
					clientId: auth.clientIdTemplate,
					clientSecret: auth.clientSecretTemplate,
					...(auth.grant === "password" ? { username: auth.usernameTemplate, password: auth.passwordTemplate } : {}),
					scope: auth.scopeTemplate,
					client_authentication: auth.clientAuth,
					addTokenTo: "header",
				}),
			};
		default:
			return { type: "noauth" };
	}
}

function exportUrl(request, blanked) {
	const { base, fragment } = splitUrl(request.urlTemplate);
	const query = request.query.filter((entry) => entry.key || entry.value).map((entry) => safeRow(entry, blanked));
	const active = query.filter((entry) => !entry.disabled);
	const search = active.length > 0 ? `?${active.map((entry) => `${entry.key}=${entry.value}`).join("&")}` : "";
	// Postman shows a URL from its parts, so the file needs more than the raw text.
	const parts = base.match(/^(?:([a-z][a-z0-9+.-]*):\/\/)?((?:\{\{[^{}]*\}\}|[^/:])*)(?::(\d+|\{\{[^{}]*\}\}))?(\/.*)?$/i);
	const [, protocol, host = "", port, path] = parts ?? [];
	return {
		raw: `${base}${search}${fragment}`,
		...(protocol ? { protocol } : {}),
		...(host ? { host: host.startsWith("{{") ? [host] : host.split(".") } : {}),
		...(port ? { port } : {}),
		...(path ? { path: path.slice(1).split("/") } : {}),
		...(query.length > 0 ? { query } : {}),
		...(fragment ? { hash: fragment.slice(1) } : {}),
		...(request.pathVariables?.length ? { variable: request.pathVariables.map(({ key, value }) => ({ key, value })) } : {}),
	};
}

function exportBody(body) {
	switch (body?.mode) {
		case "json":
			return { mode: "raw", raw: body.text, options: { raw: { language: "json" } } };
		case "text": {
			const language = LANGUAGES.find(([pattern]) => pattern.test(body.contentType ?? ""))?.[1] ?? "text";
			return { mode: "raw", raw: body.text, options: { raw: { language } } };
		}
		case "urlencoded":
			return { mode: "urlencoded", urlencoded: body.rows.map((entry) => ({ ...row(entry), type: "text" })) };
		case "formdata":
			return {
				mode: "formdata",
				formdata: body.rows.map((entry) =>
					entry.type === "file"
						? { key: entry.key, type: "file", src: entry.file?.name ?? [], ...(entry.enabled === false ? { disabled: true } : {}) }
						: { ...row(entry), type: "text" },
				),
			};
		case "binary":
			return { mode: "file", file: { src: body.file?.name ?? null } };
		case "graphql":
			return { mode: "graphql", graphql: { query: body.query, variables: body.variables, ...(body.operationName ? { operationName: body.operationName } : {}) } };
		default:
			return undefined;
	}
}

const literal = (value) => JSON.stringify(String(value ?? ""));

/** Checks that need no code in Tracer become `pm.test` lines, so the file keeps them. */
function assertionScript(assertion) {
	const { target, operator, path, expected, valueType, min, max } = assertion;
	const value = valueType === "string" ? literal(expected) : valueType === "null" ? "null" : String(expected);
	const body = {
		"status equals": `pm.expect(pm.response.code).to.equal(${Number(expected)});`,
		"status range": `pm.expect(pm.response.code >= ${Number(min)} && pm.response.code <= ${Number(max)}).to.equal(true);`,
		"header exists": `pm.expect(pm.response.headers.has(${literal(path)})).to.equal(true);`,
		"header equals": `pm.expect(pm.response.headers.get(${literal(path)})).to.equal(${literal(expected)});`,
		"header contains": `pm.expect(pm.response.headers.get(${literal(path)})).to.include(${literal(expected)});`,
		"body equals": `pm.expect(pm.response.text()).to.equal(${literal(expected)});`,
		"body contains": `pm.expect(pm.response.text()).to.include(${literal(expected)});`,
	}[`${target} ${operator}`];
	const steps = [...String(path ?? "").matchAll(/\[(\d+)\]|([^.[\]]+)/g)].map((match) => (match[1] !== undefined ? `?.[${match[1]}]` : `?.[${JSON.stringify(match[2])}]`));
	const json = `pm.response.json()${steps.join("")}`;
	const code = body ?? (operator === "exists" ? `pm.expect(${json} !== undefined).to.equal(true);` : `pm.expect(${json}).to.equal(${value});`);
	return `pm.test(${literal(assertion.name)}, () => {\n\t${code}\n});`;
}

function exportEvents(request) {
	const checks = (request.assertions ?? []).filter((assertion) => assertion.enabled !== false).map(assertionScript);
	const event = (listen, text) => (text.trim() ? [{ listen, script: { type: "text/javascript", exec: text.split("\n") } }] : []);
	return [...event("prerequest", request.scripts?.preRequest ?? ""), ...event("test", [request.scripts?.test ?? "", ...checks].filter((part) => part.trim()).join("\n\n"))];
}

function exportRequest(request, blanked) {
	const events = exportEvents(request);
	const body = exportBody(request.body);
	return {
		name: request.name,
		...(events.length > 0 ? { event: events } : {}),
		request: {
			...(request.auth?.mode === "inherit" ? {} : { auth: exportAuth(request.auth) }),
			method: request.method,
			header: request.headers.filter((entry) => entry.key || entry.value).map((entry) => safeRow(entry, blanked)),
			...(body ? { body } : {}),
			url: exportUrl(request, blanked),
		},
		response: [],
	};
}

/** Returns the file as an object, and the names of the variables that lost a secret value. */
export function toPostmanCollection(collection) {
	const blanked = new Set();
	const folders = collection.folders ?? [];
	const folderIds = new Set(folders.map((folder) => folder.id));
	const inFolder = (id) => collection.requests.filter((request) => request.folderId === id).map((request) => exportRequest(request, blanked));
	const item = [
		...folders.map((folder) => ({ name: folder.name, item: inFolder(folder.id) })),
		...collection.requests.filter((request) => !folderIds.has(request.folderId)).map((request) => exportRequest(request, blanked)),
	];
	const variable = (collection.variables ?? []).map((entry) => {
		const secret = entry.kind === "secretRef" || isSecretText(entry.key, entry.value);
		if (secret) blanked.add(entry.key);
		return { key: entry.key, value: secret ? "" : (entry.value ?? ""), type: secret ? "secret" : "string", ...(entry.enabled === false ? { disabled: true } : {}) };
	});
	return {
		file: {
			info: { name: collection.name, description: collection.description ?? "", schema: SCHEMA },
			item,
			auth: exportAuth(collection.auth),
			variable,
		},
		secrets: [...blanked],
	};
}

export function postmanFileName(name) {
	const clean = name
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 60);
	return `${clean || "collection"}.postman_collection.json`;
}
