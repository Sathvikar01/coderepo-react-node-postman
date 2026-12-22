// The live workspace event stream, without React.
//
// The stream carries metadata-only freshness signals. The server keeps the latest
// events and sends the missed ones after a reconnect.
//
// - one connection at a time: the watchdog and `stop` end the current one
// - a new try after 1 s, doubling to 30 s
// - a final stop on 401/403/404 (signed out, removed, or deleted workspace)
// - no connection in a hidden tab

const WATCHDOG_MS = 45000;
const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 30000;
// A browser allows six connections to one HTTP/1.1 server, and a stream holds one of
// them. Without this pause, a seventh Tracer tab could not load at all.
const HIDDEN_MS = 5000;

function parseSseBuffer(buffer, onEvent, seen) {
	// Split complete SSE frames (blank-line delimited); keep the partial tail.
	const frames = buffer.split("\n\n");
	const complete = frames.slice(0, -1);
	const rest = frames[frames.length - 1];
	for (const frame of complete) {
		let id = null;
		let event = null;
		let data = "";
		for (const line of frame.split("\n")) {
			if (line.startsWith("id: ")) id = line.slice(4).trim();
			else if (line.startsWith("event: ")) event = line.slice(7).trim();
			else if (line.startsWith("data: ")) data += line.slice(6);
		}
		if (!data || !event || event === "heartbeat") continue;
		if (id) seen.current = id;
		try {
			onEvent({ ...JSON.parse(data), id, action: event });
		} catch {
			// A malformed frame is advisory-only: drop it, keep the stream.
		}
	}
	return rest;
}

/**
 * Starts the stream and returns the function that stops it.
 * `open(signal, lastEventId)` makes the request. `page` tells if the tab is visible.
 */
export function startEventStream({ open, onEvent, page = document, watchdogMs = WATCHDOG_MS, backoffMs = BACKOFF_START_MS, hiddenMs = HIDDEN_MS }) {
	const seen = { current: null };
	let stopped = false;
	let paused = page.hidden;
	let backoff = backoffMs;
	let connection = null;
	let hiddenTimer = null;
	let wake = () => {};

	const wait = (ms) =>
		new Promise((resolve) => {
			const timer = ms === null ? null : setTimeout(resolve, ms);
			wake = () => {
				clearTimeout(timer);
				resolve();
			};
		});

	// Reads one connection to its end. False means: do not connect again.
	const read = async () => {
		const current = new AbortController();
		connection = current;
		let watchdog = null;
		const bump = () => {
			clearTimeout(watchdog);
			watchdog = setTimeout(() => current.abort(), watchdogMs);
		};
		try {
			bump();
			const response = await open(current.signal, seen.current);
			if ([401, 403, 404].includes(response.status)) {
				if (!stopped) onEvent({ action: "stream.forbidden", status: response.status });
				return false;
			}
			if (!response.ok || !response.body) throw new Error(`Stream failed with ${response.status}.`);
			backoff = backoffMs;
			const decoder = new TextDecoder();
			const reader = response.body.getReader();
			let buffer = "";
			for (;;) {
				const { done, value } = await reader.read();
				if (done || current.signal.aborted) break;
				bump();
				buffer = parseSseBuffer(buffer + decoder.decode(value, { stream: true }), onEvent, seen);
			}
		} catch {
			// A dropped connection: the loop below connects again.
		} finally {
			clearTimeout(watchdog);
			current.abort();
		}
		return true;
	};

	const run = async () => {
		while (!stopped) {
			if (paused) {
				await wait(null);
				continue;
			}
			if (!(await read())) return;
			if (stopped || paused) continue;
			const delay = backoff;
			backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
			await wait(delay);
		}
	};

	const onVisibility = () => {
		clearTimeout(hiddenTimer);
		if (page.hidden) {
			hiddenTimer = setTimeout(() => {
				paused = true;
				connection?.abort();
			}, hiddenMs);
		} else if (paused) {
			paused = false;
			backoff = backoffMs;
			wake();
		}
	};

	page.addEventListener("visibilitychange", onVisibility);
	run();
	return () => {
		stopped = true;
		clearTimeout(hiddenTimer);
		page.removeEventListener("visibilitychange", onVisibility);
		connection?.abort();
		wake();
	};
}
