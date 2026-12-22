import { useEffect, useRef, useState } from "react";
import { FileText, HelpCircle, Search } from "lucide-react";
import {
	Badge,
	Button,
	DialogBody,
	DialogHeader,
	EmptyState,
	Field,
	Notice,
	Sheet,
	Skeleton,
	TextArea,
	Verdict,
} from "../../shared/ui/index.js";
import { whyInspectorApi } from "./why-inspector.api.js";
import {
	configurationGroups,
	evidenceKindLabel,
	hasRecordedChange,
	isExplanation,
	linkStatusLabel,
	linkStatusTone,
	precedenceLadder,
	sectionStateLabel,
	sectionStateTone,
	toSuppliedProof,
	variableRows,
	verificationBasisLabel,
	whyErrorMessage,
} from "./why-inspector-model.js";

// "Why?" inspector.
//
// Presentation only. It fetches one backend projection and renders it as given:
//
//   * It never derives precedence, impact, drift, contract compatibility, a
//     verification state or a proof. It never resolves a secret.
//   * It fails closed: the verdict is a linked verification result or UNKNOWN,
//     and every rung of the evidence chain without evidence is shown as missing.
//   * Proof evidence is caller-supplied and read-scoped. The artifact stays in
//     component state, is sent opaquely for one read, and is never stored.

// The evidence ladder, in the backend's canonical order. A rung the backend did
// not return is shown as "Not recorded", never hidden.
const RUNGS = [
	{ id: "configuration", label: "Configuration", section: "configuration" },
	{ id: "execution", label: "Execution", section: "execution" },
	{ id: "impact", label: "Impact", section: "change" },
	{ id: "drift", label: "Drift", section: "change" },
	{ id: "rehearsal", label: "Rehearsal", section: "evidence" },
	{ id: "contract", label: "Contract", section: "evidence" },
	{ id: "verification", label: "Verification", section: "verification" },
	{ id: "proof", label: "Proof", section: "evidence" },
];

// Only a linked verification result can carry a verdict. Anything else is UNKNOWN.
const VERIFICATION_STATES = ["VERIFIED", "BLOCKED", "NEEDS_REHEARSAL", "UNKNOWN"];

const MODEL_TONE = { success: "ok", warning: "warn", danger: "fail", neutral: "neutral" };

function toneOf(modelTone) {
	return MODEL_TONE[modelTone] ?? "neutral";
}

function linkedState(verification) {
	const state = verification?.state;
	if (verification?.stateBasis !== "linked_verification") return "UNKNOWN";
	return VERIFICATION_STATES.includes(state) ? state : "UNKNOWN";
}

function short(value, length = 24) {
	const text = String(value);
	return text.length > length ? `${text.slice(0, length)}…` : text;
}

const SECTION_LABEL = { configuration: "Configuration", execution: "Execution", change: "Change", evidence: "Evidence", verification: "Verification" };

// Arrow keys, Home and End move focus between the evidence-chain rungs.
function onRungKeyDown(event) {
	const buttons = [...event.currentTarget.querySelectorAll(".why__rung-button:not([disabled])")];
	const index = buttons.indexOf(document.activeElement);
	if (index === -1) return;
	let target = null;
	if (event.key === "ArrowUp" || event.key === "ArrowLeft") target = buttons[(index - 1 + buttons.length) % buttons.length];
	else if (event.key === "ArrowDown" || event.key === "ArrowRight") target = buttons[(index + 1) % buttons.length];
	else if (event.key === "Home") target = buttons[0];
	else if (event.key === "End") target = buttons[buttons.length - 1];
	if (!target) return;
	event.preventDefault();
	target.focus();
}

function SectionChip({ state }) {
	return (
		<Badge data-testid="why-chip" tone={toneOf(sectionStateTone(state))}>
			{sectionStateLabel(state)}
		</Badge>
	);
}

function Gaps({ gaps }) {
	if (!gaps || gaps.length === 0) return null;
	return (
		<ul className="rows why__gaps">
			{gaps.map((gap) => (
				<li className="why__gap" key={`${gap.code}:${gap.detail}`}>
					<span className="code">{gap.code}</span>
					<span>{gap.detail}</span>
				</li>
			))}
		</ul>
	);
}

function Missing({ title, children }) {
	return (
		<EmptyState size="sm" title={title}>
			{children}
		</EmptyState>
	);
}

function SectionHead({ title, state }) {
	return (
		<div className="row row--wrap why__section-head">
			<h4 className="section-title">{title}</h4>
			{state && <SectionChip state={state} />}
		</div>
	);
}

function ConfigurationDetail({ explanation }) {
	const { configuration, dependencies } = explanation;
	const groups = configurationGroups(configuration.entries);
	const ladder = precedenceLadder(dependencies.precedence);
	const variables = variableRows(dependencies);
	return (
		<>
			<section className="stack">
				<SectionHead state={configuration.state} title="Effective configuration" />
				{groups.length === 0 ? (
					<Missing title="No configuration evidence">This execution recorded no configuration to explain.</Missing>
				) : (
					groups.map((group) => (
						<div className="stack why__group" key={group.group}>
							<h5 className="why__group-title">{group.label}</h5>
							<dl className="facts">
								{group.entries.map((entry) => (
									<div className="why__fact" data-testid="why-fact" key={entry.id}>
										<dt>{entry.label}</dt>
										<dd className={entry.valueKind === "url" || entry.valueKind === "address" ? "code" : undefined}>
											{entry.value ?? <span className="muted">Not recorded</span>}
										</dd>
									</div>
								))}
							</dl>
						</div>
					))
				)}
				{configuration.truncated && <p className="muted">More configuration entries were recorded than are shown.</p>}
				<Gaps gaps={configuration.gaps} />
			</section>

			<section className="stack">
				<SectionHead state={dependencies.state} title="Variables and precedence" />
				{dependencies.precedence?.note && <p className="muted">{dependencies.precedence.note}</p>}
				{ladder.length > 0 && (
					<ol aria-label="Variable precedence" className="rows why__precedence" data-testid="why-ladder">
						{ladder.map((step) => (
							<li className="why__precedence-row" key={step.scope}>
								<span className="why__rank num">{step.rank}</span>
								<span className="why__precedence-label">{step.label}</span>
								<span className="code muted">{step.scope}</span>
								<Badge data-testid="why-chip" tone={step.applied ? "ok" : "neutral"}>
									{step.applied ? "Contributed" : "No value used"}
								</Badge>
							</li>
						))}
					</ol>
				)}
				{variables.length === 0 ? (
					<Missing title="No variable references">Nothing was interpolated from a scope for this execution.</Missing>
				) : (
					<div className="table-wrap">
						<table className="table" data-testid="why-table">
							<thead>
								<tr>
									<th scope="col">Field</th>
									<th scope="col">Variable</th>
									<th scope="col">Scope</th>
									<th scope="col">Precedence</th>
								</tr>
							</thead>
							<tbody>
								{variables.map((variable, index) => (
									<tr key={`${variable.field}:${variable.key}:${variable.scope}:${index}`}>
										<td className="code">{variable.field}</td>
										<td className="code">{variable.key}</td>
										<td>{variable.scopeText}</td>
										<td className="num">{variable.precedenceText}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
				{dependencies.truncated && <p className="muted">More variable references were recorded than are shown.</p>}
				{dependencies.references?.length > 0 && (
					<ul className="rows why__refs" aria-label="Source references">
						{dependencies.references.map((reference) => (
							<li className="why__ref" key={`${reference.kind}:${reference.ref}`}>
								<span className="why__ref-kind">{reference.kind}</span>
								<span>{reference.label}</span>
								{reference.revision !== null && reference.revision !== undefined && (
									<span className="muted">
										Recorded revision {reference.revision}
										{reference.currentRevision !== null && reference.currentRevision !== undefined
											? `, current ${reference.currentRevision}`
											: ""}
									</span>
								)}
							</li>
						))}
					</ul>
				)}
				<Gaps gaps={dependencies.gaps} />
			</section>
		</>
	);
}

function ExecutionDetail({ explanation }) {
	const { execution } = explanation;
	return (
		<>
			<section className="stack">
				<SectionHead state={execution.state} title="Execution pipeline" />
				<dl className="facts">
					<div className="why__fact" data-testid="why-fact">
						<dt>Outcome</dt>
						<dd>{execution.outcome ?? <span className="muted">Not recorded</span>}</dd>
					</div>
					<div className="why__fact" data-testid="why-fact">
						<dt>Effect certainty</dt>
						<dd>{execution.effectCertainty ?? <span className="muted">Not recorded</span>}</dd>
					</div>
				</dl>
				{execution.stages.length === 0 ? (
					<Missing title="No pipeline evidence">No execution receipt was recorded, so no stage can be explained.</Missing>
				) : (
					<ol className="rows why__stages">
						{execution.stages.map((stage) => (
							<li className="why__stage" key={stage.id}>
								<div className="row row--wrap">
									<span className="why__stage-title">{stage.label}</span>
									<Badge data-testid="why-chip" tone={stage.state === "recorded" ? "ok" : "neutral"}>
										{stage.state === "recorded" ? "Recorded" : "Not recorded"}
									</Badge>
								</div>
								<p className="muted">{stage.summary}</p>
								{stage.evidence?.length > 0 && (
									<ul className="why__stage-evidence">
										{stage.evidence.map((item) => (
											<li key={`${item.kind}:${item.ref}`} title={item.ref}>
												{evidenceKindLabel(item.kind)} <span className="code">{short(item.ref, 16)}</span>
											</li>
										))}
									</ul>
								)}
							</li>
						))}
					</ol>
				)}
				<Gaps gaps={execution.gaps} />
			</section>

			{execution.error && (
				<Notice title="Recorded error" tone="fail">
					<span className="code">{execution.error.code}</span> {execution.error.message}
				</Notice>
			)}

			{execution.warnings?.length > 0 && (
				<section className="stack">
					<SectionHead title="Warnings" />
					<ul className="rows why__gaps">
						{execution.warnings.map((warning) => (
							<li className="why__gap" key={`${warning.code}:${warning.message}`}>
								<span className="code">{warning.code}</span>
								<span>{warning.message}</span>
							</li>
						))}
					</ul>
				</section>
			)}
		</>
	);
}

function ChangeDetail({ explanation }) {
	const { change } = explanation;
	if (!hasRecordedChange(change)) {
		return (
			<section className="stack">
				<Missing title="No change evidence recorded">
					{change.reason ?? "No saved change analysis references this execution."}
				</Missing>
				{change.hint && <p className="muted">{change.hint}</p>}
				<p className="muted">
					Tracer builds change evidence only from a saved analysis that names this execution. It does not guess what changed from the
					request alone.
				</p>
			</section>
		);
	}
	return (
		<>
			{change.comparisons.map((comparison) => (
				<section className="stack" key={comparison.investigationId}>
					<div className="row row--wrap why__section-head">
						<h4 className="section-title">Change analysis</h4>
						<Badge data-testid="why-chip">{comparison.status ?? "completed"}</Badge>
					</div>
					{comparison.summary && <p>{comparison.summary}</p>}
					{comparison.firstDivergence ? (
						<dl className="facts">
							<div className="why__fact" data-testid="why-fact">
								<dt>First divergence</dt>
								<dd>{comparison.firstDivergence.message}</dd>
							</div>
							<div className="why__fact" data-testid="why-fact">
								<dt>Category</dt>
								<dd>{comparison.firstDivergence.category}</dd>
							</div>
							<div className="why__fact" data-testid="why-fact">
								<dt>Path</dt>
								<dd className="code">{comparison.firstDivergence.path}</dd>
							</div>
						</dl>
					) : (
						<p className="muted">No first divergence was recorded for this analysis.</p>
					)}

					<h5 className="why__group-title">Verified causes</h5>
					{comparison.verifiedCauses.length === 0 ? (
						<p className="muted">No change was proven to be the cause by experiment.</p>
					) : (
						<ul className="rows why__gaps">
							{comparison.verifiedCauses.map((cause) => (
								<li className="why__gap" key={`${cause.path}:${cause.label}`}>
									<span>{cause.label}</span>
									<span className="code">{cause.path}</span>
									<span className="muted">{cause.executionIds.length} probe executions</span>
								</li>
							))}
						</ul>
					)}
					{comparison.unverifiedChangeCount > 0 && (
						<p className="muted">
							{comparison.unverifiedChangeCount} correlated change{comparison.unverifiedChangeCount === 1 ? " was" : "s were"} recorded but not
							proven to be the cause.
						</p>
					)}

					{comparison.changes.length > 0 && (
						<>
							<h5 className="why__group-title">Recorded changes</h5>
							<div className="table-wrap">
								<table className="table" data-testid="why-table">
									<thead>
										<tr>
											<th scope="col">Category</th>
											<th scope="col">Path</th>
											<th scope="col">Change</th>
										</tr>
									</thead>
									<tbody>
										{comparison.changes.map((item, index) => (
											<tr key={`${item.category}:${item.path}:${index}`}>
												<td>{item.category}</td>
												<td className="code">{item.path}</td>
												<td>{item.message}</td>
											</tr>
										))}
									</tbody>
								</table>
							</div>
							{comparison.changesTruncated && <p className="muted">More changes were recorded than are shown.</p>}
						</>
					)}

					{comparison.regressionBoundary && (
						<p className="muted">
							Regression boundary {comparison.regressionBoundary.resolved ? "resolved" : "unresolved"}
							{comparison.regressionBoundary.reason ? `: ${comparison.regressionBoundary.reason}` : ""}
						</p>
					)}
					{comparison.reproducibility?.statement && <p className="muted">{comparison.reproducibility.statement}</p>}
				</section>
			))}
			{change.truncated && <p className="muted">More change analyses reference this execution than are shown.</p>}
		</>
	);
}

function VerificationDetail({ verification }) {
	const observations = Array.isArray(verification.observations) ? verification.observations : [];
	return (
		<>
			{verification.reasons?.length > 0 && (
				<section className="stack">
					<SectionHead title="Reasons" />
					<ul className="rows why__gaps">
						{verification.reasons.map((reason) => (
							<li className="why__gap" key={`${reason.code}:${reason.text}`}>
								<span className="code">{reason.code}</span>
								<span>{reason.text}</span>
							</li>
						))}
					</ul>
				</section>
			)}
			{observations.length > 0 && (
				<section className="stack">
					<SectionHead title="Observations" />
					<p className="muted">These are recorded facts. They are not verification and cannot change the state.</p>
					<ul className="rows why__gaps">
						{observations.map((item) => (
							<li className="why__gap" key={item.id}>
								<div className="row row--wrap">
									<span className="why__stage-title">{item.label}</span>
									<Badge data-testid="why-chip" tone="neutral">
										{item.status === "recorded" ? "Observation" : "Not recorded"}
									</Badge>
								</div>
								{item.value !== null && item.value !== undefined && (
									<span className="code">
										{typeof item.value === "object"
											? `${item.value.passed} passed, ${item.value.failed} failed, ${item.value.errored} errored`
											: String(item.value)}
									</span>
								)}
								{item.note && <span className="muted">{item.note}</span>}
							</li>
						))}
					</ul>
				</section>
			)}
			{verification.caveat && <p className="muted why__caveat">{verification.caveat}</p>}
		</>
	);
}

function ProofDetail({ explanation, proof, draft, onDraftChange, onAttach, onRemove }) {
	const parseError = explanation.evidence?.proof?.parseError ?? null;
	return (
		<section className="stack">
			<SectionHead title="Attach a proof" />
			<p className="muted">
				{proof
					? "Tracer explains this execution with the attached proof. It is used for this read only and is never stored."
					: "Without a proof, rehearsal, contract, verification and proof can report only what is already recorded. Paste a proof artifact to link them for this read."}
			</p>
			<Field label="Proof artifact">
				<TextArea
					code
					onChange={(event) => onDraftChange(event.target.value)}
					placeholder="Paste a verification proof artifact"
					rows={4}
					spellCheck={false}
					value={draft}
				/>
			</Field>
			<div className="row row--wrap" data-testid="why-proof-actions">
				<Button disabled={!toSuppliedProof(draft)} onClick={onAttach} size="sm">
					Attach proof
				</Button>
				{proof && (
					<Button onClick={onRemove} size="sm" variant="ghost">
						Remove proof
					</Button>
				)}
			</div>
			{parseError && (
				<div data-testid="why-proof-error">
					<Notice title="Tracer refused this proof artifact" tone="fail">
						<span className="code">{parseError.errorCode ?? "PROOF_ARTIFACT_REJECTED"}</span>{" "}
						{parseError.errorMessage ?? "The supplied proof artifact was refused."} Paste the original artifact and try again.
					</Notice>
				</div>
			)}
		</section>
	);
}

function RungDetail({ rung, node, explanation, proofProps }) {
	const status = node?.status ?? "not_recorded";
	return (
		<div className="stack why__detail" style={{ "--gap": "var(--space-5)" }}>
			<header className="stack why__detail-head" style={{ "--gap": "var(--space-2)" }}>
				<div className="row row--wrap">
					<h3 className="why__detail-title" id="why-detail-title">
						{rung.label}
					</h3>
					<Badge data-testid="why-chip" tone={toneOf(linkStatusTone(status))}>
						{linkStatusLabel(status)}
					</Badge>
				</div>
				{node?.detail ? (
					<p className="why__detail-text">{node.detail}</p>
				) : (
					<p className="muted">{node ? "No detail was recorded for this step." : "Tracer returned no evidence for this step."}</p>
				)}
				<dl className="facts">
					<div className="why__fact" data-testid="why-fact">
						<dt>Source</dt>
						<dd>{node?.owner ?? <span className="muted">Not recorded</span>}</dd>
					</div>
					<div className="why__fact" data-testid="why-fact">
						<dt>Reference</dt>
						<dd>
							{node?.ref ? (
								<span className="code" title={node.ref}>
									{node.ref}
								</span>
							) : (
								<span className="muted">Not available</span>
							)}
						</dd>
					</div>
				</dl>
			</header>

			{explanation.recorded && rung.section === "configuration" && <ConfigurationDetail explanation={explanation} />}
			{explanation.recorded && rung.section === "execution" && <ExecutionDetail explanation={explanation} />}
			{explanation.recorded && rung.section === "change" && <ChangeDetail explanation={explanation} />}
			{rung.section === "verification" && <VerificationDetail verification={explanation.verification ?? {}} />}
			{rung.id === "proof" && <ProofDetail explanation={explanation} {...proofProps} />}
			{rung.id !== "proof" && rung.section === "evidence" && (
				<p className="muted">Attach a proof in the Proof step to link this evidence for one read.</p>
			)}
		</div>
	);
}

export function WhyInspectorDialog({ executionId, proofText = null, onClose, onInvestigate, onOpenPassport }) {
	const [explanation, setExplanation] = useState(null);
	const [error, setError] = useState("");
	const [loading, setLoading] = useState(true);
	const [reload, setReload] = useState(0);
	const [selected, setSelected] = useState("configuration");
	// Proof evidence is read-scoped component state: attached for one
	// explanation fetch, never persisted anywhere.
	const [proof, setProof] = useState(() => toSuppliedProof(proofText));
	const [draft, setDraft] = useState(() => toSuppliedProof(proofText) ?? "");
	const requestToken = useRef(0);

	// A proof names exactly one execution. Reset it with the execution.
	useEffect(() => {
		setProof(toSuppliedProof(proofText));
		setDraft(toSuppliedProof(proofText) ?? "");
	}, [executionId, proofText]);

	useEffect(() => {
		const token = requestToken.current + 1;
		requestToken.current = token;
		setLoading(true);
		setError("");
		const pending = proof ? whyInspectorApi.explainExecutionWithProof(executionId, proof) : whyInspectorApi.explainExecution(executionId);
		pending
			.then((value) => {
				if (requestToken.current !== token) return;
				if (!isExplanation(value)) {
					setError("Tracer returned an explanation this view does not understand. Nothing is shown rather than guessing.");
					setExplanation(null);
					return;
				}
				setExplanation(value);
			})
			.catch((caught) => {
				if (requestToken.current === token) setError(whyErrorMessage(caught));
			})
			.finally(() => {
				if (requestToken.current === token) setLoading(false);
			});
		return () => {
			requestToken.current += 1;
		};
	}, [executionId, proof, reload]);

	const verification = explanation?.verification ?? null;
	const state = linkedState(verification);
	const chain = explanation?.evidence?.chain ?? [];
	const nodes = new Map(chain.map((node) => [node.id ?? node.kind, node]));
	const availability = explanation?.availability ?? {};
	const missingCount = RUNGS.filter((rung) => !nodes.get(rung.id)?.available).length;
	const firstReason = verification?.reasons?.[0]?.text ?? null;
	const explanationText =
		state === "UNKNOWN" && verification?.stateBasis !== "linked_verification"
			? "No linked verification result exists for this execution, so Tracer cannot state a verdict."
			: (firstReason ?? "Tracer restates the linked verification result for this execution.");
	const selectedRung = RUNGS.find((rung) => rung.id === selected) ?? RUNGS[0];

	const proofProps = {
		proof,
		draft,
		onDraftChange: setDraft,
		onAttach: () => setProof(toSuppliedProof(draft)),
		onRemove: () => {
			setProof(null);
			setDraft("");
		},
	};

	const headerActions = (
		<div className="row why__header-actions" data-testid="why-header-actions">
			{onOpenPassport && (
				<Button icon={FileText} onClick={() => onOpenPassport(executionId)} size="sm" variant="ghost">
					Open passport
				</Button>
			)}
			{onInvestigate && (
				<Button icon={Search} onClick={() => onInvestigate(executionId)} size="sm" variant="ghost">
					Investigate
				</Button>
			)}
		</div>
	);

	return (
		<Sheet label="Why this result" onClose={onClose} size="xl">
			<div className="why" data-testid="why-inspector">
				<DialogHeader
					actions={headerActions}
					description="Why did Tracer reach this result for this execution?"
					icon={HelpCircle}
					meta={executionId ? <span className="code">{executionId}</span> : null}
					title="Why?"
				/>
				<DialogBody>
					{loading && <Skeleton label="Reading recorded evidence" lines={6} />}

					{!loading && error && (
						<div data-testid="surface-error">
							<Notice
								action={
									<Button onClick={() => setReload((value) => value + 1)} size="sm">
										Try again
									</Button>
								}
								tone="fail"
							>
								{error}
							</Notice>
						</div>
					)}

					{!loading && !error && explanation && (
						<div className="stack why__content" data-testid="why-content" style={{ "--gap": "var(--space-6)" }}>
							<section aria-labelledby="why-verdict-title" className="why__headline" data-testid="why-verification">
								<h3 className="sr-only" id="why-verdict-title">
									Verification result
								</h3>
								<Verdict data-testid="why-state" size="lg" state={state} />
								<div className="stack why__headline-text" style={{ "--gap": "var(--space-1)" }}>
									<p className="why__explanation" data-testid="why-explanation">
										{explanationText}
									</p>
									<p className="why__basis" data-testid="why-basis">
										Source: {verificationBasisLabel(verification?.stateBasis)}{" "}
										<span className="code">{verification?.stateBasis ?? "none"}</span>
									</p>
									<p className="muted why__hint" data-testid="why-headline-hint">
										Every value below is a recorded fact or is marked as not recorded. Passing assertions are observations, not
										verification.
									</p>
								</div>
							</section>

							{!explanation.recorded && (
								<Notice title="No execution record" tone="neutral">
									{explanation.reason ?? "No execution record exists for this identifier in this profile."}
								</Notice>
							)}

							<div className="why__layout">
								<nav aria-label="Evidence chain" className="why__chain">
									<div className="row row--between why__chain-head">
										<h3 className="section-title">Evidence chain</h3>
										<span className="muted num">{missingCount === 0 ? "All recorded" : `${missingCount} missing`}</span>
									</div>
									<ol className="why__rungs" data-testid="why-chain" onKeyDown={onRungKeyDown}>
										{RUNGS.map((rung, index) => {
											const node = nodes.get(rung.id);
											const status = node?.status ?? "not_recorded";
											const available = Boolean(node?.available);
											const section = availability[rung.section];
											const sectionText = section
												? `${SECTION_LABEL[rung.section] ?? rung.section} section: ${sectionStateLabel(section.state)}`
												: null;
											return (
												<li className={`why__rung${available ? "" : " why__rung--missing"}`} data-rung={rung.id} key={rung.id}>
													<button
														aria-current={selected === rung.id ? "true" : undefined}
														className="why__rung-button"
														onClick={() => setSelected(rung.id)}
														tabIndex={selectedRung.id === rung.id ? 0 : -1}
														type="button"
													>
														<span aria-hidden="true" className={`why__rung-dot why__rung-dot--${toneOf(linkStatusTone(status))}`}>
															<span className="num">{index + 1}</span>
														</span>
														<span className="why__rung-text">
															<span className="why__rung-label">
																{rung.label}
																{/* Section availability. It is in aria-label, not text, so the rung text stays the link status. */}
																{sectionText && (
																	<span
																		aria-label={sectionText}
																		className={`why__rung-avail why__rung-avail--${toneOf(sectionStateTone(section.state))}`}
																		role="img"
																		title={sectionText}
																	/>
																)}
															</span>
															<span className="why__rung-source">{node?.owner ?? "No source recorded"}</span>
														</span>
														<Badge data-testid="why-chip" tone={toneOf(linkStatusTone(status))}>
															{linkStatusLabel(status)}
														</Badge>
													</button>
												</li>
											);
										})}
									</ol>
									{explanation.evidence?.truncated && <p className="muted">More evidence was recorded than is shown.</p>}
									<p className="muted why__chain-note">
										{proof ? "A proof is attached for this read." : "No proof attached."}{" "}
										<button className="why__link" onClick={() => setSelected("proof")} type="button">
											{proof ? "Change proof" : "Attach proof"}
										</button>
									</p>
								</nav>

								<section aria-labelledby="why-detail-title" className="why__panel">
									<RungDetail
										explanation={explanation}
										node={nodes.get(selectedRung.id)}
										proofProps={proofProps}
										rung={selectedRung}
									/>
								</section>
							</div>

							{/* Shown also without an execution record: the projection metadata is still real. */}
							<details className="why__meta" open={!explanation.recorded || undefined}>
								<summary>Explanation details</summary>
								<dl className="facts">
									<div className="why__fact" data-testid="why-fact">
										<dt>Question</dt>
										<dd>{explanation.question}</dd>
									</div>
									<div className="why__fact" data-testid="why-fact">
										<dt>Execution</dt>
										<dd className="code">{explanation.executionId ?? "Not recorded"}</dd>
									</div>
									<div className="why__fact" data-testid="why-fact">
										<dt>Envelope</dt>
										<dd className="code">
											{explanation.kind} v{explanation.schemaVersion}
										</dd>
									</div>
									<div className="why__fact" data-testid="why-fact">
										<dt>Generated</dt>
										<dd>{explanation.generatedAt}</dd>
									</div>
								</dl>
							</details>
						</div>
					)}
				</DialogBody>
			</div>
		</Sheet>
	);
}
