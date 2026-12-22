import { useEffect, useMemo, useRef, useState } from "react";
import { CircleHelp, Download, FileSearch, RefreshCw, ShieldCheck } from "lucide-react";
import {
	Badge,
	Button,
	CodeBlock,
	CopyButton,
	DialogBody,
	DialogFooter,
	DialogHeader,
	EmptyState,
	Field,
	Menu,
	Notice,
	Sheet,
	Spinner,
	Tab,
	TabList,
	TabPanel,
	Tabs,
	TextArea,
	Verdict,
} from "../../shared/ui/index.js";
import { verificationProofApi } from "./verification-proof.api.js";
import {
	contractRows,
	countRows,
	driftSummary,
	evidenceRows,
	integrityDetails,
	looksLikeProofArtifact,
	proofErrorMessage,
	reasonTexts,
	rehearsalLine,
	reportHeadline,
	reportTone,
	reviewPromotionOptions,
	safeFilename,
	stateReasonCodes,
	verificationStateBadge,
} from "./proof-view.js";

// Verification proof surface.
//
// Presentation only. Every state, status and reason on this surface is copied
// from a backend response. The view never builds a proof, never recomputes a
// fingerprint, never decides whether a proof is current, and never upgrades a
// state. Import is inspection-only: nothing is executed, sent or saved.
export const PROOF_TABS = [
	{ id: "proof", label: "Proof" },
	{ id: "evidence", label: "Requests" },
	{ id: "integrity", label: "Integrity" },
	{ id: "import", label: "Import" },
];

const CHECK_LABELS = {
	structure: "Artifact structure",
	schemaVersion: "Schema version",
	fingerprint: "Fingerprint",
	fixedPoint: "Fingerprint recomputation",
	consistency: "Internal consistency",
	snapshotBinding: "Snapshot is current",
	environmentBinding: "Environment is current",
	evidenceConsistency: "Evidence agrees",
};

const CHECK_TONE = { PASS: "ok", FAIL: "fail" };

const MODEL_TONE = { success: "ok", warning: "warn", danger: "fail", unknown: "neutral", neutral: "neutral" };

// What to do next for each non-current report status. The status itself is the
// backend's; this text only tells the user how to act on it.
const STATUS_GUIDANCE = {
	STALE: {
		tone: "warn",
		title: "This proof is out of date",
		body: "The snapshot or environment changed after Tracer wrote this proof. Run change safety again to get a current proof.",
	},
	MISMATCH: {
		tone: "fail",
		title: "Current evidence contradicts this proof",
		body: "Do not rely on this proof. Investigate the affected requests, then run change safety again.",
	},
	INVALID: {
		tone: "fail",
		title: "This proof failed its integrity check",
		body: "The artifact may have been changed after it was written. Do not act on its claims. Get a new proof from its source.",
	},
	UNKNOWN: {
		tone: "neutral",
		title: "Tracer cannot confirm this proof is current",
		body: "No current snapshot and environment were available to compare. Unknown is not a pass. Run change safety for the current snapshot.",
	},
};

function downloadText(filename, text) {
	const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = filename;
	anchor.click();
	URL.revokeObjectURL(url);
}

function Fact({ label, value, code = false, copy = false }) {
	return (
		<>
			<dt>{label}</dt>
			<dd className="vproof__fact-value">
				{value ? <span className={code ? "code" : undefined}>{value}</span> : <span className="muted">Not recorded</span>}
				{copy && value && <CopyButton label={`Copy ${label.toLowerCase()}`} size="sm" text={value} />}
			</dd>
		</>
	);
}

function Counts({ rows, label }) {
	return (
		<ul aria-label={label} className="vproof__counts">
			{rows.map((row) => (
				<li className={`vproof__count vproof__count--${MODEL_TONE[row.tone] ?? "neutral"}`} key={row.key}>
					<span className="vproof__count-value num">{row.value}</span>
					<span className="vproof__count-label">{row.label}</span>
				</li>
			))}
		</ul>
	);
}

/** The headline: the backend report status as the stamp, and what the proof says. */
function Headline({ proof, report, checking }) {
	if (!report) {
		return (
			<div className="vproof__headline" data-testid="proof-headline" role="status">
				{checking ? (
					<p className="vproof__checking">
						<Spinner size={16} />
						Checking this proof with Tracer…
					</p>
				) : (
					<>
						<Verdict size="lg" state="UNKNOWN" />
						<div className="vproof__headline-text">
							<p className="vproof__headline-title">Not checked</p>
							<p className="vproof__headline-detail">Tracer has not reported on this proof yet. Re-verify it to get its status.</p>
						</div>
					</>
				)}
			</div>
		);
	}
	const headline = reportHeadline(report);
	const status = String(report.status ?? "UNKNOWN");
	const environment =
		proof?.identity?.targetEnvironment?.environmentName ?? proof?.identity?.targetEnvironment?.environmentId ?? "an unknown environment";
	const snapshot = proof?.identity?.snapshot?.snapshotId ?? "an unknown snapshot";
	return (
		<div className="vproof__headline" data-testid="proof-headline" role="status">
			<Verdict
				className={reportTone(report) === "success" ? "vproof__stamp--current" : undefined}
				data-testid="proof-status"
				size="lg"
				state={status}
			/>
			<div className="vproof__headline-text">
				<p className="vproof__headline-title">{headline.title}</p>
				<p className="vproof__headline-detail">
					Covers snapshot <span className="code">{snapshot}</span> against {environment}. {headline.detail}
				</p>
			</div>
		</div>
	);
}

function Checks({ report }) {
	const entries = Object.entries(report?.checks ?? {});
	if (entries.length === 0) return null;
	return (
		<section className="stack vproof__section" aria-labelledby="vproof-checks">
			<h3 className="section-title" id="vproof-checks">
				Checks
			</h3>
			<ul className="rows vproof__checks">
				{entries.map(([key, value]) => (
					<li className="vproof__check" key={key}>
						<span>{CHECK_LABELS[key] ?? key}</span>
						<Badge tone={CHECK_TONE[value] ?? "neutral"}>{String(value)}</Badge>
					</li>
				))}
			</ul>
		</section>
	);
}

function ProofView({ proof, report, checking }) {
	if (!proof) return null;
	const counts = countRows(proof.counts);
	const contracts = contractRows(proof.contracts);
	const drift = driftSummary(proof.drift);
	const reasons = report ? reasonTexts(report.reasons) : stateReasonCodes(proof);
	const guidance = report ? STATUS_GUIDANCE[report.status] : null;
	const identity = proof.identity ?? {};

	return (
		<div className="stack vproof__view" style={{ "--gap": "var(--space-6)" }}>
			<Headline checking={checking} proof={proof} report={report} />

			{guidance && (
				<div data-testid="proof-status-notice">
					<Notice title={guidance.title} tone={guidance.tone}>
						{guidance.body}
					</Notice>
				</div>
			)}

			<section className="stack vproof__section" aria-labelledby="vproof-state">
				<div className="row row--wrap">
					<h3 className="section-title" id="vproof-state">
						Verification state
					</h3>
					<Verdict size="sm" state={proof.state ?? "UNKNOWN"} />
				</div>
				{reasons.length > 0 && (
					<ul className="vproof__reasons">
						{reasons.map((reason) => (
							<li key={reason.code}>{reason.text}</li>
						))}
					</ul>
				)}
				{counts.length > 0 ? (
					<Counts label="Request counts" rows={counts} />
				) : (
					<p className="muted">This proof commits no request counts.</p>
				)}
			</section>

			<Checks report={report} />

			<section className="stack vproof__section" aria-labelledby="vproof-facts">
				<h3 className="section-title" id="vproof-facts">
					Identity
				</h3>
				<dl className="facts">
					<Fact code copy label="Proof ID" value={proof.proofId} />
					<Fact label="Verified at" value={proof.verifiedAt} />
					<Fact code label="Snapshot ID" value={identity.snapshot?.snapshotId} />
					<Fact code label="Snapshot fingerprint" value={identity.snapshot?.snapshotFingerprint} />
					<Fact label="Target environment" value={identity.targetEnvironment?.environmentName} />
					<Fact code label="Environment ID" value={identity.targetEnvironment?.environmentId} />
					<Fact code label="Environment fingerprint" value={identity.targetEnvironment?.environmentFingerprint} />
					<Fact code label="Plan ID" value={identity.planId} />
					<Fact code label="Run ID" value={identity.runId} />
					<Fact code label="Run fingerprint" value={identity.runIdentityFingerprint} />
					<Fact code copy label="Proof fingerprint" value={proof.fingerprint} />
				</dl>
				{report?.current ? (
					<p className="muted">
						Tracer compared this proof with the current snapshot{" "}
						<span className="code">{report.current.snapshot?.snapshotId ?? "unknown"}</span> and environment{" "}
						<span className="code">{report.current.targetEnvironment?.environmentId ?? "unknown"}</span>.
					</p>
				) : (
					<p className="muted">No current identity was supplied, so currency is unknown, not current.</p>
				)}
			</section>

			<section className="stack vproof__section" aria-labelledby="vproof-evidence">
				<h3 className="section-title" id="vproof-evidence">
					What was checked
				</h3>
				<dl className="facts">
					<dt>Rehearsal</dt>
					<dd>{rehearsalLine(proof.rehearsal)}</dd>
					<dt>Environment drift</dt>
					<dd>{drift.label}</dd>
					<dt>Contracts</dt>
					<dd>{contracts.present ? <Counts label="Contract comparison" rows={contracts.rows} /> : contracts.note}</dd>
				</dl>
				{drift.blocking.length > 0 && (
					<ul className="rows vproof__drift">
						{drift.blocking.map((finding, index) => (
							<li className="vproof__drift-row" key={`${finding.category}:${finding.path ?? index}`}>
								<Badge tone="fail">{finding.severity ?? "unknown"}</Badge>
								<span>{String(finding.category ?? "").replaceAll("_", " ").toLowerCase()}</span>
								{finding.path && <span className="code">{finding.path}</span>}
								{finding.status && <span className="muted">{finding.status}</span>}
							</li>
						))}
					</ul>
				)}
			</section>
		</div>
	);
}

function EvidenceView({ proof }) {
	const rows = useMemo(() => evidenceRows(proof), [proof]);
	if (!proof) return null;
	if (rows.length === 0) {
		return (
			<EmptyState size="sm" title="No request evidence">
				This proof commits no per-request evidence rows.
			</EmptyState>
		);
	}
	return (
		<div className="stack">
			<p className="muted">Evidence references only. Bodies, credentials and secret values are never part of a proof.</p>
			<div className="table-wrap">
				<table className="table">
					<thead>
						<tr>
							<th scope="col">Request</th>
							<th scope="col">Impact</th>
							<th scope="col">Contract</th>
							<th scope="col">Verification</th>
							<th scope="col">Evidence</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row) => {
							const badge = verificationStateBadge(row.verificationState);
							return (
								<tr key={row.requestId}>
									<td>
										<span className="code">{row.requestId}</span>
									</td>
									<td>{row.impacted ? `Impacted${row.impactKind ? ` (${row.impactKind})` : ""}` : "Not impacted"}</td>
									<td>{row.contractState}</td>
									<td>
										<Badge tone={MODEL_TONE[badge.tone] ?? "neutral"}>{badge.label}</Badge>
									</td>
									<td>
										{row.evidenceCount === 0 ? (
											<span className="muted">None</span>
										) : (
											<ul className="vproof__refs">
												{row.evidenceRefs.map((ref) => (
													<li className="code" key={`${ref.kind}:${ref.refId}`}>
														{ref.kind}:{ref.refId}
													</li>
												))}
											</ul>
										)}
									</td>
								</tr>
							);
						})}
					</tbody>
				</table>
			</div>
		</div>
	);
}

function IntegrityView({ proof, artifact }) {
	const details = integrityDetails(proof, artifact);
	if (!details) return null;
	return (
		<div className="stack" style={{ "--gap": "var(--space-5)" }}>
			<dl className="facts">
				<Fact code label="Proof ID" value={details.proofId} />
				<Fact code label="Fingerprint" value={details.fingerprint} />
				<Fact code label="Fingerprint key ID" value={details.fingerprintKeyId} />
				<Fact label="Schema version" value={details.schemaVersion === null ? null : String(details.schemaVersion)} />
				<Fact code label="Algorithm" value={details.algorithm} />
				<Fact code label="Canonicalization" value={details.canonicalization} />
				<Fact label="Verified at" value={details.verifiedAt} />
				<Fact label="Provenance sources" value={String(details.provenanceCount)} />
				<Fact code label="Artifact fingerprint" value={artifact ? details.artifactFingerprint : null} />
			</dl>
			<p className="muted">Tracer computes the fingerprint over the proof content. This view never recomputes it.</p>
			<details className="vproof__raw">
				<summary>Show raw proof JSON</summary>
				<CodeBlock copyText={JSON.stringify(proof, null, 2)} label="Raw verification proof JSON" maxHeight="360px">
					{JSON.stringify(proof, null, 2)}
				</CodeBlock>
			</details>
		</div>
	);
}

export function VerificationProofDialog({ initialProof = null, onClose, onOpenHelp, onPromoteToReview }) {
	const [tab, setTab] = useState(initialProof ? "proof" : "import");
	const [artifactText, setArtifactText] = useState("");
	const [validatedArtifactText, setValidatedArtifactText] = useState("");
	const [proof, setProof] = useState(initialProof);
	const [artifact, setArtifact] = useState(null);
	const [report, setReport] = useState(null);
	const [importResult, setImportResult] = useState(null);
	const [error, setError] = useState("");
	const [notice, setNotice] = useState("");
	const [busy, setBusy] = useState("");
	const requestToken = useRef(0);

	// Abandon in-flight responses on unmount so a late response never writes
	// into an unmounted view.
	useEffect(
		() => () => {
			requestToken.current += 1;
		},
		[],
	);

	const run = async (key, work) => {
		const token = requestToken.current + 1;
		requestToken.current = token;
		setBusy(key);
		setError("");
		setNotice("");
		try {
			const value = await work();
			if (requestToken.current !== token) return null;
			return value;
		} catch (caught) {
			if (requestToken.current === token) setError(proofErrorMessage(caught));
			return null;
		} finally {
			if (requestToken.current === token) setBusy("");
		}
	};

	// A proof from change safety is already backend-minted. Check it through the
	// verify route on open so it gets the same report as an imported artifact.
	useEffect(() => {
		if (!initialProof) return;
		setProof(initialProof);
		setArtifact(null);
		setImportResult(null);
		setReport(null);
		setTab("proof");
		const token = requestToken.current + 1;
		requestToken.current = token;
		setBusy("verify");
		setError("");
		verificationProofApi
			.verify({ proof: initialProof })
			.then((value) => {
				if (requestToken.current === token) setReport(value);
			})
			.catch((caught) => {
				if (requestToken.current === token) setError(proofErrorMessage(caught));
			})
			.finally(() => {
				if (requestToken.current === token) setBusy("");
			});
	}, [initialProof]);

	// Import never trusts the artifact. The proof becomes inspectable only after
	// the backend has decided its status.
	const importArtifact = async () => {
		const submittedArtifact = artifactText;
		const result = await run("import", () => verificationProofApi.importProof(submittedArtifact));
		if (!result) return;
		setValidatedArtifactText(submittedArtifact);
		setImportResult(result);
		setProof(result.proof);
		setArtifact(null);
		setReport(result.report ?? null);
		setTab("proof");
		// The import response carries explicit "did nothing" flags. If the backend
		// reports that it acted, say so instead of assuming silence.
		if (result.executed || result.autoSend || result.autoSave || result.persisted || result.upgraded) {
			setNotice("Tracer reported a side effect during import. Treat this artifact as untrusted.");
		} else {
			setNotice("Artifact inspected. Nothing was executed, sent, or saved.");
		}
	};

	// With no current identity the backend answers UNKNOWN, which the UI shows
	// rather than dressing up as a pass.
	const verifyLoaded = async () => {
		if (!proof) return;
		const result = await run("verify", () => verificationProofApi.verify({ proof }));
		if (result) setReport(result);
	};

	// Export is a deterministic backend artifact. The proof is not changed here.
	const exportLoaded = async ({ download = true } = {}) => {
		if (!proof) return null;
		const result = await run(download ? "export" : "promote", () => verificationProofApi.exportProof({ proof }));
		if (!result) return null;
		setArtifact(JSON.parse(result.text));
		setArtifactText(result.text);
		setValidatedArtifactText(result.text);
		if (download) {
			downloadText(safeFilename(result.filename), result.text);
			setNotice(`Exported ${safeFilename(result.filename)} (proof ${result.proofId}).`);
		}
		return result.text;
	};

	const promoteToReview = async (option) => {
		if (!proof || !onPromoteToReview) return;
		const exactArtifact = validatedArtifactText || (await exportLoaded({ download: false }));
		if (!exactArtifact) return;
		onPromoteToReview({
			...option,
			proofArtifact: exactArtifact,
			proofId: proof.proofId ?? null,
			proofState: proof.state ?? null,
		});
	};

	const hasProof = Boolean(proof);
	const promotionOptions = useMemo(() => reviewPromotionOptions(proof), [proof]);
	const canImport = artifactText.trim().length > 0 && looksLikeProofArtifact(artifactText);
	const malformedImport = artifactText.trim().length > 0 && !looksLikeProofArtifact(artifactText);
	const canPromote = Boolean(onPromoteToReview) && hasProof && promotionOptions.length > 0;

	return (
		<Sheet label="Verification proof" onClose={onClose} size="lg">
			<div className="vproof" data-testid="verification-proof">
				<DialogHeader
					actions={
						onOpenHelp && (
							<Button icon={CircleHelp} onClick={onOpenHelp} size="sm" variant="ghost">
								How verification works
							</Button>
						)
					}
					description="A tamper-evident record of what Tracer verified. Every state here is the backend's answer."
					icon={ShieldCheck}
					title="Verification proof"
				/>
				<DialogBody flush>
					<Tabs onChange={setTab} value={tab}>
						<TabList className="vproof__tabs" label="Verification proof sections">
							{PROOF_TABS.map((item) => (
								<Tab disabled={!hasProof && item.id !== "import"} key={item.id} value={item.id}>
									{item.label}
								</Tab>
							))}
						</TabList>

						<div className="vproof__messages">
							{error && (
								<div data-testid="surface-error">
									<Notice tone="fail">{error}</Notice>
								</div>
							)}
							{notice && (
								<p className="vproof__notice" data-testid="proof-notice" role="status">
									{notice}
								</p>
							)}
						</div>

						<TabPanel className="vproof__panel" value="proof">
							<ProofView checking={busy === "verify"} proof={proof} report={report} />
						</TabPanel>
						<TabPanel className="vproof__panel" value="evidence">
							<EvidenceView proof={proof} />
						</TabPanel>
						<TabPanel className="vproof__panel" value="integrity">
							<IntegrityView artifact={artifact} proof={proof} />
						</TabPanel>
						<TabPanel className="vproof__panel" value="import">
							<div className="stack" style={{ "--gap": "var(--space-5)" }}>
								{!hasProof && (
									<EmptyState icon={FileSearch} size="sm" title="No proof loaded">
										Paste a verification proof artifact below to check it.
									</EmptyState>
								)}
								<Field
									error={
										malformedImport
											? "This text is not a verification proof artifact. Tracer will refuse it, not repair it."
											: null
									}
									hint="An imported artifact is untrusted. Tracer never runs, sends or saves anything from it, and never upgrades its state."
									label="Proof artifact"
								>
									<TextArea
										code
										onChange={(event) => {
											setArtifactText(event.target.value);
											setError("");
											setNotice("");
										}}
										placeholder="Paste a tracer.verification-proof-artifact file"
										rows={8}
										spellCheck={false}
										value={artifactText}
									/>
								</Field>
								<div className="row row--wrap">
									<Button disabled={!canImport} icon={ShieldCheck} onClick={importArtifact} pending={busy === "import"} variant="primary">
										Verify artifact
									</Button>
								</div>
								{importResult && (
									<section className="stack" aria-labelledby="vproof-import-result">
										<h3 className="section-title" id="vproof-import-result">
											Import result
										</h3>
										<dl className="facts">
											<dt>Executed</dt>
											<dd>{importResult.executed ? "Yes" : "No"}</dd>
											<dt>Sent automatically</dt>
											<dd>{importResult.autoSend ? "Yes" : "No"}</dd>
											<dt>Saved automatically</dt>
											<dd>{importResult.autoSave ? "Yes" : "No"}</dd>
											<dt>Stored</dt>
											<dd>{importResult.persisted ? "Yes" : "No"}</dd>
											<dt>State upgraded</dt>
											<dd>{importResult.upgraded ? "Yes" : "No"}</dd>
										</dl>
									</section>
								)}
							</div>
						</TabPanel>
					</Tabs>
				</DialogBody>
				<DialogFooter
					start={
						busy === "promote" ? (
							<span className="vproof__busy" role="status">
								<Spinner size={14} />
								Preparing review…
							</span>
						) : null
					}
				>
					{canPromote && (
						<Menu
							items={promotionOptions.map((option) => ({
								label: option.label,
								hint: option.title,
								disabled: Boolean(busy),
								onSelect: () => promoteToReview(option),
							}))}
							label="Promote to review"
							variant="secondary"
						>
							Promote to review
						</Menu>
					)}
					{hasProof && (
						<Button disabled={Boolean(busy) && busy !== "verify"} icon={RefreshCw} onClick={verifyLoaded} pending={busy === "verify"}>
							Re-verify proof
						</Button>
					)}
					<Button
						disabled={!hasProof || (Boolean(busy) && busy !== "export")}
						icon={Download}
						onClick={() => exportLoaded()}
						pending={busy === "export"}
						variant="primary"
					>
						Export proof
					</Button>
				</DialogFooter>
			</div>
		</Sheet>
	);
}
