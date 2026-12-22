import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, GitCompareArrows, ListChecks, Play, Plus, RotateCcw, ScrollText, SearchCode, Square, X } from "lucide-react";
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
import { formatBytes, formatDuration } from "../../shared/utils/format.js";
import { collectionRunApi } from "./collection-run.api.js";
import { DATA_LIMITS, iterationLabel, parseDataFile, shownValue } from "./data-file.js";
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

const PREVIEW_ROWS = 5;

/** Chooses a CSV or JSON file, and shows what each iteration will get. */
function DataFile({ disabled, file, onChange }) {
	const inputReference = useRef(null);
	const [error, setError] = useState("");
	const [over, setOver] = useState(false);

	const read = async (chosen) => {
		if (!chosen) return;
		setError("");
		if (chosen.size > DATA_LIMITS.fileBytes) return setError(`${chosen.name} is ${formatBytes(chosen.size)}. A data file can have at most 1 MB.`);
		try {
			const parsed = parseDataFile(await chosen.text());
			if (!parsed.ok) return setError(`${chosen.name}: ${parsed.error}`);
			onChange({ name: chosen.name, ...parsed });
		} catch {
			setError("Tracer could not open this file. Choose it again.");
		}
	};

	return (
		<div
			className="runner__data"
			data-over={over || undefined}
			onDragLeave={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) setOver(false);
			}}
			onDragOver={(event) => {
				if (disabled || ![...event.dataTransfer.types].includes("Files")) return;
				event.preventDefault();
				setOver(true);
			}}
			onDrop={(event) => {
				if (disabled || event.dataTransfer.files.length === 0) return;
				event.preventDefault();
				setOver(false);
				read(event.dataTransfer.files[0]);
			}}
		>
			<div className="runner__data-head">
				<p>
					<strong>{file ? file.name : "Data file"}</strong>
					<span>
						{file
							? `${plural(file.rows.length, "row")}, ${plural(file.columns.length, "column")}. The requests run once for each row.`
							: "Use a CSV or JSON file to run the requests once for each row. Each column is a variable."}
					</span>
				</p>
				<span className="row">
					<Button disabled={disabled} icon={file ? null : FileUp} size="sm" onClick={() => inputReference.current?.click()}>
						{file ? "Replace" : "Choose file"}
					</Button>
					{file && <IconButton disabled={disabled} icon={X} label="Remove the data file" size="sm" onClick={() => onChange(null)} />}
				</span>
				<input
					accept=".csv,.tsv,.txt,.json,text/csv,application/json"
					aria-label="Data file"
					hidden
					ref={inputReference}
					type="file"
					onChange={(event) => {
						read(event.target.files?.[0]);
						event.target.value = "";
					}}
				/>
			</div>
			{error && <Notice tone="fail">{error}</Notice>}
			{file && (
				<>
					<div className="table-wrap" tabIndex={0}>
						<table className="table runner__data-table">
							<caption className="sr-only">First rows of the data file</caption>
							<thead>
								<tr>
									<th scope="col">Row</th>
									{file.columns.map((column) => (
										<th key={column} scope="col">
											<code>{`{{${column}}}`}</code>
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{file.rows.slice(0, PREVIEW_ROWS).map((row, index) => (
									<tr key={index}>
										<td className="num muted">{index + 1}</td>
										{file.columns.map((column) => (
											<td className={row[column] === "" ? "muted" : undefined} key={column}>
												{shownValue(column, row[column])}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
					{(file.rows.length > PREVIEW_ROWS || file.renamed.length > 0) && (
						<p className="muted runner__fine">
							{file.rows.length > PREVIEW_ROWS && `And ${plural(file.rows.length - PREVIEW_ROWS, "more row")}. `}
							{file.renamed.length > 0 && `Renamed for use as variables: ${file.renamed.join(", ")}.`}
						</p>
					)}
				</>
			)}
		</div>
	);
}

function StepRow({ canCompare, data, onCompare, onInvestigate, onOpenPassport, results, step }) {
	const previous = previousExecutedStep(results, step.index);
	return (
		<tr className={`runner__step runner__step--${step.status}`} data-testid="run-step">
			<td className="num muted">
				{step.index + 1}
			</td>
			<td>
				<MethodTag method={step.method} short />
			</td>
			<td className="runner__name">
				<span>{step.name}</span>
				{(data || step.iteration > 1) && <span className="runner__meta num">{iterationLabel(data, step.iteration)}</span>}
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
	const [dataFile, setDataFile] = useState(null);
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
	const typedIterations = /^\d+$/.test(iterationsText.trim()) ? Number.parseInt(iterationsText, 10) : Number.NaN;
	const iterations = dataFile ? dataFile.rows.length : typedIterations;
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
			collectionRunApi.start(
				buildRunInput({ collection, selection, environment, iterations, stopOnFailure, variables: variables.variables, data: dataFile?.rows }),
			),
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
																	<MethodTag method={entry.method} short />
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
											hint={dataFile ? "The data file sets this: one iteration for each row." : `Run the list 1 to ${RUN_LIMITS.iterationsPerRun} times.`}
											label="Iterations"
										>
											<TextInput
												disabled={Boolean(dataFile)}
												inputMode="numeric"
												max={RUN_LIMITS.iterationsPerRun}
												min={1}
												type="number"
												value={dataFile ? String(dataFile.rows.length) : iterationsText}
												onChange={(event) => setIterationsText(event.target.value)}
											/>
										</Field>
									</div>
									<DataFile disabled={busy} file={dataFile} onChange={setDataFile} />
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

								{limitError && !/^Iterations/.test(limitError) && <Notice tone="warn">{limitError} {dataFile ? "Use fewer rows or fewer requests." : "Change the selection to start the run."}</Notice>}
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
													data={dataFile}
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
