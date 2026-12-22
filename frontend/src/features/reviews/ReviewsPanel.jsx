import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ClipboardCheck, Plus, RefreshCw, RotateCcw } from "lucide-react";
import {
	Badge,
	Button,
	EmptyState,
	Field,
	IconButton,
	Notice,
	SegmentedControl,
	Select,
	Skeleton,
	TextArea,
	TextInput,
	Verdict,
} from "../../shared/ui/index.js";
import { formatTimestamp, relativeTime } from "../../shared/utils/format.js";
import { workspaceApi } from "../workspaces/workspace.api.js";
import { reviewsApi } from "./reviews.api.js";

// Reviews: findings that need a human decision.
//
// The panel lives in the left navigator, so it works as list → detail: the
// detail replaces the list and has a back button.
//
// Technical truth stays separate from the human decision. The technical state,
// the decision and the freshness are three backend fields, shown as three
// stamps exactly as the backend states them. A waiver is labelled as a waiver
// and never reads as VERIFIED. The UI never computes a state of its own.

const FINDING_TYPES = [
	"contract_breaking",
	"verification_blocked",
	"verification_unknown",
	"drift_blocking",
	"drift_unknown",
	"impact_unresolved",
	"rehearsal_failure",
	"verification_proof",
	"why_evidence",
];

const FILTERS = [
	{ value: "all", label: "All" },
	{ value: "open", label: "Open" },
	{ value: "mine", label: "Mine" },
];

// Evidence identities that tell a reader what the review is about, in order.
const EVIDENCE_SUMMARY_KEYS = ["proofId", "technicalState", "snapshotId", "contractVersion", "rehearsalRunId", "targetEnvironmentId"];

const unwrap = (value, fallback) => value?.data ?? value ?? fallback;
const sameId = (left, right) => String(left ?? "") === String(right ?? "");

function shortId(id) {
	const value = String(id ?? "");
	return value.length > 8 ? `…${value.slice(-6)}` : value || "—";
}

function sentenceCase(value) {
	const text = String(value ?? "").replaceAll("_", " ");
	return text ? text[0].toUpperCase() + text.slice(1).toLowerCase() : "";
}

/** "snapshotFingerprint" → "Snapshot fingerprint" */
function fieldLabel(key) {
	return sentenceCase(String(key).replace(/([a-z])([A-Z])/g, "$1 $2"));
}

function evidenceValue(value) {
	if (Array.isArray(value)) return value.length ? value.join(", ") : "—";
	return value == null || value === "" ? "—" : String(value);
}

function memberName(members, profileId) {
	if (!profileId) return "Nobody";
	const member = members.find((item) => sameId(item.profileId, profileId));
	if (!member) return shortId(profileId);
	const name = member.name ?? shortId(member.profileId);
	return member.isSelf ? `${name} (you)` : name;
}

function memberOptions(members) {
	return [
		{ value: "", label: "Nobody" },
		...members.map((member) => ({
			value: String(member.profileId),
			label: `${member.name ?? shortId(member.profileId)}, ${sentenceCase(member.role)}`,
		})),
	];
}

export function ReviewsPanel({ workspaceId, profileId, role, onToast, liveTick, promotionSeed, onPromotionConsumed }) {
	const [reviews, setReviews] = useState([]);
	const [members, setMembers] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [filter, setFilter] = useState("all");
	const [selectedId, setSelectedId] = useState(null);
	const [lastOpenedId, setLastOpenedId] = useState(null);
	const [promoting, setPromoting] = useState(false);
	const loadedOnce = useRef(false);
	// Only the newest load may apply its result; an older, slower load must not
	// overwrite it (for example, a list from before a workspace switch).
	const loadSeq = useRef(0);

	const canMutate = role === "OWNER" || role === "EDITOR";

	// A different workspace has a different review list: close any open detail.
	useEffect(() => {
		setSelectedId(null);
		setLastOpenedId(null);
	}, [workspaceId]);

	const reload = useCallback(async () => {
		if (!workspaceId) return;
		const seq = ++loadSeq.current;
		// Background refreshes keep the list in place; only the first load shows a skeleton.
		if (!loadedOnce.current) setLoading(true);
		setError("");
		try {
			const [list, workspace] = await Promise.all([reviewsApi.list(), workspaceApi.get(workspaceId)]);
			if (seq !== loadSeq.current) return;
			const items = unwrap(list, []);
			setReviews(items);
			setMembers(workspace?.data?.members ?? workspace?.members ?? []);
			// The open detail follows the loaded list: close it when its review is gone.
			setSelectedId((current) => (current && !(Array.isArray(items) && items.some((item) => sameId(item._id, current))) ? null : current));
			loadedOnce.current = true;
		} catch (loadError) {
			if (seq === loadSeq.current) setError(loadError.message);
		} finally {
			if (seq === loadSeq.current) setLoading(false);
		}
	}, [workspaceId]);

	useEffect(() => {
		reload();
	}, [reload, liveTick]);

	// A promotion handed over from an evidence view opens the form at once.
	useEffect(() => {
		if (!promotionSeed) return;
		setSelectedId(null);
		setPromoting(true);
	}, [promotionSeed]);

	const summary = useMemo(() => {
		const open = reviews.filter((item) => item.status !== "CLOSED");
		return {
			breaking: open.filter((item) => item.technicalState === "BREAKING").length,
			blocked: open.filter((item) => item.technicalState === "BLOCKED").length,
			mine: open.filter((item) => sameId(item.assigneeProfileId, profileId)).length,
		};
	}, [reviews, profileId]);

	const visible = useMemo(() => {
		if (filter === "open") return reviews.filter((item) => item.status !== "CLOSED");
		if (filter === "mine") return reviews.filter((item) => item.status !== "CLOSED" && sameId(item.assigneeProfileId, profileId));
		return reviews;
	}, [reviews, filter, profileId]);

	const openReview = (id) => {
		setSelectedId(id);
		setLastOpenedId(id);
	};

	const closePromotion = () => {
		setPromoting(false);
		onPromotionConsumed?.();
	};

	if (promoting) {
		return (
			<div className="navpanel reviews">
				<PromoteForm
					key={promotionSeed?.id ?? "manual"}
					members={members}
					seed={promotionSeed}
					onClose={closePromotion}
					onCreated={(created) => {
						closePromotion();
						if (created?._id) openReview(created._id);
						reload();
					}}
					onToast={onToast}
				/>
			</div>
		);
	}

	if (selectedId) {
		const selected = reviews.find((item) => sameId(item._id, selectedId)) ?? null;
		return (
			<div className="navpanel reviews">
				<ReviewDetail
					key={selectedId}
					liveTick={liveTick}
					members={members}
					profileId={profileId}
					review={selected}
					reviewId={selectedId}
					role={role}
					onBack={() => setSelectedId(null)}
					onChanged={reload}
					onOpenReview={openReview}
					onToast={onToast}
				/>
			</div>
		);
	}

	return (
		<div className="navpanel reviews">
			<header className="navpanel__header">
				<h2 className="navpanel__title">Reviews</h2>
				<div className="navpanel__actions">
					<IconButton icon={RefreshCw} label="Refresh reviews" size="sm" onClick={reload} />
					{canMutate && (
						<IconButton
							icon={Plus}
							label="Promote to review"
							size="sm"
							onClick={() => {
								onPromotionConsumed?.();
								setPromoting(true);
							}}
						/>
					)}
				</div>
			</header>

			{!loading && !error && reviews.length > 0 && (
				<div className="navpanel__tools reviews__tools">
					<p className="reviews__summary" role="status">
						<span>
							<span className="num">{summary.breaking}</span> breaking
						</span>
						<span>
							<span className="num">{summary.blocked}</span> blocked
						</span>
						<span>
							<span className="num">{summary.mine}</span> assigned to you
						</span>
					</p>
					<SegmentedControl label="Show reviews" options={FILTERS} size="sm" value={filter} onChange={setFilter} />
				</div>
			)}

			<div className="navpanel__body">
				{loading ? (
					<Skeleton label="Loading reviews" lines={4} />
				) : error ? (
					<Notice
						action={
							<Button icon={RotateCcw} size="sm" onClick={reload}>
								Try again
							</Button>
						}
						title="Reviews could not be loaded"
						tone="fail"
					>
						{error}
					</Notice>
				) : reviews.length === 0 ? (
					<EmptyState
						action={
							canMutate ? (
								<Button icon={Plus} size="sm" onClick={() => setPromoting(true)}>
									Promote to review
								</Button>
							) : null
						}
						icon={ClipboardCheck}
						size="sm"
						title="No reviews yet"
					>
						Promote a breaking contract, a blocked verification or a failed rehearsal to start one.
					</EmptyState>
				) : visible.length === 0 ? (
					<EmptyState size="sm" title={filter === "mine" ? "Nothing assigned to you" : "No open reviews"}>
						Choose All to see every review.
					</EmptyState>
				) : (
					<ul aria-label="Reviews" className="reviews__list">
						{visible.map((item) => (
							<li key={item._id}>
								<ReviewRow
									current={sameId(item._id, lastOpenedId)}
									item={item}
									members={members}
									onOpen={() => openReview(item._id)}
								/>
							</li>
						))}
					</ul>
				)}
			</div>
		</div>
	);
}

function ReviewRow({ current, item, members, onOpen }) {
	const closed = item.status === "CLOSED";
	return (
		<button aria-current={current ? "true" : undefined} className="reviews__row" data-closed={closed || undefined} type="button" onClick={onOpen}>
			<span className="reviews__row-title">{item.title}</span>
			<span className="reviews__row-states">
				<Verdict size="sm" state={item.technicalState} />
				{item.decision && item.decision !== "NONE" && <Verdict size="sm" state={item.decision} />}
				{item.freshness === "STALE" && <Verdict size="sm" state="STALE" />}
				{closed && <Badge>Closed</Badge>}
			</span>
			<span className="reviews__row-meta">
				<span className="reviews__id">{item.displayId}</span>
				<span className="reviews__row-author">{memberName(members, item.createdByProfileId)}</span>
				{item.findingType && <span>{sentenceCase(item.findingType)}</span>}
				<span className="reviews__row-author">
					{item.assigneeProfileId ? `Assigned to ${memberName(members, item.assigneeProfileId)}` : "Unassigned"}
				</span>
				<time className="reviews__row-time" dateTime={item.updatedAt} title={formatTimestamp(item.updatedAt)}>
					{relativeTime(item.updatedAt)}
				</time>
			</span>
		</button>
	);
}

/* ---------- Detail ---------- */

function ReviewDetail({ liveTick, members, onBack, onChanged, onOpenReview, onToast, profileId, review, reviewId, role }) {
	const [detail, setDetail] = useState(review);
	const [comments, setComments] = useState([]);
	const [audit, setAudit] = useState([]);
	const [loadError, setLoadError] = useState("");
	const [busy, setBusy] = useState(false);
	const toastRef = useRef(onToast);
	toastRef.current = onToast;

	const reloadDetail = useCallback(async () => {
		try {
			const [fresh, thread, trail] = await Promise.all([reviewsApi.get(reviewId), reviewsApi.comments(reviewId), reviewsApi.audit(reviewId)]);
			setDetail(unwrap(fresh, null));
			setComments(unwrap(thread, []));
			setAudit(unwrap(trail, []));
			setLoadError("");
		} catch (error) {
			setLoadError(error.message);
		}
	}, [reviewId]);

	useEffect(() => {
		reloadDetail();
	}, [reloadDetail, liveTick]);

	/** Run one mutation, then refresh the detail and the list. Returns true on success. */
	async function run(successMessage, operation) {
		setBusy(true);
		try {
			await operation();
			await reloadDetail();
			onChanged();
			if (successMessage) toastRef.current?.(successMessage, "success");
			return true;
		} catch (error) {
			toastRef.current?.(error.message, "error");
			return false;
		} finally {
			setBusy(false);
		}
	}

	const header = (
		<header className="navpanel__header reviews__detail-head">
			<IconButton icon={ArrowLeft} label="Back to all reviews" size="sm" onClick={onBack} />
			<h2 className="navpanel__title reviews__id">{detail?.displayId ?? "Review"}</h2>
		</header>
	);

	if (!detail) {
		return (
			<>
				{header}
				<div className="navpanel__body">
					{loadError ? (
						<Notice
							action={
								<Button icon={RotateCcw} size="sm" onClick={reloadDetail}>
									Try again
								</Button>
							}
							title="This review could not be loaded"
							tone="fail"
						>
							{loadError}
						</Notice>
					) : (
						<Skeleton label="Loading review" lines={6} />
					)}
				</div>
			</>
		);
	}

	const isOwner = role === "OWNER";
	const isEditor = role === "EDITOR";
	const isViewer = role === "VIEWER";
	const isAssignee = sameId(detail.assigneeProfileId, profileId);
	const isReviewer = sameId(detail.reviewerProfileId, profileId);
	const decisionable = detail.freshness !== "STALE" && detail.status !== "CLOSED";
	const canDecide = decisionable && (isOwner || (isEditor && isReviewer));

	return (
		<>
			{header}
			<div aria-label={`Review ${detail.displayId}`} className="navpanel__body reviews__detail" role="region">
				<section className="reviews__section">
					<h3 className="reviews__title">{detail.title}</h3>
					<p className="reviews__muted">{sentenceCase(detail.findingType)}</p>
					<div className="reviews__stamps">
						<StateLine label="Technical state" state={detail.technicalState} />
						<StateLine label="Decision" state={detail.decision} />
						<StateLine label="Freshness" state={detail.freshness} />
						<div className="reviews__state">
							<span className="reviews__state-label">Status</span>
							<span>{sentenceCase(detail.status)}</span>
						</div>
					</div>
					{detail.freshness === "STALE" && (detail.staleChangedFields ?? []).length > 0 && (
						<p className="reviews__muted">Changed since review: {detail.staleChangedFields.map(fieldLabel).join(", ")}</p>
					)}
					{loadError && (
						<Notice tone="warn" title="Showing the last loaded version">
							{loadError}
						</Notice>
					)}
				</section>

				{isViewer && (
					<Notice tone="neutral">You have view access. Ask an owner or editor to comment or decide.</Notice>
				)}

				<section aria-labelledby="reviews-finding" className="reviews__section">
					<h3 className="reviews__h3" id="reviews-finding">
						Finding
					</h3>
					<p className="reviews__prose">{detail.findingSummary}</p>
				</section>

				<EvidenceSummary detail={detail} />

				{detail.decision === "WAIVED" && detail.waiver && (
					<Notice role="note" title="Waived, not verified" tone="warn">
						Waived by {memberName(members, detail.waiver.authorProfileId)} on {formatTimestamp(detail.waiver.waivedAt)}. The technical state remains{" "}
						<strong>{detail.waiver.technicalState}</strong>. Reason: {detail.waiver.reason}
					</Notice>
				)}

				<DecisionSection
					busy={busy}
					canDecide={canDecide}
					decisionable={decisionable}
					detail={detail}
					isAssignee={isAssignee}
					isEditor={isEditor}
					isOwner={isOwner}
					isReviewer={isReviewer}
					members={members}
					profileId={profileId}
					run={run}
				/>

				<Discussion busy={busy} comments={comments} detail={detail} members={members} readOnly={isViewer} run={run} />

				{!isViewer && <Rereview busy={busy} detail={detail} isOwner={isOwner} run={run} onOpenReview={onOpenReview} />}

				<details className="reviews__disclosure">
					<summary>
						Activity <span className="num reviews__muted">{audit.length}</span>
					</summary>
					{audit.length === 0 ? (
						<p className="reviews__muted">No activity recorded yet.</p>
					) : (
						<ol className="reviews__audit">
							{audit.map((entry) => (
								<li key={entry._id}>
									<p>{entry.summary}</p>
									<p className="reviews__muted">
										<span className="reviews__mono">{entry.action}</span> by {memberName(members, entry.actorProfileId)},{" "}
										<time dateTime={entry.createdAt} title={formatTimestamp(entry.createdAt)}>
											{relativeTime(entry.createdAt)}
										</time>
									</p>
								</li>
							))}
						</ol>
					)}
				</details>
			</div>
		</>
	);
}

function StateLine({ label, state }) {
	return (
		<div className="reviews__state">
			<span className="reviews__state-label">{label}</span>
			<Verdict size="sm" state={state} />
		</div>
	);
}

function EvidenceSummary({ detail }) {
	const evidence = detail.evidence ?? {};
	const summaryKeys = EVIDENCE_SUMMARY_KEYS.filter((key) => evidence[key] != null && evidence[key] !== "");
	// Empty evidence fields stay listed and show "—".
	const otherKeys = Object.keys(evidence).filter((key) => !summaryKeys.includes(key));
	const executions = Array.isArray(evidence.executionIds) ? evidence.executionIds.length : 0;
	return (
		<section aria-labelledby="reviews-evidence" className="reviews__section">
			<h3 className="reviews__h3" id="reviews-evidence">
				Attached evidence
			</h3>
			<p className="reviews__muted">Frozen when the review was created. It does not change.</p>
			<dl className="reviews__facts">
				{summaryKeys.map((key) => (
					<div key={key}>
						<dt>{fieldLabel(key)}</dt>
						<dd>{key === "technicalState" ? <Verdict size="sm" state={evidence[key]} /> : <span className="reviews__mono">{evidenceValue(evidence[key])}</span>}</dd>
					</div>
				))}
				<div>
					<dt>Executions</dt>
					<dd className="num">{executions}</dd>
				</div>
				<div>
					<dt>Fingerprint</dt>
					<dd className="reviews__mono" title={detail.evidenceFingerprint}>
						{shortId(detail.evidenceFingerprint)}
					</dd>
				</div>
			</dl>
			{otherKeys.length > 0 && (
				<details className="reviews__disclosure">
					<summary>All evidence fields</summary>
					<dl className="reviews__facts">
						{otherKeys.map((key) => (
							<div key={key}>
								<dt>{fieldLabel(key)}</dt>
								<dd className="reviews__mono">{evidenceValue(evidence[key])}</dd>
							</div>
						))}
					</dl>
				</details>
			)}
		</section>
	);
}

function DecisionSection({ busy, canDecide, decisionable, detail, isAssignee, isEditor, isOwner, isReviewer, members, profileId, run }) {
	// Which reason form is open: "changes" | "waive" | null.
	const [reasonFor, setReasonFor] = useState(null);
	const [reason, setReason] = useState("");
	const options = memberOptions(members);

	const openReason = (kind) => {
		setReasonFor(kind);
		setReason("");
	};

	const submitReason = async (event) => {
		event.preventDefault();
		const text = reason.trim();
		const ok =
			reasonFor === "waive"
				? await run("Waived. Technical state unchanged.", () => reviewsApi.waive(detail._id, detail.revision, text))
				: await run("Changes requested.", () => reviewsApi.decide(detail._id, detail.revision, "CHANGES_REQUESTED", text || undefined));
		if (ok) setReasonFor(null);
	};

	return (
		<section aria-labelledby="reviews-decision" className="reviews__section">
			<h3 className="reviews__h3" id="reviews-decision">
				Decision
			</h3>

			{!decisionable && (
				<Notice role="note" tone={detail.freshness === "STALE" ? "warn" : "neutral"}>
					{detail.freshness === "STALE"
						? "This review is stale. Create a re-review from current evidence before you record a new decision."
						: "This review is closed. Reopen it before you record a new decision."}
				</Notice>
			)}

			{isOwner ? (
				<div className="reviews__people">
					<Field label="Assignee">
						<Select
							disabled={busy}
							options={options}
							size="sm"
							value={String(detail.assigneeProfileId ?? "")}
							onChange={(event) => run("Assignee updated.", () => reviewsApi.assign(detail._id, detail.revision, event.target.value || null))}
						/>
					</Field>
					<Field label="Reviewer">
						<Select
							disabled={busy}
							options={options}
							size="sm"
							value={String(detail.reviewerProfileId ?? "")}
							onChange={(event) => run("Reviewer updated.", () => reviewsApi.setReviewer(detail._id, detail.revision, event.target.value || null))}
						/>
					</Field>
				</div>
			) : (
				<dl className="reviews__facts">
					<div>
						<dt>Assignee</dt>
						<dd>{memberName(members, detail.assigneeProfileId)}</dd>
					</div>
					<div>
						<dt>Reviewer</dt>
						<dd>{memberName(members, detail.reviewerProfileId)}</dd>
					</div>
				</dl>
			)}

			{isEditor && (!isAssignee || !isReviewer) && (
				<div className="reviews__actions">
					{!isAssignee && (
						<Button disabled={busy} size="sm" onClick={() => run("Assigned to you.", () => reviewsApi.assign(detail._id, detail.revision, profileId))}>
							Assign to me
						</Button>
					)}
					{!isReviewer && (
						<Button
							disabled={busy}
							size="sm"
							onClick={() => run("You are now the reviewer.", () => reviewsApi.setReviewer(detail._id, detail.revision, profileId))}
						>
							Review this
						</Button>
					)}
				</div>
			)}

			{reasonFor ? (
				<form className="reviews__form" onSubmit={submitReason}>
					<Field
						hint={reasonFor === "waive" ? "Required. The technical state stays as it is; the waiver is recorded next to it." : null}
						label={reasonFor === "waive" ? "Waiver reason" : "Change request reason"}
						optional={reasonFor !== "waive"}
					>
						<TextArea data-autofocus maxLength={500} rows={3} value={reason} onChange={(event) => setReason(event.target.value)} />
					</Field>
					<div className="reviews__actions">
						<Button disabled={busy} size="sm" variant="ghost" onClick={() => setReasonFor(null)}>
							Cancel
						</Button>
						<Button disabled={reasonFor === "waive" && !reason.trim()} pending={busy} size="sm" type="submit" variant="primary">
							{reasonFor === "waive" ? "Waive" : "Request changes"}
						</Button>
					</div>
				</form>
			) : (
				(canDecide || (isOwner && detail.status !== "CLOSED")) && (
					<div className="reviews__actions">
						{isOwner && detail.status === "OPEN" && (
							<Button disabled={busy} size="sm" onClick={() => run("Review started.", () => reviewsApi.setStatus(detail._id, detail.revision, "IN_REVIEW"))}>
								Start review
							</Button>
						)}
						{canDecide && (
							<Button
								disabled={busy}
								size="sm"
								variant="primary"
								onClick={() => run("Approved. Technical state unchanged.", () => reviewsApi.decide(detail._id, detail.revision, "APPROVED"))}
							>
								Approve
							</Button>
						)}
						{canDecide && (
							<Button disabled={busy} size="sm" onClick={() => openReason("changes")}>
								Request changes
							</Button>
						)}
						{isOwner && decisionable && (
							<Button disabled={busy} size="sm" onClick={() => openReason("waive")}>
								Waive
							</Button>
						)}
						{isOwner && detail.status !== "CLOSED" && (
							<Button disabled={busy} size="sm" variant="ghost" onClick={() => run("Review closed.", () => reviewsApi.close(detail._id, detail.revision))}>
								Close review
							</Button>
						)}
					</div>
				)
			)}
		</section>
	);
}

function Discussion({ busy, comments, detail, members, readOnly, run }) {
	const [body, setBody] = useState("");
	const [mentionId, setMentionId] = useState("");

	const submit = async (event) => {
		event.preventDefault();
		const text = body.trim();
		if (!text) return;
		const ok = await run("Comment added.", () => reviewsApi.addComment(detail._id, text, mentionId ? [mentionId] : []));
		if (ok) {
			setBody("");
			setMentionId("");
		}
	};

	return (
		<section aria-labelledby="reviews-discussion" className="reviews__section">
			<h3 className="reviews__h3" id="reviews-discussion">
				Discussion
			</h3>
			{comments.length === 0 ? (
				<p className="reviews__muted">{readOnly ? "No comments yet." : "No comments yet. Start the discussion below."}</p>
			) : (
				<ol className="reviews__comments">
					{comments.map((comment) => (
						<li className="reviews__comment" key={comment._id}>
							<p className="reviews__comment-head">
								<span className="reviews__comment-author">{memberName(members, comment.authorProfileId)}</span>
								<time className="reviews__muted" dateTime={comment.createdAt} title={formatTimestamp(comment.createdAt)}>
									{relativeTime(comment.createdAt)}
								</time>
							</p>
							<p className="reviews__prose">{comment.body}</p>
							{(comment.mentions ?? []).length > 0 && (
								<p className="reviews__muted">Mentioned {comment.mentions.map((id) => memberName(members, id)).join(", ")}</p>
							)}
						</li>
					))}
				</ol>
			)}
			{!readOnly && (
				<form className="reviews__form" onSubmit={submit}>
					<Field label="Comment">
						<TextArea maxLength={2000} rows={3} value={body} onChange={(event) => setBody(event.target.value)} />
					</Field>
					<Field label="Mention a member" optional>
						<Select options={memberOptions(members)} size="sm" value={mentionId} onChange={(event) => setMentionId(event.target.value)} />
					</Field>
					<div className="reviews__actions">
						<Button disabled={!body.trim()} pending={busy} size="sm" type="submit">
							Add comment
						</Button>
					</div>
				</form>
			)}
		</section>
	);
}

function Rereview({ busy, detail, isOwner, onOpenReview, run }) {
	const [proofArtifact, setProofArtifact] = useState("");
	const stale = detail.freshness === "STALE";

	const createRereview = () =>
		run("Re-review created from current evidence.", async () => {
			const created = unwrap(await reviewsApi.rereview(detail._id, { proofArtifact: proofArtifact.trim() }), null);
			if (created?._id) onOpenReview(created._id);
		});

	return (
		<details className="reviews__disclosure" open={stale || undefined}>
			<summary>Recheck with current evidence</summary>
			<div className="reviews__form">
				<p className="reviews__muted">
					Recheck freshness compares the frozen evidence with the current state. A re-review starts a new review from a current Verification Proof.
				</p>
				<Field hint="Optional to recheck freshness. Required to create a re-review." label="Current Verification Proof">
					<TextArea code rows={4} value={proofArtifact} onChange={(event) => setProofArtifact(event.target.value)} />
				</Field>
				<div className="reviews__actions">
					<Button
						disabled={busy}
						size="sm"
						onClick={() => run("Freshness rechecked.", () => reviewsApi.refresh(detail._id, proofArtifact.trim() || null))}
					>
						Recheck freshness
					</Button>
					{isOwner && (
						<Button disabled={busy || !proofArtifact.trim()} size="sm" variant={stale ? "primary" : "secondary"} onClick={createRereview}>
							Create re-review
						</Button>
					)}
				</div>
			</div>
		</details>
	);
}

/* ---------- Promote ---------- */

function PromoteForm({ members, onClose, onCreated, onToast, seed }) {
	const seededProof = Boolean(seed?.proofArtifact);
	const [title, setTitle] = useState(seed?.title ?? "");
	const [findingType, setFindingType] = useState(seed?.findingType ?? FINDING_TYPES[0]);
	const [findingSummary, setFindingSummary] = useState(seed?.findingSummary ?? "");
	const [proofArtifact, setProofArtifact] = useState(seed?.proofArtifact ?? "");
	const [assigneeProfileId, setAssigneeProfileId] = useState("");
	const [busy, setBusy] = useState(false);

	async function submit(event) {
		event.preventDefault();
		setBusy(true);
		try {
			const created = await reviewsApi.create({
				title: title.trim(),
				findingType,
				findingSummary: findingSummary.trim(),
				proofArtifact: proofArtifact.trim(),
				...(assigneeProfileId ? { assigneeProfileId } : {}),
			});
			onCreated(unwrap(created, null));
			onToast?.("Review promoted with frozen evidence.", "success");
		} catch (submitError) {
			onToast?.(submitError.message, "error");
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			<header className="navpanel__header reviews__detail-head">
				<IconButton disabled={busy} icon={ArrowLeft} label="Back to all reviews" size="sm" onClick={onClose} />
				<h2 className="navpanel__title" id="reviews-promote-title">
					Promote to review
				</h2>
			</header>
			<div className="navpanel__body">
				<form aria-labelledby="reviews-promote-title" className="reviews__form reviews__promote" data-testid="review-promote-form" onSubmit={submit}>
					<p className="reviews__muted">
						{seededProof
							? "This proof came straight from the evidence view. You can edit the review details; the technical state comes from the proof."
							: "Paste a Verification Proof. The backend checks it and sets the technical state and evidence. Promotion never sends, saves or runs anything."}
					</p>
					<Field label="Title">
						<TextInput maxLength={120} required value={title} onChange={(event) => setTitle(event.target.value)} />
					</Field>
					<Field hint={seededProof ? "Set by the attached proof." : null} label="Finding type">
						<Select
							disabled={seededProof}
							options={FINDING_TYPES.map((type) => ({ value: type, label: sentenceCase(type) }))}
							value={findingType}
							onChange={(event) => setFindingType(event.target.value)}
						/>
					</Field>
					<Field label="Finding summary">
						<TextArea maxLength={1000} required rows={3} value={findingSummary} onChange={(event) => setFindingSummary(event.target.value)} />
					</Field>
					{seededProof ? (
						<div className="reviews__attached" data-testid="review-attached-proof" role="note">
							<p className="reviews__attached-title">Verification Proof attached</p>
							<dl className="reviews__facts">
								<div>
									<dt>Proof</dt>
									<dd className="reviews__mono">{seed?.proofId ?? "The validated proof"}</dd>
								</div>
								{seed?.proofState && (
									<div>
										<dt>Technical state</dt>
										<dd>
											<Verdict size="sm" state={seed.proofState} />
										</dd>
									</div>
								)}
							</dl>
							<p className="reviews__muted">Carried from the evidence view. The backend checks it again when it creates the review.</p>
						</div>
					) : (
						<Field label="Verification Proof">
							<TextArea
								code
								placeholder="Paste the exported Tracer Verification Proof JSON. Technical state and evidence identities are derived by the backend."
								required
								rows={6}
								value={proofArtifact}
								onChange={(event) => setProofArtifact(event.target.value)}
							/>
						</Field>
					)}
					<Field label="Assignee" optional>
						<Select options={memberOptions(members)} value={assigneeProfileId} onChange={(event) => setAssigneeProfileId(event.target.value)} />
					</Field>
					<div className="reviews__actions reviews__actions--end">
						<Button disabled={busy} variant="ghost" onClick={onClose}>
							Cancel
						</Button>
						<Button disabled={!proofArtifact.trim() || !title.trim() || !findingSummary.trim()} pending={busy} type="submit" variant="primary">
							Promote to review
						</Button>
					</div>
				</form>
			</div>
		</>
	);
}
