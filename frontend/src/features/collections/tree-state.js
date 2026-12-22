import { useCallback, useEffect, useState } from "react";

const EMPTY = { open: {}, closedFolders: {} };
const storageKey = (workspaceId) => `tracer:tree:${workspaceId}`;

/** Reads the open collections and the closed folders of a workspace. Bad data gives an empty state. */
export function readTree(workspaceId, storage = globalThis.localStorage) {
	try {
		const stored = JSON.parse(storage.getItem(storageKey(workspaceId)));
		const flags = (value) => Object.fromEntries(Object.entries(value ?? {}).filter(([, flag]) => flag === true));
		return { open: flags(stored?.open), closedFolders: flags(stored?.closedFolders) };
	} catch {
		return EMPTY;
	}
}

/**
 * Which parts of the tree are open. The state lives above the navigator and in
 * this browser, so it survives a change of panel and a reload.
 */
export function useTreeState(workspaceId) {
	const [entry, setEntry] = useState({ workspaceId: null, tree: EMPTY });
	const tree = entry.workspaceId === workspaceId ? entry.tree : EMPTY;

	useEffect(() => {
		setEntry({ workspaceId, tree: workspaceId ? readTree(workspaceId) : EMPTY });
	}, [workspaceId]);

	const setTree = useCallback(
		(update) =>
			setEntry((current) => {
				const next = update(current.workspaceId === workspaceId ? current.tree : EMPTY);
				try {
					localStorage.setItem(storageKey(workspaceId), JSON.stringify(next));
				} catch {
					// Storage can be full or blocked. The tree still works for this visit.
				}
				return { workspaceId, tree: next };
			}),
		[workspaceId],
	);
	return [tree, setTree];
}
