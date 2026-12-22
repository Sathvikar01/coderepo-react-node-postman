import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Download, FileText, ListTree, TriangleAlert } from "lucide-react";
import {
	Badge,
	Button,
	CodeBlock,
	CopyButton,
	DialogBody,
	DialogHeader,
	EmptyState,
	FullscreenView,
	MethodTag,
	Notice,
	StatusCode,
} from "../../shared/ui/index.js";
import { collectionApi } from "../collections/collection.api.js";
import { buildCollectionDocs, ROW_BODY_LABELS } from "./docs-model.js";
import { collectionDocsFileName, collectionDocsToMarkdown, requestDocsToMarkdown } from "./docs-markdown.js";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/** Text copy button for the toolbar. The icon-only shared CopyButton covers inline copies. */
function CopyTextButton({ label, text }) {
	const [state, setState] = useState("idle");
	const timer = useRef(null);
	useEffect(() => () => clearTimeout(timer.current), []);
	const copy = async () => {
		try {
			if (!navigator.clipboard) throw new Error("clipboard unavailable");
			await navigator.clipboard.writeText(text);
			setState("copied");
		} catch {
			setState("failed");
		}
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setState("idle"), 1600);
	};
	const caption = state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label;
	const icon = state === "copied" ? Check : state === "failed" ? TriangleAlert : Copy;
	return (
		<Button aria-label={state === "idle" ? `${label} to clipboard` : caption} icon={icon} size="sm" onClick={copy}>
			{caption}
		</Button>
	);
}

function DocsTable({ caption = null, headers, rows }) {
	return (
		<div className="table-wrap">
			<table className="table docsv__table">
				{caption && <caption className="sr-only">{caption}</caption>}
				<thead>
					<tr>
						{headers.map((header) => (
							<th key={header} scope="col">
								{header}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row) => (
						<tr key={row.key}>
							{row.cells.map((cell, index) =>
								index === 0 ? (
									<th key={`${row.key}-0`} scope="row">
										{cell}
									</th>
								) : (
									<td key={`${row.key}-${index}`}>{cell}</td>
								),
							)}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

const Empty = () => <em className="docsv__quiet">(empty)</em>;

function RowTable({ rows }) {
	return (
		<DocsTable
			headers={["Name", "Value", "State"]}
			rows={rows.map((row, index) => ({
				key: `${row.id}-${index}`,
				cells: [
					row.key ? <code>{row.key}</code> : <Empty />,
					row.value ? <code>{row.value}</code> : <Empty />,
					row.enabled ? "Enabled" : "Disabled",
				],
			}))}
		/>
	);
}

function DocsSection({ action = null, children, title }) {
	return (
		<section className="docsv__section">
			<div className="docsv__section-head">
				<h5 className="docsv__section-title">{title}</h5>
				{action}
			</div>
			{children}
		</section>
	);
}

function ExampleBlock({ example, index }) {
	return (
		<div className="docsv__example">
			<div className="docsv__example-head">
				<p className="docsv__example-name">{example.name}</p>
				{example.status !== null && (
					<span className="docsv__example-status">
						<span className="sr-only">Status </span>
						<StatusCode status={example.status} />
					</span>
				)}
				<span className="spacer" />
				{example.body && <CopyButton label="Copy example body to clipboard" size="sm" text={example.body} />}
			</div>
			{example.headers.length > 0 && (
				<DocsTable
					caption="Response headers"
					headers={["Header", "Value"]}
					rows={example.headers.map((header, position) => ({
						key: `${index}-h${position}`,
						cells: [<code key="name">{header.name}</code>, <code key="value">{header.value}</code>],
					}))}
				/>
			)}
			{example.body ? (
				<>
					<CodeBlock maxHeight="360px">{example.body}</CodeBlock>
					{example.bodyTruncated && <p className="docsv__quiet">This example body was shortened for documentation.</p>}
				</>
			) : (
				<p className="docsv__quiet">No body recorded for this example.</p>
			)}
		</div>
	);
}

function RequestDocs({ request }) {
	const markdown = useMemo(() => requestDocsToMarkdown(request), [request]);
	const contentType = request.body.mode === "json" ? "application/json" : request.body.contentType || "text/plain";
	return (
		<article className="docsv__request" id={request.anchor} tabIndex={-1}>
			<header className="docsv__request-head">
				<h4 className="docsv__request-title">
					<MethodTag method={request.method} />
					<span>{request.name}</span>
				</h4>
				<CopyButton label="Copy request to clipboard" size="sm" text={markdown} />
			</header>
			<div className="docsv__url">
				<code>{request.url}</code>
				<CopyButton label="Copy URL to clipboard" size="sm" text={request.url} />
			</div>
			{request.description && <p className="docsv__prose">{request.description}</p>}

			<DocsSection title="Auth">
				<p>
					{request.auth.label}
					{request.auth.inherited && <span className="docsv__quiet">, inherited from the collection</span>}
				</p>
				{request.auth.fields.length > 0 && (
					<DocsTable
						caption="Auth fields"
						headers={["Field", "Value"]}
						rows={request.auth.fields.map((field, index) => ({
							key: `auth-${index}`,
							cells: [field.label, field.text ? <code key="value">{field.text}</code> : <Empty key="value" />],
						}))}
					/>
				)}
				{request.auth.fields.some((field) => field.masked) && (
					<p className="docsv__quiet">Literal credential text is masked; only variable references appear here.</p>
				)}
			</DocsSection>

			{request.pathVariables.length > 0 && (
				<DocsSection title="Path variables">
					<RowTable rows={request.pathVariables} />
				</DocsSection>
			)}

			{request.query.length > 0 && (
				<DocsSection title="Query parameters">
					<RowTable rows={request.query} />
					{request.query.some((row) => row.truncated) && <p className="docsv__quiet">Some values were shortened for this view.</p>}
				</DocsSection>
			)}

			{request.headers.length > 0 && (
				<DocsSection title="Headers">
					<RowTable rows={request.headers} />
				</DocsSection>
			)}

			<DocsSection action={request.body.text ? <CopyButton label="Copy body to clipboard" size="sm" text={request.body.text} /> : null} title="Body">
				{request.body.mode === "none" && <p className="docsv__quiet">This request has no body.</p>}
				{request.body.rows.length > 0 && (
					<>
						<p className="docsv__quiet">{ROW_BODY_LABELS[request.body.mode]}</p>
						<RowTable rows={request.body.rows} />
					</>
				)}
				{request.body.text && (
					<CodeBlock label={contentType} maxHeight="420px">
						{request.body.text}
					</CodeBlock>
				)}
				{request.body.variables && (
					<CodeBlock label="GraphQL variables" maxHeight="420px">
						{request.body.variables}
					</CodeBlock>
				)}
				{request.body.notices.map((notice) => (
					<Notice key={notice} tone="neutral">
						{notice}
					</Notice>
				))}
			</DocsSection>

			{request.variables.length > 0 && (
				<DocsSection title="Variables">
					<ul className="docsv__vars" role="list">
						{request.variables.map((entry) => (
							<li key={entry.name}>
								<code>{`{{${entry.name}}}`}</code>
								<span className="docsv__quiet">{entry.label}</span>
							</li>
						))}
					</ul>
				</DocsSection>
			)}

			{request.examples.length > 0 && (
				<DocsSection title="Response examples">
					<div className="stack" style={{ "--gap": "var(--space-5)" }}>
						{request.examples.map((example, index) => (
							<ExampleBlock example={example} index={index} key={example.id} />
						))}
					</div>
				</DocsSection>
			)}
		</article>
	);
}

const startsGroup = (requests, index) => index === 0 || requests[index - 1].group.id !== requests[index].group.id;

export function DocsView({ collection, onClose }) {
	const [source, setSource] = useState(collection);
	const [refreshState, setRefreshState] = useState("idle");
	const [refreshError, setRefreshError] = useState("");
	const [note, setNote] = useState("");
	const [navOpen, setNavOpen] = useState(false);
	const [activeAnchor, setActiveAnchor] = useState("docs-overview");
	const model = useMemo(() => buildCollectionDocs(source), [source]);
	const markdown = useMemo(() => collectionDocsToMarkdown(model), [model]);

	useEffect(() => {
		let active = true;
		setSource(collection);
		setRefreshError("");
		if (!collection?._id) {
			setRefreshState("error");
			setRefreshError("This documentation view needs a saved collection.");
			return () => {
				active = false;
			};
		}
		setRefreshState("loading");
		collectionApi
			.get(collection._id)
			.then((saved) => {
				if (!active) return;
				setSource(saved);
				setRefreshState("ready");
			})
			.catch((error) => {
				if (!active) return;
				setRefreshError(error.message || "Tracer could not refresh this saved collection.");
				setRefreshState("error");
			});
		return () => {
			active = false;
		};
	}, [collection, collection?._id, collection?.revision]);

	const scrollTo = (event, anchor) => {
		event.preventDefault();
		setActiveAnchor(anchor);
		setNavOpen(false);
		const target = document.getElementById(anchor);
		target?.scrollIntoView({ block: "start" });
		target?.focus({ preventScroll: true });
	};

	const download = () => {
		if (typeof URL?.createObjectURL !== "function") {
			setNote("This browser cannot download files. Use Copy Markdown instead.");
			return;
		}
		const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
		const url = URL.createObjectURL(blob);
		const anchor = document.createElement("a");
		anchor.download = collectionDocsFileName(model.name);
		anchor.href = url;
		document.body.append(anchor);
		anchor.click();
		anchor.remove();
		setTimeout(() => URL.revokeObjectURL(url), 0);
		setNote("Markdown file downloaded.");
	};

	const navLink = (anchor, children, className = "") => (
		<a
			aria-current={activeAnchor === anchor ? "location" : undefined}
			className={cx("docsv__nav-link", className)}
			href={`#${anchor}`}
			onClick={(event) => scrollTo(event, anchor)}
		>
			{children}
		</a>
	);

	return (
		<FullscreenView onClose={onClose}>
			<DialogHeader
				actions={
					<>
						<CopyTextButton label="Copy Markdown" text={markdown} />
						<Button icon={Download} size="sm" onClick={download}>
							Download .md
						</Button>
					</>
				}
				icon={FileText}
				meta={
					<>
						{model.revision !== null && <Badge className="num">Revision {model.revision}</Badge>}
						<span className="num">
							{model.requestCount} {model.requestCount === 1 ? "request" : "requests"}
						</span>
					</>
				}
				title={model.name}
			/>
			<DialogBody className="docsv" flush>
				<div className="docsv__layout">
					<div className="docsv__navbar">
						<Button
							aria-controls="docsv-nav"
							aria-expanded={navOpen}
							icon={ListTree}
							size="sm"
							variant="ghost"
							onClick={() => setNavOpen((open) => !open)}
						>
							Contents
						</Button>
					</div>
					<nav aria-label="Documentation navigation" className={cx("docsv__nav", navOpen && "is-open")} id="docsv-nav">
						<ul className="docsv__nav-list" role="list">
							<li>{navLink("docs-overview", "Overview")}</li>
							{model.variables.length > 0 && <li>{navLink("docs-variables", "Variables")}</li>}
						</ul>
						{model.requests.length > 0 && (
							<ul className="docsv__nav-list" role="list">
								{model.requests.map((request, index) => (
									<Fragment key={`${request.id}-${index}`}>
										{startsGroup(model.requests, index) && (
											<li className="docsv__nav-group" role="presentation">
												{request.group.name}
											</li>
										)}
										<li>
											{navLink(
												request.anchor,
												<>
													<MethodTag method={request.method} />
													<span className="docsv__nav-name">{request.name}</span>
												</>,
												"docsv__nav-link--request",
											)}
										</li>
									</Fragment>
								))}
							</ul>
						)}
					</nav>
					<div className="docsv__content">
						<div className="docsv__column">
							<section className="docsv__overview" id="docs-overview" tabIndex={-1}>
								<h3 className="sr-only">Overview</h3>
								{model.description && <p className="docsv__lede">{model.description}</p>}
								<p className="docsv__quiet">
									Generated from the saved collection
									{model.updatedAt ? ` last updated ${new Date(model.updatedAt).toLocaleString()}` : ""}. Unsaved edits and send-only
									auth are never included, and variable values are never shown.
								</p>
								{refreshState === "loading" && (
									<p className="docsv__quiet" role="status">
										Refreshing the saved collection…
									</p>
								)}
								{refreshError && (
									<Notice title="Could not refresh this collection" tone="warn">
										{refreshError} Showing the last loaded saved definition.
									</Notice>
								)}
								{note && (
									<p className="docsv__quiet" role="status">
										{note}
									</p>
								)}
							</section>

							{model.variables.length > 0 && (
								<section className="docsv__block" id="docs-variables" tabIndex={-1}>
									<h3 className="docsv__h3">Variables</h3>
									<DocsTable
										caption="Collection variables"
										headers={["Name", "Source", "Used by"]}
										rows={model.variables.map((entry) => ({
											key: entry.key,
											cells: [
												<code key="name">{`{{${entry.key}}}`}</code>,
												entry.label,
												entry.usedByCount === 0
													? "Not referenced"
													: `${entry.usedByCount} ${entry.usedByCount === 1 ? "request" : "requests"}`,
											],
										}))}
									/>
									<p className="docsv__quiet">Values are resolved at send time and are never part of generated documentation.</p>
								</section>
							)}

							{model.overflow > 0 && (
								<Notice tone="neutral">
									{model.overflow} more {model.overflow === 1 ? "request is" : "requests are"} not shown in this view.
								</Notice>
							)}

							{model.requests.length === 0 ? (
								<EmptyState icon={FileText} title="No saved requests">
									This collection has no saved requests yet. Save a request to generate its documentation.
								</EmptyState>
							) : (
								model.requests.map((request, index) => (
									<Fragment key={`${request.id}-${index}`}>
										{startsGroup(model.requests, index) && <h3 className="docsv__h3 docsv__group">{request.group.name}</h3>}
										<RequestDocs request={request} />
									</Fragment>
								))
							)}
						</div>
					</div>
				</div>
			</DialogBody>
		</FullscreenView>
	);
}
