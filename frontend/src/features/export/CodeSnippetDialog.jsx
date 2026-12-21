import { useEffect, useRef, useState } from "react";
import { Code2, Copy } from "lucide-react";
import {
	Button,
	CodeBlock,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	EmptyState,
	Notice,
	SegmentedControl,
	Skeleton,
} from "../../shared/ui/index.js";
import { requestToolsApi } from "../request-tools/request-tools.api.js";
import { writeClipboard } from "./clipboard.js";
import { SNIPPET_FORMATS } from "./snippets.js";

function emptySnippet(format) {
	return {
		ok: false,
		format,
		label: SNIPPET_FORMATS.find((item) => item.value === format)?.label ?? format,
		code: "",
		errors: [],
		warnings: [],
	};
}

function IssueList({ issues }) {
	if (issues.length === 1) return issues[0].message;
	return (
		<ul className="export__issues">
			{issues.map((issue, index) => (
				<li key={`${issue.code}-${index}`}>{issue.message}</li>
			))}
		</ul>
	);
}

// The backend owns request normalization and snippet generation. The dialog only
// selects a format, shows the returned text and copies it. Variable references stay
// as placeholders; resolved secrets and send-only auth overrides are never sent here.
export function CodeSnippetDialog({ collectionAuth = null, onClose, request }) {
	const [format, setFormat] = useState("curl");
	const [copyState, setCopyState] = useState("idle");
	const [snippet, setSnippet] = useState(() => emptySnippet("curl"));
	const [loading, setLoading] = useState(Boolean(request));
	const [apiError, setApiError] = useState("");
	const [attempt, setAttempt] = useState(0);
	const requestId = useRef(0);

	useEffect(() => {
		const id = ++requestId.current;
		if (!request) return;
		setLoading(true);
		setApiError("");
		setSnippet(emptySnippet(format));
		requestToolsApi
			.generateSnippet(request, format, collectionAuth)
			.then((result) => {
				if (id === requestId.current) setSnippet({ ...emptySnippet(format), ...result });
			})
			.catch((error) => {
				if (id === requestId.current) setApiError(error.message || "Tracer could not generate this code snippet.");
			})
			.finally(() => {
				if (id === requestId.current) setLoading(false);
			});
	}, [collectionAuth, format, request, attempt]);

	const selectFormat = (next) => {
		setFormat(next);
		setCopyState("idle");
	};

	const copy = async () => {
		if (!snippet.ok || loading) return;
		setCopyState((await writeClipboard(snippet.code)) ? "copied" : "failed");
	};

	const copyStatus =
		copyState === "copied" ? "Code copied." : copyState === "failed" ? "Copy failed. Select the code and copy it by hand." : "";

	return (
		<Dialog className="export" size="lg" onClose={onClose}>
			<DialogHeader
				description="Variable references such as {{token}} stay as placeholders. Resolved secrets and send-only credentials are never included."
				icon={Code2}
				title="Export code"
			/>
			<DialogBody>
				{!request ? (
					<EmptyState size="sm" title="No request to export">
						Open a request, then export it as code.
					</EmptyState>
				) : (
					<div className="export__body">
						<div className="export__formats">
							<SegmentedControl label="Code format" options={SNIPPET_FORMATS} size="sm" value={format} onChange={selectFormat} />
						</div>
						<div aria-busy={loading || undefined} aria-label={`${snippet.label || format} code`} className="export__preview" data-testid="code-snippet" role="region">
							{loading ? (
								<Skeleton label="Generating code" lines={6} />
							) : snippet.ok ? (
								<CodeBlock className="export__code" label={snippet.label} maxHeight="min(52vh, 480px)" wrap={false}>
									{snippet.code}
								</CodeBlock>
							) : !apiError ? (
								<p className="export__unavailable">This request cannot be exported yet. Fix the problems below, then try again.</p>
							) : null}
						</div>
						{apiError && (
							<Notice
								action={
									<Button size="sm" onClick={() => setAttempt((value) => value + 1)}>
										Try again
									</Button>
								}
								tone="fail"
							>
								{apiError}
							</Notice>
						)}
						{snippet.errors.length > 0 && (
							<Notice title="Cannot export" tone="fail">
								<IssueList issues={snippet.errors} />
							</Notice>
						)}
						{snippet.warnings.length > 0 && (
							<Notice tone="warn">
								<IssueList issues={snippet.warnings} />
							</Notice>
						)}
					</div>
				)}
			</DialogBody>
			<DialogFooter
				start={
					<p aria-live="polite" className={copyState === "failed" ? "export__status export__status--fail" : "export__status"}>
						{copyStatus}
					</p>
				}
			>
				<Button onClick={onClose}>Close</Button>
				<Button data-autofocus disabled={!snippet.ok || loading} icon={Copy} variant="primary" onClick={copy}>
					{copyState === "copied" ? "Copied" : "Copy code"}
				</Button>
			</DialogFooter>
		</Dialog>
	);
}
