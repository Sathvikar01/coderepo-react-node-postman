// Finds out what a text is, and turns it into something the user can check
// before anything is saved: collections, an environment, or one cURL draft.

import { IMPORT_LIMITS, ImportProblem, byteLength, createImportContext, isRecord } from "./collection-builder.js";
import { parseCurl } from "./curl-parser.js";
import { importOpenApi, isOpenApi } from "./openapi-import.js";
import { importPostmanCollection, importPostmanEnvironment, isPostmanCollection, isPostmanEnvironment } from "./postman-import.js";

export const isCurlText = (text) => /^\s*(?:\$\s+)?curl(?:\.exe)?(?:\s|$)/i.test(text);
const looksLikeYaml = (text) => /^\s*(?:#.*\n\s*|---\s*\n\s*)*["']?(?:openapi|swagger|info|paths|servers)["']?\s*:/m.test(text.slice(0, 4000));

const UNKNOWN = "Tracer cannot read this. Use a cURL command, a Postman collection (v2.1), a Postman environment, or an OpenAPI 3 file.";

async function parseText(text) {
	if (/^\s*[[{]/.test(text)) {
		try {
			return JSON.parse(text);
		} catch (error) {
			throw new ImportProblem(`This JSON is not complete or not correct. ${error.message}`);
		}
	}
	if (!looksLikeYaml(text)) throw new ImportProblem(UNKNOWN);
	const { parse } = await import("yaml");
	try {
		return parse(text, { maxAliasCount: 100, logLevel: "error" });
	} catch (error) {
		throw new ImportProblem(`This YAML is not correct. ${String(error.message).split("\n")[0]}`);
	}
}

function convert(data, options) {
	const context = createImportContext(options);
	if (isPostmanCollection(data)) return { kind: "collection", format: "Postman collection", collections: importPostmanCollection(data, context), notes: context.notes() };
	if (isOpenApi(data)) return { kind: "collection", format: `OpenAPI ${String(data.openapi ?? "").slice(0, 8)}`, collections: importOpenApi(data, context, options), notes: context.notes() };
	if (isPostmanEnvironment(data)) {
		const environment = importPostmanEnvironment(data, context);
		return { kind: "environment", format: environment.global ? "Postman globals" : "Postman environment", environment, notes: context.notes() };
	}
	if (isRecord(data) && Array.isArray(data.requests) && data.order !== undefined)
		throw new ImportProblem("This is an old Postman collection (v1). In Postman, export it again as Collection v2.1.");
	if (isRecord(data) && isRecord(data.collection)) return convert(data.collection, options);
	throw new ImportProblem(UNKNOWN);
}

/** Returns `{ok:true, kind, …}` or `{ok:false, error}`. Never throws for a bad file. */
export async function readImport(text, options = {}) {
	if (isCurlText(text)) return { ok: true, kind: "curl", parsed: parseCurl(text) };
	try {
		if (byteLength(text) > IMPORT_LIMITS.fileBytes) throw new ImportProblem("This file is larger than 5 MB.");
		const result = convert(await parseText(text), options);
		if (result.kind === "collection" && result.collections.every((collection) => collection.requests.length === 0))
			throw new ImportProblem("This file has no requests that Tracer can read.");
		return { ok: true, ...result };
	} catch (error) {
		if (error instanceof ImportProblem) return { ok: false, error: error.message };
		return { ok: false, error: "Tracer could not read this file. Check that it is a complete export, then try again." };
	}
}
