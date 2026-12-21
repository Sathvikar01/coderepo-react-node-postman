import { FileText, Search } from "lucide-react";
import { useId, useMemo, useRef, useState } from "react";
import { Modal } from "../../shared/components/Modal.jsx";
import { Kbd } from "../../shared/ui/index.js";

const MAX_REQUEST_RESULTS = 40;

function matches(query, ...values) {
	if (!query) return true;
	const haystack = values.filter(Boolean).join(" ").toLowerCase();
	return query
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.every((word) => haystack.includes(word));
}

/**
 * Keyboard-first launcher. It opens with no animation because people open it
 * many times a day. Actions come first; saved requests follow.
 *
 * actions: [{ id, label, group, icon, hint, run }]
 * collections: collection aggregates; only loaded requests are listed.
 */
export function CommandPalette({ actions, collections, onOpenRequest, onClose }) {
	const [query, setQuery] = useState("");
	const [cursor, setCursor] = useState(0);
	const listId = useId();
	const listReference = useRef(null);

	const results = useMemo(() => {
		const actionResults = actions
			.filter((action) => !action.hidden && matches(query, action.label, action.group, action.keywords))
			.map((action) => ({ ...action, key: `action-${action.id}` }));
		const requestResults = [];
		for (const collection of collections) {
			for (const request of collection.requests ?? []) {
				if (requestResults.length >= MAX_REQUEST_RESULTS) break;
				if (!matches(query, request.name, request.method, request.url, collection.name)) continue;
				requestResults.push({
					key: `request-${collection._id}-${request.id}`,
					label: request.name || request.url || "Untitled request",
					group: `Requests in ${collection.name}`,
					hint: request.method ?? "GET",
					detail: request.url,
					icon: FileText,
					run: () => onOpenRequest(collection, request),
				});
			}
		}
		return [...actionResults, ...requestResults];
	}, [actions, collections, onOpenRequest, query]);

	const active = Math.min(cursor, Math.max(results.length - 1, 0));

	const choose = (result) => {
		if (!result) return;
		onClose();
		result.run();
	};

	const move = (delta) => {
		if (!results.length) return;
		const next = (active + delta + results.length) % results.length;
		setCursor(next);
		listReference.current?.querySelector(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
	};

	const onKeyDown = (event) => {
		if (event.key === "ArrowDown") {
			event.preventDefault();
			move(1);
		} else if (event.key === "ArrowUp") {
			event.preventDefault();
			move(-1);
		} else if (event.key === "Enter") {
			event.preventDefault();
			choose(results[active]);
		}
	};

	let lastGroup = null;
	return (
		<Modal className="overlay overlay--palette" label="Command palette" onClose={onClose}>
			<div className="overlay__frame" data-testid="command-palette">
				<div className="palette__search">
					<Search aria-hidden="true" size={18} strokeWidth={1.75} />
					<input
						aria-activedescendant={results.length ? `${listId}-${active}` : undefined}
						aria-autocomplete="list"
						aria-controls={listId}
						aria-expanded="true"
						aria-label="Search requests and commands"
						autoComplete="off"
						className="palette__input"
						data-autofocus
						placeholder="Search requests and commands"
						role="combobox"
						spellCheck={false}
						value={query}
						onChange={(event) => {
							setQuery(event.target.value);
							setCursor(0);
						}}
						onKeyDown={onKeyDown}
					/>
				</div>
				<div className="palette__list" id={listId} ref={listReference} role="listbox" aria-label="Results">
					{results.length === 0 && <p className="palette__empty">Nothing matches “{query}”. Try a request name, a URL or a command.</p>}
					{results.map((result, index) => {
						const showGroup = result.group !== lastGroup;
						lastGroup = result.group;
						const Glyph = result.icon;
						return (
							<div key={result.key} role="presentation">
								{showGroup && (
									<div aria-hidden="true" className="palette__group">
										{result.group}
									</div>
								)}
								<div
									aria-selected={index === active}
									className="palette__item"
									data-index={index}
									id={`${listId}-${index}`}
									role="option"
									onClick={() => choose(result)}
									onMouseMove={() => index !== active && setCursor(index)}
								>
									{Glyph && <Glyph aria-hidden="true" size={16} strokeWidth={1.75} />}
									<span className="palette__label">{result.label}</span>
									{result.detail && <span className="palette__detail">{result.detail}</span>}
									{result.hint && !result.detail && <span className="palette__detail">{result.hint}</span>}
								</div>
							</div>
						);
					})}
				</div>
				<div aria-hidden="true" className="palette__foot">
					<span>
						<Kbd>↑</Kbd>
						<Kbd>↓</Kbd> move
					</span>
					<span>
						<Kbd>Enter</Kbd> open
					</span>
					<span>
						<Kbd>Esc</Kbd> close
					</span>
				</div>
			</div>
		</Modal>
	);
}
