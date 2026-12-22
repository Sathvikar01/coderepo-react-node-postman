import { useEffect, useState } from "react";
import { MethodTag, statusTone } from "../../shared/ui/index.js";
import { historyApi } from "./history.api.js";
import { recentRequests, timeInDay, urlParts } from "./history-view.js";

/**
 * Start screen list: the latest requests, or a few saved ones before the first send.
 * It stays empty while it loads, so nothing jumps under the pointer.
 */
export function StartList({ onOpenRecent, onOpenSaved, saved }) {
	const [recent, setRecent] = useState(null);
	useEffect(() => {
		let current = true;
		historyApi.list({ limit: 25 }).then(
			(page) => current && setRecent(recentRequests(page.items)),
			() => current && setRecent([]),
		);
		return () => {
			current = false;
		};
	}, []);

	if (recent === null) return <div className="start__list" aria-busy="true" />;
	const rows =
		recent.length > 0
			? recent.map((item) => ({
					id: item.executionId,
					method: item.method ?? "GET",
					name: item.name || urlParts(item.displayUrl).path,
					path: urlParts(item.displayUrl).path,
					status: item.statusCode,
					time: timeInDay(item.startedAt),
					open: () => onOpenRecent(item),
				}))
			: saved.map(({ collection, request }) => ({
					id: request.id,
					method: request.method,
					name: request.name,
					path: urlParts(request.urlTemplate).path,
					time: collection.name,
					open: () => onOpenSaved(collection, request),
				}));
	if (rows.length === 0) return null;
	return (
		<section aria-labelledby="start-list-title" className="start__list" data-testid="start-list">
			<h2 className="start__list-title" id="start-list-title">
				{recent.length > 0 ? "Recent requests" : "Try a saved request"}
			</h2>
			<ul>
				{rows.map((row) => (
					<li key={row.id}>
						<button className="start__row" type="button" onClick={row.open}>
							<MethodTag method={row.method} short />
							<span className="start__row-name">{row.name}</span>
							<span className="start__row-path">{row.path}</span>
							{row.status && <span className={`start__row-status history__status--${statusTone(row.status)} num`}>{row.status}</span>}
							<span className="start__row-time">{row.time}</span>
						</button>
					</li>
				))}
			</ul>
		</section>
	);
}
