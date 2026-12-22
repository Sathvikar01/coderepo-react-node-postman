import { useEffect, useRef } from "react";
import { ChevronUp, Plus, X } from "lucide-react";
import { Button, IconButton, Select } from "../../shared/ui/index.js";
import { FilePicker } from "../files/FilePicker.jsx";
import { VariableInput } from "../variables/VariableInput.jsx";

const REORDER_KEYS = "Alt+ArrowUp Alt+ArrowDown";

const ROW_TYPES = [
	{ value: "text", label: "Text" },
	{ value: "file", label: "File" },
];

const newRow = (patch = {}) => ({ id: crypto.randomUUID(), key: "", value: "", enabled: true, ...patch });

/** Splits pasted "Key: value" or "key=value" lines into rows. Returns null for a single plain value. */
function parseBulk(text) {
	const lines = String(text ?? "")
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean);
	if (lines.length < 2) return null;
	return lines.map((line) => {
		const match = line.match(/^([^:=]+?)\s*[:=]\s*(.*)$/);
		return match ? newRow({ key: match[1], value: match[2] }) : newRow({ key: line });
	});
}

/**
 * Dense key/value table for params, headers and form fields.
 * Keyboard: Enter in a value adds a row below, Alt+Arrow keys reorder, pasting
 * several "Key: value" lines into a key cell adds one row per line.
 * Pointer and touch: each row has a "Move row up" button (same action as Alt+ArrowUp).
 * `files` lets each row hold a file in place of a text value.
 */
export function KeyValueEditor({
	files = false,
	heading = null,
	label,
	missingFiles = [],
	onChange,
	rows = [],
	keyPlaceholder = "Key",
	valuePlaceholder = "Value",
}) {
	const rootReference = useRef(null);
	const focusTarget = useRef(null);

	useEffect(() => {
		if (!focusTarget.current) return;
		const { id, field } = focusTarget.current;
		focusTarget.current = null;
		rootReference.current?.querySelector(`[data-row="${id}"][data-field="${field}"]`)?.focus();
	});

	const update = (id, patch) => onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	const remove = (index) => {
		const next = rows.filter((_, position) => position !== index);
		const neighbor = next[Math.min(index, next.length - 1)];
		focusTarget.current = neighbor ? { id: neighbor.id, field: "key" } : null;
		onChange(next);
	};
	const insertAfter = (index, created = [newRow()]) => {
		const next = [...rows];
		next.splice(index + 1, 0, ...(files ? created.map((row) => ({ type: "text", ...row })) : created));
		focusTarget.current = { id: created.at(-1).id, field: created.length > 1 ? "value" : "key" };
		onChange(next);
	};
	const move = (index, delta, field) => {
		const target = index + delta;
		if (target < 0 || target >= rows.length) return;
		const next = [...rows];
		[next[index], next[target]] = [next[target], next[index]];
		// Focus follows the moved row. The move button is disabled on the first row, so focus goes to its key there.
		focusTarget.current = { id: rows[index].id, field: field === "move" && target === 0 ? "key" : field };
		onChange(next);
	};
	const rowKeys = (index, field) => (event) => {
		if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
			event.preventDefault();
			move(index, event.key === "ArrowUp" ? -1 : 1, field);
		} else if (event.key === "Enter" && field === "value" && !event.ctrlKey && !event.metaKey) {
			event.preventDefault();
			insertAfter(index);
		}
	};

	return (
		<div aria-label={label} className={files ? "kv kv--typed" : "kv"} data-testid="kv-editor" ref={rootReference} role="group">
			{heading && <h3 className="kv__heading">{heading}</h3>}
			{rows.length === 0 ? (
				<p className="kv__empty" data-testid="kv-empty">
					No {label.toLowerCase()} yet.
				</p>
			) : (
				<div className="kv__table">
					<div aria-hidden="true" className="kv__head">
						<span />
						<span>{keyPlaceholder}</span>
						{files && <span>Type</span>}
						<span>{valuePlaceholder}</span>
						<span />
					</div>
					{rows.map((row, index) => {
						const name = row.key || `row ${index + 1}`;
						return (
							<div className={row.enabled ? "kv__row" : "kv__row kv__row--off"} key={row.id}>
								<input
									aria-label={`Include ${name}`}
									checked={row.enabled}
									className="check__box kv__check"
									type="checkbox"
									onChange={(event) => update(row.id, { enabled: event.target.checked })}
								/>
								<VariableInput
									aria-keyshortcuts={REORDER_KEYS}
									aria-label={`${keyPlaceholder} ${index + 1}`}
									className="kv__text"
									data-field="key"
									data-row={row.id}
									placeholder={keyPlaceholder}
									size="sm"
									value={row.key}
									wrapperClassName="kv__key"
									onChange={(event) => update(row.id, { key: event.target.value })}
									onKeyDown={rowKeys(index, "key")}
									onPaste={(event) => {
										if (row.key || row.value) return;
										const created = parseBulk(event.clipboardData?.getData("text"));
										if (!created) return;
										event.preventDefault();
										const next = rows.filter((item) => item.id !== row.id);
										next.splice(index, 0, ...(files ? created.map((item) => ({ type: "text", ...item })) : created));
										focusTarget.current = { id: created.at(-1).id, field: "value" };
										onChange(next);
									}}
								/>
								{files && (
									<Select
										aria-label={`Type of ${name}`}
										className="kv__type"
										options={ROW_TYPES}
										size="sm"
										value={row.type ?? "text"}
										onChange={(event) => update(row.id, { type: event.target.value, value: "", file: event.target.value === "file" ? null : undefined })}
									/>
								)}
								{row.type === "file" ? (
									<span className="kv__value">
										<FilePicker
											file={row.file}
											label={`File for ${name}`}
											missing={missingFiles.includes(row.file?.fileId)}
											onChange={(file) => update(row.id, { file })}
										/>
									</span>
								) : (
									<VariableInput
										aria-keyshortcuts={REORDER_KEYS}
										aria-label={`${valuePlaceholder} ${index + 1}`}
										className="kv__text"
										data-field="value"
										data-row={row.id}
										placeholder={valuePlaceholder}
										size="sm"
										value={row.value}
										wrapperClassName="kv__value"
										onChange={(event) => update(row.id, { value: event.target.value })}
										onKeyDown={rowKeys(index, "value")}
									/>
								)}
								<span className="kv__actions">
									<IconButton
										className="kv__move"
										data-field="move"
										data-row={row.id}
										disabled={index === 0}
										icon={ChevronUp}
										label="Move row up"
										size="sm"
										onClick={() => move(index, -1, "move")}
									/>
									<IconButton className="kv__remove" icon={X} label={`Remove ${name}`} size="sm" onClick={() => remove(index)} />
								</span>
							</div>
						);
					})}
				</div>
			)}
			<div className="kv__foot">
				<Button icon={Plus} size="sm" variant="ghost" onClick={() => insertAfter(rows.length - 1)}>
					Add row
				</Button>
				{rows.length > 0 && (
					<span className="kv__tip">
						Enter adds a row. <kbd className="kbd">Alt</kbd>+<kbd className="kbd">↑</kbd>/<kbd className="kbd">↓</kbd> moves it. Paste several lines to add
						many.
					</span>
				)}
			</div>
		</div>
	);
}

/** Values for the `:name` segments of the address. The address decides which rows exist. */
export function PathVariableRows({ onChange, problems = {}, rows }) {
	if (rows.length === 0) return null;
	return (
		<div aria-label="Path variables" className="kv kv--path" data-testid="path-variables" role="group">
			<h3 className="kv__heading">Path variables</h3>
			<div className="kv__table">
				{rows.map((row) => (
					<div className="kv__row" key={row.id}>
						<span className="kv__name" title={`:${row.key}`}>
							:{row.key}
						</span>
						<span className="kv__value">
							<VariableInput
								aria-invalid={problems[row.id] ? true : undefined}
								aria-label={`Value of path variable ${row.key}`}
								placeholder="Value"
								size="sm"
								value={row.value}
								onChange={(event) => onChange(rows.map((item) => (item.id === row.id ? { ...item, value: event.target.value } : item)))}
							/>
							{problems[row.id] && <span className="field__error">{problems[row.id].message}</span>}
						</span>
					</div>
				))}
			</div>
		</div>
	);
}
