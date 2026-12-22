import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Circle, Download, FileInput, GitCompareArrows, HelpCircle, Play, RotateCcw, ScrollText, Square } from "lucide-react";
import {
	Badge,
	Button,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	Notice,
	Select,
	Sheet,
	Skeleton,
	Spinner,
} from "../../shared/ui/index.js";
import { executionIntelligenceApi } from "./execution-intelligence.api.js";
import {
	boundaryLine,
	capsuleLine,
	changeLabel,
	failurePredicateForReceipt,
	investigationErrorMessage,
	sanitizeEvidenceText,
	investigationStatusBanner,
	isRunning,
	isTerminalStatus,
	minimizationLine,
	predicateLine,
	reproducibilityLine,
	shortId,
	INVESTIGATION_STAGES,
	unverifiedChangeItems,
	verifiedCauseItems,
} from "./investigation-model.js";
import { investigationApi } from "./investigation.api.js";

// Model tones use the old banner words; map them to the design-system tones.
const TONE = { success: "ok", warning: "warn", danger: "fail", info: "info", neutral: "neutral" };

// Short classification badges for backend change labels. Only `verified_cause`
// reads as causal; every other label says it is not proven.
const CLASSIFICATION = {
	verified_cause: { text: "Verified cause", tone: "info" },
	leading_divergence: { text: "Not proven causal", tone: "neutral" },
	correlated_change: { text: "Not proven causal", tone: "neutral" },
	unverified: { text: "Not proven causal", tone: "neutral" },
	not_replayable: { text: "Not replayable", tone: "neutral" },
	inconclusive: { text: "Inconclusive", tone: "warn" },
};

const REPRODUCIBILITY = {
	reproducible: { text: "Reproducible", tone: "ok" },
	flaky: { text: "Flaky", tone: "warn" },
	not_reproduced: { text: "Not reproduced", tone: "neutral" },
	inconclusive: { text: "Inconclusive", tone: "warn" },
};

function classification(label) {
	return CLASSIFICATION[label] ?? { text: "Not proven causal", tone: "neutral" };
}

function DeltaValues({ delta }) {
	if (!delta) return null;
	return (
		<span className="investigation__values">
			<code className="code">{delta.path ?? delta.id ?? "change"}</code>
			<span className="muted">from</span>
			<code className="code">{String(delta.before?.text ?? "—")}</code>
			<span className="muted">to</span>
			<code className="code">{String(delta.after?.text ?? "—")}</code>
		</span>
	);
}

function Question({ title, badge = null, children }) {
	return (
		<section className="investigation__question" data-testid="recorder-question">
			<div className="investigation__question-head">
				<h3 className="section-title">{title}</h3>
				{badge}
			</div>
			{children}
		</section>
	);
}

function StageList({ job }) {
	const reached = isRunning(job) ? INVESTIGATION_STAGES.findIndex((stage) => stage.id === job.stage) : INVESTIGATION_STAGES.length;
	return (
		<ol aria-label="Investigation stages" className="investigation__stages">
			{INVESTIGATION_STAGES.map((stage, index) => {
				const state = index < reached ? "done" : index === reached ? "active" : "todo";
				return (
					<li aria-current={state === "active" ? "step" : undefined} className={`investigation__stage investigation__stage--${state}`} key={stage.id}>
						<span aria-hidden="true" className="investigation__stage-mark">
							{state === "done" ? <Check size={14} strokeWidth={2} /> : state === "active" ? <Spinner size={14} /> : <Circle size={10} strokeWidth={1.75} />}
						</span>
						<span>{stage.label}</span>
						<span className="sr-only">{state === "done" ? "done" : state === "active" ? "in progress" : "not started"}</span>
					</li>
				);
			})}
		</ol>
	);
}

function SetupView({ receipt, probeTarget, onProbeTargetChange }) {
	return (
		<div className="investigation__setup">
			<section className="investigation__section">
				<h3 className="section-title">What will happen</h3>
				<p className="section-lede">
					Tracer replays a few safe changed variations of the failing request against your local demo or mock targets. Then it reports only what was
					experimentally verified as the cause. Request secrets stay redacted.
				</p>
				<p className="section-lede">Use mock mode for mutating requests. Unsafe methods are never replayed against real targets.</p>
			</section>
			<section className="investigation__section">
				<h3 className="section-title">Failure predicate</h3>
				<dl className="facts">
					<dt>Predicate</dt>
					<dd>
						<code className="code">{predicateLine(failurePredicateForReceipt(receipt))}</code>
					</dd>
					<dt>Source run</dt>
					<dd>
						<code className="code">{shortId(receipt.executionId)}</code>
					</dd>
				</dl>
				<p className="muted investigation__fine">Derived from this run's recorded failure (assertion, response status, or outcome).</p>
				<Field label="Probe target">
					<Select
						options={[
							{ value: "execution", label: "Replay execution" },
							{ value: "mock", label: "Mock example" },
						]}
						value={probeTarget}
						onChange={(event) => onProbeTargetChange(event.target.value)}
					/>
				</Field>
			</section>
		</div>
	);
}

function Findings({ result, onOpenComparison, onOpenPassport, onOpenDraft, onExportCapsule, exportingCapsule }) {
	const causes = verifiedCauseItems(result);
	const unverified = unverifiedChangeItems(result);
	const comparison = result?.comparison ?? null;
	const boundary = result?.regressionBoundary ?? null;
	const minimization = result?.minimization ?? null;
	const reproducibility = result?.reproducibility ?? null;
	const capsule = result?.reproductionCapsule ?? null;
	const goodId = comparison?.baseExecutionId ?? boundary?.goodExecutionId ?? result?.goodExecutionId ?? null;
	const hasComparison = Boolean(goodId && comparison?.candidateExecutionId);
	const reproBadge = REPRODUCIBILITY[reproducibility?.classification] ?? null;

	return (
		<div className="investigation__findings">
			<Question title="What happened?">
				<p>
					<code className="code">{predicateLine(result?.predicate)}</code>
				</p>
				<p className="section-lede">{sanitizeEvidenceText(result?.summary?.text) || "Summary unavailable."}</p>
			</Question>

			<Question title="What was experimentally verified to cause it?" badge={<Badge tone="info">Verified cause</Badge>}>
				{causes.length === 0 ? (
					<p className="section-lede">
						No change was experimentally verified as the cause. The differences underneath are correlated facts only — listed because they changed, not
						because they were proven to drive the failure.
					</p>
				) : (
					<ul className="rows investigation__evidence" data-testid="recorder-deltas">
						{causes.map((entry, index) => (
							<li className="investigation__row" key={entry.delta?.id ?? index}>
								<div className="investigation__row-head">
									<DeltaValues delta={entry.delta} />
									<Badge tone="info">Verified cause</Badge>
								</div>
								{entry.evidenceSummary && <p className="section-lede">{sanitizeEvidenceText(entry.evidenceSummary)}</p>}
								<dl className="facts investigation__experiment">
									<dt>Change applied</dt>
									<dd>{entry.evidence?.applied?.predicateMatched ? "Failure reproduced" : "Failure did not reproduce"}</dd>
									<dt>Change reverted</dt>
									<dd>
										{entry.evidence?.reverted?.predicateMatched ? "Failure persisted" : "Failure disappeared"}
										{entry.evidence?.reverted?.probeExecutionId && (
											<>
												{" "}
												<span className="muted">probe</span> <code className="code">{shortId(entry.evidence.reverted.probeExecutionId)}</code>
											</>
										)}
									</dd>
								</dl>
							</li>
						))}
					</ul>
				)}
			</Question>

			<Question title="What remains unverified?" badge={<Badge tone="neutral">Unverified differences</Badge>}>
				{unverified.length === 0 ? (
					<p className="muted">Nothing else differed between the runs.</p>
				) : (
					<ul className="rows investigation__evidence" data-testid="recorder-deltas">
						{unverified.map((entry, index) => {
							const kind = classification(entry.label);
							return (
								<li className="investigation__row" key={entry.change?.id ?? index}>
									<div className="investigation__row-head">
										<DeltaValues delta={entry.change} />
										<Badge tone={kind.tone}>{kind.text}</Badge>
									</div>
									<p className="muted">{changeLabel(entry.label)}</p>
									{entry.reason && <p className="section-lede">{sanitizeEvidenceText(entry.reason)}</p>}
								</li>
							);
						})}
					</ul>
				)}
			</Question>

			<Question title="When did it start?">
				<p>{boundaryLine(boundary)}</p>
				{boundary?.caveat && <p className="section-lede">{sanitizeEvidenceText(boundary.caveat)}</p>}
				{boundary?.resolved && (
					<dl className="facts">
						<dt>Last good run</dt>
						<dd>
							<code className="code">{shortId(boundary.goodExecutionId)}</code>
						</dd>
						<dt>First failing run</dt>
						<dd>
							<code className="code">{shortId(boundary.failingExecutionId ?? result?.failingExecutionId)}</code>
						</dd>
					</dl>
				)}
				<p className="muted investigation__fine">The regression boundary is chronological evidence only. It is not proof of cause.</p>
			</Question>

			<Question title="What changed?">
				{comparison?.available && comparison.changes.length > 0 ? (
					<ul className="rows investigation__evidence" data-testid="recorder-deltas">
						{comparison.changes.map((change, index) => (
							<li className="investigation__row" key={`${change.category}:${change.path}:${index}`}>
								<div className="investigation__row-head">
									{change.before?.text !== undefined || change.after?.text !== undefined ? (
										<DeltaValues delta={change} />
									) : (
										<code className="code">{change.path}</code>
									)}
									<Badge tone="neutral">{change.category}</Badge>
								</div>
							</li>
						))}
					</ul>
				) : (
					<p className="muted">
						{comparison?.available ? "No recorded input differed between the two runs." : (comparison?.unavailableReason ?? "Comparison unavailable.")}
					</p>
				)}
				<div className="row row--wrap" data-testid="recorder-actions">
					<Button
						disabled={!hasComparison}
						icon={GitCompareArrows}
						size="sm"
						onClick={() => onOpenComparison(goodId, comparison?.candidateExecutionId ?? result?.failingExecutionId)}
					>
						Open comparison
					</Button>
					<Button icon={ScrollText} size="sm" onClick={() => onOpenPassport(result?.failingExecutionId ?? null)}>
						Open failing passport
					</Button>
				</div>
			</Question>

			<Question title="What is the smallest reproducer?">
				<p>{minimizationLine(minimization)}</p>
				<div className="row row--wrap" data-testid="recorder-actions">
					<Button
						disabled={!minimization?.request}
						icon={FileInput}
						size="sm"
						onClick={() => onOpenDraft({ draft: minimization.request, dirty: true, autoSend: false, autoSave: false })}
					>
						Open minimized draft
					</Button>
				</div>
			</Question>

			<Question title="Does it reproduce reliably?" badge={reproBadge && <Badge tone={reproBadge.tone}>{reproBadge.text}</Badge>}>
				<p>{reproducibilityLine(reproducibility)}</p>
				{reproducibility?.probes?.length > 0 && (
					<div className="table-wrap">
						<table className="table">
							<thead>
								<tr>
									<th scope="col">Probe</th>
									<th scope="col">Outcome</th>
									<th scope="col">Status</th>
									<th scope="col">Failure</th>
									<th scope="col">Execution</th>
								</tr>
							</thead>
							<tbody>
								{reproducibility.probes.map((probe, index) => (
									<tr key={probe.probeExecutionId ?? index}>
										<td className="num">{probe.index ?? index + 1}</td>
										<td>
											<code>{probe.outcome}</code>
										</td>
										<td className="num">{probe.responseStatus ?? "—"}</td>
										<td>{probe.predicateMatched ? "Reproduced" : "Did not reproduce"}</td>
										<td>
											<code>{shortId(probe.probeExecutionId)}</code>
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
			</Question>

			<section className="investigation__question" data-testid="repro-capsule">
				<h3 className="section-title">Export Repro Capsule</h3>
				<p>{capsuleLine(capsule)}</p>
				{capsule?.requiredInputs?.length > 0 && (
					<ul className="investigation__inputs">
						{capsule.requiredInputs.map((input) => (
							<li key={input.name}>
								<code className="code">{input.name}</code>
								<span className="muted"> from {input.source}</span>
							</li>
						))}
					</ul>
				)}
				<p className="muted investigation__fine">Import always opens an unsent, unsaved dirty draft. Nothing is sent or saved automatically.</p>
				<div className="row row--wrap" data-testid="recorder-actions">
					<Button disabled={!capsule?.available} icon={Download} pending={exportingCapsule} size="sm" onClick={onExportCapsule}>
						Export Repro Capsule
					</Button>
					<Button disabled={!capsule?.available || exportingCapsule} icon={FileInput} size="sm" onClick={() => onOpenDraft(null)}>
						Open as draft
					</Button>
				</div>
			</section>
		</div>
	);
}

export function InvestigationDialog({ failingExecutionId, goodExecutionId, onClose, onOpenComparison, onOpenDraft, onOpenPassport, onWhy }) {
	const [probeTarget, setProbeTarget] = useState("execution");
	const [receipt, setReceipt] = useState(null);
	const [job, setJob] = useState(null);
	const [error, setError] = useState(null);
	const [starting, setStarting] = useState(false);
	const [exportingCapsule, setExportingCapsule] = useState(false);
	const pollRef = useRef(null);

	const stopPolling = useCallback(() => {
		if (pollRef.current) window.clearInterval(pollRef.current);
		pollRef.current = null;
	}, []);

	useEffect(() => {
		let cancelled = false;
		(async () => {
			try {
				const record = await executionIntelligenceApi.receipt(failingExecutionId);
				if (!cancelled) setReceipt(record);
			} catch (fetchError) {
				if (!cancelled) setError({ code: fetchError.code, message: investigationErrorMessage(fetchError) });
			}
		})();
		return () => {
			cancelled = true;
		};
	}, [failingExecutionId]);

	useEffect(() => () => stopPolling(), [stopPolling]);

	const handleStart = useCallback(async () => {
		setStarting(true);
		setError(null);
		try {
			const started = await investigationApi.start({
				failingExecutionId,
				...(goodExecutionId ? { goodExecutionId } : {}),
				targetMode: probeTarget === "mock" ? "mock" : "execution",
			});
			setJob(started);
			stopPolling();
			pollRef.current = window.setInterval(async () => {
				try {
					const status = await investigationApi.status(started.investigationId);
					setJob(status);
					if (isTerminalStatus(status.status)) stopPolling();
				} catch (pollError) {
					setError({ code: pollError.code, message: investigationErrorMessage(pollError) });
					stopPolling();
				}
			}, 500);
		} catch (startError) {
			setError({ code: startError.code, message: investigationErrorMessage(startError) });
		} finally {
			setStarting(false);
		}
	}, [failingExecutionId, goodExecutionId, probeTarget, stopPolling]);

	const handleCancel = useCallback(async () => {
		if (!job?.investigationId) return;
		stopPolling();
		try {
			const record = await investigationApi.cancel(job.investigationId);
			setJob(record);
		} catch (cancelError) {
			setError({ code: cancelError.code, message: investigationErrorMessage(cancelError) });
		}
	}, [job, stopPolling]);

	const handleExportCapsule = useCallback(async () => {
		if (!job?.investigationId) return;
		setExportingCapsule(true);
		setError(null);
		try {
			const capsule = await investigationApi.exportCapsule(job.investigationId);
			const url = URL.createObjectURL(new Blob([capsule.text], { type: "text/plain" }));
			const anchor = document.createElement("a");
			anchor.href = url;
			anchor.download = capsule.filename;
			document.body.appendChild(anchor);
			anchor.click();
			anchor.remove();
			URL.revokeObjectURL(url);
		} catch (capsuleError) {
			setError({ code: capsuleError.code, message: investigationErrorMessage(capsuleError) });
		} finally {
			setExportingCapsule(false);
		}
	}, [job]);

	const handleOpenDraft = useCallback(
		async (preset = null) => {
			setError(null);
			try {
				let imported = preset;
				if (!imported) {
					const capsule = await investigationApi.exportCapsule(job.investigationId);
					imported = await executionIntelligenceApi.importCapsule(capsule.text);
				}
				const opened = await onOpenDraft({ ...imported, autoSend: false, autoSave: false, dirty: true });
				if (opened !== false) onClose();
			} catch (draftError) {
				setError({ code: draftError.code, message: investigationErrorMessage(draftError) });
			}
		},
		[job, onOpenDraft, onClose],
	);

	const handleRestart = useCallback(() => {
		setJob(null);
		setError(null);
		stopPolling();
	}, [stopPolling]);

	const banner = investigationStatusBanner(job);
	const terminal = job ? isTerminalStatus(job.status) : false;
	const running = isRunning(job);
	const question = goodExecutionId
		? `Why does run ${shortId(failingExecutionId)} fail, compared with good run ${shortId(goodExecutionId)}?`
		: `Why does run ${shortId(failingExecutionId)} fail?`;

	return (
		<Sheet className="investigation-sheet" label="Investigate failure" size="lg" onClose={onClose}>
			<div className="investigation" data-testid="investigation">
				<DialogHeader
					actions={
						onWhy && (
							<Button icon={HelpCircle} variant="ghost" onClick={() => onWhy(failingExecutionId)}>
								Why?
							</Button>
						)
					}
					title="Investigate failure"
				/>
				<DialogBody>
					<div className="investigation__content" data-testid="recorder-content">
						<div className="investigation__lead">
							<p className="investigation__ask">{question}</p>
							{receipt && (
								<p className="muted">
									Failure predicate <code className="code">{predicateLine(failurePredicateForReceipt(receipt))}</code>
								</p>
							)}
						</div>

						{error && (
							<div data-testid="investigation-error">
								<Notice tone="fail">{error.message}</Notice>
							</div>
						)}
						{banner && (
							<p
								className={`investigation__status investigation__status--${TONE[banner.tone] ?? "neutral"}`}
								data-testid="investigation-status"
								role="status"
							>
								{running && <Spinner size={14} />}
								{banner.text}
							</p>
						)}

						{error && !receipt ? null : !receipt ? (
							<div data-testid="investigation-loading">
								<p className="muted">Loading execution passport…</p>
								<Skeleton label="Loading execution passport" lines={4} />
							</div>
						) : job ? (
							<>
								<StageList job={job} />
								{terminal && job.result && (
									<Findings
										exportingCapsule={exportingCapsule}
										result={job.result}
										onExportCapsule={handleExportCapsule}
										onOpenComparison={onOpenComparison}
										onOpenDraft={handleOpenDraft}
										onOpenPassport={onOpenPassport}
									/>
								)}
							</>
						) : (
							<SetupView probeTarget={probeTarget} receipt={receipt} onProbeTargetChange={setProbeTarget} />
						)}
					</div>
				</DialogBody>
				<DialogFooter>
					<Button onClick={onClose}>Close</Button>
					{!job && receipt && (
						<>
							<Button icon={ScrollText} onClick={() => onOpenPassport(receipt.executionId ?? null)}>
								Open passport
							</Button>
							<Button data-autofocus icon={Play} pending={starting} variant="primary" onClick={handleStart}>
								Start investigation
							</Button>
						</>
					)}
					{running && (
						<Button icon={Square} onClick={handleCancel}>
							Cancel investigation
						</Button>
					)}
					{terminal && (
						<Button icon={RotateCcw} onClick={handleRestart}>
							Start over
						</Button>
					)}
				</DialogFooter>
			</div>
		</Sheet>
	);
}

export default InvestigationDialog;
