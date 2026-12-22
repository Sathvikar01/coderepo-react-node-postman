// What the history list says when it has no rows to show. The first page loads
// after a short search debounce, so the panel starts in the loading state rather
// than briefly claiming there is no history.
export function historyEmptyMessage({ error = "", filtered = false, itemCount = 0, loading = false }) {
	if (itemCount > 0 || error) return null;
	if (loading) return "Loading history…";
	return filtered ? "No sends match these filters." : "No history yet. Every send is recorded here.";
}

const DAY = 86_400_000;
const midnight = (value) => new Date(value).setHours(0, 0, 0, 0);

/** Groups sends by local day, newest first as the server gives them. */
export function groupByDay(items, now = Date.now()) {
	const groups = [];
	for (const item of items) {
		const day = midnight(item.startedAt);
		if (groups.at(-1)?.day !== day) groups.push({ day, label: dayLabel(day, now), items: [] });
		groups.at(-1).items.push(item);
	}
	return groups;
}

function dayLabel(day, now) {
	if (Number.isNaN(day)) return "Unknown date";
	const days = Math.round((midnight(now) - day) / DAY);
	if (days <= 0) return "Today";
	if (days === 1) return "Yesterday";
	return new Date(day).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" });
}

/** Under a day heading an hour is enough: minutes for the last hour, then the clock time. */
export function timeInDay(value, now = Date.now()) {
	const at = new Date(value).getTime();
	if (Number.isNaN(at)) return "—";
	const minutes = Math.floor((now - at) / 60_000);
	if (minutes < 1) return "just now";
	if (minutes < 60) return `${minutes} min ago`;
	return new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

/**
 * Host and path of a display URL. A URL that starts with a variable keeps only the
 * path: "{{base_url}}" in each row hides the part that tells the rows apart.
 */
export function urlParts(displayUrl) {
	if (!displayUrl) return { host: "", path: "" };
	try {
		const url = new URL(displayUrl);
		return { host: url.host, path: `${url.pathname}${url.search}` };
	} catch {
		const path = displayUrl.replace(/^\{\{[^{}]+\}\}(?=[/?])/, "");
		return { host: "", path };
	}
}

/** The latest different requests of the history, for the start screen. */
export function recentRequests(items, limit = 5) {
	const seen = new Map();
	for (const item of items) {
		const key = [item.method, item.name, item.displayUrl].join("\n");
		if (item.displayUrl && !seen.has(key)) seen.set(key, item);
	}
	return [...seen.values()].slice(0, limit);
}
