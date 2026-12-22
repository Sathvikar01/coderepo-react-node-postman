const newId = () => crypto.randomUUID();

export function cloneRequest(request) {
	return { ...structuredClone(request), id: newId(), folderId: request.folderId ?? null };
}

export function addRequest(aggregate, request, folderId = null, position = "end") {
	const next = { ...aggregate, requests: [...aggregate.requests] };
	const entry = { ...structuredClone(request), id: newId(), folderId: folderId ?? null };
	if (position === "start") next.requests.unshift(entry);
	else next.requests.push(entry);
	return { aggregate: next, request: entry };
}

export function hasRequest(aggregate, requestId) {
	return Boolean(aggregate?.requests?.some((item) => item.id === requestId));
}

export function updateRequest(aggregate, request) {
	// The tree owns the folder: a draft opened before a move must not move the request back.
	return {
		...aggregate,
		requests: aggregate.requests.map((item) =>
			item.id === request.id ? { ...structuredClone(request), folderId: item.folderId ?? null } : item,
		),
	};
}

export function removeRequest(aggregate, requestId) {
	return { ...aggregate, requests: aggregate.requests.filter((item) => item.id !== requestId) };
}

export function duplicateRequest(aggregate, requestId) {
	const index = aggregate.requests.findIndex((item) => item.id === requestId);
	if (index === -1) return aggregate;
	const copy = cloneRequest(aggregate.requests[index]);
	copy.name = `${copy.name} copy`;
	const requests = [...aggregate.requests];
	requests.splice(index + 1, 0, copy);
	return { ...aggregate, requests };
}

/** The folder that shows the request. A folder id that is gone counts as the collection root. */
function homeOf(aggregate, request) {
	return aggregate.folders.some((folder) => folder.id === request.folderId) ? request.folderId : null;
}

const requestsIn = (aggregate, folderId) => aggregate.requests.filter((item) => homeOf(aggregate, item) === folderId);

/**
 * Put a request before another request of a folder, or last in it.
 * A `folderId` of null is the collection root. Gives the same object when nothing moves.
 */
export function placeRequest(aggregate, requestId, { folderId = null, beforeId = null }) {
	const request = aggregate.requests.find((item) => item.id === requestId);
	if (!request || beforeId === requestId) return aggregate;
	if (folderId && !aggregate.folders.some((folder) => folder.id === folderId)) return aggregate;
	const rest = aggregate.requests.filter((item) => item.id !== requestId);
	const isHere = (item) => homeOf(aggregate, item) === folderId;
	const before = beforeId ? rest.findIndex((item) => item.id === beforeId && isHere(item)) : -1;
	const last = rest.findLastIndex(isHere);
	const index = before >= 0 ? before : last >= 0 ? last + 1 : rest.length;
	const next = { ...aggregate, requests: rest.toSpliced(index, 0, { ...request, folderId }) };
	if (homeOf(aggregate, request) === folderId) {
		const order = (list) => list.map((item) => item.id).join();
		if (order(requestsIn(aggregate, folderId)) === order(requestsIn(next, folderId))) return aggregate;
	}
	return next;
}

/**
 * One step up or down in the order that the tree shows: folders first, then the
 * root. At the edge of a folder the request goes on into the next one.
 */
export function moveRequest(aggregate, requestId, delta) {
	const request = aggregate.requests.find((item) => item.id === requestId);
	if (!request) return aggregate;
	const home = homeOf(aggregate, request);
	const siblings = requestsIn(aggregate, home);
	const target = siblings.findIndex((item) => item.id === requestId) + delta;
	if (target >= 0 && target < siblings.length) {
		const beforeId = siblings[delta > 0 ? target + 1 : target]?.id ?? null;
		return placeRequest(aggregate, requestId, { folderId: home, beforeId });
	}
	const homes = [...aggregate.folders.map((folder) => folder.id), null];
	const folderId = homes[homes.indexOf(home) + delta];
	if (folderId === undefined) return aggregate;
	return placeRequest(aggregate, requestId, { folderId, beforeId: delta > 0 ? (requestsIn(aggregate, folderId)[0]?.id ?? null) : null });
}

/** Where a request is now, in words for a status message. */
export function requestPosition(aggregate, requestId) {
	const request = aggregate.requests.find((item) => item.id === requestId);
	if (!request) return "";
	const home = homeOf(aggregate, request);
	const siblings = requestsIn(aggregate, home);
	const place = aggregate.folders.find((folder) => folder.id === home)?.name ?? aggregate.name;
	return `${siblings.findIndex((item) => item.id === requestId) + 1} of ${siblings.length} in ${place}`;
}

/** Put an id before another id, or last. Gives the same array when nothing moves. */
export function placeId(ids, id, beforeId = null) {
	if (!ids.includes(id) || id === beforeId) return ids;
	const rest = ids.filter((item) => item !== id);
	const before = beforeId ? rest.indexOf(beforeId) : -1;
	const next = rest.toSpliced(before >= 0 ? before : rest.length, 0, id);
	return next.join() === ids.join() ? ids : next;
}

export function placeFolder(aggregate, folderId, beforeId = null) {
	const ids = aggregate.folders.map((folder) => folder.id);
	const order = placeId(ids, folderId, beforeId);
	if (order === ids) return aggregate;
	return { ...aggregate, folders: order.map((id) => aggregate.folders.find((folder) => folder.id === id)) };
}

export function addFolder(aggregate, name) {
	const folder = { id: newId(), name };
	return { aggregate: { ...aggregate, folders: [...aggregate.folders, folder] }, folder };
}

export function renameFolder(aggregate, folderId, name) {
	return { ...aggregate, folders: aggregate.folders.map((folder) => (folder.id === folderId ? { ...folder, name } : folder)) };
}

export function deleteFolder(aggregate, folderId) {
	return {
		...aggregate,
		folders: aggregate.folders.filter((folder) => folder.id !== folderId),
		requests: aggregate.requests.map((request) => (request.folderId === folderId ? { ...request, folderId: null } : request)),
	};
}

export function duplicateFolder(aggregate, folderId) {
	const folder = aggregate.folders.find((item) => item.id === folderId);
	if (!folder) return aggregate;
	const copyId = newId();
	const copies = aggregate.requests
		.filter((request) => request.folderId === folderId)
		.map((request) => ({ ...cloneRequest(request), name: `${request.name} copy`, folderId: copyId }));
	return {
		...aggregate,
		folders: [...aggregate.folders, { id: copyId, name: `${folder.name} copy` }],
		requests: [...aggregate.requests, ...copies],
	};
}


export function moveRequestToFolder(aggregate, requestId, folderId) {
	return placeRequest(aggregate, requestId, { folderId: folderId ?? null });
}
