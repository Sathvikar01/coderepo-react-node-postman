import { useEffect, useRef, useState } from "react";
import { History, RotateCcw } from "lucide-react";
import {
	Badge,
	Button,
	ConfirmDialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	EmptyState,
	Notice,
	SegmentedControl,
	Sheet,
	Skeleton,
} from "../../shared/ui/index.js";
import { versionsApi } from "./versions.api.js";
import { VersionDiff } from "./VersionDiff.jsx";

function formatWhen(value) {
	if (!value) return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const ACTION_LABEL = { CREATED: "Created", UPDATED: "Saved", RESTORED: "Restored" };
const actionLabel = (action) => ACTION_LABEL[action] ?? action;

const COMPARE_OPTIONS = [
	{ value: "current", label: "With current" },
	{ value: "previous", label: "With previous" },
];

// Version history for one collection or environment.
//
// Restore is OWNER/EDITOR only and carries the revision the sheet opened with,
// so a concurrent save returns the attributed 409 instead of overwriting.
// Restoring never rewrites history: it saves the old content as a new revision.
export function VersionsDialog({ canRestore, currentRevision, onClose, onRestored, resourceId, resourceName, resourceType }) {
	const api = resourceType === "collection" ? versionsApi.collection : versionsApi.environment;
	const [versions, setVersions] = useState([]);
	const [selected, setSelected] = useState(null);
	const [comparison, setComparison] = useState(null);
	const [comparing, setComparing] = useState(false);
	const [compareMode, setCompareMode] = useState("current");
	const [loading, setLoading] = useState(true);
	const [loadError, setLoadError] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);
	const [confirming, setConfirming] = useState(false);
	const [reloadToken, setReloadToken] = useState(0);
	const compareTicket = useRef(0);

	useEffect(() => {
		let cancelled = false;
		setLoading(true);
		api
			.list(resourceId)
			.then((rows) => {
				if (cancelled) return;
				setVersions(rows ?? []);
				setLoadError("");
			})
			.catch((caught) => {
				if (!cancelled) setLoadError(caught.message);
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		return () => {
			cancelled = true;
		};
	}, [resourceId, reloadToken]); // eslint-disable-line react-hooks/exhaustive-deps

	const runCompare = async (row, mode) => {
		const ticket = ++compareTicket.current;
		setCompareMode(mode);
		setError("");
		if (mode === "previous" && row.revision - 1 < 1) {
			setComparison({ identical: true, changes: [], before: { revision: row.revision }, after: { revision: row.revision } });
			return;
		}
		setComparing(true);
		try {
			const result =
				mode === "current"
					? await api.compare(resourceId, row.revision, currentRevision)
					: await api.compare(resourceId, row.revision - 1, row.revision);
			if (ticket === compareTicket.current) setComparison(result);
		} catch (caught) {
			if (ticket === compareTicket.current) setError(caught.message);
		} finally {
			if (ticket === compareTicket.current) setComparing(false);
		}
	};

	const openRevision = (row) => {
		setSelected(row);
		setComparison(null);
		runCompare(row, "current");
	};

	const restore = async () => {
		if (!selected || selected.revision === currentRevision) return;
		setBusy(true);
		setError("");
		try {
			const result = await api.restore(resourceId, selected.revision, currentRevision);
			setConfirming(false);
			onRestored?.(result);
			onClose();
		} catch (caught) {
			setError(caught.message);
			setConfirming(false);
		} finally {
			setBusy(false);
		}
	};

	const canRestoreSelected = canRestore && selected && selected.revision !== currentRevision;

	let body;
	if (loading) {
		body = <Skeleton label="Loading versions" lines={6} />;
	} else if (loadError) {
		body = (
			<Notice
				action={
					<Button size="sm" onClick={() => setReloadToken((value) => value + 1)}>
						Try again
					</Button>
				}
				title="Could not load versions"
				tone="fail"
			>
				{loadError}
			</Notice>
		);
	} else if (versions.length === 0) {
		body = (
			<EmptyState icon={History} title="No versions yet">
				Each save records a version here.
			</EmptyState>
		);
	} else {
		body = (
			<div className="vsheet__layout">
				<nav aria-label="Versions" className="vsheet__nav">
					<ol className="vsheet__list" data-testid="versions-list">
						{versions.map((row) => {
							const active = selected?.revision === row.revision;
							return (
								<li key={row.revision}>
									<button
										aria-current={active ? "true" : undefined}
										className="vsheet__row"
										data-testid="versions-row"
										type="button"
										onClick={() => openRevision(row)}
									>
										<span className="vsheet__row-top">
											<span className="vsheet__rev num">v{row.revision}</span>
											{row.revision === currentRevision && <Badge tone="info">Current</Badge>}
										</span>
										<span className="vsheet__row-who">
											{actionLabel(row.action)} by {row.actorName ?? "unknown user"}
										</span>
										<time className="vsheet__row-when" dateTime={row.createdAt ?? undefined}>
											{formatWhen(row.createdAt)}
										</time>
									</button>
								</li>
							);
						})}
					</ol>
				</nav>
				<section aria-live="polite" className="vsheet__detail">
					{!selected ? (
						<EmptyState size="sm" title="Select a version">
							See what changed, compare it with the current revision, or restore it.
						</EmptyState>
					) : (
						<div className="stack" style={{ "--gap": "var(--space-4)" }}>
							<div className="stack" style={{ "--gap": "var(--space-2)" }}>
								<h3 className="section-title">Version {selected.revision}</h3>
								<dl className="facts">
									<dt>Action</dt>
									<dd>
										{actionLabel(selected.action)}
										{selected.action === "RESTORED" && selected.sourceRevision != null ? ` from v${selected.sourceRevision}` : ""}
									</dd>
									<dt>Author</dt>
									<dd>{selected.actorName ?? "Unknown user"}</dd>
									<dt>Saved</dt>
									<dd>{formatWhen(selected.createdAt) || "Unknown"}</dd>
									{selected.fingerprint && (
										<>
											<dt>Fingerprint</dt>
											<dd>
												<code title={selected.fingerprint}>{selected.fingerprint.slice(0, 12)}</code>
											</dd>
										</>
									)}
								</dl>
							</div>
							<SegmentedControl
								label="Compare this version"
								options={COMPARE_OPTIONS}
								size="sm"
								value={compareMode}
								onChange={(mode) => runCompare(selected, mode)}
							/>
							{error && <Notice tone="fail">{error}</Notice>}
							{comparing && !comparison ? <Skeleton label="Comparing versions" lines={4} /> : <VersionDiff comparison={comparison} />}
						</div>
					)}
				</section>
			</div>
		);
	}

	return (
		<>
			<Sheet size="md" onClose={onClose}>
				<DialogHeader
					description="Every save is kept. Restoring adds a new version and never rewrites history."
					icon={History}
					title={`Version history: ${resourceName}`}
				/>
				<DialogBody>{body}</DialogBody>
				<DialogFooter start={selected && !canRestore ? <span className="muted">Your role cannot restore versions.</span> : null}>
					<Button onClick={onClose}>Close</Button>
					{canRestoreSelected && (
						<Button icon={RotateCcw} pending={busy} variant="primary" onClick={() => setConfirming(true)}>
							Restore v{selected.revision}
						</Button>
					)}
				</DialogFooter>
			</Sheet>
			{confirming && selected && (
				<ConfirmDialog
					confirmLabel={`Restore v${selected.revision}`}
					pending={busy}
					title={`Restore v${selected.revision}?`}
					tone="primary"
					onCancel={() => !busy && setConfirming(false)}
					onConfirm={restore}
				>
					<p>
						Tracer saves the content of v{selected.revision} as a new version of {resourceName}. Current v{currentRevision} and all
						earlier versions stay in history.
					</p>
				</ConfirmDialog>
			)}
		</>
	);
}
