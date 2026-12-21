import { Button, Notice } from "../../shared/ui/index.js";

// Conflict-aware remote-change notice for a dirty local draft.
//
// The draft is NEVER overwritten. The user chooses: compare the versions,
// reload the remote (discarding the draft), or keep editing. A later stale save
// still meets the server's attributed 409 — no hidden merge.
export function RemoteChangeBanner({ actorName, onCompare, onKeepEditing, onReload, resourceName, revision }) {
	return (
		<div className="remote-change" data-testid="remote-change-banner">
			<Notice
				action={
					<div className="row row--wrap remote-change__actions">
						<Button size="sm" onClick={onReload}>
							Reload
						</Button>
						<Button size="sm" onClick={onCompare}>
							Compare
						</Button>
						<Button size="sm" variant="ghost" onClick={onKeepEditing}>
							Keep editing
						</Button>
					</div>
				}
				role="alert"
				title={`${actorName ?? "A collaborator"} saved ${resourceName} as v${revision}`}
				tone="warn"
			>
				Your draft is based on an older revision and was not overwritten. Reload discards your draft.
			</Notice>
		</div>
	);
}
