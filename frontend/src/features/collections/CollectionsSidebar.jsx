import { useMemo, useState } from "react";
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

const cx = (...parts) => parts.filter(Boolean).join(" ");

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

function RequestRow({ active, canWrite, depth, folders, onAskDelete, onDuplicate, onMove, onMoveToFolder, onOpen, request }) {
	const moveTargets = folders.filter((folder) => folder.id !== request.folderId);
	const items = canWrite
		? [
				{ icon: ArrowUp, label: "Move up", onSelect: () => onMove(request.id, -1) },
				{ icon: ArrowDown, label: "Move down", onSelect: () => onMove(request.id, 1) },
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
		<li data-testid="tree-request">
			<div className={cx("navrow", "colnav__row", active && "is-selected")} data-testid="tree-row" style={{ "--colnav-depth": depth }}>
				<span aria-hidden="true" className="colnav__spacer" />
				<button
					aria-current={active ? "true" : undefined}
					className="navrow__main colnav__main"
					data-testid="tree-label"
					type="button"
					onClick={() => onOpen(request)}
				>
					<span className="colnav__method">
						<MethodTag method={request.method} />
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
	onDeleteCollection,
	onDeleteFolder,
	onDeleteRequest,
	onDuplicateCollection,
	onDuplicateFolder,
	onEditCollection,
	onExportCollection,
	onDuplicateRequest,
	onMoveFolder,
	onMoveRequest,
	onMoveRequestToFolder,
	onNewCollection,
	onNewFolder,
	onOpenCollection,
	onOpenDocs,
	onOpenRequest,
	onOpenVersions,
	onRenameCollection,
	onRenameFolder,
	onReorderCollection,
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

	const ordered = useMemo(() => {
		const list = collections ?? [];
		const byId = new Map(list.map((collection) => [String(collection._id), collection]));
		const result = [];
		for (const id of collectionOrder ?? []) {
			const collection = byId.get(String(id));
			if (collection) {
				result.push(collection);
				byId.delete(String(id));
			}
		}
		for (const collection of byId.values()) result.push(collection);
		return result;
	}, [collectionOrder, collections]);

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
					{ disabled: index === 0, icon: ArrowUp, label: "Move up", onSelect: () => onReorderCollection(collection._id, -1) },
					{
						disabled: index === ordered.length - 1,
						icon: ArrowDown,
						label: "Move down",
						onSelect: () => onReorderCollection(collection._id, 1),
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
						{ disabled: position === 0, icon: ArrowUp, label: "Move folder up", onSelect: () => onMoveFolder(collection, folder.id, -1) },
						{
							disabled: position === folders.length - 1,
							icon: ArrowDown,
							label: "Move folder down",
							onSelect: () => onMoveFolder(collection, folder.id, 1),
						},
						{ separator: true },
						{ icon: Trash2, label: "Delete folder", tone: "danger", onSelect: () => onDeleteFolder(collection, folder) },
					]
				: []),
		];
	};

	const renderRequests = (collection, folders, list, depth) =>
		list.map((request) => (
			<RequestRow
				active={activeRequestId === request.id}
				canWrite={canWrite}
				depth={depth}
				folders={folders}
				key={request.id}
				request={request}
				onAskDelete={(item) => setPendingDelete({ collection, request: item })}
				onDuplicate={(id) => onDuplicateRequest(collection, id)}
				onMove={(id, delta) => onMoveRequest(collection, id, delta)}
				onMoveToFolder={(id, folderId) => onMoveRequestToFolder(collection, id, folderId)}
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
						<li key={folder.id}>
							<div className="navrow colnav__row" data-testid="tree-row" style={{ "--colnav-depth": 1 }}>
								<Twisty
									label={`${folderOpen ? "Collapse" : "Expand"} ${folder.name}`}
									open={folderOpen}
									onToggle={() => toggleFolder(folder.id)}
								/>
								<button className="navrow__main colnav__main" data-testid="tree-label" type="button" onClick={() => toggleFolder(folder.id)}>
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
			<ul aria-label="Collections" className="colnav__list colnav__tree" role="list">
				{visible.map(({ collection, matches }) => {
					const index = ordered.indexOf(collection);
					const open = (matches !== null && matches.length > 0) || (expanded[collection._id] ?? false);
					const count = Array.isArray(collection.requests) ? collection.requests.length : null;
					const items = collectionItems(collection, index);
					return (
						<li key={collection._id}>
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
								<button className="navrow__main colnav__main" data-testid="tree-label" type="button" onClick={() => openCollection(collection)}>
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
