import { BookmarkPlus, Link2, Zap } from "lucide-react";
import { Button, Menu } from "../../shared/ui/index.js";

/**
 * What a response and its saved examples can do. With a response, the actions sit
 * at the end of its status line. Without one, "Mock send" is the way to get an answer.
 */
export function ExampleActions({ busy = false, canSave = false, mockRoute = "", onCopyMockUrl, onMockSend, onSaveExample }) {
	const copyItem = {
		disabled: !mockRoute,
		icon: Link2,
		label: "Copy mock URL",
		hint: mockRoute ? undefined : "Save an example first",
		onSelect: onCopyMockUrl,
	};
	if (canSave)
		return (
			<div aria-label="Examples and mocks" className="exactions" role="group">
				<Button disabled={busy} icon={BookmarkPlus} size="sm" variant="ghost" onClick={onSaveExample}>
					Save as example
				</Button>
				<Menu items={[{ disabled: busy, icon: Zap, label: "Mock send", onSelect: onMockSend }, copyItem]} label="Mock actions" size="sm">
					Mock
				</Menu>
			</div>
		);
	return (
		<div aria-label="Examples and mocks" className="exactions exactions--empty" role="group">
			<Button icon={Zap} pending={busy} size="sm" onClick={onMockSend}>
				{busy ? "Mocking…" : "Mock send"}
			</Button>
			<p className="exactions__hint">Answers from your saved examples. Nothing goes over the network.</p>
		</div>
	);
}
