// Reads a CSV or JSON file for a run. Each row is one iteration, and each column
// is a variable for that iteration. The server checks the same limits again.

import { looksSecret } from "../variables/variable-scope.js";
import { RUN_LIMITS } from "./run-view.js";

export const DATA_LIMITS = { fileBytes: 1024 * 1024, rowBytes: 16 * 1024, totalBytes: 256 * 1024, columns: 50 };

const encoder = new TextEncoder();
const bytes = (value) => encoder.encode(JSON.stringify(value)).length;
const fail = (error) => ({ ok: false, error });

/** Splits CSV text into rows of cells. Quoted cells may hold commas, quotes and line breaks. */
function parseCsv(text, separator) {
	const rows = [];
	let row = [];
	let cell = "";
	let quoted = false;
	let closed = false;
	const endCell = () => {
		row.push(cell);
		cell = "";
		closed = false;
	};
	const endRow = () => {
		endCell();
		if (row.length > 1 || row[0] !== "") rows.push(row);
		row = [];
	};
	for (let index = 0; index < text.length; index += 1) {
		const character = text[index];
		if (quoted) {
			if (character !== '"') cell += character;
			else if (text[index + 1] === '"') {
				cell += '"';
				index += 1;
			} else {
				quoted = false;
				closed = true;
			}
		} else if (character === '"' && cell === "" && !closed) quoted = true;
		else if (character === separator) endCell();
		else if (character === "\n") endRow();
		else if (character !== "\r") cell += character;
	}
	if (quoted) return null;
	if (cell !== "" || row.length > 0) endRow();
	return rows;
}

/** The character that splits the header line into the most columns. A comma wins a tie. */
function separatorOf(text) {
	const line = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, "");
	return [",", ";", "\t"].reduce((best, candidate) => (line.split(candidate).length > line.split(best).length ? candidate : best), ",");
}

function fromCsv(text) {
	const table = parseCsv(text, separatorOf(text));
	if (!table) return fail("A quoted value is not closed. Check the quotes in the file.");
	const [header, ...lines] = table;
	if (!header) return fail("This file is empty.");
	const wide = lines.findIndex((line) => line.length > header.length);
	if (wide !== -1) return fail(`Row ${wide + 1} has ${lines[wide].length} values, but the first line names ${header.length} columns.`);
	return { ok: true, names: header.map((name) => name.trim()), lines: lines.map((line) => header.map((_, index) => line[index] ?? "")) };
}

const cellText = (value) => (value === null || value === undefined ? "" : typeof value === "object" ? JSON.stringify(value) : String(value));

function fromJson(text) {
	let data;
	try {
		data = JSON.parse(text);
	} catch (error) {
		return fail(`This JSON is not correct. ${error.message}`);
	}
	if (!Array.isArray(data)) return fail("A JSON data file must be a list of objects, for example [{\"id\": 1}].");
	const wrong = data.findIndex((row) => row === null || typeof row !== "object" || Array.isArray(row));
	if (wrong !== -1) return fail(`Row ${wrong + 1} is not an object.`);
	const names = [...new Set(data.flatMap((row) => Object.keys(row)))];
	return { ok: true, names, lines: data.map((row) => names.map((name) => cellText(Object.hasOwn(row, name) ? row[name] : ""))) };
}

export function parseDataFile(text) {
	const source = text.replace(/^\uFEFF/, "");
	if (!source.trim()) return fail("This file is empty.");
	const table = /^\s*[[{]/.test(source) ? fromJson(source) : fromCsv(source);
	if (!table.ok) return table;
	const { names, lines } = table;
	if (lines.length === 0) return fail("This file has column names but no rows.");
	if (lines.length > RUN_LIMITS.iterationsPerRun) return fail(`This file has ${lines.length} rows. A run can use ${RUN_LIMITS.iterationsPerRun} rows.`);
	if (names.length > DATA_LIMITS.columns) return fail(`This file has ${names.length} columns. A run can use ${DATA_LIMITS.columns} columns.`);
	const columns = names.map((name) => name.replace(/[^A-Za-z0-9_]+/g, "_").replace(/^(?=\d)/, "_"));
	const empty = names.findIndex((name) => !name);
	if (empty !== -1) return fail(`Column ${empty + 1} has no name. The first line must name each column.`);
	const repeated = columns.find((name, index) => columns.indexOf(name) !== index);
	if (repeated) return fail(`Two columns have the name "${repeated}". Give each column its own name.`);
	const rows = lines.map((line) => Object.fromEntries(columns.map((name, index) => [name, line[index]])));
	const large = rows.findIndex((row) => bytes(row) > DATA_LIMITS.rowBytes);
	if (large !== -1) return fail(`Row ${large + 1} is larger than 16 KB.`);
	if (bytes(rows) > DATA_LIMITS.totalBytes) return fail("The rows are larger than 256 KB together.");
	return { ok: true, columns, rows, renamed: names.flatMap((name, index) => (name === columns[index] ? [] : [`${name} → ${columns[index]}`])) };
}

/** What the user can see of a value. A column that sounds like a secret stays hidden. */
export const shownValue = (column, value) => (value === "" ? "empty" : looksSecret(column) ? "••••••" : value);

/** Names an iteration by its first column, so a failed row is easy to find in the file. */
export function iterationLabel(data, iteration) {
	const row = data?.rows[iteration - 1];
	if (!row) return `Iteration ${iteration}`;
	const [column] = data.columns;
	const value = shownValue(column, row[column]);
	return `Row ${iteration}, ${column} ${value.length > 40 ? `${value.slice(0, 40)}…` : value}`;
}
