import { BookmarkPlus, Link2, Zap } from "lucide-react";
import { Button } from "../../shared/ui/index.js";

/** Quiet toolbar above the response: save the response as an example, or answer from examples. */
export function ExampleActions({ busy = false, canSave = false, mockRoute = "", onCopyMockUrl, onMockSend, onSaveExample }) {
	return (
		<div aria-label="Examples and mocks" className="exactions" role="toolbar">
			<Button
				disabled={!canSave || busy}
				icon={BookmarkPlus}
				size="sm"
				title={canSave ? undefined : "Send the request first to save its response"}
				variant="ghost"
				onClick={onSaveExample}
			>
				Save as example
			</Button>
			<Button icon={Zap} pending={busy} size="sm" title="Answer from saved examples. Nothing goes over the network." variant="ghost" onClick={onMockSend}>
				{busy ? "Mocking…" : "Mock send"}
			</Button>
			<Button
				disabled={!mockRoute}
				icon={Link2}
				size="sm"
				title={mockRoute ? undefined : "No mock URL is available for this request yet"}
				variant="ghost"
				onClick={onCopyMockUrl}
			>
				Copy mock URL
			</Button>
			<p className="exactions__hint">Send always uses the real network. Mock send never does.</p>
		</div>
	);
}
