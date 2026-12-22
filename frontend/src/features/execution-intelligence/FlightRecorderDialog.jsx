import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Download, FileInput, GitCompareArrows, HelpCircle, Scissors, Square } from "lucide-react";
import {
	Badge,
	Button,
	Checkbox,
	CopyButton,
	DialogBody,
	DialogFooter,
	DialogHeader,
	EmptyState,
	Field,
	MethodTag,
	Notice,
	Select,
	Sheet,
	Skeleton,
	Spinner,
	StatusCode,
	Tab,
	TabList,
	TabPanel,
	Tabs,
	TextArea,
} from "../../shared/ui/index.js";
import { formatDuration, formatTimestamp } from "../../shared/utils/format.js";
import { executionIntelligenceApi } from "./execution-intelligence.api.js";
import {
	contractBadge,
	groupComparisonChanges,
	minimizationSummary,
	recorderErrorMessage,
} from "./flight-recorder-model.js";

const STEPS = [
	{ id: "passport", label: "Passport" },
	{ id: "compare", label: "Compare" },
	{ id: "minimize", label: "Minimize" },
	{ id: "capsule", label: "Capsule" },
];

// Readable names for the comparison categories the backend emits.
const AREA_LABELS = {
	source: "Source and environment",
	request: "Request",
	auth: "Auth",
	target: "DNS and target",
	policy: "Policy",
	transport: "Transport",
	response: "Response",
	tests: "Tests and scripts",
};

// Model tones use the old banner words; map them to the design-system tones.
const TONE = { success: "ok", warning: "warn", danger: "fail", info: "info", neutral: "neutral" };

const MINIMALITY = {
	one_minimal: "No smaller reproducer exists.",
	budget_limited: "Stopped at the probe budget. A smaller reproducer may exist.",
	inconclusive: "The final check did not confirm the failure, so minimality is not established.",
};

const DEFAULT_PROBE_BUDGET = 12;

function displayValue(value) {
	if (value === null || value === undefined || value === "") return "none";
	if (typeof value === "object") return JSON.stringify(value);
	return String(value);
}

function downloadText(filename, text) {
	const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	URL.revokeObjectURL(url);
}

/** A hash or identifier in full, with a copy button. */
function Hash({ value, label }) {
	if (!value) return <span className="muted">Not recorded</span>;
	return (
		<span className="recorder__hash">
			<code className="code">{value}</code>
			<CopyButton label={`Copy ${label}`} size="sm" text={value} />
		</span>
	);
}

function NameList({ items }) {
	if (!items?.length) return <span className="muted">None</span>;
	return (
		<ul className="recorder__names">
			{items.map((item) => (
				<li className="code" key={item}>
					{item}
				</li>
			))}
		</ul>
	);
}

function Section({ title, children }) {
	return (
		<section className="recorder__section">
			<h3 className="section-title">{title}</h3>
			{children}
		</section>
	);
}

function PassportView({ receipt, failed }) {
	if (!receipt) {
		if (failed) return null;
		return <Skeleton label="Loading the execution passport" lines={8} />;
	}
	const request = receipt.request ?? {};
	const response = receipt.response ?? null;
	const transport = receipt.transport ?? null;
	const target = receipt.target ?? null;
	const counts = receipt.tests?.counts ?? {};
	const url = request.executedUrl ?? request.displayUrl;
	return (
		<div className="recorder__passport">
			<div className="recorder__receipt-line">
				<MethodTag method={request.method ?? "GET"} />
				<code className="code recorder__url">{url ?? "No URL recorded"}</code>
				{typeof response?.contract?.status === "number" && <StatusCode status={response.contract.status} />}
				{transport?.durationMs != null && <span className="num muted">{formatDuration(transport.durationMs)}</span>}
			</div>

			<Notice title="Redacted at record time" tone="neutral">
				The passport keeps no secret values. Secrets in the URL show as [REDACTED]. Auth shows variable names only.
			</Notice>

			<Section title="Outcome">
				<dl className="facts">
					<dt>Outcome</dt>
					<dd className="code">{receipt.outcome ?? "unknown"}</dd>
					<dt>Effect</dt>
					<dd className="code">{receipt.effectCertainty ?? "unknown"}</dd>
					<dt>Tests</dt>
					<dd className="num">
						{counts.passed ?? 0} passed, {counts.failed ?? 0} failed, {counts.error ?? 0} errors
					</dd>
					<dt>Started</dt>
					<dd className="num">{formatTimestamp(receipt.startedAt)}</dd>
					<dt>Finished</dt>
					<dd className="num">{formatTimestamp(receipt.finishedAt)}</dd>
					{receipt.error?.code && (
						<>
							<dt>Error code</dt>
							<dd className="code">{receipt.error.code}</dd>
						</>
					)}
				</dl>
			</Section>

			<Section title="Request">
				<dl className="facts">
					<dt>Authored</dt>
					<dd>
						<Hash label="authored fingerprint" value={request.authoredFingerprint} />
					</dd>
					<dt>Compiled</dt>
					<dd>
						<Hash label="compiled fingerprint" value={request.compiledFingerprint} />
					</dd>
					<dt>Header names</dt>
					<dd>
						<NameList items={request.headerNames} />
					</dd>
					<dt>Query keys</dt>
					<dd>
						<NameList items={request.queryKeys} />
					</dd>
					<dt>Body</dt>
					<dd>
						<span className="code">{request.body?.mode ?? "none"}</span>
						<span className="num muted"> {request.body?.sizeBytes ?? 0} bytes</span>
					</dd>
					{request.body?.fingerprint && (
						<>
							<dt>Body hash</dt>
							<dd>
								<Hash label="request body fingerprint" value={request.body.fingerprint} />
							</dd>
						</>
					)}
					<dt>Auth</dt>
					<dd>
						<span className="code">{request.auth?.mode ?? "none"}</span>
						<span className="muted"> from {request.auth?.source ?? "request"}</span>
					</dd>
					<dt>Auth inputs</dt>
					<dd>
						<NameList items={request.auth?.referenceKeys} />
					</dd>
					<dt>Variables</dt>
					<dd className="num">{request.variableSources?.length ?? 0} resolved</dd>
				</dl>
			</Section>

			<Section title="Target and policy">
				<dl className="facts">
					<dt>Target</dt>
					<dd className="code">{target ? `${target.hostname}:${target.port}` : "Not dispatched"}</dd>
					<dt>Resolved address</dt>
					<dd className="code">{target?.address ?? "none"}</dd>
					<dt>Policy</dt>
					<dd className="code">{receipt.policy?.decision ?? "not_evaluated"}</dd>
					<dt>Local access</dt>
					<dd>{receipt.policy?.local ? "Yes" : "No"}</dd>
				</dl>
			</Section>

			<Section title="Response">
				{response ? (
					<dl className="facts">
						<dt>Header names</dt>
						<dd className="num">{response.contract?.headers?.length ?? 0}</dd>
						<dt>Body shape</dt>
						<dd className="num">{response.contract?.bodyShape?.length ?? 0} paths</dd>
						<dt>Body hash</dt>
						<dd>
							<Hash label="response body fingerprint" value={response.bodyFingerprint} />
						</dd>
						{(response.truncated || response.binary) && (
							<>
								<dt>Capture</dt>
								<dd>{[response.truncated && "Truncated", response.binary && "Binary"].filter(Boolean).join(", ")}</dd>
							</>
						)}
						{transport?.httpVersion && (
							<>
								<dt>Protocol</dt>
								<dd className="code">HTTP/{transport.httpVersion}</dd>
							</>
						)}
						{transport?.firstByteMs != null && (
							<>
								<dt>First byte</dt>
								<dd className="num">{formatDuration(transport.firstByteMs)}</dd>
							</>
						)}
					</dl>
				) : (
					<p className="muted">No response was recorded for this execution.</p>
				)}
			</Section>

			<Section title="Receipt">
				<dl className="facts">
					<dt>Execution</dt>
					<dd>
						<Hash label="execution ID" value={receipt.executionId} />
					</dd>
					<dt>Receipt hash</dt>
					<dd>
						<Hash label="receipt fingerprint" value={receipt.fingerprint} />
					</dd>
					<dt>Source</dt>
					<dd className="code">{receipt.source?.type ?? "scratch"}</dd>
					{receipt.source?.collectionRevision != null && (
						<>
							<dt>Collection revision</dt>
							<dd className="num">{receipt.source.collectionRevision}</dd>
						</>
					)}
					{receipt.source?.environmentId && (
						<>
							<dt>Environment revision</dt>
							<dd className="num">{receipt.source.environmentRevision ?? "none"}</dd>
						</>
					)}
				</dl>
				{receipt.warnings?.length > 0 && (
					<div className="recorder__warnings">
						<span className="muted">Warnings</span>
						<NameList items={receipt.warnings.map((warning) => warning.code)} />
					</div>
				)}
			</Section>
		</div>
	);
}

function ChangeRow({ change }) {
	return (
		<li className="recorder__change">
			<p>{change.message}</p>
			<div className="recorder__change-data">
				<code className="code">{change.path}</code>
				{change.severity === "warning" && <Badge tone="warn">Warning</Badge>}
			</div>
		</li>
	);
}

function CompareView({ comparison, loading, failed }) {
	const groups = useMemo(() => groupComparisonChanges(comparison), [comparison]);
	if (loading) return <Skeleton label="Comparing execution evidence" lines={6} />;
	if (!comparison) {
		if (failed) return null;
		return (
			<EmptyState icon={GitCompareArrows} title="No comparison open">
				Choose Compare on two history entries or on a runner row to see what changed between a good and a failing run.
			</EmptyState>
		);
	}
	const badge = contractBadge(comparison.contract);
	const first = comparison.firstDivergence;
	const contractChanges = comparison.contract?.changes ?? [];
	return (
		<div className="recorder__compare">
			<dl className="facts">
				<dt>Base run</dt>
				<dd>
					<Hash label="base execution ID" value={comparison.baseExecutionId} />
				</dd>
				<dt>Candidate run</dt>
				<dd>
					<Hash label="candidate execution ID" value={comparison.candidateExecutionId} />
				</dd>
			</dl>

			{first ? (
				<section aria-labelledby="recorder-first-divergence" className="recorder__divergence">
					<div className="recorder__divergence-head">
						<h3 className="section-title" id="recorder-first-divergence">
							First meaningful divergence
						</h3>
						<Badge tone="info">{AREA_LABELS[first.category] ?? first.category}</Badge>
					</div>
					<p className="recorder__divergence-message">{first.message}</p>
					<code className="code muted">{first.path}</code>
				</section>
			) : (
				<Notice tone="ok">These executions have equivalent recorded evidence.</Notice>
			)}

			<div className="row row--wrap" role="status">
				<span className="muted">Response contract</span>
				<Badge tone={TONE[badge.tone] ?? badge.tone}>{badge.label}</Badge>
			</div>

			{groups.length > 0 && (
				<Section title={`All changes (${comparison.changes.length})`}>
					<div className="recorder__deltas" data-testid="recorder-deltas">
						{groups.map((group) => (
							<div className="recorder__area" key={group.category}>
								<h4 className="recorder__area-title">{AREA_LABELS[group.category] ?? group.category}</h4>
								<ul className="rows">
									{group.changes.map((change) => (
										<ChangeRow change={change} key={change.path} />
									))}
								</ul>
							</div>
						))}
					</div>
				</Section>
			)}

			{contractChanges.length > 0 && (
				<Section title="Contract">
					<div className="table-wrap">
						<table className="table">
							<thead>
								<tr>
									<th scope="col">Change</th>
									<th scope="col">Path</th>
									<th scope="col">Before</th>
									<th scope="col">After</th>
									<th scope="col">Severity</th>
								</tr>
							</thead>
							<tbody>
								{contractChanges.map((change) => (
									<tr key={`${change.kind}:${change.path}`}>
										<td>{change.kind.replaceAll("_", " ")}</td>
										<td>
											<code>{change.path}</code>
										</td>
										<td>
											<code>{displayValue(change.before)}</code>
										</td>
										<td>
											<code>{displayValue(change.after)}</code>
										</td>
										<td>
											<Badge tone={change.severity === "breaking" ? "fail" : "info"}>{change.severity}</Badge>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</Section>
			)}
		</div>
	);
}

function MinimizeView({ job, busy, pending, targetMode, allowUnsafeLocal, onTargetMode, onAllowUnsafeLocal, onStart, onCancel, onOpenDraft }) {
	const summary = minimizationSummary(job);
	const running = job?.status === "running";
	const result = job?.status === "completed" ? job.result : null;
	const budget = result?.probeBudget ?? job?.probeBudget ?? DEFAULT_PROBE_BUDGET;
	const errorCode = job?.status === "failed" ? job.error?.code : null;
	return (
		<div className="recorder__minimize">
			<p className="section-lede">
				Tracer checks the failure twice. Then it removes query rows, headers and top-level JSON fields, and keeps only what the failure needs. It
				stops at <span className="num">{budget}</span> probes.
			</p>

			<fieldset className="recorder__setup" disabled={running}>
				<legend className="sr-only">Minimization setup</legend>
				<Field label="Probe target">
					<Select
						options={[
							{ value: "execution", label: "Recorded execution path" },
							{ value: "mock", label: "Saved examples only (zero network)" },
						]}
						value={targetMode}
						onChange={(event) => onTargetMode(event.target.value)}
					/>
				</Field>
				<Checkbox
					checked={allowUnsafeLocal}
					description="Only when this passport proves approved local access."
					label="Allow repeated mutating probes"
					onChange={(event) => onAllowUnsafeLocal(event.target.checked)}
				/>
			</fieldset>

			<p className={`recorder__status recorder__status--${TONE[summary.tone] ?? "neutral"}`} role="status">
				{running && <Spinner size={14} />}
				{summary.label}
			</p>

			{errorCode === "MINIMIZATION_FLAKY" && (
				<Notice title="The failure is flaky" tone="warn">
					The two baseline probes did not agree, so Tracer cannot isolate a reproducer. Make the failure stable, then start again.
				</Notice>
			)}
			{errorCode === "MINIMIZATION_PREDICATE_NOT_MET" && (
				<Notice title="The failure no longer reproduces" tone="warn">
					The source request passed when Tracer probed it. Send the request again to record a fresh failure.
				</Notice>
			)}

			{result && (
				<Section title="Result">
					<dl className="facts">
						<dt>Probes used</dt>
						<dd className="num">
							{result.probesUsed ?? 0} of {budget}
						</dd>
						<dt>Inputs kept</dt>
						<dd className="num">
							{result.remainingComponentCount ?? 0} of {result.originalComponentCount ?? 0}
						</dd>
						<dt>Minimality</dt>
						<dd>{MINIMALITY[result.minimality] ?? result.minimality}</dd>
					</dl>
					{result.removed?.length > 0 && (
						<div className="recorder__removed">
							<h4 className="recorder__area-title">Removed inputs</h4>
							<ul className="recorder__names">
								{result.removed.map((item) => {
									const name = item.path ? item.path.join(".") : item.key;
									return (
										<li key={`${item.kind}:${item.id ?? name}`}>
											<span className="muted">{item.kind} </span>
											<code className="code">{name}</code>
										</li>
									);
								})}
							</ul>
						</div>
					)}
				</Section>
			)}

			<div className="row row--wrap" data-testid="recorder-actions">
				{running ? (
					<Button disabled={busy} icon={Square} onClick={onCancel}>
						Cancel minimization
					</Button>
				) : (
					<Button disabled={busy} icon={Scissors} pending={pending} variant={result ? "secondary" : "primary"} onClick={onStart}>
						{job ? "Start minimization again" : "Start minimization"}
					</Button>
				)}
				{result && (
					<Button
						icon={FileInput}
						variant="primary"
						onClick={() => onOpenDraft({ draft: result.request, dirty: true, autoSend: false, autoSave: false })}
					>
						Open minimized draft
					</Button>
				)}
			</div>
			{result && <p className="muted recorder__fine">The draft opens unsent and unsaved.</p>}
		</div>
	);
}

function CapsuleView({ busy, pending, exported, includeResponseBody, onIncludeResponseBody, onExport, capsuleText, onCapsuleText, importPreview, onPreview, onOpenDraft }) {
	return (
		<div className="recorder__capsule" data-testid="repro-capsule">
			<Section title="Export capsule">
				<p className="section-lede">
					Capsules hold placeholders and evidence fingerprints only. Resolved secrets are redacted before export.
				</p>
				<Checkbox
					checked={includeResponseBody}
					label="Include the scrubbed bounded response body"
					onChange={(event) => onIncludeResponseBody(event.target.checked)}
				/>
				<div className="row row--wrap" data-testid="recorder-actions">
					<Button icon={Download} pending={pending === "export"} disabled={busy} variant="primary" onClick={onExport}>
						Export capsule
					</Button>
				</div>
				{exported && <Notice tone="ok">Capsule exported. Check your downloads folder.</Notice>}
			</Section>

			<Section title="Import capsule">
				<p className="section-lede">Import always opens an unsent, unsaved dirty draft. Nothing is sent or saved automatically.</p>
				<Field label="Reproduction capsule JSON">
					<TextArea
						code
						placeholder="Paste a ReproCapsuleV1 file here to preview it"
						rows={8}
						value={capsuleText}
						onChange={(event) => onCapsuleText(event.target.value)}
					/>
				</Field>
				<div className="row row--wrap" data-testid="recorder-actions">
					<Button disabled={!capsuleText || busy} pending={pending === "preview"} onClick={onPreview}>
						Preview import
					</Button>
					{importPreview && (
						<Button icon={FileInput} variant="primary" onClick={() => onOpenDraft(importPreview)}>
							Open as draft
						</Button>
					)}
				</div>
				{importPreview && (
					<div className="recorder__preview" role="status">
						<p>
							<span className="num">{importPreview.requiredInputs?.length ?? 0}</span> required input
							{(importPreview.requiredInputs?.length ?? 0) === 1 ? "" : "s"}. Nothing has been sent or saved.
						</p>
						{importPreview.requiredInputs?.length > 0 && (
							<ul className="recorder__names">
								{importPreview.requiredInputs.map((input) => (
									<li key={input.name}>
										<code className="code">{input.name}</code>
										<span className="muted"> from {input.source}</span>
									</li>
								))}
							</ul>
						)}
					</div>
				)}
			</Section>
		</div>
	);
}

export function FlightRecorderDialog({ comparisonIds = null, executionId, onClose, onOpenDraft, onWhy }) {
	const [tab, setTab] = useState(comparisonIds ? "compare" : "passport");
	const [receipt, setReceipt] = useState(null);
	const [comparison, setComparison] = useState(null);
	const [loadingComparison, setLoadingComparison] = useState(Boolean(comparisonIds));
	const [error, setError] = useState("");
	const [capsuleText, setCapsuleText] = useState("");
	const [includeResponseBody, setIncludeResponseBody] = useState(false);
	const [importPreview, setImportPreview] = useState(null);
	const [exported, setExported] = useState(false);
	const [job, setJob] = useState(null);
	const [targetMode, setTargetMode] = useState("execution");
	const [allowUnsafeLocal, setAllowUnsafeLocal] = useState(false);
	// running holds every action in flight ("export", "preview", "minimize", "cancel").
	// Any running action disables all of them; only the running action's own button spins.
	const [running, setRunning] = useState(() => new Set());
	const runningRef = useRef(new Set());
	const busy = running.size > 0;

	useEffect(() => {
		let current = true;
		executionIntelligenceApi
			.receipt(executionId)
			.then((value) => current && setReceipt(value))
			.catch((caught) => current && setError(recorderErrorMessage(caught)));
		return () => {
			current = false;
		};
	}, [executionId]);

	useEffect(() => {
		if (!comparisonIds) return undefined;
		let current = true;
		setLoadingComparison(true);
		executionIntelligenceApi
			.compare(comparisonIds.baseExecutionId, comparisonIds.candidateExecutionId)
			.then((value) => current && setComparison(value))
			.catch((caught) => current && setError(recorderErrorMessage(caught)))
			.finally(() => current && setLoadingComparison(false));
		return () => {
			current = false;
		};
	}, [comparisonIds]);

	useEffect(() => {
		if (job?.status !== "running") return undefined;
		let current = true;
		const timer = window.setTimeout(() => {
			executionIntelligenceApi
				.minimization(job.jobId)
				.then((value) => current && setJob(value))
				.catch((caught) => current && setError(recorderErrorMessage(caught)));
		}, 700);
		return () => {
			current = false;
			window.clearTimeout(timer);
		};
	}, [job]);

	const run = async (name, action) => {
		// Synchronous guard: a second click before the re-render must not start another action.
		if (runningRef.current.size > 0) return;
		runningRef.current.add(name);
		setRunning(new Set(runningRef.current));
		setError("");
		try {
			await action();
		} catch (caught) {
			setError(recorderErrorMessage(caught));
		} finally {
			runningRef.current.delete(name);
			setRunning(new Set(runningRef.current));
		}
	};

	const exportCapsule = () =>
		run("export", async () => {
			setExported(false);
			const value = await executionIntelligenceApi.exportCapsule(executionId, includeResponseBody);
			setCapsuleText(value.text);
			setImportPreview(null);
			downloadText(value.filename, value.text);
			setExported(true);
		});
	const previewImport = () =>
		run("preview", async () => {
			setImportPreview(null);
			setImportPreview(await executionIntelligenceApi.importCapsule(capsuleText));
		});
	const startMinimization = () =>
		run("minimize", async () => {
			setJob(await executionIntelligenceApi.startMinimization({ sourceExecutionId: executionId, targetMode, allowUnsafeLocal }));
		});
	const cancelMinimization = () => {
		if (!job?.jobId) return undefined;
		return run("cancel", async () => {
			setJob(await executionIntelligenceApi.cancelMinimization(job.jobId));
		});
	};

	const stepIndex = STEPS.findIndex((step) => step.id === tab);
	const next = STEPS[stepIndex + 1] ?? null;
	const minimizing = job?.status === "running";

	return (
		<Sheet className="recorder-sheet" label="API Flight Recorder" size="xl" onClose={onClose}>
			<div className="recorder" data-testid="flight-recorder">
				<DialogHeader
					actions={
						onWhy && (
							<Button icon={HelpCircle} variant="ghost" onClick={() => onWhy(executionId)}>
								Why?
							</Button>
						)
					}
					description="What exactly ran, and what changed between a good and a failing run."
					meta={
						<span className="recorder__meta">
							<span className="muted">Execution</span>
							<code className="code">{executionId}</code>
						</span>
					}
					title="Flight Recorder"
				/>
				<Tabs value={tab} onChange={setTab}>
					<TabList className="recorder__steps" label="Flight Recorder steps">
						{STEPS.map((step) => (
							<Tab
								className="recorder__step"
								indicator={step.id === "minimize" && minimizing ? <Spinner size={12} /> : null}
								key={step.id}
								value={step.id}
							>
								{step.label}
							</Tab>
						))}
					</TabList>
					<DialogBody>
						<div className="recorder__content" data-testid="recorder-content">
							{error && (
								<Notice className="recorder__error" tone="fail">
									{error}
								</Notice>
							)}
							<TabPanel value="passport">
								<PassportView failed={Boolean(error)} receipt={receipt} />
							</TabPanel>
							<TabPanel value="compare">
								<CompareView comparison={comparison} failed={Boolean(error)} loading={loadingComparison} />
							</TabPanel>
							<TabPanel value="minimize">
								<MinimizeView
									allowUnsafeLocal={allowUnsafeLocal}
									busy={busy}
									pending={running.has("minimize") || running.has("cancel")}
									job={job}
									targetMode={targetMode}
									onAllowUnsafeLocal={setAllowUnsafeLocal}
									onCancel={cancelMinimization}
									onOpenDraft={onOpenDraft}
									onStart={startMinimization}
									onTargetMode={setTargetMode}
								/>
							</TabPanel>
							<TabPanel value="capsule">
								<CapsuleView
									busy={busy}
									pending={running.has("export") ? "export" : running.has("preview") ? "preview" : ""}
									capsuleText={capsuleText}
									exported={exported}
									importPreview={importPreview}
									includeResponseBody={includeResponseBody}
									onCapsuleText={(value) => {
										setCapsuleText(value);
										setImportPreview(null);
									}}
									onExport={exportCapsule}
									onIncludeResponseBody={setIncludeResponseBody}
									onOpenDraft={onOpenDraft}
									onPreview={previewImport}
								/>
							</TabPanel>
						</div>
					</DialogBody>
				</Tabs>
				<DialogFooter
					start={
						<span className="muted num">
							Step {stepIndex + 1} of {STEPS.length}
						</span>
					}
				>
					<Button onClick={onClose}>Close</Button>
					{next && (
						<Button iconEnd={ChevronRight} onClick={() => setTab(next.id)}>
							Go to {next.label}
						</Button>
					)}
				</DialogFooter>
			</div>
		</Sheet>
	);
}
