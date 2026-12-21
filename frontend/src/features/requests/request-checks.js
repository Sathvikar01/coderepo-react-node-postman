// Client-side mirrors of backend send rules, so the editor can explain a
// problem before a send instead of after a 400. Keep in step with
// backend/src/shared/utils/schemas.js (authSchema, requestDefinitionSchema) and
// backend/src/features/executions/execution.controller.js (sendSchema).

// Same pattern as CREDENTIAL_REFERENCE in schemas.js: the field must contain a {{variable}}.
export const CREDENTIAL_REFERENCE = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/;

const CREDENTIAL_FIELDS = {
	bearer: ["tokenTemplate"],
	basic: ["usernameTemplate", "passwordTemplate"],
	apiKey: ["valueTemplate"],
};

export const REFERENCE_MESSAGE = "Use a variable reference, such as {{orders_token}}. Literal values are rejected.";
export const KEY_NAME_MESSAGE = "Enter a key name.";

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
	if (saved) {
		for (const field of CREDENTIAL_FIELDS[auth.mode] ?? []) {
			const value = String(auth[field] ?? "");
			if (!CREDENTIAL_REFERENCE.test(value)) problems[field] = { message: REFERENCE_MESSAGE, empty: !value.trim() };
		}
	}
	return problems;
}

export function sendProblems({ auth, authOverride }) {
	const saved = authProblems(auth, { saved: true });
	const override = authOverride ? authProblems(authOverride, { saved: false }) : {};
	return { saved, override, count: Object.keys(saved).length + Object.keys(override).length };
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
