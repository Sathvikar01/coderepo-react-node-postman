import { useEffect, useRef, useState } from "react";
import { Braces, FileInput, FileJson, FileUp, X } from "lucide-react";
import {
	Button,
	CodeBlock,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	IconButton,
	Kbd,
	MethodTag,
	Notice,
	Switch,
	TextArea,
} from "../../shared/ui/index.js";
import { formatBytes } from "../files/file.api.js";
import { requestToolsApi } from "../request-tools/request-tools.api.js";
import { AUTH_LABELS, describeBody } from "../requests/request-model.js";
import { IMPORT_LIMITS } from "./collection-builder.js";
import { COLLECTION_LIMIT, countImport } from "./import-apply.js";
import { readImport } from "./import-file.js";

const PLACEHOLDER = `curl https://api.example.com/orders \\
  -H 'Accept: application/json'`;

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const FILE_LIMIT = 10;
const PREVIEW_ROWS = 200;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function bodyText(body) {
	if (body.rows) return body.rows.map((row) => `${row.key}=${row.type === "file" ? "(choose a file)" : row.value}`).join("\n");
	return body.text ?? body.query ?? "";
}

function IssueList({ issues }) {
	if (issues.length === 1) return issues[0].message;
	return (
		<ul className="imp__issues">
			{issues.map((issue, index) => (
				<li key={`${issue.code}-${index}`}>{issue.message}</li>
			))}
		</ul>
	);
}

function CurlPreview({ parsed }) {
	const request = parsed.request;
	return (
		<div className="imp__preview-body">
			<p className="imp__line">
				<MethodTag method={request.method} />
				<code className="imp__url">{request.urlTemplate}</code>
			</p>
			<dl className="facts">
				<dt>Headers</dt>
				<dd className="num">{request.headers.length}</dd>
				<dt>Body</dt>
				<dd>{describeBody(request.body)}</dd>
				<dt>Auth</dt>
				<dd>{parsed.authOverride ? `${AUTH_LABELS[parsed.authOverride.mode]}, send-only credentials` : "None"}</dd>
				<dt>Timeout</dt>
				<dd className="num">{request.settings.timeoutMs} ms</dd>
			</dl>
			{request.headers.length > 0 && (
				<div className="table-wrap">
					<table className="table imp__headers">
						<caption className="sr-only">Parsed headers</caption>
						<thead>
							<tr>
								<th scope="col">Header</th>
								<th scope="col">Value</th>
							</tr>
						</thead>
						<tbody>
							{request.headers.map((header, index) => (
								<tr key={`${header.key}-${index}`}>
									<td>
										<code>{header.key}</code>
									</td>
									<td>
										<code>{header.value || "(empty)"}</code>
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{bodyText(request.body) && (
				<CodeBlock label="Body" maxHeight="200px">
					{bodyText(request.body)}
				</CodeBlock>
			)}
		</div>
	);
}

function CollectionPreview({ collection }) {
	const { folders, requests, variables } = collection;
	const groups = [
		{ id: null, name: null, requests: requests.filter((request) => !request.folderId) },
		...folders.map((folder) => ({ ...folder, requests: requests.filter((request) => request.folderId === folder.id) })),
	].filter((group) => group.id || group.requests.length > 0);
	let room = PREVIEW_ROWS;
	return (
		<>
			<p className="imp__facts">
				{[plural(requests.length, "request"), folders.length > 0 && plural(folders.length, "folder"), variables.length > 0 && plural(variables.length, "variable")]
					.filter(Boolean)
					.join(" · ")}
			</p>
			<ul aria-label={`Requests in ${collection.name}`} className="imp__tree" tabIndex={0}>
				{groups.map((group) => {
					const shown = group.requests.slice(0, Math.max(0, room));
					room -= shown.length;
					return (
						<li key={group.id ?? "root"}>
							{group.name && <span className="imp__folder">{group.name}</span>}
							<ul>
								{shown.map((request) => (
									<li className="imp__request" key={request.id}>
										<MethodTag method={request.method} />
										<span title={request.urlTemplate}>{request.name}</span>
									</li>
								))}
							</ul>
						</li>
					);
				})}
			</ul>
		</>
	);
}

function EnvironmentPreview({ environment }) {
	return (
		<>
			<p className="imp__facts">
				{plural(environment.variables.length, "variable")}
				{environment.global && ". They are added to the global variables of this workspace."}
			</p>
			<ul aria-label={`Variables in ${environment.name}`} className="imp__tree" tabIndex={0}>
				{environment.variables.map((row) => (
					<li className="imp__request" key={row.id}>
						<code>{row.key}</code>
						<span className="muted">{row.value || "empty"}</span>
					</li>
				))}
			</ul>
		</>
	);
}

/** What changed on the way in. The items stay closed, so ten notes do not hide the preview. */
function Notes({ notes }) {
	if (notes.length === 0) return null;
	return (
		<ul className="imp__changes">
			{notes.map((note) => (
				<li data-tone={note.tone} key={note.code}>
					<details>
						<summary>
							<span>{note.title}</span>
							<span className="imp__count num">{note.count}</span>
						</summary>
						{note.help && <p>{note.help}</p>}
						{note.items.length > 0 && (
							<p className="imp__items">
								{note.items.slice(0, 12).join(", ")}
								{note.items.length > 12 && ` and ${note.items.length - 12} more`}
							</p>
						)}
					</details>
				</li>
			))}
		</ul>
	);
}

function FilePreview({ result }) {
	if (!result.ok) return <Notice tone="fail">{result.error}</Notice>;
	const parts = result.collections ?? [];
	return (
		<>
			{parts.map((collection) => (
				<section className="imp__part" key={collection.name}>
					<h4>
						{collection.name} <span className="muted">{result.format}</span>
					</h4>
					<CollectionPreview collection={collection} />
				</section>
			))}
			{result.environment && (
				<section className="imp__part">
					<h4>
						{result.environment.name} <span className="muted">{result.format}</span>
					</h4>
					<EnvironmentPreview environment={result.environment} />
				</section>
			)}
			<Notes notes={result.notes} />
		</>
	);
}

function importLabel(count) {
	if (count.requests > 0) return `Import ${plural(count.requests, "request")}`;
	if (count.environments > 0) return `Import ${plural(count.environments, "environment")}`;
	return count.globals > 0 ? `Import ${plural(count.globals, "variable")}` : "Import";
}

/**
 * One place for every import. A cURL command opens as a draft. Files become
 * collections and environments, and nothing is saved before the user confirms.
 */
export function ImportDialog({ initialText = "", collectionCount = 0, takenNames = [], onCancel, onImportCurl, onImportFiles }) {
	const [text, setText] = useState(initialText);
	const [files, setFiles] = useState([]);
	const [results, setResults] = useState([]);
	const [keepSecrets, setKeepSecrets] = useState(false);
	const [reading, setReading] = useState(false);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [over, setOver] = useState(false);
	const inputReference = useRef(null);

	const names = takenNames.join("\n");
	useEffect(() => {
		let current = true;
		const sources = files.length > 0 ? files.map((file) => file.text) : text.trim() ? [text] : [];
		if (sources.length === 0) {
			setResults([]);
			return undefined;
		}
		setReading(true);
		const options = { keepSecrets, takenNames: names.split("\n") };
		// A large file takes a moment, so typing must not wait for each letter.
		const timer = setTimeout(async () => {
			const next = await Promise.all(sources.map((source) => readImport(source, options)));
			if (!current) return;
			setResults(next);
			setReading(false);
		}, files.length > 0 || text.length < 20_000 ? 0 : 250);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [files, text, keepSecrets, names]);

	const curl = files.length === 0 && results[0]?.kind === "curl" ? results[0].parsed : null;
	const count = countImport(results.filter((result) => result.ok));
	const failed = results.filter((result) => !result.ok);
	const full = collectionCount + count.collections > COLLECTION_LIMIT;
	const importable = !reading && results.length > 0 && !full && (curl ? curl.ok : failed.length === 0 && !results.some((result) => result.kind === "curl"));
	const hasSecrets = results.some((result) => result.notes?.some((note) => note.code === "secrets" || note.code === "secrets-kept"));

	const addFiles = async (list) => {
		const chosen = [...(list ?? [])];
		if (chosen.length === 0) return;
		setError("");
		if (files.length + chosen.length > FILE_LIMIT) {
			setError(`Choose at most ${FILE_LIMIT} files at a time.`);
			return;
		}
		const large = chosen.find((file) => file.size > IMPORT_LIMITS.fileBytes);
		if (large) {
			setError(`${large.name} is ${formatBytes(large.size)}. An import file can have at most 5 MB.`);
			return;
		}
		try {
			const read = await Promise.all(chosen.map(async (file) => ({ id: crypto.randomUUID(), name: file.name, size: file.size, text: await file.text() })));
			setFiles((current) => [...current, ...read]);
		} catch {
			setError("Tracer could not open this file. Choose it again.");
		}
	};

	const commitImport = async () => {
		if (!importable || busy) return;
		setBusy(true);
		setError("");
		try {
			if (curl) {
				const verified = await requestToolsApi.parseCurl(text);
				if (!verified?.ok) {
					setError(verified?.errors?.[0]?.message || "Tracer could not validate this cURL command. Check it and try again.");
					return;
				}
				onImportCurl(verified);
			} else {
				const problem = await onImportFiles(results);
				if (problem) setError(problem);
			}
		} catch (caught) {
			setError(caught.message || "The import did not work. Try again.");
		} finally {
			setBusy(false);
		}
	};

	const status = reading
		? ""
		: curl
			? curl.ok
				? `Parsed ${curl.request.method} ${curl.request.urlTemplate}. ${plural(curl.warnings.length, "warning")}, no errors.`
				: `${plural(curl.errors.length, "error")} prevent import.`
			: failed.length > 0
				? failed[0].error
				: results.length > 0
					? `Ready. ${importLabel(count)}.`
					: "";

	return (
		<Dialog className="imp" size="lg" onClose={() => !busy && onCancel()}>
			<div
				className="imp__frame"
				data-testid="import-dialog"
				onKeyDown={(event) => {
					if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && importable) {
						event.preventDefault();
						commitImport();
					}
				}}
			>
				<DialogHeader
					closeDisabled={busy}
					description="From Postman, OpenAPI 3 or cURL. Nothing is saved or sent before you confirm."
					icon={FileInput}
					title="Import"
				/>
				<DialogBody>
					<div className="imp__container">
						<div className="imp__layout">
							<div
								className="imp__source"
								data-over={over || undefined}
								onDragLeave={(event) => {
									if (!event.currentTarget.contains(event.relatedTarget)) setOver(false);
								}}
								onDragOver={(event) => {
									if (![...event.dataTransfer.types].includes("Files")) return;
									event.preventDefault();
									setOver(true);
								}}
								onDrop={(event) => {
									if (event.dataTransfer.files.length === 0) return;
									event.preventDefault();
									setOver(false);
									addFiles(event.dataTransfer.files);
								}}
							>
								<div className="imp__drop">
									<FileUp aria-hidden="true" size={18} />
									<p>
										<strong>Drop files here</strong>
										<span>Postman collection or environment, OpenAPI 3 (JSON or YAML)</span>
									</p>
									<Button disabled={busy} size="sm" onClick={() => inputReference.current?.click()}>
										Choose files
									</Button>
									<input
										accept=".json,.yaml,.yml,.txt,application/json"
										aria-label="Files to import"
										hidden
										multiple
										ref={inputReference}
										type="file"
										onChange={(event) => {
											addFiles(event.target.files);
											event.target.value = "";
										}}
									/>
								</div>
								{files.length > 0 ? (
									<ul aria-label="Chosen files" className="imp__files">
										{files.map((file, index) => (
											<li key={file.id}>
												<FileJson aria-hidden="true" size={15} />
												<span className="imp__file-name" title={file.name}>
													{file.name}
												</span>
												<span className="muted num">{results[index]?.ok === false ? "Cannot read" : formatBytes(file.size)}</span>
												<IconButton
													disabled={busy}
													icon={X}
													label={`Remove ${file.name}`}
													size="sm"
													onClick={() => {
														setError("");
														setFiles((current) => current.filter((item) => item.id !== file.id));
													}}
												/>
											</li>
										))}
									</ul>
								) : (
									<Field label="Or paste a cURL command or the text of a file">
										<TextArea
											data-autofocus
											className="imp__input"
											code
											placeholder={PLACEHOLDER}
											rows={8}
											spellCheck={false}
											value={text}
											onChange={(event) => {
												setText(event.target.value);
												setError("");
											}}
										/>
									</Field>
								)}
								{hasSecrets && (
									<Switch
										checked={keepSecrets}
										disabled={busy}
										description="Everyone in this workspace can read them. Leave this off to type them later."
										label="Import secret values too"
										onChange={setKeepSecrets}
									/>
								)}
							</div>
							<section aria-busy={reading || undefined} aria-labelledby="imp-preview-title" className="imp__preview">
								<h3 className="imp__preview-title" id="imp-preview-title">
									Preview
								</h3>
								{curl?.request && <CurlPreview parsed={curl} />}
								{!curl && results.map((result, index) => <FilePreview key={files[index]?.id ?? "text"} result={result.kind === "curl" ? { ok: false, error: "Paste a cURL command as text. A file must be a Postman or OpenAPI file." } : result} />)}
								{results.length === 0 && (
									<div className="imp__placeholder">
										<Braces aria-hidden="true" size={18} />
										<p>You see the requests here before you import them.</p>
									</div>
								)}
								{curl && !curl.request && <p className="imp__placeholder">Fix the errors to see the request.</p>}
							</section>
						</div>
					</div>
					<p aria-live="polite" className="sr-only">
						{status}
					</p>
					<div className="imp__notes">
						{curl?.errors.length > 0 && (
							<Notice title="Cannot import" tone="fail">
								<IssueList issues={curl.errors} />
							</Notice>
						)}
						{full && (
							<Notice tone="fail">
								A workspace can have {COLLECTION_LIMIT} collections. This one has {collectionCount}. Delete some, then import again.
							</Notice>
						)}
						{error && <Notice tone="fail">{error}</Notice>}
						{curl?.warnings.length > 0 && (
							<Notice tone="warn">
								<IssueList issues={curl.warnings} />
							</Notice>
						)}
					</div>
				</DialogBody>
				<DialogFooter
					start={
						<span className="imp__shortcut">
							<Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
							<Kbd>Enter</Kbd>
							<span>to {curl ? "open" : "import"}</span>
						</span>
					}
				>
					<Button disabled={busy} onClick={onCancel}>
						Cancel
					</Button>
					<Button disabled={!importable} pending={busy} variant="primary" onClick={commitImport}>
						{curl ? "Open as draft" : importLabel(count)}
					</Button>
				</DialogFooter>
			</div>
		</Dialog>
	);
}
