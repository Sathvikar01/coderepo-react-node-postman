/**
 * Saves tree moves behind the screen. Moves that follow each other quickly become
 * one save (one revision), and two saves of a collection never overlap.
 *
 * `save(aggregate, revision)` gives the saved collection.
 */
export function createMoveQueue({ save, onSaved, onFailed, delay = 400 }) {
	const entries = new Map();

	const run = async (id, entry) => {
		let from = null;
		let revision = null;
		try {
			while (entry.next) {
				const aggregate = entry.next;
				entry.next = null;
				const base = revision ?? aggregate.revision;
				const saved = await save(aggregate, base);
				from ??= base;
				revision = saved.revision;
				onSaved(saved, { from: base, pending: entry.next !== null });
			}
			return { from, revision };
		} catch (error) {
			onFailed(id, error);
			throw error;
		} finally {
			entries.delete(id);
		}
	};

	const start = (id, entry) => {
		clearTimeout(entry.timer);
		entry.running ??= run(id, entry);
		return entry.running;
	};

	return {
		push(aggregate) {
			const id = aggregate._id;
			const entry = entries.get(id) ?? { next: null, running: null, timer: null };
			entries.set(id, entry);
			entry.next = aggregate;
			if (entry.running) return;
			clearTimeout(entry.timer);
			// onFailed already reports the error; only flush() callers need it again.
			entry.timer = setTimeout(() => start(id, entry).catch(() => {}), delay);
		},
		/** Save now. Gives `{from, revision}`, or null when no move waits. Throws when the save failed. */
		async flush(id) {
			const entry = entries.get(id);
			return entry ? start(id, entry) : null;
		},
	};
}
