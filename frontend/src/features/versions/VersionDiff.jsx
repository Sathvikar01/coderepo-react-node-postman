import { Badge, EmptyState } from "../../shared/ui/index.js";

const CHANGE = {
	added: { label: "Added", tone: "ok" },
	removed: { label: "Removed", tone: "fail" },
	changed: { label: "Changed", tone: "info" },
};

const shown = (value) => (value == null ? "(none)" : String(value));

function ChangeRow({ change }) {
	const kind = CHANGE[change.change] ?? CHANGE.changed;
	return (
		<li className="vdiff__row">
			<div className="vdiff__head">
				<Badge tone={kind.tone}>{kind.label}</Badge>
				<code className="vdiff__path">{change.path}</code>
			</div>
			<dl className="vdiff__values">
				{change.change !== "added" && (
					<div className="vdiff__value vdiff__value--before">
						<dt>Before</dt>
						<dd>
							<code>{shown(change.before)}</code>
						</dd>
					</div>
				)}
				{change.change !== "removed" && (
					<div className="vdiff__value vdiff__value--after">
						<dt>After</dt>
						<dd>
							<code>{shown(change.after)}</code>
						</dd>
					</div>
				)}
			</dl>
		</li>
	);
}

// Reviewer-friendly rendering of the backend's structured diff.
// Presentation only: authority and version truth stay on the server.
export function VersionDiff({ comparison }) {
	if (!comparison) return null;
	if (comparison.identical) {
		return (
			<div className="vdiff" data-testid="version-diff">
				<EmptyState size="sm" title="No differences">
					These revisions are identical.
				</EmptyState>
			</div>
		);
	}
	const count = comparison.changes.length;
	return (
		<div className="vdiff" data-testid="version-diff">
			<p className="vdiff__summary">
				<span>
					Changes from v{comparison.before.revision} to v{comparison.after.revision}
				</span>
				<span className="muted num">
					{count} {count === 1 ? "change" : "changes"}
					{comparison.truncated ? ", showing the first 200" : ""}
				</span>
			</p>
			{count === 0 ? (
				<p className="muted">No visible differences.</p>
			) : (
				<ol className="vdiff__list">
					{comparison.changes.map((change, index) => (
						<ChangeRow change={change} key={`${change.change}-${change.path}-${index}`} />
					))}
				</ol>
			)}
		</div>
	);
}
