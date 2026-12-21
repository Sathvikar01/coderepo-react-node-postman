import { fillPathVariables } from "../../shared/utils/request-model.js";
import { compileRequest } from "../executions/request-compiler.js";
import { SENSITIVE_MATCH_HEADERS } from "./mock-matcher.js";

function authoredPath(urlTemplate) {
	const value = String(urlTemplate ?? "").trim();
	if (!value) return "";
	try {
		return new URL(value).pathname;
	} catch {
		// Baseline URLs such as {{baseUrl}}/orders cannot be parsed until they are compiled.
	}
	const withoutQuery = value.split(/[?#]/)[0];
	if (withoutQuery.startsWith("/")) return withoutQuery;
	return withoutQuery.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/?#]*/, "") || "/";
}

function enabledRows(rows = []) {
	return rows.filter((row) => row?.enabled !== false && String(row?.key ?? "").trim() !== "");
}

function firstByKey(rows, keyOf) {
	const index = new Map();
	for (const row of rows) {
		const key = keyOf(row);
		if (!index.has(key)) index.set(key, row.value);
	}
	return index;
}

export function matchTargetFromRequest({ request, environment }) {
	const authored = {
		method: String(request?.method ?? "").toUpperCase(),
		path: authoredPath(
			fillPathVariables(request?.urlTemplate, request?.pathVariables, {
				text: (part) => part,
				segment: (row) => String(row.value ?? "").trim() || `:${row.key}`,
			}),
		),
		query: enabledRows(request?.query).map((row) => ({ key: String(row.key), value: String(row.value ?? "") })),
		headers: enabledRows(request?.headers).map((row) => ({ key: String(row.key), value: String(row.value ?? "") })),
	};
	let compiled;
	try {
		compiled = compileRequest({
			request,
			environment: environment ?? null,
			authOverride: { mode: "none" },
			secrets: new Map(),
		});
	} catch {
		return authored;
	}
	try {
		const url = new URL(compiled.url);
		return {
			method: compiled.method,
			path: url.pathname,
			query: [...url.searchParams.entries()].map(([key, value]) => ({ key, value })),
			headers: (compiled.headers ?? []).map((header) => ({ key: header.name, value: header.value })),
		};
	} catch {
		return authored;
	}
}

// Query keys and header names may hold {{vars}}. Compile once with a unique marker
// as each row value, then read back the resolved key that carries each marker.
function resolvedRowKeys({ request, environment, queryRows, headerRows }) {
	const marker = (kind, index) => `tracer-rule-${kind}-${index}`;
	const raw = { query: queryRows.map((row) => String(row.key)), headers: headerRows.map((row) => String(row.key)) };
	try {
		const compiled = compileRequest({
			request: {
				...request,
				query: queryRows.map((row, index) => ({ ...row, value: marker("q", index) })),
				headers: headerRows.map((row, index) => ({ ...row, value: marker("h", index) })),
			},
			environment: environment ?? null,
			authOverride: { mode: "none" },
			secrets: new Map(),
		});
		const queryKeys = new Map([...new URL(compiled.url).searchParams.entries()].map(([key, value]) => [value, key]));
		const headerKeys = new Map((compiled.headers ?? []).map((header) => [header.value, header.name]));
		return {
			query: raw.query.map((key, index) => queryKeys.get(marker("q", index)) ?? key),
			headers: raw.headers.map((key, index) => headerKeys.get(marker("h", index)) ?? key),
		};
	} catch {
		return raw;
	}
}

export function matchRulesFromRequest({ request, environment, selectQueryIds, selectHeaderIds }) {
	const target = matchTargetFromRequest({ request, environment });
	const queryIndex = firstByKey(target.query, (row) => row.key);
	const headerIndex = firstByKey(target.headers, (row) => row.key.toLowerCase());
	const select = (rows, ids) => {
		const chosen = enabledRows(rows);
		if (!Array.isArray(ids)) return chosen;
		const allowed = new Set(ids);
		return chosen.filter((row) => allowed.has(row.id));
	};
	const queryRows = select(request?.query, selectQueryIds);
	const headerRows = select(request?.headers, selectHeaderIds);
	const keys = resolvedRowKeys({ request, environment, queryRows, headerRows });
	return {
		method: target.method,
		path: target.path,
		query: queryRows.map((row, index) => ({
			key: keys.query[index],
			value: queryIndex.get(keys.query[index]) ?? String(row.value ?? ""),
		})),
		headers: headerRows
			.map((row, index) => ({ row, key: keys.headers[index] }))
			.filter(({ key }) => !SENSITIVE_MATCH_HEADERS.has(key.toLowerCase()))
			.map(({ row, key }) => ({
				key,
				value: headerIndex.get(key.toLowerCase()) ?? String(row.value ?? ""),
			})),
	};
}
