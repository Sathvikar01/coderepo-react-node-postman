// Client-side mirrors of backend send rules, so the editor can explain a
// problem before a send instead of after a 400. Keep in step with
// backend/src/shared/utils/schemas.js (authSchema, requestDefinitionSchema) and
// backend/src/features/executions/execution.controller.js (sendSchema).

import { credentialFields } from "./request-model.js";

// Same pattern as CREDENTIAL_REFERENCE in schemas.js: the field must contain a {{variable}}.
export const CREDENTIAL_REFERENCE = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/;

// The change for another OAuth grant. The other grants hide the password field, so a
// password typed there must not stay in the request. A variable reference holds no
// secret, so it is kept.
export const grantPatch = (auth, grant) => ({
	grant,
	...(grant !== "password" && !CREDENTIAL_REFERENCE.test(auth.passwordTemplate ?? "") ? { passwordTemplate: "" } : {}),
});

export const REFERENCE_MESSAGE = "Use a variable, such as {{orders_token}}. Typed credentials are never saved.";
export const KEY_NAME_MESSAGE = "Enter a key name.";
export const PATH_VALUE_MESSAGE = "Enter a value.";
const OAUTH_REQUIRED = { tokenUrlTemplate: "Enter the token URL.", clientIdTemplate: "Enter the client ID." };

/**
 * Problems that make the backend reject a send, keyed by auth field.
 * `saved` is true for the request's own auth: every send carries it, and the
 * backend requires its credential fields to be variable references. A send-only
 * override may hold literal values, but an API key still needs a key name.
 * Each problem has `empty: true` when the field is blank, so the editor can wait
 * for a send attempt before it flags a field the user has not filled in yet.
 */
export function authProblems(auth, { saved }) {
	const problems = {};
	if (!auth) return problems;
	if (auth.mode === "apiKey" && !String(auth.key ?? "").trim()) problems.key = { message: KEY_NAME_MESSAGE, empty: true };
	if (auth.mode === "oauth2") {
		const required = {
			...OAUTH_REQUIRED,
			...(auth.grant === "authorization_code" ? { authorizationUrlTemplate: "Enter the sign-in URL." } : {}),
			...(auth.grant === "password" ? { usernameTemplate: "Enter the username." } : {}),
		};
		for (const [field, message] of Object.entries(required))
			if (!String(auth[field] ?? "").trim()) problems[field] = { message, empty: true };
	}
	if (saved) {
		for (const field of credentialFields(auth)) {
			const value = String(auth[field] ?? "");
			if (!CREDENTIAL_REFERENCE.test(value)) problems[field] = { message: REFERENCE_MESSAGE, empty: !value.trim() };
		}
	}
	return problems;
}

/** Path variables without a value. An address with an empty segment is never what the user wants. */
function pathProblems(rows = []) {
	return Object.fromEntries(
		rows.filter((row) => row.enabled !== false && !String(row.value ?? "").trim()).map((row) => [row.id, { message: PATH_VALUE_MESSAGE, empty: true }]),
	);
}

/**
 * Everything that stops a send, and the section that holds the first problem.
 * `path` is keyed by row id; `saved` and `override` are keyed by auth field.
 */
export function sendProblems({ request, authOverride }) {
	const path = pathProblems(request.pathVariables);
	const saved = authProblems(request.auth, { saved: true });
	const override = authOverride ? authProblems(authOverride, { saved: false }) : {};
	const pathCount = Object.keys(path).length;
	return {
		path,
		saved,
		override,
		count: pathCount + Object.keys(saved).length + Object.keys(override).length,
		section: pathCount > 0 ? "params" : "auth",
		summary: pathCount > 0 ? "Fill in the path variables before sending." : "Complete the authentication before sending.",
	};
}

/**
 * First value for a send-only override: a copy of the auth a send would use
 * now, so switching the override on changes nothing until the user edits it.
 */
export function seedOverride(auth, collectionAuth) {
	const source = auth?.mode === "inherit" ? collectionAuth : auth;
	if (!source || source.mode === "inherit") return { mode: "none" };
	return structuredClone(source);
}

/**
 * Handles one edit of the timeout field. Returns the text to show and the
 * value to commit (null keeps the last committed value).
 * - above the max commits the max at once and shows it, so the field and the
 *   next send always agree;
 * - below the min stays uncommitted (the user may still be typing) until blur;
 * - in range commits a whole number of milliseconds.
 */
export function timeoutEdit(raw, { min, max }) {
	const number = Number(raw);
	if (raw === "" || Number.isNaN(number)) return { text: raw, commit: null };
	if (number > max) return { text: String(max), commit: max };
	if (number < min) return { text: raw, commit: null };
	const whole = Math.round(number);
	return { text: whole === number ? raw : String(whole), commit: whole };
}

/** Final value on blur: clamps into bounds; an empty field reverts to the committed value. */
export function timeoutBlur(raw, current, { min, max }) {
	const number = Number(raw);
	if (raw === "" || Number.isNaN(number)) return current;
	return Math.min(max, Math.max(min, Math.round(number)));
}
