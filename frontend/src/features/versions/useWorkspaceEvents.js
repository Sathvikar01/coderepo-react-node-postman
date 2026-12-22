import { useEffect, useRef } from "react";
import { apiHeaders, apiUrl } from "../../shared/api/client.js";
import { startEventStream } from "./event-stream.js";

// Phase 24B — live workspace event stream over authenticated streaming fetch().
//
// The browser never uses bare EventSource (it cannot send Authorization or
// profile headers) and the token never appears in the URL.

export function useWorkspaceEvents({ workspaceId, enabled, onEvent }) {
	const handler = useRef(onEvent);
	handler.current = onEvent;

	useEffect(() => {
		if (!workspaceId || !enabled) return undefined;
		return startEventStream({
			onEvent: (event) => handler.current?.(event),
			open: (signal, lastEventId) =>
				fetch(apiUrl(`/workspaces/${workspaceId}/events${lastEventId ? `?lastEventId=${encodeURIComponent(lastEventId)}` : ""}`), {
					headers: { Accept: "text/event-stream", ...apiHeaders() },
					signal,
				}),
		});
	}, [workspaceId, enabled]);
}
