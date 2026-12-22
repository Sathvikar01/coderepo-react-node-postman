import { moveRequest, placeFolder, placeId, placeRequest } from "./collection-edit.js";

/**
 * Where a dragged row lands.
 *
 * `source` and `node` are `{kind, id, collectionId}`; `half` is the half of the
 * node under the pointer ("before" or "after"). Gives `{mark, edit}` for a move in
 * a collection, `{mark, order}` for a move of a collection, or null when the drop
 * is not possible or changes nothing.
 */
export function dropTarget(source, node, half, collections) {
	if (!source || !node) return null;
	if (source.kind === "collection") {
		if (node.kind !== "collection") return null;
		const ids = collections.map((item) => item._id);
		const order = placeId(ids, source.id, half === "before" ? node.id : (ids[ids.indexOf(node.id) + 1] ?? null));
		return order === ids ? null : { mark: { id: node.id, place: half }, order };
	}

	const collection = collections.find((item) => item._id === source.collectionId);
	if (!collection || node.collectionId !== source.collectionId) return null;
	const folders = collection.folders ?? [];
	const result = (mark, edit) => (edit(collection) === collection ? null : { mark, edit });

	if (source.kind === "folder") {
		let beforeId = folders[0]?.id ?? null;
		let mark = { id: beforeId, place: "before" };
		if (node.kind === "folder") {
			beforeId = half === "before" ? node.id : (folders[folders.findIndex((item) => item.id === node.id) + 1]?.id ?? null);
			mark = { id: node.id, place: half };
		} else if (node.kind === "request") {
			// Folders come first in the tree, so a folder over the root requests goes last.
			beforeId = null;
			mark = { id: folders.at(-1)?.id, place: "after" };
		}
		return result(mark, (item) => placeFolder(item, source.id, beforeId));
	}

	if (node.kind === "collection") return result({ id: node.id, place: "into" }, (item) => placeRequest(item, source.id, { folderId: null }));
	if (node.kind === "folder") return result({ id: node.id, place: "into" }, (item) => placeRequest(item, source.id, { folderId: node.id }));
	const home = (item) => (folders.some((folder) => folder.id === item.folderId) ? item.folderId : null);
	const target = collection.requests.find((item) => item.id === node.id);
	if (!target) return null;
	const folderId = home(target);
	const siblings = collection.requests.filter((item) => home(item) === folderId && item.id !== source.id);
	const beforeId = half === "before" ? node.id : (siblings[siblings.findIndex((item) => item.id === node.id) + 1]?.id ?? null);
	return result({ id: node.id, place: half }, (item) => placeRequest(item, source.id, { folderId, beforeId }));
}

/** One keyboard step (-1 or 1) for a row. Gives `{edit}`, `{order}` or null at the end of the list. */
export function stepTarget(source, delta, collections) {
	if (source.kind === "collection") {
		const ids = collections.map((item) => item._id);
		const target = ids.indexOf(source.id) + delta;
		if (target < 0 || target >= ids.length) return null;
		return { order: placeId(ids, source.id, ids[delta > 0 ? target + 1 : target] ?? null) };
	}
	const collection = collections.find((item) => item._id === source.collectionId);
	if (!collection) return null;
	if (source.kind === "request") {
		const edit = (item) => moveRequest(item, source.id, delta);
		return edit(collection) === collection ? null : { edit };
	}
	const ids = collection.folders.map((item) => item.id);
	const target = ids.indexOf(source.id) + delta;
	if (target < 0 || target >= ids.length) return null;
	return { edit: (item) => placeFolder(item, source.id, ids[delta > 0 ? target + 1 : target] ?? null) };
}

/** The collections in the saved order. A collection that is not in it yet comes last. */
export function orderCollections(collections, savedOrder) {
	const byId = new Map((collections ?? []).map((item) => [String(item._id), item]));
	const known = (savedOrder ?? []).map(String).filter((id) => byId.has(id));
	const first = [...new Set(known)].map((id) => byId.get(id));
	return [...first, ...[...byId.values()].filter((item) => !known.includes(String(item._id)))];
}
