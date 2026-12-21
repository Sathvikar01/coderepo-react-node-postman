import { useEffect, useMemo, useRef, useState } from "react";
import { GitCompareArrows, ListChecks, Play, Plus, RotateCcw, ScrollText, SearchCode, Square, X } from "lucide-react";
import {
	Badge,
	Button,
	Checkbox,
	DialogBody,
	DialogFooter,
	DialogHeader,
	EmptyState,
	Field,
	IconButton,
	MethodTag,
	Notice,
	Select,
	Sheet,
	Spinner,
	StatusCode,
	TextInput,
} from "../../shared/ui/index.js";
import { canInvestigateStep } from "../execution-intelligence/investigation-model.js";
import { formatDuration } from "../../shared/utils/format.js";
import { collectionRunApi } from "./collection-run.api.js";
import {
	RUN_LIMITS,
	buildRunInput,
	cleanRunVariables,
	planLimitError,
	plannedRequests,
	previousExecutedStep,
	runProgress,
	selectionLabel,
	stepStatusLabel,
	stepTone,
	stopReasonLine,
} from "./run-view.js";

// run-view tones use the old banner words; map them to the design-system tones.
const TONE = { success: "ok", danger: "fail", warning: "warn", unknown: "neutral" };

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

// The preview list is checkbox-driven: leaving every request selected runs the whole
// collection (or folder); deselecting produces an explicit request selection in the
// same deterministic order the backend plan uses.
function effectiveSelection(baseSelection, planned, excluded) {
	const checked = planned.filter((entry) => !excluded.has(entry.id)).map((entry) => entry.id);
	if (checked.length === planned.length) return baseSelection;
	return { mode: "requests", requestIds: checked };
}

function Checks({ step }) {
	const counts = step.assertions;
	const total = (counts?.passed ?? 0) + (counts?.failed ?? 0) + (counts?.errors ?? 0);
	if (!counts || total === 0) return <span className="muted">None</span>;
	const failing = (counts.failed ?? 0) + (counts.errors ?? 0);
	return (
		<span className="runner__checks num">
			<span>{counts.passed ?? 0} passed</span>
			{failing > 0 && <span className="runner__checks-fail">{failing} failed</span>}
		</span>
	);
}

function StepRow({ canCompare, onCompare, onInvestigate, onOpenPassport, results, step }) {
	const previous = previousExecutedStep(results, step.index);
	return (
		<tr className={`runner__step runner__step--${step.status}`} data-testid="run-step">
			<td className="num muted">
				{step.index + 1}
			</td>
			<td>
				<MethodTag method={step.method} />
			</td>
			<td className="runner__name">
				<span>{step.name}</span>
				{step.iteration > 1 && <span className="runner__meta num">Iteration {step.iteration}</span>}
				{step.failureReason && <span className="runner__reason">{step.failureReason}</span>}
			</td>
			<td>
				<span className="runner__status">
					{step.status === "running" && <Spinner size={12} />}
					<Badge tone={TONE[stepTone(step)] ?? "neutral"}>{stepStatusLabel(step)}</Badge>
					{step.httpStatus != null && <StatusCode status={step.httpStatus} />}
				</span>
			</td>
			<td>
				<Checks step={step} />
			</td>
			<td className="num">{step.durationMs == null ? "—" : formatDuration(step.durationMs)}</td>
			<td>
				{step.executionId && (
					<span className="runner__actions">
						<Button
							aria-label={`Open the execution passport for ${step.name}`}
							icon={ScrollText}
							size="sm"
							variant="ghost"
							onClick={() => onOpenPassport(step.executionId)}
						>
							Passport
						</Button>
						{canCompare && previous && (
							<Button
								aria-label={`Compare ${step.name} with ${previous.name}`}
								icon={GitCompareArrows}
								size="sm"
								variant="ghost"
								onClick={() => onCompare(previous.executionId, step.executionId)}
							>
								Compare
							</Button>
						)}
						{onInvestigate && canInvestigateStep(step) && (
							<Button
								aria-label={`Investigate the failure in ${step.name}`}
								icon={SearchCode}
								size="sm"
								variant="ghost"
								onClick={() => onInvestigate(step.executionId)}
							>
								Investigate failure
							</Button>
						)}
					</span>
				)}
			</td>
		</tr>
	);
}

function Summary({ run }) {
	const summary = run.summary ?? {};
	const passed = summary.outcome === "passed";
	const stopped = stopReasonLine(run.stopReason);
	return (
		<section aria-labelledby="runner-summary-title" className="runner__summary">
			<h3 className="sr-only" id="runner-summary-title">
				Run summary
			</h3>
			<Notice title={passed ? "Run passed" : "Run finished with failures"} tone={passed ? "ok" : "fail"}>
				{stopped || null}
			</Notice>
			<dl className="runner__totals">
				<div>
					<dt>Passed</dt>
					<dd className="num">{summary.passed ?? 0}</dd>
				</div>
				<div>
					<dt>Failed</dt>
					<dd className="num">{summary.failed ?? 0}</dd>
				</div>
				{summary.cancelled > 0 && (
					<div>
						<dt>Cancelled</dt>
						<dd className="num">{summary.cancelled}</dd>
					</div>
				)}
				{summary.skipped > 0 && (
					<div>
						<dt>Skipped</dt>
						<dd className="num">{summary.skipped}</dd>
					</div>
				)}
				<div>
					<dt>Checks passed</dt>
					<dd className="num">{summary.assertions?.passed ?? 0}</dd>
				</div>
				<div>
					<dt>Request time</dt>
					<dd className="num">{formatDuration(summary.durationMs)}</dd>
				</div>
			</dl>
		</section>
	);
}

export function CollectionRunnerDialog({
	activeEnvironmentId = null,
	collection,
	environments = [],
	folderId = null,
	onClose,
	onCompare,
	onInvestigate,
	onOpenPassport,
}) {
	const baseSelection = useMemo(() => (folderId ? { mode: "folder", folderId } : { mode: "collection" }), [folderId]);
	const [excluded, setExcluded] = useState(() => new Set());
	const [environmentId, setEnvironmentId] = useState(() => activeEnvironmentId ?? "");
	const [iterationsText, setIterationsText] = useState("1");
	const [stopOnFailure, setStopOnFailure] = useState(true);
	const [variableRows, setVariableRows] = useState([{ key: "", value: "" }]);
	const [run, setRun] = useState(null);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const pollToken = useRef(0);

	const planned = plannedRequests(collection, baseSelection);
	const selection = effectiveSelection(baseSelection, planned, excluded);
	const selectedCount = planned.length - excluded.size;
	const environment = environments.find((entry) => entry._id === environmentId) ?? null;
	const variables = cleanRunVariables(variableRows);
	// Keep what the user typed; the plan check reports a value that is not a whole number in range.
	const iterations = /^\d+$/.test(iterationsText.trim()) ? Number.parseInt(iterationsText, 10) : Number.NaN;
	const limitError = planned.length === 0 ? "" : planLimitError(iterations, selectedCount);
	const running = run?.status === "running";
	const totalRequests = Number.isInteger(iterations) ? selectedCount * iterations : selectedCount;

	useEffect(() => {
		if (!run || run.status !== "running") return undefined;
		const token = (pollToken.current += 1);
		let timer = null;
		const poll = async () => {
			try {
				const fresh = await collectionRunApi.get(run.runId);
				if (pollToken.current !== token) return;
				setRun(fresh);
				if (fresh.status === "running") timer = setTimeout(poll, 650);
			} catch (caught) {
				if (pollToken.current === token) setError(caught.message);
			}
		};
		timer = setTimeout(poll, 650);
		return () => clearTimeout(timer);
	}, [run]);

	const act = async (action) => {
		setBusy(true);
		setError("");
		try {
			setRun(await action());
		} catch (caught) {
			setError(caught.message);
		} finally {
			setBusy(false);
		}
	};

	const start = () =>
		act(() =>
			collectionRunApi.start(buildRunInput({ collection, selection, environment, iterations, stopOnFailure, variables: variables.variables })),
		);
	const cancelRun = () => act(() => collectionRunApi.cancel(run.runId));
	const rerun = () => act(() => collectionRunApi.rerun(run.runId));

	const toggleRequest = (requestId) =>
		setExcluded((current) => {
			const next = new Set(current);
			if (next.has(requestId)) next.delete(requestId);
			else next.add(requestId);
			return next;
		});
	const setAll = (checked) => setExcluded(checked ? new Set() : new Set(planned.map((entry) => entry.id)));

	const updateVariable = (index, patch) =>
		setVariableRows((current) => current.map((item, position) => (position === index ? { ...item, ...patch } : item)));

	const progress = runProgress(run);
	const finished = Boolean(run) && !running;
	const canStart = !busy && !limitError && variables.ok && selectedCount > 0;

	return (
		<Sheet className="runner-sheet" label="Collection runner" size="xl" onClose={onClose}>
			<div className="runner" data-testid="collection-runner">
				<DialogHeader
					description={
						run
							? "Every request runs as a normal execution with its own history entry and Execution Passport."
							: "Choose what to run, then start the run."
					}
					icon={ListChecks}
					meta={<span className="muted">{selectionLabel(selection, collection)}</span>}
					title={`Run ${collection.name}`}
				/>
				<DialogBody>
					<div className="runner__content" data-testid="recorder-content">
						{error && <Notice tone="fail">{error} Try again, or close the runner and check the collection.</Notice>}

						{!run ? (
							<>
								<section aria-labelledby="runner-plan-title" className="runner__section">
									<div className="row row--between row--wrap">
										<h3 className="section-title" id="runner-plan-title">
											Requests
										</h3>
										{planned.length > 0 && (
											<span className="row">
												<span className="muted num">
													{selectedCount} of {planned.length} selected
												</span>
												<Button size="sm" variant="ghost" onClick={() => setAll(excluded.size > 0)}>
													{excluded.size > 0 ? "Select all" : "Clear all"}
												</Button>
											</span>
										)}
									</div>
									{planned.length === 0 ? (
										<EmptyState icon={ListChecks} size="sm" title="This selection has no requests.">
											Close the runner, add a request to this collection, then run it again.
										</EmptyState>
									) : (
										<>
											<p className="section-lede">Requests run in this order. Clear a request to leave it out of this run.</p>
											<ol className="rows runner__plan">
												{planned.map((entry) => (
													<li key={entry.id}>
														<Checkbox
															checked={!excluded.has(entry.id)}
															disabled={busy}
															label={
																<span className="runner__plan-item">
																	<MethodTag method={entry.method} />
																	<span>{entry.name}</span>
																</span>
															}
															onChange={() => toggleRequest(entry.id)}
														/>
													</li>
												))}
											</ol>
										</>
									)}
								</section>

								<section aria-labelledby="runner-options-title" className="runner__section">
									<h3 className="section-title" id="runner-options-title">
										Options
									</h3>
									<div className="runner__options">
										<Field label="Environment">
											<Select value={environmentId} onChange={(event) => setEnvironmentId(event.target.value)}>
												<option value="">No environment</option>
												{environments.map((entry) => (
													<option key={entry._id} value={entry._id}>
														{entry.name}
													</option>
												))}
											</Select>
										</Field>
										<Field
											error={limitError && /^Iterations/.test(limitError) ? limitError : null}
											hint={`Run the list 1 to ${RUN_LIMITS.iterationsPerRun} times.`}
											label="Iterations"
										>
											<TextInput
												inputMode="numeric"
												max={RUN_LIMITS.iterationsPerRun}
												min={1}
												type="number"
												value={iterationsText}
												onChange={(event) => setIterationsText(event.target.value)}
											/>
										</Field>
									</div>
									<Checkbox
										checked={stopOnFailure}
										description="Requests after the failure are skipped."
										label="Stop the run at the first failure"
										onChange={(event) => setStopOnFailure(event.target.checked)}
									/>
								</section>

								<section aria-labelledby="runner-variables-title" className="runner__section">
									<h3 className="section-title" id="runner-variables-title">
										Initial run variables <span className="muted runner__optional">Optional</span>
									</h3>
									<p className="section-lede">
										Starting values for this run only. They never change saved environments. Secret references are not accepted here.
									</p>
									{variableRows.length > 0 && (
										<ul className="runner__variables">
											{variableRows.map((row, index) => (
												<li className="runner__variable" key={`run-variable-${index}`}>
													<TextInput
														aria-label={`Run variable name ${index + 1}`}
														code
														placeholder="name"
														value={row.key}
														onChange={(event) => updateVariable(index, { key: event.target.value })}
													/>
													<TextInput
														aria-label={`Run variable value ${index + 1}`}
														code
														placeholder="value"
														value={row.value}
														onChange={(event) => updateVariable(index, { value: event.target.value })}
													/>
													<IconButton
														icon={X}
														label={`Remove run variable ${index + 1}`}
														onClick={() => setVariableRows((current) => current.filter((_, position) => position !== index))}
													/>
												</li>
											))}
										</ul>
									)}
									<div>
										<Button
											icon={Plus}
											size="sm"
											variant="ghost"
											onClick={() => setVariableRows((current) => [...current, { key: "", value: "" }])}
										>
											Add variable
										</Button>
									</div>
									{!variables.ok && <Notice tone="fail">{variables.error} Fix the name, then start the run.</Notice>}
								</section>

								{limitError && !/^Iterations/.test(limitError) && <Notice tone="warn">{limitError} Change the selection to start the run.</Notice>}
							</>
						) : (
							<>
								<section aria-labelledby="runner-progress-title" className="runner__section">
									<h3 className="section-title" id="runner-progress-title">
										{finished ? "Run summary" : "Run progress"}
									</h3>
									{running && (
										<p className="runner__live" role="status">
											<Spinner size={14} />
											<span className="num">
												Step {Math.min(progress.completed + 1, progress.total)} of {progress.total}
											</span>
											{progress.current && <span className="muted">{progress.current.name}</span>}
										</p>
									)}
									<div
										aria-label="Run progress"
										aria-valuemax={progress.total}
										aria-valuemin={0}
										aria-valuenow={progress.completed}
										className="runner__bar"
										role="progressbar"
									>
										<span style={{ transform: `scaleX(${progress.percent / 100})` }} />
									</div>
									{finished && <Summary run={run} />}
								</section>

								<section aria-labelledby="runner-steps-title" className="runner__section">
									<h3 className="section-title" id="runner-steps-title">
										Requests
									</h3>
									<div className="table-wrap">
										<table className="table runner__table">
											<thead>
												<tr>
													<th scope="col">
														<span className="sr-only">Order</span>#
													</th>
													<th scope="col">Method</th>
													<th scope="col">Request</th>
													<th scope="col">Result</th>
													<th scope="col">Checks</th>
													<th scope="col">Time</th>
													<th scope="col">
														<span className="sr-only">Actions</span>
													</th>
												</tr>
											</thead>
											<tbody>
												{run.results.map((step) => (
													<StepRow
														canCompare={finished}
														key={`${step.index}-${step.requestId}`}
														onCompare={onCompare}
														onInvestigate={onInvestigate}
														onOpenPassport={onOpenPassport}
														results={run.results}
														step={step}
													/>
												))}
											</tbody>
										</table>
									</div>
									<p className="muted runner__fine">
										Passport opens the execution evidence. Compare uses the previous executed request as the base and this request as the candidate.
									</p>
								</section>
							</>
						)}
					</div>
				</DialogBody>
				<DialogFooter>
					{!run ? (
						<>
							<Button onClick={onClose}>Cancel</Button>
							<Button disabled={!canStart} icon={Play} pending={busy} variant="primary" onClick={start}>
								{`Run ${plural(totalRequests, "request")}`}
							</Button>
						</>
					) : (
						<>
							<Button onClick={onClose}>Close</Button>
							{running ? (
								<Button disabled={busy} icon={Square} onClick={cancelRun}>
									Cancel run
								</Button>
							) : (
								<Button icon={RotateCcw} pending={busy} variant="primary" onClick={rerun}>
									Run again
								</Button>
							)}
						</>
					)}
				</DialogFooter>
			</div>
		</Sheet>
	);
}
