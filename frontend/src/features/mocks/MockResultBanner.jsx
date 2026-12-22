import { SearchX, Zap } from "lucide-react";
import { Button, Notice } from "../../shared/ui/index.js";
import { mockIndicator } from "./mock-run.js";

const TONE = { info: "info", danger: "fail", warning: "warn" };

/** Says plainly that the response below came from a saved example, not from the network. */
export function MockResultBanner({ mock, onCopyMockUrl }) {
	const indicator = mockIndicator(mock);
	if (!indicator) return null;
	return (
		<Notice
			action={
				onCopyMockUrl && (
					<Button size="sm" variant="ghost" onClick={onCopyMockUrl}>
						Copy mock URL
					</Button>
				)
			}
			className="mockbanner"
			icon={mock.matched ? Zap : SearchX}
			role="status"
			title={indicator.title}
			tone={TONE[indicator.tone] ?? "info"}
		>
			{indicator.detail} {mock.matched ? "This is not a live result." : "No network call was made. Save an example that matches, then try again."}
		</Notice>
	);
}
