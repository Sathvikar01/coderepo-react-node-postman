import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
	ArrowDown,
	ArrowUp,
	BookOpen,
	ChevronRight,
	Copy,
	Download,
	Folder,
	FolderInput,
	FolderPlus,
	History,
	Library,
	Pencil,
	Play,
	Plus,
	SlidersHorizontal,
	Trash2,
} from "lucide-react";
import { Button, ConfirmDialog, EmptyState, IconButton, Menu, MethodTag, SearchInput, Skeleton, Spinner } from "../../shared/ui/index.js";
import { moveRequestToFolder, requestPosition } from "./collection-edit.js";
import { orderCollections, stepTarget } from "./tree-drag.js";
import { applyTreeStop } from "./tree-focus.js";
import { useTreeDrag } from "./useTreeDrag.jsx";

const cx = (...parts) => parts.filter(Boolean).join(" ");

const MOVE_KEYS = "Alt+ArrowUp Alt+ArrowDown";

/** A name that does not fit gets a tooltip with the full text. */
function showFullName(event) {
	const title = event.currentTarget.querySelector(".navrow__title");
	if (!title) return;
	if (title.scrollWidth > title.clientWidth) event.currentTarget.title = title.textContent;
	else event.currentTarget.removeAttribute("title");
}

const includesQuery = (value, query) => String(value ?? "").toLowerCase().includes(query);

function requestMatches(request, query) {
	return includesQuery(request.name, query) || includesQuery(request.urlTemplate ?? request.url, query) || includesQuery(request.method, query);
}

function Twisty({ busy = false, label, open, onToggle }) {
	return (
		<button aria-expanded={open} aria-label={label} className="colnav__twisty" type="button" onClick={onToggle}>
			{busy ? (
				<Spinner size={14} />
			) : (
				<ChevronRight aria-hidden="true" className={cx("colnav__chevron", open && "is-open")} size={14} strokeWidth={1.75} />
			)}
		</button>
	);
}

function RequestRow({
	active,
	canMove,
	canWrite,
	collectionId,
	depth,
	folders,
	isLast,
	isFirst,
	mark,
	moving,
	onAskDelete,
	onDuplicate,
	onMove,
	onMoveToFolder,
	onOpen,
	request,
}) {
	const moveTargets = folders.filter((folder) => folder.id !== request.folderId);
	const items = canWrite
		? [
				{ disabled: isFirst, icon: ArrowUp, label: "Move up", onSelect: () => onMove(-1) },
				{ disabled: isLast, icon: ArrowDown, label: "Move down", onSelect: () => onMove(1) },
				{ icon: Copy, label: "Duplicate request", onSelect: () => onDuplicate(request.id) },
				...(request.folderId || moveTargets.length > 0 ? [{ separator: true }] : []),
				...(request.folderId
					? [{ icon: FolderInput, label: "Move to collection root", onSelect: () => onMoveToFolder(request.id, null) }]
					: []),
				...moveTargets.map((folder) => ({
					icon: FolderInput,
					label: `Move to ${folder.name}`,
					onSelect: () => onMoveToFolder(request.id, folder.id),
				})),
				{ separator: true },
				{ icon: Trash2, label: "Delete request", tone: "danger", onSelect: () => onAskDelete(request) },
			]
		: [];
	return (
		<li
			className={cx("colnav__node", moving && "is-moving")}
			data-collection={collectionId}
			data-drop={mark}
			data-id={request.id}
			data-kind="request"
			data-method={request.method}
			data-name={request.name}
			data-testid="tree-request"
		>
			<div
				className={cx("navrow", "colnav__row", "colnav__row--request", active && "is-selected")}
				data-testid="tree-row"
				style={{ "--colnav-depth": depth }}
			>
				<button
					aria-current={active ? "true" : undefined}
					aria-keyshortcuts={canMove ? MOVE_KEYS : undefined}
					className="navrow__main colnav__main"
					data-testid="tree-label"
					type="button"
					onClick={() => onOpen(request)}
					onPointerEnter={showFullName}
				>
					<span className="colnav__method">
						<MethodTag method={request.method} short />
					</span>
					<span className="navrow__title">{request.name}</span>
				</button>
				{items.length > 0 && (
					<span className="navrow__actions" data-testid="tree-actions">
						<Menu items={items} label={`Actions for ${request.name}`} size="sm" />
					</span>
				)}
			</div>
		</li>
	);
}

/**
 * Left navigator: collections → folders → requests.
 * `can` is fail-closed: an absent, partial or viewer capability set hides every
 * write action, so the UI never relies on the server's 403 to correct itself.
 */
export function CollectionsSidebar({
	activeCollectionId,
	activeRequestId,
	can,
	collections,
	collectionOrder,
	loading,
	onArrange,
	onArrangeCollections,
	onDeleteCollection,
	onDeleteFolder,
	onDeleteRequest,
	onDuplicateCollection,
	onDuplicateFolder,
	onEditCollection,
	onExportCollection,
	onDuplicateRequest,
	onNewCollection,
	onNewFolder,
	onOpenCollection,
	onOpenDocs,
	onOpenRequest,
	onOpenVersions,
	onRenameCollection,
	onRenameFolder,
	onRunCollection,
	onRunFolder,
	onTreeChange,
	tree,
}) {
	const { open: expanded, closedFolders: collapsedFolders } = tree;
	const setExpanded = (id, open) => onTreeChange((current) => ({ ...current, open: { ...current.open, [id]: open } }));
	const [opening, setOpening] = useState(null);
	const [query, setQuery] = useState("");
	const [pendingDelete, setPendingDelete] = useState(null);
	const canWrite = can?.writeCollections === true;
	const canExecute = can?.execute === true;
	const needle = query.trim().toLowerCase();

	const canMove = canWrite && !needle;
	const treeRef = useRef(null);
	const lastFocused = useRef(null);
	const before = useRef(null);
	const focusAfter = useRef(null);
	const [moved, setMoved] = useState("");

	const ordered = useMemo(() => orderCollections(collections, collectionOrder), [collectionOrder, collections]);

	const visible = useMemo(() => {
		if (!needle) return ordered.map((collection) => ({ collection, matches: null }));
		return ordered
			.map((collection) => {
				const matches = (collection.requests ?? []).filter((request) => requestMatches(request, needle));
				const nameMatch = includesQuery(collection.name, needle);
				return nameMatch || matches.length > 0 ? { collection, matches: nameMatch && matches.length === 0 ? null : matches } : null;
			})
			.filter(Boolean);
	}, [needle, ordered]);

	/** Remember where each row is, so that the next render can slide the rows to their new places. */
	const measure = () => {
		before.current = new Map([...treeRef.current.querySelectorAll("[data-kind]")].map((node) => [node.dataset.id, node.getBoundingClientRect().top]));
	};

	useLayoutEffect(() => {
		const tops = before.current;
		before.current = null;
		if (tops && treeRef.current && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
			const shifts = new Map();
			for (const node of treeRef.current.querySelectorAll("[data-kind]")) {
				const old = tops.get(node.dataset.id);
				const shift = old === undefined ? 0 : old - node.getBoundingClientRect().top;
				shifts.set(node, shift);
				// A row in a folder already moves with the folder.
				const own = shift - (shifts.get(node.parentElement.closest("[data-kind]")) ?? 0);
				if (Math.abs(own) > 1) {
					node.animate([{ transform: `translateY(${own}px)` }, { transform: "none" }], { duration: 180, easing: "cubic-bezier(0.2, 0, 0, 1)" });
				}
			}
		}
		if (focusAfter.current) {
			const row = treeRef.current?.querySelector(`[data-id="${CSS.escape(focusAfter.current)}"] .colnav__main`);
			focusAfter.current = null;
			row?.focus({ preventScroll: true });
			row?.scrollIntoView({ block: "nearest" });
		}
	}, [ordered]);

	const openFolder = (folderId) =>
		onTreeChange((current) => ({ ...current, closedFolders: { ...current.closedFolders, [folderId]: false } }));

	const arrange = (source, target, { keepFocus = false } = {}) => {
		measure();
		if (keepFocus) focusAfter.current = source.id;
		if (target.order) {
			onArrangeCollections(target.order);
			setMoved(`Moved to ${target.order.indexOf(source.id) + 1} of ${target.order.length}.`);
			return;
		}
		const next = onArrange(source.collectionId, target.edit);
		if (!next) return;
		if (source.kind === "folder") {
			setMoved(`Moved to ${next.folders.findIndex((folder) => folder.id === source.id) + 1} of ${next.folders.length}.`);
			return;
		}
		const { folderId } = next.requests.find((request) => request.id === source.id);
		// A request that went into a closed folder must stay in view.
		if (folderId && collapsedFolders[folderId]) openFolder(folderId);
		setMoved(`Moved to ${requestPosition(next, source.id)}.`);
	};

	const step = (source, delta, options) => {
		const target = stepTarget(source, delta, ordered);
		if (target) arrange(source, target, options);
	};

	const { ghostNode, mark, onPointerDown, sourceId } = useTreeDrag({
		collections: ordered,
		enabled: canMove,
		onDrop: arrange,
		onHoverClosed: openFolder,
		treeRef,
	});
	const markOf = (id) => (mark?.id === id ? mark.place : undefined);

	// The tree shows the open request: once for each request, so a folder that the
	// user closes after that stays closed.
	const activeCollection = ordered.find((collection) => collection._id === activeCollectionId);
	const activeRequest = activeCollection?.requests?.find((request) => request.id === activeRequestId);
	const revealId = activeRequest && tree.revealed !== activeRequestId ? activeRequestId : null;
	useEffect(() => {
		if (!revealId) return;
		onTreeChange((current) => ({
			open: { ...current.open, [activeCollectionId]: true },
			closedFolders: { ...current.closedFolders, ...(activeRequest.folderId ? { [activeRequest.folderId]: false } : {}) },
			revealed: revealId,
		}));
	}, [activeCollectionId, activeRequest, onTreeChange, revealId]);
	useEffect(() => {
		if (!tree.revealed) return;
		treeRef.current?.querySelector(`[data-id="${CSS.escape(tree.revealed)}"] .colnav__row`)?.scrollIntoView({ block: "nearest" });
	}, [tree.revealed]);

	const openCollection = (collection) => {
		setOpening(collection._id);
		Promise.resolve(onOpenCollection(collection))
			.catch(() => null)
			.then((result) => {
				if (result !== null) setExpanded(collection._id, true);
			})
			.finally(() => setOpening((current) => (current === collection._id ? null : current)));
	};

	const toggleCollection = (collection) => {
		if (expanded[collection._id]) setExpanded(collection._id, false);
		else openCollection(collection);
	};

	const toggleFolder = (folderId) =>
		onTreeChange((current) => ({ ...current, closedFolders: { ...current.closedFolders, [folderId]: !current.closedFolders[folderId] } }));

	// Rows come and go with every render, so the one Tab stop is set again each time.
	useLayoutEffect(() => applyTreeStop(treeRef.current, lastFocused.current));

	const onTreeFocus = (event) => {
		const id = event.target.closest?.("[data-kind]")?.dataset.id;
		if (!id || id === lastFocused.current) return;
		lastFocused.current = id;
		applyTreeStop(treeRef.current, id);
	};

	const onTreeKeyDown = (event) => {
		const row = event.target.closest?.(".colnav__main");
		if (!row || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey) return;
		const node = row.closest("[data-kind]");
		const source = { kind: node.dataset.kind, id: node.dataset.id, collectionId: node.dataset.collection };
		if (event.altKey) {
			if ((event.key !== "ArrowUp" && event.key !== "ArrowDown") || !canMove) return;
			event.preventDefault();
			step(source, event.key === "ArrowUp" ? -1 : 1, { keepFocus: true });
			return;
		}
		const rows = [...treeRef.current.querySelectorAll(".colnav__main")];
		const twisty = node.querySelector(":scope > .colnav__row > .colnav__twisty");
		const isOpen = twisty?.getAttribute("aria-expanded") === "true";
		let next = null;
		if (event.key === "ArrowDown") next = rows[rows.indexOf(row) + 1];
		else if (event.key === "ArrowUp") next = rows[rows.indexOf(row) - 1];
		else if (event.key === "Home") next = rows[0];
		else if (event.key === "End") next = rows.at(-1);
		else if (event.key === "ArrowRight" && twisty) {
			if (isOpen) next = rows[rows.indexOf(row) + 1];
			else twisty.click();
		} else if (event.key === "ArrowLeft") {
			if (isOpen) twisty.click();
			else next = node.parentElement.closest("[data-kind]")?.querySelector(".colnav__main");
		} else return;
		event.preventDefault();
		next?.focus();
	};

	const collectionItems = (collection, index) => [
		...(canExecute ? [{ icon: Play, label: "Run collection", onSelect: () => onRunCollection(collection) }] : []),
		{ icon: BookOpen, label: "Open docs", onSelect: () => onOpenDocs(collection) },
		{ icon: Download, label: "Export for Postman", onSelect: () => onExportCollection(collection) },
		...(onOpenVersions ? [{ icon: History, label: "Version history", onSelect: () => onOpenVersions(collection) }] : []),
		...(canWrite
			? [
					{ separator: true },
					{ icon: FolderPlus, label: "New folder", onSelect: () => onNewFolder(collection) },
					{ icon: Pencil, label: "Rename collection", onSelect: () => onRenameCollection(collection) },
					{ icon: Copy, label: "Duplicate collection", onSelect: () => onDuplicateCollection(collection) },
					{ icon: SlidersHorizontal, label: "Edit defaults", onSelect: () => onEditCollection(collection) },
					{ separator: true },
					{ disabled: index === 0, icon: ArrowUp, label: "Move up", onSelect: () => step({ kind: "collection", id: collection._id }, -1) },
					{
						disabled: index === ordered.length - 1,
						icon: ArrowDown,
						label: "Move down",
						onSelect: () => step({ kind: "collection", id: collection._id }, 1),
					},
					{ separator: true },
					{ icon: Trash2, label: "Delete collection", tone: "danger", onSelect: () => onDeleteCollection(collection) },
				]
			: []),
	];

	const folderItems = (collection, folder, folders) => {
		const position = folders.findIndex((item) => item.id === folder.id);
		return [
			...(canExecute ? [{ icon: Play, label: "Run folder", onSelect: () => onRunFolder(collection, folder) }] : []),
			...(canWrite
				? [
						...(canExecute ? [{ separator: true }] : []),
						{ icon: Pencil, label: "Rename folder", onSelect: () => onRenameFolder(collection, folder) },
						{ icon: Copy, label: "Duplicate folder", onSelect: () => onDuplicateFolder(collection, folder) },
						{ disabled: position === 0, icon: ArrowUp, label: "Move folder up", onSelect: () => step({ kind: "folder", id: folder.id, collectionId: collection._id }, -1) },
						{
							disabled: position === folders.length - 1,
							icon: ArrowDown,
							label: "Move folder down",
							onSelect: () => step({ kind: "folder", id: folder.id, collectionId: collection._id }, 1),
						},
						{ separator: true },
						{ icon: Trash2, label: "Delete folder", tone: "danger", onSelect: () => onDeleteFolder(collection, folder) },
					]
				: []),
		];
	};

	const renderRequests = (collection, folders, list, depth) =>
		list.map((request, index) => (
			<RequestRow
				active={activeRequestId === request.id}
				canMove={canMove}
				canWrite={canWrite}
				collectionId={collection._id}
				depth={depth}
				folders={folders}
				isFirst={index === 0 && (depth === 1 ? folders.length === 0 : request.folderId === folders[0]?.id)}
				isLast={index === list.length - 1 && depth === 1}
				key={request.id}
				mark={markOf(request.id)}
				moving={sourceId === request.id}
				request={request}
				onAskDelete={(item) => setPendingDelete({ collection, request: item })}
				onDuplicate={(id) => onDuplicateRequest(collection, id)}
				onMove={(delta) => step({ kind: "request", id: request.id, collectionId: collection._id }, delta)}
				onMoveToFolder={(id, folderId) =>
					arrange({ kind: "request", id, collectionId: collection._id }, { edit: (item) => moveRequestToFolder(item, id, folderId) })
				}
				onOpen={(item) => onOpenRequest(collection, item)}
			/>
		));

	const renderChildren = (collection, matches) => {
		const folders = collection.folders ?? [];
		const requests = matches ?? collection.requests ?? [];
		const filtering = matches !== null;
		const shownFolders = filtering ? folders.filter((folder) => requests.some((request) => request.folderId === folder.id)) : folders;
		const rootRequests = requests.filter((request) => !request.folderId || !folders.some((folder) => folder.id === request.folderId));
		if (!filtering && folders.length === 0 && requests.length === 0) {
			return (
				<p className="colnav__hint" style={{ "--colnav-depth": 1 }}>
					{canWrite ? "No requests yet. Send a request, then save it here." : "No requests in this collection."}
				</p>
			);
		}
		return (
			<ul className="colnav__list" role="list">
				{shownFolders.map((folder) => {
					const inside = requests.filter((request) => request.folderId === folder.id);
					const folderOpen = filtering || !collapsedFolders[folder.id];
					const items = folderItems(collection, folder, folders);
					return (
						<li
							className={cx("colnav__node", sourceId === folder.id && "is-moving")}
							data-collection={collection._id}
							data-drop={markOf(folder.id)}
							data-id={folder.id}
							data-kind="folder"
							data-name={folder.name}
							data-open={folderOpen}
							key={folder.id}
						>
							<div className="navrow colnav__row" data-testid="tree-row" style={{ "--colnav-depth": 1 }}>
								<Twisty
									label={`${folderOpen ? "Collapse" : "Expand"} ${folder.name}`}
									open={folderOpen}
									onToggle={() => toggleFolder(folder.id)}
								/>
								<button
									aria-expanded={folderOpen}
									aria-keyshortcuts={canMove ? MOVE_KEYS : undefined}
									className="navrow__main colnav__main"
									data-testid="tree-label"
									type="button"
									onClick={() => toggleFolder(folder.id)}
									onPointerEnter={showFullName}
								>
									<Folder aria-hidden="true" className="colnav__icon" size={14} strokeWidth={1.75} />
									<span className="navrow__title">{folder.name}</span>
									<span className="navrow__meta num">{inside.length}</span>
								</button>
								{items.length > 0 && (
									<span className="navrow__actions" data-testid="tree-actions">
										<Menu items={items} label={`Actions for ${folder.name}`} size="sm" />
									</span>
								)}
							</div>
							{folderOpen &&
								(inside.length > 0 ? (
									<ul className="colnav__list" role="list">
										{renderRequests(collection, folders, inside, 2)}
									</ul>
								) : (
									<p className="colnav__hint" style={{ "--colnav-depth": 2 }}>
										Empty folder
									</p>
								))}
						</li>
					);
				})}
				{renderRequests(collection, folders, rootRequests, 1)}
			</ul>
		);
	};

	let body;
	if (loading && ordered.length === 0) {
		body = (
			<div className="colnav__state">
				<Skeleton label="Loading collections" lines={5} />
			</div>
		);
	} else if (ordered.length === 0) {
		body = (
			<EmptyState
				action={
					canWrite ? (
						<Button icon={Plus} size="sm" variant="primary" onClick={onNewCollection}>
							New collection
						</Button>
					) : null
				}
				icon={Library}
				size="sm"
				title="No collections yet"
			>
				{canWrite ? "Create a collection to save and share requests." : "Collections that editors add to this workspace show here."}
			</EmptyState>
		);
	} else if (visible.length === 0) {
		body = (
			<EmptyState
				action={
					<Button size="sm" onClick={() => setQuery("")}>
						Clear filter
					</Button>
				}
				size="sm"
				title="No matches"
			>
				Nothing matches “{query.trim()}”. Open a collection to search its requests.
			</EmptyState>
		);
	} else {
		body = (
			<ul
				aria-label="Collections"
				className="colnav__list colnav__tree"
				ref={treeRef}
				role="list"
				onFocus={onTreeFocus}
				onKeyDown={onTreeKeyDown}
				onPointerDown={onPointerDown}
			>
				{visible.map(({ collection, matches }) => {
					const index = ordered.indexOf(collection);
					const open = (matches !== null && matches.length > 0) || (expanded[collection._id] ?? false);
					const count = Array.isArray(collection.requests) ? collection.requests.length : null;
					const items = collectionItems(collection, index);
					return (
						<li
							className={cx("colnav__node", sourceId === collection._id && "is-moving")}
							data-collection={collection._id}
							data-drop={markOf(collection._id)}
							data-id={collection._id}
							data-kind="collection"
							data-name={collection.name}
							key={collection._id}
						>
							<div
								className={cx("navrow", "colnav__row", "colnav__row--collection", activeCollectionId === collection._id && "is-current")}
								data-testid="tree-row"
								style={{ "--colnav-depth": 0 }}
							>
								<Twisty
									busy={opening === collection._id}
									label={`${open ? "Collapse" : "Expand"} ${collection.name}`}
									open={open}
									onToggle={() => toggleCollection(collection)}
								/>
								<button
									aria-keyshortcuts={canMove ? MOVE_KEYS : undefined}
									className="navrow__main colnav__main"
									data-testid="tree-label"
									type="button"
									onClick={() => openCollection(collection)}
									onPointerEnter={showFullName}
								>
									<span className="navrow__title colnav__name">{collection.name}</span>
									{count !== null && <span className="navrow__meta num">{count}</span>}
								</button>
								<span className="navrow__actions" data-testid="tree-actions">
									<Menu items={items} label={`Actions for ${collection.name}`} size="sm" />
								</span>
							</div>
							{open && renderChildren(collection, matches)}
						</li>
					);
				})}
			</ul>
		);
	}

	return (
		<section aria-labelledby="colnav-title" className="navpanel colnav">
			<header className="navpanel__header">
				<h2 className="navpanel__title" id="colnav-title">
					Collections
				</h2>
				<div className="navpanel__actions">
					{canWrite && <IconButton icon={Plus} label="New collection" size="sm" onClick={onNewCollection} />}
				</div>
			</header>
			{ordered.length > 0 && (
				<div className="navpanel__tools">
					<SearchInput label="Filter collections and requests" placeholder="Filter" value={query} onChange={(event) => setQuery(event.target.value)} />
				</div>
			)}
			<div className="navpanel__body">{body}</div>
			<p aria-live="polite" className="sr-only">
				{moved}
			</p>
			{ghostNode}
			{!canWrite && ordered.length > 0 && (
				<p className="navpanel__footer">Your role can open and inspect collections, but not change them.</p>
			)}
			{pendingDelete && (
				<ConfirmDialog
					confirmLabel="Delete request"
					title={`Delete “${pendingDelete.request.name}”?`}
					onCancel={() => setPendingDelete(null)}
					onConfirm={() => {
						const { collection, request } = pendingDelete;
						setPendingDelete(null);
						onDeleteRequest(collection, request.id);
					}}
				>
					<p>
						The request is removed from {pendingDelete.collection.name} as a new revision. You can restore it from version history.
					</p>
				</ConfirmDialog>
			)}
		</section>
	);
}
