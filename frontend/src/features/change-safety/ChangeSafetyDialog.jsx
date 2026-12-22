import { useEffect, useId, useState } from "react";
import { Check, ChevronDown, FileCheck2, GitCompareArrows, Play, ShieldCheck } from "lucide-react";
import {
	Badge,
	Button,
	Checkbox,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	Notice,
	Select,
	Sheet,
	Spinner,
	Verdict,
} from "../../shared/ui/index.js";
import { versionsApi } from "../versions/versions.api.js";
import { changeSafetyApi } from "./change-safety.api.js";

// Change safety surface.
//
// Presentation only. Impact, drift, rehearsal, contract, verification and proof
// are computed by the backend. The step states below only show workflow
// progress; the verification verdict is the backend proof state, shown as given.

function countOf(value) {
	return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function plural(count, word) {
	return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function impactLabel(result, index) {
	const change = result?.change ?? {};
	const target = change.requestId || change.key || change.folderId || change.collectionId || change.field || "workspace";
	const category = String(change.category || change.kind || change.type || "change").replaceAll("_", " ").toLowerCase();
	return `${index + 1}. ${category} in ${target}`;
}

const STEP_STATE = {
	done: { label: "Done", tone: "ok" },
	current: { label: "Next", tone: "info" },
	attention: { label: "Check", tone: "warn" },
	blocked: { label: "Needs action", tone: "warn" },
	waiting: { label: "Not started", tone: "neutral" },
};

function Step({ id, index, title, state, summary, open, onToggle, children }) {
	const baseId = useId();
	const panelId = `${baseId}-panel`;
	const meta = STEP_STATE[state] ?? STEP_STATE.waiting;
	return (
		<li className={`csafe__step csafe__step--${state}`} data-state={state} data-step={id} data-testid="change-safety-step">
			<span aria-hidden="true" className="csafe__marker">
				{state === "done" ? <Check size={14} strokeWidth={2} /> : <span className="num">{index}</span>}
			</span>
			<div className="csafe__step-body">
				<button aria-controls={panelId} aria-expanded={open} className="csafe__step-head" onClick={onToggle} type="button">
					<span className="csafe__step-text">
						<span className="csafe__step-title">{title}</span>
						<span className="csafe__step-summary">{summary}</span>
					</span>
					<Badge tone={meta.tone}>{meta.label}</Badge>
					<ChevronDown aria-hidden="true" className="csafe__chevron" size={16} strokeWidth={1.75} />
				</button>
				{open && (
					<div className="csafe__step-panel" id={panelId}>
						{children}
					</div>
				)}
			</div>
		</li>
	);
}

export function ChangeSafetyDialog({
	activeCollectionId,
	activeEnvironmentId,
	canExecute,
	collections,
	environments,
	onClose,
	onProofGenerated,
}) {
	const initialCollectionId = activeCollectionId || collections[0]?._id || "";
	const initialSource = activeEnvironmentId || environments[0]?._id || "";
	const initialTarget = environments.find((item) => item._id !== initialSource)?._id || "";

	const [collectionId, setCollectionId] = useState(initialCollectionId);
	const [sourceEnvironmentId, setSourceEnvironmentId] = useState(initialSource);
	const [targetEnvironmentId, setTargetEnvironmentId] = useState(initialTarget);
	const [versions, setVersions] = useState([]);
	const [baselineRevision, setBaselineRevision] = useState("");
	const [changeIndex, setChangeIndex] = useState(0);
	const [allowMutating, setAllowMutating] = useState(false);
	const [analysis, setAnalysis] = useState(null);
	const [result, setResult] = useState(null);
	const [busy, setBusy] = useState("");
	const [error, setError] = useState("");
	const [contractNotice, setContractNotice] = useState("");
	// null = follow the workflow (open the current step). A step id = the user chose it.
	const [openStep, setOpenStep] = useState(null);

	const currentCollection = collections.find((item) => item._id === collectionId) ?? null;
	const currentRevision = Number(currentCollection?.revision ?? 0);

	useEffect(() => {
		let active = true;
		setVersions([]);
		setBaselineRevision("");
		setAnalysis(null);
		setResult(null);
		setError("");
		setContractNotice("");
		setOpenStep(null);
		if (!collectionId)
			return () => {
				active = false;
			};
		versionsApi.collection
			.list(collectionId)
			.then((rows) => {
				if (!active) return;
				const sorted = [...(rows ?? [])].sort((a, b) => Number(b.revision) - Number(a.revision));
				setVersions(sorted);
				const previous = sorted.find((entry) => Number(entry.revision) < currentRevision) ?? sorted[sorted.length - 1] ?? null;
				if (previous) setBaselineRevision(String(previous.revision));
			})
			.catch((caught) => {
				if (active) setError(caught.message);
			});
		return () => {
			active = false;
		};
	}, [collectionId, currentRevision]);

	useEffect(() => {
		if (!sourceEnvironmentId) return;
		if (targetEnvironmentId && targetEnvironmentId !== sourceEnvironmentId) return;
		setTargetEnvironmentId(environments.find((item) => item._id !== sourceEnvironmentId)?._id || "");
	}, [sourceEnvironmentId, targetEnvironmentId, environments]);

	const clearResults = () => {
		setAnalysis(null);
		setResult(null);
		setOpenStep(null);
	};

	const collectionOptions = collections.map((item) => ({ value: item._id, label: `${item.name} (v${item.revision})` }));
	const sourceOptions = environments.map((item) => ({ value: item._id, label: item.name }));
	const targetOptions = environments
		.filter((item) => item._id !== sourceEnvironmentId)
		.map((item) => ({ value: item._id, label: item.name }));
	const baselineOptions = versions.map((item) => ({
		value: String(item.revision),
		label: `v${item.revision}${Number(item.revision) === currentRevision ? " (current)" : item.actorName ? ` by ${item.actorName}` : " (saved version)"}`,
	}));
	// Option text stays the bare environment name; the revision shows in the field hint.
	const environmentRevision = (id) => {
		const revision = environments.find((item) => item._id === id)?.revision;
		return revision == null ? "" : ` Revision v${revision}.`;
	};
	const changeOptions = (analysis?.impactDiff?.changes ?? []).map((item, index) => ({
		value: String(index),
		label: impactLabel(item, index),
	}));

	const payload = () => ({
		collectionId,
		baselineRevision: Number(baselineRevision),
		sourceEnvironmentId,
		targetEnvironmentId,
		changeIndex,
		allowMutating,
	});

	const validSelection =
		Boolean(collectionId && baselineRevision && sourceEnvironmentId && targetEnvironmentId) &&
		sourceEnvironmentId !== targetEnvironmentId;

	const analyze = async (nextChangeIndex = changeIndex) => {
		if (!validSelection) return;
		setBusy("analyze");
		setError("");
		setResult(null);
		try {
			const next = await changeSafetyApi.analyze({ ...payload(), changeIndex: nextChangeIndex });
			setAnalysis(next);
			setChangeIndex(next.selection?.changeIndex ?? nextChangeIndex);
			setOpenStep(null);
		} catch (caught) {
			setError(caught.message);
		} finally {
			setBusy("");
		}
	};

	const generateContracts = async () => {
		if (!analysis || !canExecute) return;
		setBusy("contracts");
		setError("");
		setContractNotice("");
		try {
			const next = await changeSafetyApi.generateContracts(payload());
			setAnalysis(next.analysis);
			setResult(null);
			const generated = next.generated?.length ?? 0;
			const skipped = next.skipped?.length ?? 0;
			setContractNotice(
				generated > 0
					? `Generated and published ${plural(generated, "contract")} from source environment responses.${skipped ? ` ${plural(skipped, "current contract")} stayed unchanged.` : ""}`
					: "All affected requests already have a current published contract.",
			);
			// Keep the Contract step open so the result notice stays visible.
			setOpenStep("contract");
		} catch (caught) {
			setError(caught.message);
		} finally {
			setBusy("");
		}
	};

	const run = async () => {
		if (!analysis?.canRun || !canExecute) return;
		setBusy("run");
		setError("");
		try {
			const next = await changeSafetyApi.run(payload());
			setResult(next);
			setAnalysis(next);
			setOpenStep(null);
		} catch (caught) {
			setError(caught.message);
		} finally {
			setBusy("");
		}
	};

	const impact = analysis?.selectedImpact;
	const direct = countOf(impact?.summary?.directRequests);
	const indirect = countOf(impact?.summary?.indirectRequests);
	const unknownRefs = countOf(impact?.summary?.unknownReferences);
	const driftCount = countOf(analysis?.drift?.summary?.total);
	const executable = countOf(analysis?.plan?.summary?.executable);
	const contractPublished = countOf(analysis?.contracts?.published);
	const contractMissing = countOf(analysis?.contracts?.missing);
	const contractStale = countOf(analysis?.contracts?.stale);
	const contractCurrent = countOf(analysis?.contracts?.boundToCurrent) + countOf(analysis?.contracts?.unbound);
	const proof = result?.proof ?? null;
	// Before a proof exists there is no backend verdict to show.
	const proofState = proof?.state ?? "Not generated";
	const runState = result?.rehearsal?.run?.runState ?? result?.rehearsal?.run?.state ?? null;
	const executedCount = countOf(result?.rehearsal?.executedStepIds?.length);
	const changes = analysis?.impactDiff?.changes ?? [];
	const blockers = analysis?.blockers ?? [];
	const snapshot = analysis?.snapshot ?? null;
	const snapshotDiff = analysis?.snapshotDiff ?? null;
	const selection = analysis?.selection ?? null;
	const mutationBlocked = blockers.some((item) => item.code === "NO_EXECUTABLE_REHEARSAL") && !allowMutating;
	const targetName = environments.find((item) => item._id === targetEnvironmentId)?.name ?? "the target environment";
	const needsContracts = contractMissing > 0 || contractStale > 0;

	const has = Boolean(analysis);
	const states = {
		edit: has ? "done" : "current",
		snapshot: !has ? "waiting" : snapshot ? "done" : "attention",
		impact: !has ? "waiting" : impact ? "done" : "attention",
		drift: !has ? "waiting" : driftCount > 0 ? "attention" : "done",
		rehearse: !has ? "waiting" : result ? "done" : analysis.canRun ? "current" : "blocked",
		contract: !has ? "waiting" : needsContracts ? "attention" : "done",
		verify: result ? "done" : "waiting",
		proof: proof ? "done" : "waiting",
	};
	const order = ["edit", "snapshot", "impact", "drift", "rehearse", "contract", "verify", "proof"];
	// Missing or stale contracts open the Contract step (with its generate action),
	// unless the rehearsal itself is blocked and needs action first.
	const autoStep = proof
		? "proof"
		: has && needsContracts && states.rehearse !== "blocked"
			? "contract"
			: (order.find((key) => states[key] === "current" || states[key] === "blocked") ?? "edit");
	const expanded = openStep ?? autoStep;
	const toggle = (key) => () => setOpenStep(expanded === key ? "" : key);

	const primary = proof ? (
		<>
			<Button disabled={!analysis?.canRun || !canExecute || Boolean(busy)} icon={Play} onClick={run} pending={busy === "run"}>
				Run again
			</Button>
			<Button icon={ShieldCheck} onClick={() => onProofGenerated?.(proof)} variant="primary">
				Open verification proof
			</Button>
		</>
	) : has ? (
		<Button disabled={!analysis.canRun || !canExecute || Boolean(busy)} icon={Play} onClick={run} pending={busy === "run"} variant="primary">
			Run rehearsal
		</Button>
	) : (
		<Button disabled={!validSelection || Boolean(busy)} icon={GitCompareArrows} onClick={() => analyze()} pending={busy === "analyze"} variant="primary">
			Analyze change
		</Button>
	);

	const busyText = {
		analyze: "Analyzing the saved change…",
		contracts: "Generating contracts…",
		run: "Rehearsing and verifying…",
	}[busy];

	return (
		<Sheet label="Change safety" onClose={onClose} size="lg">
			<div className="csafe" data-testid="change-safety">
				<DialogHeader
					description="Check that a saved change is safe before it reaches another environment."
					icon={ShieldCheck}
					title="Change safety"
				/>
				<DialogBody>
					<div className="stack" style={{ "--gap": "var(--space-5)" }}>
						{proof && (
							<div className="csafe__headline" role="status">
								<Verdict size="lg" state={proofState} />
								<p className="csafe__headline-text">
									Tracer finished the check for {selection?.collectionName ?? currentCollection?.name ?? "this collection"} in{" "}
									{selection?.targetEnvironmentName ?? targetName}. Open the proof to see the evidence.
								</p>
							</div>
						)}

						{error && (
							<div data-testid="surface-error">
								<Notice tone="fail">{error}</Notice>
							</div>
						)}
						{!canExecute && (
							<Notice tone="neutral">You can analyze this change. Your workspace role cannot run a rehearsal.</Notice>
						)}

						<ol aria-label="Change safety steps" className="csafe__steps">
							<Step
								id="edit"
								index={1}
								onToggle={toggle("edit")}
								open={expanded === "edit"}
								state={states.edit}
								summary={
									has
										? `${selection?.collectionName ?? currentCollection?.name ?? "Collection"} from v${selection?.baselineRevision ?? baselineRevision} to v${selection?.currentRevision ?? currentRevision}`
										: "Choose the saved change and the two environments."
								}
								title="Edit"
							>
								<div className="csafe__form">
									<Field label="Collection">
										<Select
											onChange={(event) => setCollectionId(event.target.value)}
											options={collectionOptions.length ? collectionOptions : [{ value: "", label: "No collections" }]}
											value={collectionId}
										/>
									</Field>
									<Field hint="The saved version to compare with the current revision." label="Baseline revision">
										<Select
											disabled={versions.length === 0}
											onChange={(event) => {
												setBaselineRevision(event.target.value);
												clearResults();
											}}
											options={baselineOptions.length ? baselineOptions : [{ value: "", label: "No saved versions" }]}
											value={baselineRevision}
										/>
									</Field>
									<Field hint={`Tracer reads current responses here.${environmentRevision(sourceEnvironmentId)}`} label="Source environment">
										<Select
											onChange={(event) => {
												setSourceEnvironmentId(event.target.value);
												clearResults();
											}}
											options={sourceOptions.length ? sourceOptions : [{ value: "", label: "No environments" }]}
											value={sourceEnvironmentId}
										/>
									</Field>
									<Field hint={`Tracer rehearses the change here.${environmentRevision(targetEnvironmentId)}`} label="Target environment">
										<Select
											disabled={targetOptions.length === 0}
											onChange={(event) => {
												setTargetEnvironmentId(event.target.value);
												clearResults();
											}}
											options={targetOptions.length ? targetOptions : [{ value: "", label: "No other environment" }]}
											value={targetEnvironmentId}
										/>
									</Field>
								</div>
								{changes.length > 1 && (
									<Field hint="Tracer rehearses one detected change at a time, with its own evidence." label="Change to verify">
										<Select
											disabled={Boolean(busy)}
											onChange={(event) => {
												const nextIndex = Number(event.target.value);
												setChangeIndex(nextIndex);
												analyze(nextIndex);
											}}
											options={changeOptions}
											value={String(changeIndex)}
										/>
									</Field>
								)}
								<div className="csafe__mutation" data-testid="change-safety-mutation">
									<Checkbox
										checked={allowMutating}
										description="The rehearsal can then send POST, PUT, PATCH and DELETE requests to the target environment. These can create, change or delete real data. Turn this on only for a target you can safely change."
										label="Allow mutating requests in this rehearsal"
										onChange={(event) => {
											setAllowMutating(event.target.checked);
											clearResults();
										}}
									/>
								</div>
								{has && (
									<div>
										<Button disabled={!validSelection || Boolean(busy)} icon={GitCompareArrows} onClick={() => analyze()} pending={busy === "analyze"} size="sm">
											Analyze again
										</Button>
									</div>
								)}
							</Step>

							<Step
								id="snapshot"
								index={2}
								onToggle={toggle("snapshot")}
								open={expanded === "snapshot"}
								state={states.snapshot}
								summary={
									!has
										? "Tracer records the current saved state."
										: snapshotDiff
											? `${plural(countOf(snapshotDiff.changedCount), "changed path")} since the baseline`
											: "Snapshot recorded"
								}
								title="Snapshot"
							>
								{snapshot ? (
									<>
										<dl className="facts">
											<dt>Snapshot ID</dt>
											<dd className="code">{snapshot.snapshotId ?? "Not recorded"}</dd>
											<dt>Fingerprint</dt>
											<dd className="code">{snapshot.snapshotFingerprint ?? "Not recorded"}</dd>
										</dl>
										{snapshotDiff?.changedPaths?.length > 0 && (
											<ul className="csafe__paths">
												{snapshotDiff.changedPaths.map((path) => (
													<li className="code" key={path}>
														{path}
													</li>
												))}
											</ul>
										)}
										{snapshotDiff?.truncated && <p className="muted">More paths changed than are shown.</p>}
									</>
								) : (
									<p className="muted">Analyze the change to record a snapshot.</p>
								)}
							</Step>

							<Step
								id="impact"
								index={3}
								onToggle={toggle("impact")}
								open={expanded === "impact"}
								state={states.impact}
								summary={
									!has
										? "Tracer finds the requests this change affects."
										: impact
											? `${plural(direct + indirect, "affected request")}`
											: "No change found between these revisions."
								}
								title="Impact"
							>
								{impact ? (
									<dl className="facts">
										<dt>Direct</dt>
										<dd className="num">{direct}</dd>
										<dt>Indirect</dt>
										<dd className="num">{indirect}</dd>
										<dt>Unknown references</dt>
										<dd className="num">{unknownRefs}</dd>
									</dl>
								) : (
									<p className="muted">{has ? "Choose two different saved revisions to find impact." : "Analyze the change to find impact."}</p>
								)}
							</Step>

							<Step
								id="drift"
								index={4}
								onToggle={toggle("drift")}
								open={expanded === "drift"}
								state={states.drift}
								summary={!has ? "Tracer compares the source and target environments." : plural(driftCount, "drift finding")}
								title="Drift"
							>
								{has ? (
									<p className="muted">
										{analysis.drift?.identical
											? "The source and target environments resolve to the same effective values."
											: `Tracer found ${plural(driftCount, "difference")} between the effective source and target environments.`}
									</p>
								) : (
									<p className="muted">Analyze the change to compare environments.</p>
								)}
							</Step>

							<Step
								id="rehearse"
								index={5}
								onToggle={toggle("rehearse")}
								open={expanded === "rehearse"}
								state={states.rehearse}
								summary={
									!has
										? "Tracer sends the affected requests to the target environment."
										: result
											? `${runState ?? "Run finished"}, ${plural(executedCount, "step")} executed`
											: `${plural(executable, "executable request")} planned`
								}
								title="Rehearse"
							>
								{has ? (
									<div className="stack">
										{allowMutating && (
											<Notice tone="warn" title="Mutating requests are allowed">
												This rehearsal can change data in {targetName}.
											</Notice>
										)}
										{blockers.length > 0 && (
											<ul aria-label="Rehearsal blockers" className="rows csafe__blockers">
												{blockers.map((item) => (
													<li className="csafe__blocker" key={item.code}>
														<span className="code">{item.code}</span>
														<span>{item.message}</span>
													</li>
												))}
											</ul>
										)}
										{mutationBlocked && (
											<p className="muted">
												If the affected request is meant to change data, allow mutating requests in the Edit step and analyze again.
											</p>
										)}
										{result ? (
											<dl className="facts">
												<dt>Run state</dt>
												<dd>{runState ?? "Not recorded"}</dd>
												<dt>Steps executed</dt>
												<dd className="num">{executedCount}</dd>
											</dl>
										) : (
											blockers.length === 0 && (
												<p className="muted">
													{canExecute
														? "Run the rehearsal to verify the change and get a proof."
														: "Your workspace role cannot run a rehearsal."}
												</p>
											)
										)}
									</div>
								) : (
									<p className="muted">Analyze the change to plan a rehearsal.</p>
								)}
							</Step>

							<Step
								id="contract"
								index={6}
								onToggle={toggle("contract")}
								open={expanded === "contract"}
								state={states.contract}
								summary={
									!has
										? "Tracer compares responses with published contracts."
										: needsContracts
											? `${contractMissing} missing, ${contractStale} out of date`
											: `${plural(contractCurrent, "current contract")}`
								}
								title="Contract"
							>
								{has ? (
									<div className="stack">
										<dl className="facts">
											<dt>Current</dt>
											<dd className="num">{contractCurrent}</dd>
											<dt>Published</dt>
											<dd className="num">{contractPublished}</dd>
											<dt>Missing</dt>
											<dd className="num">{contractMissing}</dd>
											<dt>Out of date</dt>
											<dd className="num">{contractStale}</dd>
										</dl>
										<p className="muted">Tracer infers contracts only from a real source environment response.</p>
										{contractNotice && (
											<p className="csafe__status" role="status">
												{contractNotice}
											</p>
										)}
										{needsContracts && (
											<div>
												<Button
													disabled={!canExecute || Boolean(busy)}
													icon={FileCheck2}
													onClick={generateContracts}
													pending={busy === "contracts"}
													size="sm"
												>
													Generate contracts from source
												</Button>
											</div>
										)}
									</div>
								) : (
									<p className="muted">Analyze the change to check contracts.</p>
								)}
							</Step>

							<Step
								id="verify"
								index={7}
								onToggle={toggle("verify")}
								open={expanded === "verify"}
								state={states.verify}
								summary={result ? `Verification state ${proofState}` : "Tracer decides the verification state."}
								title="Verify"
							>
								{result ? (
									<div className="stack">
										<div className="row row--wrap">
											<span>Verification state</span>
											<Verdict size="sm" state={proofState} />
										</div>
										<p className="muted">
											Tracer compared {plural(countOf(result.compatibility?.compared), "response")} with their contracts.
										</p>
									</div>
								) : (
									<p className="muted">Run the rehearsal to get a verification state.</p>
								)}
							</Step>

							<Step
								id="proof"
								index={8}
								onToggle={toggle("proof")}
								open={expanded === "proof"}
								state={states.proof}
								summary={proof ? "Proof ready" : has ? "Not generated" : "Tracer writes a tamper-evident proof."}
								title="Proof"
							>
								{proof ? (
									<dl className="facts">
										<dt>Proof ID</dt>
										<dd className="code">{proof.proofId ?? "Not recorded"}</dd>
										<dt>Fingerprint</dt>
										<dd className="code">{proof.fingerprint ?? "Not recorded"}</dd>
									</dl>
								) : (
									<p className="muted">Run the rehearsal to get a proof.</p>
								)}
							</Step>
						</ol>
					</div>
				</DialogBody>
				<DialogFooter
					start={
						busyText ? (
							<span className="csafe__busy" role="status">
								<Spinner size={14} />
								{busyText}
							</span>
						) : (
							<span className="muted">Tracer computes every result on the server.</span>
						)
					}
				>
					{primary}
				</DialogFooter>
			</div>
		</Sheet>
	);
}
