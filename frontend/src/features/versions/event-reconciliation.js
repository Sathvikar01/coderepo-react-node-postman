// Phase 24B — advisory workspace event reconciliation.
//
// A live event is never truth: the local mutation response and a canonical
// reload are. The one thing the event must not do is mistake this session's own
// write for a collaborator's write. Each browser session stamps its mutations
// with a random `x-tracer-origin` value; the broker echoes it on the event. This
// session ignores only that exact echo — another session on the same profile has
// a different origin and still reconciles normally.

export const RESOURCE_EVENT = Object.freeze({
	IGNORE: "ignore",
	SELF: "self",
	NOTICE: "notice",
	APPLY: "apply",
});

export function isOwnSessionEvent(event, clientOrigin) {
	return Boolean(event?.originClientId) && Boolean(clientOrigin) && event.originClientId === clientOrigin;
}

// `dirty` describes whether any open tab for the touched resource has unsaved
// edits. A remote write while dirty must surface the conflict banner and never
// overwrite the draft; a remote write while clean may simply follow the tip.
//
// `seen` is the oldest revision that this session shows for the resource. The
// stream sends recent events again after a reload, and those are not news.
export function classifyResourceEvent(event, { clientOrigin = null, dirty = false, seen = null } = {}) {
	if (!event?.action) return RESOURCE_EVENT.IGNORE;
	if (seen && event.revision && event.revision <= seen) return RESOURCE_EVENT.IGNORE;
	if (isOwnSessionEvent(event, clientOrigin)) return RESOURCE_EVENT.SELF;
	return dirty ? RESOURCE_EVENT.NOTICE : RESOURCE_EVENT.APPLY;
}

// The text for a change by another session, or null when it is not news here.
// `shown` is the revision on screen before the reload. Without it, this session
// did not show the resource, so the change is only a new or already deleted item.
export function remoteUpdateText(event, shown, fresh) {
	if (!shown || !fresh || !/\.(updated|restored)$/.test(event?.action ?? "")) return null;
	return `${event.actorName ?? "A collaborator"} updated ${fresh.name} · v${fresh.revision}.`;
}
