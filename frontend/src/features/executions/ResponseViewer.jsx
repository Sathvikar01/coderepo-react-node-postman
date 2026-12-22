import { useMemo, useState } from "react";
import { Download, Link2, SearchCheck, WrapText } from "lucide-react";
import {
	Badge,
	Button,
	CopyButton,
	EmptyState,
	IconButton,
	Notice,
	SearchInput,
	SegmentedControl,
	StatusCode,
	Tab,
	TabList,
	TabPanel,
	Tabs,
} from "../../shared/ui/index.js";
import { downloadFile } from "../../shared/utils/download.js";
import { formatBytes, formatDuration, OUTCOME_LABELS } from "../../shared/utils/format.js";
import { MissingVariables } from "../variables/MissingVariables.jsx";
import { isFailureResult } from "../execution-intelligence/investigation-model.js";
import { ScriptResults } from "../scripts/ScriptResults.jsx";
import { scriptCounts, scriptResultsOf } from "../scripts/script-results.js";
import { bodyNotice, describeBody } from "./body-view.js";
import { imageSource, PREVIEW_SANDBOX, previewDocument, previewKind } from "./html-preview.js";
import { JsonTree } from "./JsonTree.jsx";
import { RawView } from "./RawView.jsx";
import { downloadProblem, responseBytes, responseFileName } from "./response-file.js";

const NOTICE_TONE = { warning: "warn", danger: "fail", error: "fail", info: "info" };

const BLOCKED_HELP =
	"Tracer blocks addresses that are not publicly routable. Only the seeded local demo target on 127.0.0.1:8000 is exempt.";

/** What happened and what to try, for sends that produced no usable response. */
function failureGuide(result) {
	if (result.error?.code === "TARGET_BLOCKED")
		return { tone: "fail", title: "Blocked by network policy", next: `${BLOCKED_HELP} Change the URL, then send again.` };
	switch (result.outcome) {
		case "network_error":
			return { tone: "fail", title: "Connection failed", next: "Check the URL, the host and your network, then send again." };
		case "timeout": {
			// A timed-out send has no response; the limit lives on the recorded request.
			const limitMs = result.response?.timeoutMs ?? result.timeoutMs ?? result.request?.settings?.timeoutMs;
			return {
				tone: "fail",
				title: "The request timed out",
				next: `${Number.isFinite(limitMs) ? `The target did not answer within ${formatDuration(limitMs)}.` : "The target did not answer in time."} Send again, or raise the request timeout.`,
			};
		}
		case "cancelled":
			return { tone: "neutral", title: "Send cancelled", next: "You stopped this send. Send again to get a response." };
		case "size_limit":
			return {
				tone: "fail",
				title: "Response too large",
				next: "Tracer stopped reading at the size limit. Ask for less data, for example with paging or filters.",
			};
		case "decode_error":
			return {
				tone: "fail",
				title: "Could not decode the response",
				next: "The body uses an encoding Tracer cannot read. The Details tab shows the received size.",
			};
		case "validation_error":
			return { tone: "warn", title: "Request not sent", next: "Fix the request, then send again." };
		case "interrupted":
			return { tone: "warn", title: "Send interrupted", next: "The send stopped before it finished. Send again." };
		default:
			return null;
	}
}

function bodySource(body) {
	if (!body) return "";
	return body.value ?? "";
}

/** Shows a page or an image as a browser would, but with no scripts and no network. */
function BodyPreview({ body, kind }) {
	const source = useMemo(() => (kind === "html" ? previewDocument(body.value) : imageSource(body)), [body, kind]);
	if (kind === "image")
		return (
			<div className="resp__image">
				<img alt="Response body" src={source} />
			</div>
		);
	return (
		<>
			<iframe className="resp__frame" referrerPolicy="no-referrer" sandbox={PREVIEW_SANDBOX} srcDoc={source} title="Preview of the response" />
			<p className="resp__hint">Scripts, forms and remote files are off in this preview.</p>
		</>
	);
}

function BodyPanel({ response }) {
	const described = describeBody(response?.body);
	const previewable = previewKind(response?.body);
	const structured = ["json", "xml", "html"].includes(described.presentation);
	const [view, setView] = useState(previewable === "image" ? "preview" : structured ? "pretty" : "raw");
	const notice = previewable === "image" ? null : bodyNotice(response?.body, response?.size);
	const [search, setSearch] = useState("");
	const [wrap, setWrap] = useState(true);
	const source = bodySource(response?.body);
	const noticeView = notice && (
		<Notice className="resp__note" tone={NOTICE_TONE[notice.tone] ?? "info"}>
			{notice.message}
		</Notice>
	);
	if (described.presentation === "empty")
		return (
			<div className="resp__body">
				{noticeView}
				<EmptyState size="sm" title="Empty body">
					This response has an empty body. Check the Headers tab for the details.
				</EmptyState>
			</div>
		);
	const binary = described.presentation === "binary";
	const pretty = view === "pretty" && structured;
	const previewing = view === "preview" && Boolean(previewable);
	const blocked = downloadProblem(response.body);
	return (
		<div className="resp__body">
			{noticeView}
			<div className="resp__body-tools">
				{(structured || previewable) && (
					<SegmentedControl
						label="Body view"
						options={[
							...(structured ? [{ value: "pretty", label: "Pretty" }] : []),
							{ value: "raw", label: binary ? "Base64" : "Raw" },
							...(previewable ? [{ value: "preview", label: "Preview" }] : []),
						]}
						size="sm"
						value={view}
						onChange={setView}
					/>
				)}
				<SearchInput
					className="resp__search"
					disabled={previewing}
					label="Search response body"
					placeholder="Search in body"
					value={search}
					onChange={(event) => setSearch(event.target.value)}
				/>
				<IconButton
					disabled={previewing}
					aria-pressed={wrap}
					icon={WrapText}
					label={wrap ? "Turn off line wrap" : "Wrap long lines"}
					size="sm"
					variant={wrap ? "secondary" : "ghost"}
					onClick={() => setWrap((current) => !current)}
				/>
				<CopyButton label={binary ? "Copy Base64 body" : "Copy response body"} size="sm" text={source} />
				<IconButton
					disabled={Boolean(blocked)}
					icon={Download}
					label={blocked ?? "Download response body"}
					size="sm"
					onClick={() => downloadFile(responseFileName(response), responseBytes(response.body))}
				/>
			</div>
			{previewing ? (
				<BodyPreview body={response.body} kind={previewable} />
			) : pretty && described.presentation === "json" && !search.trim() ? (
				<JsonTree text={response.body.value} wrap={wrap} />
			) : (
				<RawView search={search} text={pretty || binary ? described.text : source} wrap={wrap} />
			)}
			{!structured && described.reason && (
				<p className="resp__hint">{described.reason.includes("Raw source") ? described.reason : `${described.reason} Raw source is shown instead.`}</p>
			)}
		</div>
	);
}

function HeadersPanel({ headers = [] }) {
	if (headers.length === 0)
		return (
			<EmptyState size="sm" title="No headers">
				This response returned no headers.
			</EmptyState>
		);
	return (
		<div className="table-wrap">
			<table className="table resp__table">
				<caption className="sr-only">Response headers in the order they were received</caption>
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col">Value</th>
					</tr>
				</thead>
				<tbody>
					{headers.map((header, index) => (
						<tr key={`${header.name}-${index}`}>
							<td className="resp__mono resp__header-name">{header.name}</td>
							<td className="resp__mono resp__header-value">{header.value}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** Splits each Set-Cookie header into name, value and attributes. Order is kept. */
function setCookiesOf(headers = []) {
	return headers
		.filter((header) => header.name.toLowerCase() === "set-cookie")
		.map((header, index) => {
			// The server hides every Set-Cookie value; do not parse the marker as a cookie.
			if (header.value === "[REDACTED]") return { key: index, name: "[REDACTED]", value: "[REDACTED]", attributes: [] };
			const [pair = "", ...attributes] = String(header.value ?? "").split(";");
			const split = pair.indexOf("=");
			return {
				key: index,
				name: (split === -1 ? pair : pair.slice(0, split)).trim(),
				value: split === -1 ? "" : pair.slice(split + 1).trim(),
				attributes: attributes.map((item) => item.trim()).filter(Boolean),
			};
		});
}

function CookiesPanel({ cookies }) {
	if (cookies.length === 0)
		return (
			<EmptyState size="sm" title="No cookies set">
				This response sent no Set-Cookie headers. The Cookies panel in the navigator lists the stored jar.
			</EmptyState>
		);
	return (
		<div className="table-wrap">
			<table className="table resp__table">
				<caption className="sr-only">Cookies set by this response</caption>
				<thead>
					<tr>
						<th scope="col">Name</th>
						<th scope="col">Value</th>
						<th scope="col">Attributes</th>
					</tr>
				</thead>
				<tbody>
					{cookies.map((cookie) => (
						<tr key={cookie.key}>
							<td className="resp__mono resp__header-name">{cookie.name}</td>
							<td className="resp__mono resp__header-value">{cookie.value === "" ? <span className="resp__faint">(empty)</span> : cookie.value}</td>
							<td className="resp__mono resp__header-value">{cookie.attributes.join("; ") || <span className="resp__faint">None</span>}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function DetailsPanel({ result }) {
	const response = result.response;
	const trace = result.compileTrace ?? [];
	const undecoded = response?.body?.omittedReason === "unsupported_encoding";
	const dispatched = result.effectCertainty === "may_have_reached_target";
	const executedUrl = response?.executedUrl ?? result.executedUrl ?? null;
	const firstByte = response?.timing?.firstByteMs;
	return (
		<div className="resp__details">
			<section className="resp__section">
				<h3 className="section-title">Timing and size</h3>
				<dl className="facts">
					<dt>Outcome</dt>
					<dd>{OUTCOME_LABELS[result.outcome] ?? result.outcome}</dd>
					<dt>Total</dt>
					<dd className="num">{formatDuration(response?.timing?.totalMs)}</dd>
					<dt>First byte</dt>
					<dd className="num">{firstByte === null || firstByte === undefined ? "Not received" : formatDuration(firstByte)}</dd>
					<dt>Received body</dt>
					<dd className="num">{formatBytes(response?.size?.receivedBodyBytes)}</dd>
					<dt>Decoded body</dt>
					<dd className="num">{undecoded ? "Not decoded (encoding unsupported)" : formatBytes(response?.size?.decodedBodyBytes)}</dd>
					{response?.body?.historyBodyTruncated && (
						<>
							<dt>History body</dt>
							<dd className="num">{formatBytes(response.size.persistedBodyBytes)} kept</dd>
						</>
					)}
					<dt>Timeout</dt>
					<dd className="num">{formatDuration(response?.timeoutMs)}</dd>
					{response?.httpVersion && (
						<>
							<dt>HTTP version</dt>
							<dd className="num">{response.httpVersion}</dd>
						</>
					)}
				</dl>
			</section>
			<section className="resp__section">
				<h3 className="section-title">Resolution</h3>
				<dl className="facts">
					<dt>Executed URL</dt>
					<dd className={dispatched && executedUrl ? "resp__mono" : undefined}>{dispatched ? (executedUrl ?? "Dispatched") : "Not dispatched"}</dd>
					<dt>Effect certainty</dt>
					<dd>{dispatched ? "May have reached the target" : "Not dispatched"}</dd>
					<dt>Persistence</dt>
					<dd>
						{result.persistence?.state ?? "saved"}
						{result.persistence?.warning && <span className="resp__faint"> ({result.persistence.warning})</span>}
					</dd>
				</dl>
			</section>
			<section className="resp__section">
				<h3 className="section-title">Variable resolution</h3>
				{trace.length === 0 ? (
					<p className="resp__hint">No variables were interpolated for this send.</p>
				) : (
					<ul className="rows resp__trace">
						{trace.map((entry, index) => (
							<li key={`${entry.field}-${entry.variable}-${index}`}>
								<code className="resp__mono">{entry.variable}</code>
								<span className="resp__faint">
									from {entry.scope} into {entry.field}
								</span>
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}

export function ResponseViewer({ actions = null, onCopyUrl, onInvestigate, result, variableFix = null }) {
	const [tab, setTab] = useState("body");
	if (!result) return null;
	const response = result.response;
	const status = response?.status ?? null;
	const errorMessage = result.error?.message;
	const headers = response?.headers ?? [];
	const hasLocation = headers.some((header) => header.name.toLowerCase() === "location");
	const canCopyRedirect = status !== null && status >= 300 && status < 400 && hasLocation;
	const canInvestigate = Boolean(onInvestigate && result.executionId && isFailureResult(result));
	const scriptResults = scriptResultsOf(result);
	const scriptCount = scriptResults ? scriptCounts(scriptResults) : null;
	const cookies = setCookiesOf(headers);
	const warnings = result.warnings ?? [];
	const outcomeLabel = OUTCOME_LABELS[result.outcome] ?? result.outcome;
	const missingNames = variableFix && !result.fromHistory && result.error?.code === "VARIABLE_UNKNOWN" ? (result.error.details?.variables ?? []) : [];
	const guide = missingNames.length > 0 || (result.outcome === "response" && !result.error) ? null : failureGuide(result);
	const dispatched = result.effectCertainty === "may_have_reached_target";
	const activeTab = tab === "tests" && !scriptResults ? "body" : tab;

	return (
		<section aria-label="Response" className="resp" data-testid="response">
			<header className="resp__bar" data-testid="response-toolbar">
				<div className="resp__summary" data-testid="response-summary" key={result.executionId ?? result.response?.receivedAt ?? "summary"}>
					{response ? (
						<span className="resp__status" data-testid="response-status">
							<StatusCode status={status} text={response.statusText} />
						</span>
					) : (
						<span className={`resp__status resp__status--${guide?.tone ?? "fail"}`} data-testid="response-status">
							{outcomeLabel}
						</span>
					)}
					{response && (
						<dl className="resp__metrics">
							<div className="resp__metric">
								<dt>Time</dt>
								<dd className="num">{formatDuration(response.timing?.totalMs)}</dd>
							</div>
							<div className="resp__metric">
								<dt>Size</dt>
								<dd className="num">{formatBytes(response.size?.decodedBodyBytes)}</dd>
							</div>
							{response.size?.receivedBodyBytes !== response.size?.decodedBodyBytes && (
								<div className="resp__metric">
									<dt>Received</dt>
									<dd className="num">{formatBytes(response.size?.receivedBodyBytes)}</dd>
								</div>
							)}
						</dl>
					)}
					{response && result.outcome && result.outcome !== "response" && <Badge tone="warn">{outcomeLabel}</Badge>}
				</div>
				<div className="resp__actions">
					{canCopyRedirect && (
						<Button icon={Link2} size="sm" variant="ghost" onClick={() => onCopyUrl(response)}>
							Copy redirect URL
						</Button>
					)}
					{canInvestigate && (
						<Button icon={SearchCheck} size="sm" onClick={() => onInvestigate(result.executionId)}>
							Investigate failure
						</Button>
					)}
					{actions}
				</div>
			</header>

			{result.fromHistory && (
				<Notice className="resp__note" tone="info">
					{result.historySource
						? `From History: ${result.historySource}. Send to replace it with this tab's own result.`
						: "From History. Send to replace it with this tab's own result."}
				</Notice>
			)}
			{missingNames.length > 0 && <MissingVariables {...variableFix} className="resp__note" names={missingNames} />}
			{guide && (
				<Notice className="resp__note" title={guide.title} tone={guide.tone}>
					{errorMessage && <span className="resp__error">{errorMessage} </span>}
					{guide.next}
					{dispatched && !response && " The request may have reached the target before it stopped."}
				</Notice>
			)}
			{!guide && missingNames.length === 0 && errorMessage && (
				<Notice className="resp__note" tone="warn">
					{errorMessage}
				</Notice>
			)}
			{warnings.length > 0 && (
				<ul className="resp__warnings">
					{warnings.map((warning, index) => (
						<li key={`${warning.code}-${index}`}>
							<Notice role="note" tone="info">
								{warning.message}
							</Notice>
						</li>
					))}
				</ul>
			)}

			<Tabs className="resp__tabs" idPrefix="response" value={activeTab} onChange={setTab}>
				<TabList label="Response sections">
					<Tab value="body">Body</Tab>
					<Tab count={response ? headers.length : null} value="headers">
						Headers
					</Tab>
					<Tab count={response ? cookies.length : null} value="cookies">
						Cookies
					</Tab>
					{scriptResults && (
						<Tab count={scriptCount.passed + scriptCount.failed} value="tests">
							Tests
						</Tab>
					)}
					<Tab value="details">Details</Tab>
				</TabList>
				<TabPanel className="resp__panel" value="body">
					{response ? (
						<BodyPanel key={result.executionId ?? "live"} response={response} />
					) : (
						<EmptyState size="sm" title="No response body">
							{dispatched ? "The request left Tracer, but no complete answer came back." : "The request did not leave Tracer."} The Details tab has the full record.
						</EmptyState>
					)}
				</TabPanel>
				<TabPanel className="resp__panel" value="headers">
					{response ? (
						<HeadersPanel headers={headers} />
					) : (
						<EmptyState size="sm" title="No headers">
							No response arrived, so there are no headers.
						</EmptyState>
					)}
				</TabPanel>
				<TabPanel className="resp__panel" value="cookies">
					<CookiesPanel cookies={cookies} />
				</TabPanel>
				{scriptResults && (
					<TabPanel className="resp__panel" value="tests">
						<ScriptResults results={scriptResults} />
					</TabPanel>
				)}
				<TabPanel className="resp__panel" value="details">
					<DetailsPanel result={result} />
				</TabPanel>
			</Tabs>
		</section>
	);
}
