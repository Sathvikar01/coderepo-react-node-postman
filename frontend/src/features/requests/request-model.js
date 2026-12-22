// What a request can hold, for every editor that shows one. Keep in step with
// backend/src/shared/utils/request-model.js.

export const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
export const NO_BODY_METHODS = ["GET", "HEAD"];
const METHOD_PATTERN = /^(?!(?:CONNECT|TRACE|TRACK)$)[A-Z][A-Z0-9_-]{0,31}$/;

export const isRequestMethod = (value) => METHOD_PATTERN.test(value);

export const AUTH_LABELS = {
	inherit: "Inherit from collection",
	none: "No auth",
	bearer: "Bearer token",
	basic: "Basic auth",
	apiKey: "API key",
	digest: "Digest auth",
	oauth2: "OAuth 2.0",
};
export const authOptions = ({ inherit = true } = {}) =>
	Object.entries(AUTH_LABELS)
		.filter(([value]) => inherit || value !== "inherit")
		.map(([value, label]) => ({ value, label }));

export const OAUTH2_GRANTS = [
	{ value: "client_credentials", label: "Client credentials" },
	{ value: "authorization_code", label: "Sign in (authorization code, PKCE)" },
	{ value: "password", label: "Password" },
];

export function defaultAuth(mode) {
	switch (mode) {
		case "inherit":
			return { mode };
		case "bearer":
			return { mode, tokenTemplate: "" };
		case "basic":
		case "digest":
			return { mode, usernameTemplate: "", passwordTemplate: "" };
		case "apiKey":
			return { mode, key: "", valueTemplate: "", in: "header" };
		case "oauth2":
			return {
				mode,
				grant: "client_credentials",
				authorizationUrlTemplate: "",
				tokenUrlTemplate: "",
				clientIdTemplate: "",
				clientSecretTemplate: "",
				usernameTemplate: "",
				passwordTemplate: "",
				scopeTemplate: "",
				clientAuth: "header",
			};
		default:
			return { mode: "none" };
	}
}

/** Saved fields that must be a `{{variable}}` reference. An empty OAuth field counts only for the grant that needs it. */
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
				...(auth.clientSecretTemplate || auth.grant === "client_credentials" ? ["clientSecretTemplate"] : []),
				// A password left behind by another grant is still stored, so it counts too.
				...(auth.passwordTemplate || auth.grant === "password" ? ["passwordTemplate"] : []),
			];
		default:
			return [];
	}
}

export const BODY_MODES = [
	{ value: "none", label: "None" },
	{ value: "json", label: "JSON" },
	{ value: "formdata", label: "Form data" },
	{ value: "urlencoded", label: "URL-encoded" },
	{ value: "text", label: "Text" },
	{ value: "graphql", label: "GraphQL" },
	{ value: "binary", label: "File" },
];

const FORM_MODES = ["urlencoded", "formdata"];

/** Starts a body of another type. Text and form rows stay when the new type can hold them. */
export function switchBody(body, mode) {
	const text = body.mode === "json" || body.mode === "text" ? (body.text ?? "") : "";
	const rows = FORM_MODES.includes(body.mode) ? (body.rows ?? []) : [];
	switch (mode) {
		case "json":
			return { mode, text: text || "{\n  \n}" };
		case "text":
			return { mode, text, contentType: "text/plain" };
		case "urlencoded":
			return { mode, rows: rows.filter((row) => row.type !== "file").map(({ id, key, value, enabled }) => ({ id, key, value, enabled })) };
		case "formdata":
			return { mode, rows: rows.map((row) => ({ type: "text", ...row })) };
		case "graphql":
			return { mode, query: "", variables: "", operationName: "" };
		case "binary":
			return { mode, file: null };
		default:
			return { mode: "none" };
	}
}

/** The files a body refers to. */
export function bodyFiles(body) {
	if (body?.mode === "binary") return body.file ? [body.file] : [];
	if (body?.mode === "formdata") return (body.rows ?? []).filter((row) => row.type === "file" && row.file).map((row) => row.file);
	return [];
}

const byteLength = (text) => new TextEncoder().encode(text ?? "").length;
const count = (number, word) => `${number} ${word}${number === 1 ? "" : "s"}`;

/** One short line about a body, for previews and summaries. */
export function describeBody(body) {
	switch (body?.mode) {
		case "json":
			return `JSON, ${count(byteLength(body.text), "byte")}`;
		case "text":
			return `${body.contentType || "text/plain"}, ${count(byteLength(body.text), "byte")}`;
		case "urlencoded":
			return `URL-encoded form, ${count(body.rows?.length ?? 0, "field")}`;
		case "formdata":
			return `Form data, ${count(body.rows?.length ?? 0, "field")}`;
		case "graphql":
			return `GraphQL${body.operationName ? `, ${body.operationName}` : ""}`;
		case "binary":
			return body.file ? `File, ${body.file.name}` : "File, not chosen";
		default:
			return "None";
	}
}
