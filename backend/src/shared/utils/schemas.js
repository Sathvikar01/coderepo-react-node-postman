import { z } from "zod";
import { LIMITS, utf8Bytes } from "./limits.js";
import { METHOD_MESSAGE, NO_BODY_METHODS, OAUTH2_GRANTS, credentialFields, isRequestMethod } from "./request-model.js";

export { AUTH_MODES, METHODS } from "./request-model.js";
export const CREDENTIAL_REFERENCE = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/;

const idSchema = z.uuid("Provide a valid identifier.");
export const methodSchema = z.string().refine(isRequestMethod, METHOD_MESSAGE);

export const rowSchema = z
	.object({
		id: idSchema,
		key: z
			.string()
			.max(LIMITS.rowKeyBytes)
			.refine((value) => utf8Bytes(value) <= LIMITS.rowKeyBytes, "Row keys are limited to 256 bytes."),
		value: z.string().refine((value) => utf8Bytes(value) <= LIMITS.rowValueBytes, "Row values are limited to 8 KiB."),
		enabled: z.boolean().default(true),
	})
	.strict();

export const rowsSchema = z.array(rowSchema).max(LIMITS.rowsPerList, "A list may contain at most 100 rows.");

export const variableSchema = z
	.object({
		id: idSchema,
		key: z
			.string()
			.trim()
			.min(1)
			.max(64)
			.regex(
				/^[A-Za-z_][A-Za-z0-9_]*$/,
				"Variable names start with a letter or underscore and contain letters, digits, or underscores.",
			),
		kind: z.enum(["plain", "secretRef"]),
		value: z
			.string()
			.refine((value) => utf8Bytes(value) <= LIMITS.variableValueBytes, "Variable values are limited to 8 KiB.")
			.optional(),
		alias: z.string().trim().min(1).max(64).optional(),
		enabled: z.boolean().default(true),
	})
	.strict()
	.superRefine((variable, context) => {
		if (variable.kind === "plain" && variable.value === undefined)
			context.addIssue({ code: "custom", path: ["value"], message: "Plain variables require a value." });
		if (variable.kind === "secretRef") {
			if (!variable.alias) context.addIssue({ code: "custom", path: ["alias"], message: "Secret references require an alias." });
			if (variable.value !== undefined)
				context.addIssue({ code: "custom", path: ["value"], message: "Secret references store an alias and never a value." });
		}
	});

export const variablesSchema = z
	.array(variableSchema)
	.max(LIMITS.variablesPerScope, "A scope may contain at most 100 variables.")
	.superRefine((variables, context) => {
		const seen = new Set();
		variables.forEach((variable, index) => {
			const key = variable.key.toLowerCase();
			if (seen.has(key))
				context.addIssue({ code: "custom", path: [index, "key"], message: "Variable names must be unique within their scope." });
			seen.add(key);
		});
		if (utf8Bytes(JSON.stringify(variables)) > LIMITS.variableScopeBytes)
			context.addIssue({ code: "custom", message: "The variable scope is limited to 64 KiB." });
	});

const template = z.string().max(8192);
const optionalTemplate = template.default("");

export const oauth2Schema = z
	.object({
		mode: z.literal("oauth2"),
		grant: z.enum(OAUTH2_GRANTS),
		authorizationUrlTemplate: optionalTemplate,
		tokenUrlTemplate: template,
		clientIdTemplate: template,
		clientSecretTemplate: optionalTemplate,
		usernameTemplate: optionalTemplate,
		passwordTemplate: optionalTemplate,
		scopeTemplate: optionalTemplate,
		clientAuth: z.enum(["header", "body"]).default("header"),
	})
	.strict();

export const authSchema = z.discriminatedUnion("mode", [
	z.object({ mode: z.literal("inherit") }).strict(),
	z.object({ mode: z.literal("none") }).strict(),
	z.object({ mode: z.literal("bearer"), tokenTemplate: z.string().max(8192) }).strict(),
	z.object({ mode: z.literal("basic"), usernameTemplate: z.string().max(8192), passwordTemplate: z.string().max(8192) }).strict(),
	z
		.object({
			mode: z.literal("apiKey"),
			key: z.string().trim().min(1).max(256),
			valueTemplate: z.string().max(8192),
			in: z.enum(["header", "query"]),
		})
		.strict(),
	z.object({ mode: z.literal("digest"), usernameTemplate: template, passwordTemplate: template }).strict(),
	oauth2Schema,
]);

// A body stores a reference to an uploaded file, never its bytes.
export const fileReferenceSchema = z
	.object({
		fileId: z.string().regex(/^[a-f\d]{24}$/i, "Provide a valid file identifier."),
		name: z.string().min(1).max(LIMITS.fileName),
		contentType: z.string().max(200).default("application/octet-stream"),
		size: z.number().int().min(0).max(LIMITS.fileBytes),
		sha256: z.string().regex(/^[a-f\d]{64}$/),
	})
	.strict();

const formRowSchema = rowSchema
	.extend({
		type: z.enum(["text", "file"]).default("text"),
		file: fileReferenceSchema.nullable().optional(),
	})
	.strict();

export const bodySchema = z.discriminatedUnion("mode", [
	z.object({ mode: z.literal("none") }).strict(),
	z.object({ mode: z.literal("json"), text: z.string() }).strict(),
	z.object({ mode: z.literal("text"), text: z.string(), contentType: z.string().trim().max(200).default("text/plain") }).strict(),
	z.object({ mode: z.literal("urlencoded"), rows: rowsSchema }).strict(),
	z
		.object({ mode: z.literal("formdata"), rows: z.array(formRowSchema).max(LIMITS.rowsPerList, "A list may contain at most 100 rows.") })
		.strict(),
	z.object({ mode: z.literal("binary"), file: fileReferenceSchema.nullable().default(null) }).strict(),
	z
		.object({ mode: z.literal("graphql"), query: z.string(), variables: z.string().default(""), operationName: z.string().max(200).default("") })
		.strict(),
]);

const CREDENTIAL_NAMES = { bearer: "bearer", basic: "basic", apiKey: "API-key", digest: "digest", oauth2: "OAuth" };

// Adds an issue for each stored credential that is not a variable reference.
export function checkCredentialReferences(auth, context, subject = "Saved") {
	for (const field of credentialFields(auth)) {
		if (CREDENTIAL_REFERENCE.test(auth[field] ?? "")) continue;
		context.addIssue({
			code: "custom",
			path: ["auth", field],
			message: `${subject} ${CREDENTIAL_NAMES[auth.mode]} credentials must use a variable reference.`,
		});
	}
}

const scriptSource = (label) =>
	z
		.string()
		.refine((value) => utf8Bytes(value) <= LIMITS.scriptSourceBytes, `${label} scripts are limited to 32 KiB.`)
		.default("");

export const scriptsSchema = z
	.object({
		preRequest: scriptSource("Pre-request"),
		test: scriptSource("Test"),
	})
	.strict()
	.default({ preRequest: "", test: "" });

export const ASSERTION_TARGETS = ["status", "header", "body", "json"];
export const ASSERTION_OPERATORS = ["equals", "range", "exists", "contains"];
export const ASSERTION_VALUE_TYPES = ["string", "number", "boolean", "null"];
const ASSERTION_OPERATORS_BY_TARGET = {
	status: ["equals", "range"],
	header: ["exists", "equals", "contains"],
	body: ["equals", "contains"],
	json: ["exists", "equals"],
};
const ASSERTION_PATH = /^[A-Za-z0-9_$.\-[\]]*$/;
const NUMERIC_TEXT = /^-?\d+(\.\d+)?$/;

export const assertionSchema = z
	.object({
		id: idSchema,
		name: z.string().trim().min(1).max(LIMITS.assertionName),
		enabled: z.boolean().default(true),
		target: z.enum(ASSERTION_TARGETS),
		operator: z.enum(ASSERTION_OPERATORS),
		path: z
			.string()
			.max(LIMITS.assertionPathBytes)
			.regex(ASSERTION_PATH, "Paths use letters, digits, dots, dashes, underscores, and [n] indices.")
			.default(""),
		expected: z
			.string()
			.refine((value) => utf8Bytes(value) <= LIMITS.assertionValueBytes, "Expected values are limited to 4 KiB.")
			.default(""),
		valueType: z.enum(ASSERTION_VALUE_TYPES).default("string"),
		min: z.number().int().min(100).max(599).nullable().default(null),
		max: z.number().int().min(100).max(599).nullable().default(null),
	})
	.strict()
	.superRefine((assertion, context) => {
		const issue = (path, message) => context.addIssue({ code: "custom", path, message });
		if (!ASSERTION_OPERATORS_BY_TARGET[assertion.target].includes(assertion.operator))
			issue(["operator"], `"${assertion.operator}" is not a valid operator for a ${assertion.target} assertion.`);
		if (assertion.target === "status") {
			if (assertion.path) issue(["path"], "Status assertions do not use a path.");
			if (assertion.operator === "equals" && !NUMERIC_TEXT.test(assertion.expected))
				issue(["expected"], "Status assertions expect a numeric status code.");
			if (assertion.operator === "range") {
				if (assertion.min === null || assertion.max === null) issue(["min"], "Status ranges need a minimum and maximum.");
				else if (assertion.min > assertion.max) issue(["max"], "The range maximum must be at least the minimum.");
			}
		} else if (assertion.target === "header") {
			if (!assertion.path.trim()) issue(["path"], "Header assertions need a header name.");
			if (/[\r\n]/.test(assertion.path)) issue(["path"], "Header names cannot contain line breaks.");
		} else if (assertion.target === "body") {
			if (assertion.path) issue(["path"], "Body assertions do not use a path.");
		} else {
			if (!assertion.path.trim()) issue(["path"], "JSON assertions need a path.");
			if (assertion.operator === "equals" && assertion.valueType === "number" && !NUMERIC_TEXT.test(assertion.expected))
				issue(["expected"], "Numeric JSON assertions expect a number.");
			if (assertion.operator === "equals" && assertion.valueType === "boolean" && !["true", "false"].includes(assertion.expected))
				issue(["expected"], "Boolean JSON assertions expect true or false.");
		}
	});

export const assertionsSchema = z
	.array(assertionSchema)
	.max(LIMITS.assertionsPerRequest, "A request may define at most 50 assertions.")
	.default([]);

export const requestDefinitionSchema = z
	.object({
		schemaVersion: z.literal(1),
		id: idSchema,
		folderId: z.union([idSchema, z.null()]).default(null),
		name: z.string().trim().min(1).max(LIMITS.name),
		method: methodSchema,
		urlTemplate: z
			.string()
			.max(LIMITS.urlBytes)
			.refine((value) => utf8Bytes(value) <= LIMITS.urlBytes, "URL templates are limited to 8 KiB."),
		query: rowsSchema,
		// One row for each `:name` segment of the URL. Absent when the URL has none.
		pathVariables: rowsSchema.optional(),
		headers: rowsSchema,
		body: bodySchema,
		auth: authSchema,
		scripts: scriptsSchema,
		assertions: assertionsSchema,
		settings: z.object({ timeoutMs: z.number().int().min(100).max(30000) }).strict(),
	})
	.strict()
	.superRefine((request, context) => {
		if (NO_BODY_METHODS.includes(request.method) && request.body.mode !== "none") {
			context.addIssue({ code: "custom", path: ["body"], message: `${request.method} requests cannot include a body.` });
		}
		checkCredentialReferences(request.auth, context);
		const seen = new Set();
		request.headers.forEach((row, index) => {
			if (!row.enabled) return;
			const key = row.key.trim().toLowerCase();
			if (!key) return;
			if (seen.has(key))
				context.addIssue({
					code: "custom",
					path: ["headers", index, "key"],
					message: "Enabled request headers must not duplicate each other.",
				});
			seen.add(key);
		});
		if (utf8Bytes(JSON.stringify(request)) > LIMITS.requestJsonBytes)
			context.addIssue({ code: "custom", message: "A saved request is limited to 128 KiB." });
	});

export const folderSchema = z.object({ id: idSchema, name: z.string().trim().min(1).max(LIMITS.name) }).strict();

export const collectionAggregateSchema = z
	.object({
		name: z.string().trim().min(1).max(LIMITS.name),
		description: z.string().max(LIMITS.description).default(""),
		variables: variablesSchema,
		auth: authSchema,
		folders: z.array(folderSchema).max(LIMITS.foldersPerCollection, "A collection may contain at most 20 folders."),
		requests: z.array(requestDefinitionSchema).max(LIMITS.requestsPerCollection, "A collection may contain at most 100 requests."),
	})
	.strict()
	.superRefine((collection, context) => {
		if (collection.auth.mode === "inherit")
			context.addIssue({ code: "custom", path: ["auth"], message: "Collection authentication cannot inherit." });
		const folderIds = new Set();
		const folderNames = new Set();
		collection.folders.forEach((folder, index) => {
			if (folderIds.has(folder.id))
				context.addIssue({ code: "custom", path: ["folders", index, "id"], message: "Folder identifiers must be unique." });
			folderIds.add(folder.id);
			const normalizedName = folder.name.trim().toLocaleLowerCase();
			if (folderNames.has(normalizedName))
				context.addIssue({ code: "custom", path: ["folders", index, "name"], message: "Folder names must be unique within a collection." });
			folderNames.add(normalizedName);
		});
		const requestIds = new Set();
		collection.requests.forEach((request, index) => {
			if (requestIds.has(request.id))
				context.addIssue({ code: "custom", path: ["requests", index, "id"], message: "Request identifiers must be unique." });
			requestIds.add(request.id);
			if (request.folderId && !folderIds.has(request.folderId))
				context.addIssue({
					code: "custom",
					path: ["requests", index, "folderId"],
					message: "The folder does not exist in this collection.",
				});
		});
	});
