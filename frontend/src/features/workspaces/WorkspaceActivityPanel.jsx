import { useCallback, useEffect, useState } from "react";
import { History } from "lucide-react";
import { Button, EmptyState, Notice, Skeleton } from "../../shared/ui/index.js";
import { workspaceApi } from "./workspace.api.js";

const PAGE_SIZE = 25;

function formatWhen(value) {
	if (!value) return "";
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// Human-readable labels for the bounded action vocabulary the backend records.
const ACTION_LABELS = {
	"workspace.created": "Workspace created",
	"workspace.renamed": "Workspace renamed",
	"member.added": "Member added",
	"member.removed": "Member removed",
	"member.role_changed": "Role changed",
	"collection.created": "Collection created",
	"collection.updated": "Collection updated",
	"collection.deleted": "Collection deleted",
	"collection.restored": "Collection restored",
	"environment.created": "Environment created",
	"environment.updated": "Environment updated",
	"environment.deleted": "Environment deleted",
	"environment.restored": "Environment restored",
	"globals.updated": "Global variables updated",
};

export function actionLabel(action) {
	return ACTION_LABELS[action] ?? "Workspace change";
}

function revisionText(entry) {
	if (entry.previousRevision != null && entry.newRevision != null) return `Revision ${entry.previousRevision} to ${entry.newRevision}`;
	if (entry.newRevision != null) return `Revision ${entry.newRevision}`;
	return null;
}

// The workspace audit feed.
//
// Pure presentation over `GET /workspaces/:id/activity`. Entries are already
// secret-redacted by the backend; this component renders only what the server
// returned and never fetches a second time for hidden fields.
export function WorkspaceActivityPanel({ refreshToken = 0, workspaceId, onOpenVersions }) {
	const [entries, setEntries] = useState([]);
	const [total, setTotal] = useState(0);
	const [loading, setLoading] = useState(true);
	const [loadingMore, setLoadingMore] = useState(false);
	const [error, setError] = useState("");

	const load = useCallback(
		async (before = null) => {
			if (!workspaceId) return;
			if (before) setLoadingMore(true);
			else setLoading(true);
			try {
				const page = await workspaceApi.activity(workspaceId, { limit: PAGE_SIZE, before });
				setTotal(page.total ?? 0);
				setEntries((current) => {
					if (before) {
						const seen = new Set(current.map((entry) => entry.id));
						return [...current, ...(page.entries ?? []).filter((entry) => !seen.has(entry.id))];
					}
					return page.entries ?? [];
				});
				setError("");
			} catch (caught) {
				setError(caught.message);
			} finally {
				setLoading(false);
				setLoadingMore(false);
			}
		},
		[workspaceId],
	);

	useEffect(() => {
		load();
	}, [load, refreshToken]);

	const oldest = entries.length > 0 ? entries[entries.length - 1].createdAt : null;
	const canLoadMore = !loading && entries.length > 0 && entries.length < total && Boolean(oldest);

	return (
		<div className="wsactivity" data-testid="workspace-activity">
			{loading && <Skeleton label="Loading activity" lines={6} />}
			{!loading && error && (
				<Notice
					action={
						<Button size="sm" onClick={() => load()}>
							Try again
						</Button>
					}
					title="Could not load activity"
					tone="fail"
				>
					{error}
				</Notice>
			)}
			{!loading && !error && entries.length === 0 && (
				<EmptyState icon={History} title="No activity yet">
					Changes to members, collections and environments show here.
				</EmptyState>
			)}
			{!loading && entries.length > 0 && (
				<ol className="wsactivity__list">
					{entries.map((entry) => {
						const revision = revisionText(entry);
						const linkable =
							onOpenVersions && (entry.targetType === "collection" || entry.targetType === "environment") && entry.targetId;
						return (
							<li className="wsactivity__entry" key={entry.id}>
								<span aria-hidden="true" className="wsactivity__dot" />
								<div className="wsactivity__body">
									<p className="wsactivity__title">{actionLabel(entry.action)}</p>
									{entry.summary && <p className="wsactivity__summary">{entry.summary}</p>}
									<p className="wsactivity__meta">
										<span>{entry.actorName}</span>
										{revision && <span className="num">{revision}</span>}
										<time className="num" dateTime={entry.createdAt ?? undefined}>
											{formatWhen(entry.createdAt)}
										</time>
									</p>
									{linkable && (
										<Button
											className="wsactivity__link"
											size="sm"
											variant="ghost"
											onClick={() => onOpenVersions({ resourceType: entry.targetType, resourceId: entry.targetId, revision: entry.newRevision })}
										>
											View versions
										</Button>
									)}
								</div>
							</li>
						);
					})}
				</ol>
			)}
			{canLoadMore && (
				<div className="wsactivity__more">
					<Button pending={loadingMore} size="sm" onClick={() => load(oldest)}>
						Load older activity
					</Button>
				</div>
			)}
		</div>
	);
}
