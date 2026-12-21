import { useMemo, useState } from "react";
import { FileInput, Terminal } from "lucide-react";
import {
	Button,
	CodeBlock,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	Kbd,
	MethodTag,
	Notice,
	TextArea,
} from "../../shared/ui/index.js";
import { requestToolsApi } from "../request-tools/request-tools.api.js";
import { parseCurl } from "./curl-parser.js";

const PLACEHOLDER = `curl -X POST http://127.0.0.1:8000/demo/v1/echo \\
  -H 'Content-Type: application/json' \\
  -d '{"name":"Ada"}'`;

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const byteLength = (text) => new TextEncoder().encode(text ?? "").length;
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function bodySummary(body) {
	if (body.mode === "json") return `JSON, ${plural(byteLength(body.text), "byte")}`;
	if (body.mode === "text") return `${body.contentType}, ${plural(byteLength(body.text), "byte")}`;
	if (body.mode === "urlencoded") return `Form URL encoded, ${plural(body.rows?.length ?? 0, "field")}`;
	return "None";
}

function bodyText(body) {
	if (body.mode === "urlencoded") return (body.rows ?? []).map((row) => `${row.key}=${row.value}`).join("\n");
	return body.text ?? "";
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

function Preview({ parsed }) {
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
				<dd>{bodySummary(request.body)}</dd>
				<dt>Auth</dt>
				<dd>{parsed.authOverride ? "Basic, send-only credentials" : "None"}</dd>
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
			{request.body.mode !== "none" && (
				<CodeBlock label="Body" maxHeight="200px">
					{bodyText(request.body)}
				</CodeBlock>
			)}
		</div>
	);
}

export function ImportCurlDialog({ onCancel, onImport }) {
	const [text, setText] = useState("");
	const [busy, setBusy] = useState(false);
	const [serverError, setServerError] = useState("");
	const parsed = useMemo(() => (text.trim() ? parseCurl(text) : null), [text]);
	const importable = Boolean(parsed?.ok);
	const errors = parsed?.errors ?? [];
	const warnings = parsed?.warnings ?? [];
	const request = parsed?.request ?? null;

	const commitImport = async () => {
		if (!importable || busy) return;
		setBusy(true);
		setServerError("");
		try {
			const verified = await requestToolsApi.parseCurl(text);
			if (!verified?.ok) {
				setServerError(verified?.errors?.[0]?.message || "Tracer could not validate this cURL command. Check it and try again.");
				return;
			}
			onImport(verified);
		} catch (error) {
			setServerError(error.message || "Tracer could not validate this cURL command. Try again.");
		} finally {
			setBusy(false);
		}
	};

	const status = !parsed
		? ""
		: parsed.ok
			? `Parsed ${request.method} ${request.urlTemplate}. ${plural(warnings.length, "warning")}, no errors.`
			: `${plural(errors.length, "error")} prevent import.`;

	return (
		<Dialog className="imp" size="lg" onClose={onCancel}>
			<div className="imp__frame" data-testid="import-curl-dialog">
				<DialogHeader
					description="Tracer opens the command as an unsaved draft. Nothing is saved or sent."
					icon={Terminal}
					title="Import cURL"
				/>
				<DialogBody>
					<div className="imp__layout">
						<Field label="cURL command">
							<TextArea
								autoFocus
								data-autofocus
								className="imp__input"
								code
								placeholder={PLACEHOLDER}
								rows={10}
								spellCheck={false}
								value={text}
								onChange={(event) => {
									setText(event.target.value);
									setServerError("");
								}}
								onKeyDown={(event) => {
									if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && importable) {
										event.preventDefault();
										commitImport();
									}
								}}
							/>
						</Field>
						<section aria-labelledby="imp-preview-title" className="imp__preview">
							<h3 className="imp__preview-title" id="imp-preview-title">
								Preview
							</h3>
							{request ? (
								<Preview parsed={parsed} />
							) : (
								<p className="imp__placeholder">{parsed ? "Fix the errors to see the request." : "The parsed request shows here."}</p>
							)}
						</section>
					</div>
					<p aria-live="polite" className="sr-only">
						{status}
					</p>
					<div className="imp__notes">
						{errors.length > 0 && (
							<Notice title="Cannot import" tone="fail">
								<IssueList issues={errors} />
							</Notice>
						)}
						{serverError && <Notice tone="fail">{serverError}</Notice>}
						{warnings.length > 0 && (
							<Notice tone="warn">
								<IssueList issues={warnings} />
							</Notice>
						)}
					</div>
				</DialogBody>
				<DialogFooter
					start={
						<span className="imp__shortcut">
							<Kbd>{isMac ? "⌘" : "Ctrl"}</Kbd>
							<Kbd>Enter</Kbd>
							<span>to open</span>
						</span>
					}
				>
					<Button onClick={onCancel}>Cancel</Button>
					<Button
						disabled={!importable}
						icon={FileInput}
						pending={busy}
						title={importable ? "Open the parsed request as an unsaved draft" : "Paste a valid cURL command first"}
						variant="primary"
						onClick={commitImport}
					>
						Open as draft
					</Button>
				</DialogFooter>
			</div>
		</Dialog>
	);
}
