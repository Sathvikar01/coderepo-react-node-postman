// One description of what a request can contain. Schemas, the compiler, history,
// receipts, exports and the reference scanners all read it, so a new method, body
// mode or auth mode cannot be handled in one of them and forgotten in another.

export const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
export const NO_BODY_METHODS = ["GET", "HEAD"];
// CONNECT opens a tunnel, and TRACE echoes credentials. Neither is a normal request.
const BLOCKED_METHODS = new Set(["CONNECT", "TRACE", "TRACK"]);
const METHOD_PATTERN = /^[A-Z][A-Z0-9_-]{0,31}$/;
export const METHOD_MESSAGE =
	"Use capital letters, digits, dashes or underscores for a custom method (32 characters at most). CONNECT, TRACE and TRACK are not available.";

export function isRequestMethod(value) {
	return typeof value === "string" && METHOD_PATTERN.test(value) && !BLOCKED_METHODS.has(value);
}

export const AUTH_MODES = ["inherit", "none", "bearer", "basic", "apiKey", "digest", "oauth2"];
export const OAUTH2_GRANTS = ["client_credentials", "password", "authorization_code"];

// Fields that hold a credential. A saved request must fill them with a variable
// reference. An empty OAuth field counts only for the grant that needs it.
export function credentialFields(auth) {
	switch (auth?.mode) {
		case "bearer":
			return ["tokenTemplate"];
		case "basic":
		case "digest":
			return ["usernameTemplate", "passwordTemplate"];
		case "apiKey":
			return ["valueTemplate"];
		case "oauth2":
			return [
				// A public client has no secret, so an empty one is allowed.
				...(auth.clientSecretTemplate || auth.grant === "client_credentials" ? ["clientSecretTemplate"] : []),
				// A password left behind by another grant is still stored, so it counts too.
				...(auth.passwordTemplate || auth.grant === "password" ? ["passwordTemplate"] : []),
			];
		default:
			return [];
	}
}

const OAUTH2_TEMPLATES = [
	"authorizationUrlTemplate",
	"tokenUrlTemplate",
	"clientIdTemplate",
	"clientSecretTemplate",
	"usernameTemplate",
	"passwordTemplate",
	"scopeTemplate",
];

// Every auth field in which the compiler resolves variables.
export function authTemplates(auth) {
	const pick = (fields) => fields.map((field) => [field, auth[field]]);
	switch (auth?.mode) {
		case "bearer":
			return pick(["tokenTemplate"]);
		case "basic":
		case "digest":
			return pick(["usernameTemplate", "passwordTemplate"]);
		case "apiKey":
			return pick(["key", "valueTemplate"]);
		case "oauth2":
			return pick(OAUTH2_TEMPLATES);
		default:
			return [];
	}
}

// Returns the auth definition with every credential passed through `replace`.
// An unknown mode returns no authentication: a field this code does not know could
// hold a credential, so it is dropped instead of copied.
export function mapCredentials(auth, replace) {
	if (!auth) return { mode: "none" };
	if (!AUTH_MODES.includes(auth.mode)) return { mode: "none" };
	const next = { ...auth };
	const fields = auth.mode === "oauth2" ? ["clientSecretTemplate", "passwordTemplate"] : credentialFields(auth);
	for (const field of fields) next[field] = replace(auth[field] ?? "", field);
	return next;
}

// Every body text in which the compiler resolves variables, as {field, value, row}.
export function bodyTemplates(body) {
	switch (body?.mode) {
		case "json":
		case "text":
			return [{ field: "body.text", value: body.text, row: null }];
		case "graphql":
			return [
				{ field: "body.query", value: body.query, row: null },
				{ field: "body.variables", value: body.variables, row: null },
			];
		case "urlencoded":
		case "formdata":
			return (body.rows ?? []).flatMap((row) => [
				{ field: "body.rows.key", value: row?.key, row },
				...(row?.type === "file" ? [] : [{ field: "body.rows.value", value: row?.value, row }]),
			]);
		default:
			return [];
	}
}

// The uploaded files a body refers to. A send uses only the enabled rows.
export function bodyFiles(body, { sent = false } = {}) {
	if (body?.mode === "binary") return body.file ? [body.file] : [];
	if (body?.mode === "formdata")
		return (body.rows ?? []).filter((row) => row?.type === "file" && row.file && (!sent || row.enabled)).map((row) => row.file);
	return [];
}

// A path variable is a whole path segment, for example /orders/:order_id.
const PATH_VARIABLE = /(?<=[^/:]\/):([A-Za-z_][A-Za-z0-9_.-]*)(?=\/|$)/g;

function splitPath(urlTemplate) {
	const text = String(urlTemplate ?? "");
	const end = text.search(/[?#]/);
	return end === -1 ? [text, ""] : [text.slice(0, end), text.slice(end)];
}

export function pathVariableNames(urlTemplate) {
	return [...new Set([...splitPath(urlTemplate)[0].matchAll(PATH_VARIABLE)].map((match) => match[1]))];
}

// Builds the address from its fixed parts and its `:name` segments. A segment
// without a row stays as written: older saved requests can use a literal ":name".
export function fillPathVariables(urlTemplate, rows, { text, segment }) {
	const [path, rest] = splitPath(urlTemplate);
	const byName = new Map((rows ?? []).filter((row) => row?.enabled !== false).map((row) => [row.key, row]));
	let output = "";
	let last = 0;
	for (const match of path.matchAll(PATH_VARIABLE)) {
		const row = byName.get(match[1]);
		if (!row) continue;
		output += text(path.slice(last, match.index)) + segment(row);
		last = match.index + match[0].length;
	}
	return output + text(path.slice(last) + rest);
}
