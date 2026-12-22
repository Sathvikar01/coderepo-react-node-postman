import { useEffect, useRef, useState } from "react";
import {
	BookmarkPlus,
	Eye,
	FilePlus2,
	GitCompare,
	HelpCircle,
	History,
	ListFilter,
	RotateCw,
	ScrollText,
	SearchCheck,
	Trash2,
	X,
} from "lucide-react";
import {
	Badge,
	Button,
	EmptyState,
	IconButton,
	Menu,
	MethodTag,
	Notice,
	SearchInput,
	Select,
	Skeleton,
	statusTone,
} from "../../shared/ui/index.js";
import { formatDuration, OUTCOME_LABELS, relativeTime } from "../../shared/utils/format.js";
import { canInvestigateHistoryItem } from "../execution-intelligence/investigation-model.js";
import { DEFAULT_REQUEST_NAME } from "../workspace/workspace-reducer.js";
import { historyApi } from "./history.api.js";
import { groupByDay, historyEmptyMessage, timeInDay, urlParts } from "./history-view.js";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];

const OUTCOME_TONE = {
	response: null,
	cancelled: "neutral",
	interrupted: "neutral",
	validation_error: "warn",
	timeout: "warn",
	size_limit: "warn",
	network_error: "fail",
	decode_error: "fail",
};

function pathOf(displayUrl) {
	return urlParts(displayUrl).path;
}

/**
 * Status code when one was received, and the outcome word when it is not a plain
 * completed response, so "200 · Too large" differs from a clean 200.
 */
function RowStatus({ item }) {
	const outcomeLabel = item.outcome && item.outcome !== "response" ? (OUTCOME_LABELS[item.outcome] ?? item.outcome) : "";
	const outcomeTone = OUTCOME_TONE[item.outcome] ?? "neutral";
	if (item.statusCode) {
		return (
			<span className="history__status-line" title={outcomeLabel ? `${item.statusCode} · ${outcomeLabel}` : undefined}>
				<span className={`history__status history__status--${statusTone(item.statusCode)} num`}>{item.statusCode}</span>
				{outcomeLabel && <span className={`history__status history__outcome history__status--${outcomeTone}`}>{outcomeLabel}</span>}
			</span>
		);
	}
	const label = outcomeLabel || (item.outcome === "response" ? OUTCOME_LABELS.response : "No status");
	return (
		<span className="history__status-line" title={label}>
			<span className={`history__status history__outcome history__status--${outcomeTone}`}>{label}</span>
		</span>
	);
}

export function HistoryPanel({ compareBaseId, onAnalyze, onCompare, onDelete, onInvestigate, onOpen, onResend, onSaveAs, onWhy, onClear, refreshToken }) {
	const [items, setItems] = useState([]);
	const [cursor, setCursor] = useState(null);
	const [query, setQuery] = useState("");
	const [method, setMethod] = useState("");
	const [outcome, setOutcome] = useState("");
	const [filtersOpen, setFiltersOpen] = useState(false);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const searchTimer = useRef(null);
	const requestId = useRef(0);
	const mounted = useRef(true);

	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	const load = async ({ append = false, nextCursor = null } = {}) => {
		const id = ++requestId.current;
		setLoading(true);
		setError("");
		try {
			const page = await historyApi.list({
				cursor: nextCursor,
				limit: 25,
				method: method || undefined,
				outcome: outcome || undefined,
				q: query || undefined,
			});
			if (id !== requestId.current || !mounted.current) return;
			setItems((current) => (append ? [...current, ...page.items] : page.items));
			setCursor(page.nextCursor);
		} catch (caught) {
			if (id !== requestId.current || !mounted.current) return;
			setError(caught.message);
		} finally {
			if (id === requestId.current && mounted.current) setLoading(false);
		}
	};

	useEffect(() => {
		clearTimeout(searchTimer.current);
		searchTimer.current = setTimeout(() => load(), 220);
		return () => clearTimeout(searchTimer.current);
	}, [query, method, outcome, refreshToken]);

	const filtered = Boolean(query || method || outcome);
	const activeFilters = (method ? 1 : 0) + (outcome ? 1 : 0);
	const showFilters = filtersOpen || activeFilters > 0;
	const emptyMessage = historyEmptyMessage({ error, filtered, itemCount: items.length, loading });
	const baseItem = compareBaseId ? items.find((item) => item.executionId === compareBaseId) : null;

	const menuItems = (item) => {
		const id = item.executionId;
		const isBase = compareBaseId === id;
		const compareLabel = isBase ? "Clear compare base" : compareBaseId ? "Compare with base" : "Set as compare base";
		return [
			{ label: "Inspect response", icon: Eye, onSelect: () => onOpen(id) },
			{ label: "Open as new request", icon: FilePlus2, onSelect: () => onOpen(id, { reopen: true }) },
			{ label: "Resend", icon: RotateCw, onSelect: () => onResend(id) },
			{ label: "Save as request", icon: BookmarkPlus, onSelect: () => onSaveAs(id) },
			{ separator: true },
			{ label: compareLabel, icon: isBase ? X : GitCompare, onSelect: () => onCompare(id) },
			{ label: "Open passport", icon: ScrollText, onSelect: () => onAnalyze(id) },
			...(onWhy ? [{ label: "Why?", icon: HelpCircle, onSelect: () => onWhy(id) }] : []),
			...(onInvestigate && canInvestigateHistoryItem(item)
				? [{ label: "Investigate failure", icon: SearchCheck, onSelect: () => onInvestigate(id) }]
				: []),
			{ separator: true },
			{ label: "Delete from history", icon: Trash2, tone: "danger", onSelect: () => onDelete(id) },
		];
	};

	return (
		<div className="navpanel history">
			<div className="navpanel__header">
				<h2 className="navpanel__title">History</h2>
				{items.length > 0 && (
					<Badge className="num" data-testid="history-count" title={cursor ? "Loaded so far. More are available." : "Sends shown"}>
						{items.length}
						{cursor ? "+" : ""}
					</Badge>
				)}
				<div className="navpanel__actions">
					<IconButton
						aria-expanded={showFilters}
						icon={ListFilter}
						label={activeFilters ? `Filters (${activeFilters} on)` : "Filters"}
						size="sm"
						variant={activeFilters ? "secondary" : "ghost"}
						onClick={() => setFiltersOpen((current) => !current)}
					/>
					<IconButton disabled={!filtered && !loading && items.length === 0} icon={Trash2} label="Clear history" size="sm" onClick={onClear} />
				</div>
			</div>
			<div className="navpanel__tools">
				<SearchInput
					label="Search history"
					maxLength={120}
					placeholder="Search name or URL"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
				/>
				{showFilters && (
					<div className="history__filters">
						<Select aria-label="Filter by method" size="sm" value={method} onChange={(event) => setMethod(event.target.value)}>
							<option value="">All methods</option>
							{METHODS.map((item) => (
								<option key={item} value={item}>
									{item}
								</option>
							))}
						</Select>
						<Select aria-label="Filter by outcome" size="sm" value={outcome} onChange={(event) => setOutcome(event.target.value)}>
							<option value="">All outcomes</option>
							{Object.entries(OUTCOME_LABELS).map(([value, label]) => (
								<option key={value} value={value}>
									{label}
								</option>
							))}
						</Select>
						{activeFilters > 0 && (
							<Button
								size="sm"
								variant="ghost"
								onClick={() => {
									setMethod("");
									setOutcome("");
								}}
							>
								Reset filters
							</Button>
						)}
					</div>
				)}
			</div>
			{compareBaseId && (
				<div className="history__compare" role="status">
					<GitCompare aria-hidden="true" className="history__compare-icon" size={14} strokeWidth={1.75} />
					<p className="history__compare-text">
						<span className="history__compare-title">Compare base selected</span>
						<span className="history__compare-hint">
							{baseItem ? `${baseItem.method ?? ""} ${baseItem.name ?? pathOf(baseItem.displayUrl)}`.trim() : "Base is not in this list."} Choose
							Compare with base on another send.
						</span>
					</p>
					<IconButton icon={X} label="Clear compare base" size="sm" onClick={() => onCompare(compareBaseId)} />
				</div>
			)}
			<div className="navpanel__body" aria-busy={loading || undefined}>
				{error && (
					<Notice
						action={
							<Button size="sm" variant="ghost" onClick={() => load()}>
								Try again
							</Button>
						}
						title="History did not load"
						tone="fail"
					>
						{error}
					</Notice>
				)}
				{loading && items.length === 0 && !error ? (
					<Skeleton label="Loading history" lines={6} />
				) : (
					emptyMessage && (
						<div role="status">
							<EmptyState icon={filtered ? ListFilter : History} size="sm" title={filtered ? "No matches" : "No history yet"}>
								{emptyMessage}
							</EmptyState>
						</div>
					)
				)}
				{groupByDay(items).map((group) => (
					<section className="history__day" key={group.day}>
					<h3 className="history__day-title">{group.label}</h3>
					<ul className="history__list">
						{group.items.map((item) => {
							const isBase = compareBaseId === item.executionId;
							const { host, path } = urlParts(item.displayUrl);
							// The default name says nothing, so an unsaved request shows its path as the title.
							const named = Boolean(item.name) && item.name !== DEFAULT_REQUEST_NAME;
							const title = (named && item.name) || path || DEFAULT_REQUEST_NAME;
							const subPath = named && item.name !== path ? path : "";
							const duration = item.durationMs != null ? formatDuration(item.durationMs) : "";
							return (
								<li className={`navrow history__row${isBase ? " is-selected" : ""}`} data-testid="history-item" key={item.executionId}>
									<button
										className="navrow__main history__main"
										title={item.displayUrl ?? undefined}
										type="button"
										onClick={() => onOpen(item.executionId)}
									>
										<MethodTag className="history__method" method={item.method ?? "?"} short />
										<span className="history__text">
											<span className="history__line">
												<span className="navrow__title history__title">{title}</span>
												{isBase && <Badge tone="info">Base</Badge>}
												<RowStatus item={item} />
											</span>
											<span className="history__line">
												<span className="history__path">
													{host && <span className="history__host">{host}</span>}
													{subPath}
												</span>
												<span className="history__time">
													{duration && <span className="num">{duration} · </span>}
													{timeInDay(item.startedAt)}
												</span>
											</span>
										</span>
									</button>
									<span className="navrow__actions">
										<Menu items={menuItems(item)} label={`Actions for ${title}`} size="sm" />
									</span>
								</li>
							);
						})}
					</ul>
					</section>
				))}
				{cursor && (
					<Button className="history__more" pending={loading} size="sm" variant="ghost" onClick={() => load({ append: true, nextCursor: cursor })}>
						Load more
					</Button>
				)}
			</div>
			{items.length > 0 && (
				<p className="navpanel__footer">History keeps results for 7 days. Bodies are trimmed to the newest 200 completed sends per profile.</p>
			)}
		</div>
	);
}
