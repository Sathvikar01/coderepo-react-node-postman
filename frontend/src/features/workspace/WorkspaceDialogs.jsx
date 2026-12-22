import { Button, ConfirmDialog, Dialog, DialogBody, DialogFooter, DialogHeader, Notice } from "../../shared/ui/index.js";
import { CollectionSettingsDialog, NewCollectionDialog, RenameDialog, SaveRequestDialog } from "../collections/CollectionDialogs.jsx";
import { CodeSnippetDialog } from "../export/CodeSnippetDialog.jsx";
import { ImportDialog } from "../import/ImportDialog.jsx";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** Collection changed under an open draft: never overwrite; reload or save a copy. */
function ConflictDialog({ busy, error, onClose, onReload, onSaveCopy }) {
	return (
		<Dialog size="sm" onClose={() => !busy && onClose()}>
			<DialogHeader closeDisabled={busy} title="Collection changed" />
			<DialogBody>
				<div className="stack">
					<p>Someone saved this collection after you opened it. Your draft is safe and was not saved.</p>
					<p className="muted">Reload the latest revision to keep editing, or save your draft as a new request.</p>
					{error && <Notice tone="fail">{error}</Notice>}
				</div>
			</DialogBody>
			<DialogFooter>
				<Button data-autofocus disabled={busy} onClick={onClose}>
					Cancel
				</Button>
				<Button disabled={busy} onClick={onReload}>
					Reload collection
				</Button>
				<Button pending={busy} variant="primary" onClick={onSaveCopy}>
					Save as a copy
				</Button>
			</DialogFooter>
		</Dialog>
	);
}

// Renders whichever workspace dialog is currently open. All state and side effects stay
// with the caller; this component only maps dialog.kind to the right surface.
export function WorkspaceDialogs({ actions, collectionAuth = null, collections, dialog, dialogError, busy, activeTab, onClose, variableNames }) {
	if (!dialog) return null;

	if (dialog.kind === "code-snippet") {
		return <CodeSnippetDialog collectionAuth={collectionAuth} request={activeTab?.request ?? null} onClose={onClose} />;
	}

	if (dialog.kind === "import") {
		return (
			<ImportDialog
				collectionCount={collections.length}
				initialText={dialog.text}
				takenNames={variableNames}
				onCancel={onClose}
				onImportCurl={actions.importCurl}
				onImportFiles={actions.importFiles}
			/>
		);
	}

	if (dialog.kind === "save-request") {
		const draftRequest = dialog.request ?? activeTab?.request;
		return (
			<SaveRequestDialog
				busy={busy}
				collections={collections}
				defaultCollectionId={dialog.collectionId ?? activeTab?.collectionId ?? null}
				error={dialogError}
				onCancel={onClose}
				onSave={(payload) =>
					actions.saveAsNewRequest(
						payload,
						draftRequest,
						Object.prototype.hasOwnProperty.call(dialog, "tabId") ? dialog.tabId : (activeTab?.id ?? null),
					)
				}
				request={draftRequest}
			/>
		);
	}

	if (dialog.kind === "collection-settings") {
		return (
			<CollectionSettingsDialog
				busy={busy}
				collection={dialog.collection}
				error={dialogError}
				onCancel={onClose}
				onSave={(payload) => actions.saveCollectionDefaults(dialog.collection, payload)}
			/>
		);
	}

	if (dialog.kind === "delete-collection") {
		const count = dialog.collection.requests?.length ?? 0;
		return (
			<ConfirmDialog
				confirmLabel="Delete collection"
				error={dialogError || null}
				pending={busy}
				title={`Delete “${dialog.collection.name}”?`}
				onCancel={onClose}
				onConfirm={() => actions.deleteCollection(dialog.collection)}
			>
				<p>
					This deletes the collection and its {plural(count, "saved request")}. History entries stay, because each one keeps its own
					snapshot.
				</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "delete-example") {
		return (
			<ConfirmDialog
				confirmLabel="Delete example"
				error={dialogError || null}
				pending={busy}
				title={`Delete “${dialog.example.name}”?`}
				onCancel={onClose}
				onConfirm={() => actions.deleteExample(dialog.example)}
			>
				<p>The mock server no longer answers with this example, and the docs no longer show it.</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "duplicate-collection") {
		return (
			<RenameDialog
				busy={busy}
				error={dialogError}
				initialValue={`${dialog.collection.name} copy`}
				label="New collection name"
				title="Duplicate collection"
				onCancel={onClose}
				onSubmit={(name) => actions.duplicateCollection(dialog.collection, name)}
			/>
		);
	}

	if (dialog.kind === "new-collection") {
		return (
			<NewCollectionDialog
				busy={busy}
				error={dialogError}
				onCancel={onClose}
				onSubmit={(payload) => actions.createCollection(payload)}
			/>
		);
	}

	if (dialog.kind === "rename-collection") {
		return (
			<RenameDialog
				busy={busy}
				error={dialogError}
				initialValue={dialog.collection.name}
				label="Collection name"
				title="Rename collection"
				onCancel={onClose}
				onSubmit={(name) => actions.renameCollection(dialog.collection, name)}
			/>
		);
	}

	if (dialog.kind === "new-folder") {
		return (
			<RenameDialog
				busy={busy}
				error={dialogError}
				initialValue=""
				label="Folder name"
				title="New folder"
				onCancel={onClose}
				onSubmit={(name) => actions.createFolder(dialog.collection, name)}
			/>
		);
	}

	if (dialog.kind === "rename-folder") {
		return (
			<RenameDialog
				busy={busy}
				error={dialogError}
				initialValue={dialog.folder.name}
				label="Folder name"
				title="Rename folder"
				onCancel={onClose}
				onSubmit={(name) => actions.renameFolder(dialog.collection, dialog.folder, name)}
			/>
		);
	}

	if (dialog.kind === "conflict") {
		const collection = collections.find((item) => item._id === dialog.collectionId) ?? dialog.collection;
		return (
			<ConflictDialog
				busy={busy}
				error={dialogError}
				onClose={onClose}
				onReload={() => actions.reloadCollection(collection._id, dialog.tabId)}
				onSaveCopy={() => actions.saveAsCopy(dialog.tabId)}
			/>
		);
	}

	if (dialog.kind === "delete-folder") {
		return (
			<ConfirmDialog
				confirmLabel="Delete folder"
				error={dialogError || null}
				pending={busy}
				title={`Delete “${dialog.folder.name}”?`}
				onCancel={onClose}
				onConfirm={() => actions.deleteFolder(dialog.collection, dialog.folder.id)}
			>
				<p>{dialog.message}</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "close-tab") {
		return (
			<ConfirmDialog confirmLabel="Discard and close" title={dialog.title} onCancel={onClose} onConfirm={() => actions.discardTab(dialog.tabId)}>
				<p>{dialog.message}</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "switch-profile") {
		return (
			<ConfirmDialog confirmLabel="Switch profile" title="Switch profile?" onCancel={onClose} onConfirm={() => actions.confirmProfileSwitch()}>
				<p>Switching profiles closes every open request tab and cancels active sends. Unsaved changes are discarded.</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "sign-out") {
		return (
			<ConfirmDialog confirmLabel="Discard and sign out" title="Sign out and discard changes?" onCancel={onClose} onConfirm={() => actions.confirmSignOut()}>
				<p>Signing out closes every open request tab and cancels active sends. Unsaved changes are discarded.</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "switch-workspace") {
		return (
			<ConfirmDialog confirmLabel="Switch workspace" title="Switch workspace?" onCancel={onClose} onConfirm={() => actions.confirmWorkspaceSwitch()}>
				<p>
					Switching workspaces closes every open request tab and cancels active sends. Unsaved changes are discarded. Each workspace keeps
					its own collections and environments.
				</p>
			</ConfirmDialog>
		);
	}

	if (dialog.kind === "clear-history") {
		return (
			<ConfirmDialog
				confirmLabel="Clear history"
				error={dialogError || null}
				pending={busy}
				title="Clear history?"
				onCancel={onClose}
				onConfirm={() => actions.clearHistory()}
			>
				<p>
					Visible history entries are hidden and their stored bodies removed. Execution receipts stay until they expire, so duplicates are
					never sent again.
				</p>
			</ConfirmDialog>
		);
	}

	return null;
}
