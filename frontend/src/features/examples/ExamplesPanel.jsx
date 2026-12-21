import { useEffect, useMemo, useRef, useState } from "react";
import { BookCopy, Link2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Badge, Button, EmptyState, IconButton, Menu, MethodTag, Notice, SearchInput, Skeleton, StatusCode } from "../../shared/ui/index.js";
import { exampleApi } from "./example.api.js";
import { describeExample } from "./example-draft.js";

/** Groups examples by the path they match, so every endpoint shows its variants together. */
function groupByPath(items) {
	const groups = new Map();
	for (const example of items) {
		const summary = describeExample(example);
		if (!groups.has(summary.path)) groups.set(summary.path, []);
		groups.get(summary.path).push({ example, summary });
	}
	return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function ExamplesPanel({ onChanged, onCreate, onCopyMockUrl, onDelete, onEdit, refreshToken = 0 }) {
	const [items, setItems] = useState([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	const [query, setQuery] = useState("");
	const requestId = useRef(0);

	useEffect(() => {
		const id = ++requestId.current;
		setLoading(true);
		setError("");
		exampleApi
			.list()
			.then((data) => {
				if (id === requestId.current) setItems(data);
			})
			.catch((caught) => {
				if (id === requestId.current) setError(caught.message);
			})
			.finally(() => {
				if (id === requestId.current) setLoading(false);
			});
	}, [refreshToken]);

	const needle = query.trim().toLowerCase();
	const groups = useMemo(() => {
		const visible = needle
			? items.filter((example) => {
					const summary = describeExample(example);
					return `${example.name ?? ""} ${summary.method} ${summary.path} ${summary.status}`.toLowerCase().includes(needle);
				})
			: items;
		return groupByPath(visible);
	}, [items, needle]);

	return (
		<div className="navpanel examples">
			<div className="navpanel__header">
				<h2 className="navpanel__title">Examples</h2>
				{items.length > 0 && <Badge className="num">{items.length}</Badge>}
				<div className="navpanel__actions">
					<IconButton icon={Link2} label="Copy mock URL" size="sm" onClick={onCopyMockUrl} />
					<IconButton disabled={loading} icon={RefreshCw} label="Refresh examples" size="sm" onClick={onChanged} />
					<IconButton icon={Plus} label="New example" size="sm" onClick={onCreate} />
				</div>
			</div>
			{items.length > 0 && (
				<div className="navpanel__tools">
					<SearchInput label="Search examples" placeholder="Search name or path" value={query} onChange={(event) => setQuery(event.target.value)} />
				</div>
			)}
			<div className="navpanel__body">
				{loading && items.length === 0 ? (
					<Skeleton label="Loading examples" lines={4} />
				) : error ? (
					<Notice
						action={
							<Button size="sm" variant="ghost" onClick={onChanged}>
								Try again
							</Button>
						}
						title="Examples did not load"
						tone="fail"
					>
						{error}
					</Notice>
				) : items.length === 0 ? (
					<EmptyState
						action={
							<Button icon={Plus} size="sm" onClick={onCreate}>
								New example
							</Button>
						}
						icon={BookCopy}
						size="sm"
						title="No examples yet"
					>
						Send a request, then choose Save as example to build a mock response.
					</EmptyState>
				) : groups.length === 0 ? (
					<p className="examples__empty" role="status">
						No examples match “{query.trim()}”.
					</p>
				) : (
					groups.map(([path, entries]) => (
						<section aria-label={`Examples for ${path}`} className="examples__group" key={path}>
							<h3 className="examples__path" title={path}>
								{path}
							</h3>
							<ul className="examples__list">
								{entries.map(({ example, summary }) => (
									<li className="navrow examples__row" key={example._id}>
										<button
											className="navrow__main"
											title={`${summary.method} ${path}. ${summary.rules} match ${summary.rules === 1 ? "rule" : "rules"}. ${summary.source}.`}
											type="button"
											onClick={() => onEdit(example)}
										>
											<MethodTag className="examples__method" method={summary.method} />
											<span className="examples__text">
												<span className="navrow__title">{example.name || "Untitled example"}</span>
												<span className="examples__info">
													{summary.rules} {summary.rules === 1 ? "rule" : "rules"} · {summary.source}
												</span>
											</span>
											<span className="navrow__meta examples__meta">
												<StatusCode status={summary.status || null} />
											</span>
										</button>
										<span className="navrow__actions">
											<Menu
												items={[
													{ label: "Edit example", icon: Pencil, onSelect: () => onEdit(example) },
													{ separator: true },
													{ label: "Delete example", icon: Trash2, tone: "danger", onSelect: () => onDelete(example) },
												]}
												label={`Actions for ${example.name || "example"}`}
												size="sm"
											/>
										</span>
									</li>
								))}
							</ul>
						</section>
					))
				)}
			</div>
			<p className="navpanel__footer">
				Mock send answers the current request from these examples. Nothing goes over the network and nothing is written to history.
			</p>
		</div>
	);
}
