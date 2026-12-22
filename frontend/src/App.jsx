import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { WorkspaceLogin } from "./features/auth/WorkspaceLogin.jsx";
import { authApi } from "./features/auth/auth.api.js";
import { CollectionsSidebar } from "./features/collections/CollectionsSidebar.jsx";
import { collectionApi } from "./features/collections/collection.api.js";
import { createMoveQueue } from "./features/collections/move-queue.js";
import { orderCollections } from "./features/collections/tree-drag.js";
import { useTreeState } from "./features/collections/tree-state.js";
import { CollectionRunnerDialog } from "./features/collection-runner/CollectionRunnerDialog.jsx";
import { CookiePanel } from "./features/cookies/CookiePanel.jsx";
import {
	addFolder,
	addRequest,
	deleteFolder,
	duplicateFolder,
	duplicateRequest,
	hasRequest,
	removeRequest,
	renameFolder,
	updateRequest,
} from "./features/collections/collection-edit.js";
import { DocsView } from "./features/docs/DocsView.jsx";
import { EnvironmentsDrawer } from "./features/environments/EnvironmentsDrawer.jsx";
import { environmentApi } from "./features/environments/environment.api.js";
import { useVariableScope } from "./features/variables/useVariableScope.js";
import { variablesApi } from "./features/variables/variables.api.js";
import { VariableProvider } from "./features/variables/VariableInput.jsx";
import { executionApi } from "./features/executions/execution.api.js";
import { FlightRecorderDialog } from "./features/execution-intelligence/FlightRecorderDialog.jsx";
import { InvestigationDialog } from "./features/execution-intelligence/InvestigationDialog.jsx";
import { ChangeSafetyDialog } from "./features/change-safety/ChangeSafetyDialog.jsx";
import { VerificationProofDialog } from "./features/verification-proof/VerificationProofDialog.jsx";
import { WhyInspectorDialog } from "./features/why-inspector/WhyInspectorDialog.jsx";
import { ReviewsPanel } from "./features/reviews/ReviewsPanel.jsx";
import { capsuleDraftTab } from "./features/execution-intelligence/flight-recorder-model.js";
import { exampleApi } from "./features/examples/example.api.js";
import { ExampleActions } from "./features/examples/ExampleActions.jsx";
import { ExampleDialog } from "./features/examples/ExampleDialog.jsx";
import { ExamplesPanel } from "./features/examples/ExamplesPanel.jsx";
import { mockApi } from "./features/mocks/mock.api.js";
import { MockResultBanner } from "./features/mocks/MockResultBanner.jsx";
import { runMockSend } from "./features/mocks/mock-run.js";
import { resolveRedirectUrl } from "./features/executions/redirect.js";
import { ResponseViewer } from "./features/executions/ResponseViewer.jsx";
import { HistoryPanel } from "./features/history/HistoryPanel.jsx";
import { StartList } from "./features/history/StartList.jsx";
import { historyApi } from "./features/history/history.api.js";
import { materializeReplayRequest, replayContext } from "./features/history/history-replay.js";
import { postmanFileName, toPostmanCollection } from "./features/export/postman-export.js";
import { downloadFile } from "./shared/utils/download.js";
import { applyImport, countImport, mergeGlobals } from "./features/import/import-apply.js";
import { buildImportedTab } from "./features/import/import-draft.js";
import { LocalRuntimeDialog } from "./features/local-runtime/LocalRuntimeDialog.jsx";
import { localRuntimeApi } from "./features/local-runtime/local-runtime.api.js";
import { approvedHostForUrl, EMPTY_LOCAL_RUNTIME } from "./features/local-runtime/local-runtime.js";
import { ProfilePicker } from "./features/profiles/ProfilePicker.jsx";
import { profileApi } from "./features/profiles/profile.api.js";
import { ProductDialog } from "./features/product/ProductDialog.jsx";
import { DEFAULT_PRODUCT_SURFACE } from "./features/product/product-content.js";
import { RequestBuilder } from "./features/requests/RequestBuilder.jsx";
import {
	AlertTriangle,
	Bookmark,
	CheckCircle2,
	CircleHelp,
	ClipboardCheck,
	FileInput,
	Code2,
	Cookie,
	Eye,
	FileCheck2,
	FolderTree,
	History,
	Info,
	Layers,
	Moon,
	Plus,
	Server,
	ShieldCheck,
	SlidersHorizontal,
	Sun,
	Users,
	X,
	XCircle,
} from "lucide-react";
import { Button, IconButton, Kbd, MethodTag, Notice, Spinner, statusTone } from "./shared/ui/index.js";
import { useMediaQuery } from "./shared/hooks/useMediaQuery.js";
import { MOD_KEY } from "./shared/utils/platform.js";
import { CommandPalette } from "./features/workspace/CommandPalette.jsx";
import { dialogStackSize } from "./shared/components/dialog-stack.js";
import {
	clearProfileSession,
	clearSession,
	getClientOrigin,
	hasProfileToken,
	hasSessionToken,
	readActiveWorkspaceId,
	readStoredProfileId,
	setActiveWorkspaceId,
	setProfileToken,
	setSessionToken,
	setStoredProfileId,
} from "./shared/api/client.js";
import { OUTCOME_LABELS } from "./shared/utils/format.js";
import { applyTheme, readTheme } from "./shared/utils/theme.js";
import { crossFade, revealTheme, themeOrigin } from "./shared/motion/motion.js";
import { useSlidingIndicator } from "./shared/motion/useSlidingIndicator.js";
import {
	createDraftTab,
	createInitialState,
	findOpenTab,
	MAX_TABS,
	workspaceReducer,
} from "./features/workspace/workspace-reducer.js";
import { useExecutionReconciliation } from "./features/workspace/useExecutionReconciliation.js";
import {
	isExecutionActive,
	tabKeyIntent,
	workspaceHasUnsettledWork,
	workspaceShortcutIntent,
} from "./features/workspace/workspace-workflow.js";
import { WorkspaceDialogs } from "./features/workspace/WorkspaceDialogs.jsx";
import { RemoteChangeBanner } from "./features/versions/RemoteChangeBanner.jsx";
import { classifyResourceEvent, remoteUpdateText, RESOURCE_EVENT } from "./features/versions/event-reconciliation.js";
import { useWorkspaceEvents } from "./features/versions/useWorkspaceEvents.js";
import { VersionsDialog } from "./features/versions/VersionsDialog.jsx";
import { WorkspaceHeader } from "./features/workspace/WorkspaceHeader.jsx";
import { WorkspaceDialog } from "./features/workspaces/WorkspaceDialog.jsx";
import { WorkspaceSwitcher } from "./features/workspaces/WorkspaceSwitcher.jsx";
import { workspaceApi } from "./features/workspaces/workspace.api.js";
import { resolveCapabilities } from "./features/workspaces/workspace-permissions.js";
import { TracerMark } from "./shared/components/TracerBrand.jsx";
import { useRovingTabs } from "./shared/hooks/useRovingTabs.js";
import { usePanelWidth } from "./shared/hooks/usePanelWidth.js";
import { passWheel } from "./shared/utils/pass-wheel.js";
import { useSplitPane } from "./shared/hooks/useSplitPane.js";

const RAIL_PANELS = [
	{ id: "collections", label: "Collections", icon: FolderTree },
	{ id: "history", label: "History", icon: History },
	{ id: "examples", label: "Examples", icon: Bookmark },
	{ id: "cookies", label: "Cookies", icon: Cookie },
	{ id: "reviews", label: "Reviews", icon: ClipboardCheck },
];

const RAIL_KEYS = new Set(["ArrowUp", "ArrowDown", "Home", "End"]);

/** Roving focus between rail buttons. Moves focus only; Enter or click opens the panel. */
function moveRailFocus(event) {
	if (!RAIL_KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
	const items = [...event.currentTarget.querySelectorAll("button.rail__item")];
	const index = items.indexOf(event.target.closest?.("button.rail__item"));
	if (index === -1 || items.length === 0) return;
	const last = items.length - 1;
	const next = { ArrowUp: index === 0 ? last : index - 1, ArrowDown: index === last ? 0 : index + 1, Home: 0, End: last }[event.key];
	event.preventDefault();
	items[next].focus();
}

// App toasts use success | warning | error | info; the UI tones are ok | warn | fail | info.
const TOAST_TONES = {
	success: { name: "ok", icon: CheckCircle2 },
	warning: { name: "warn", icon: AlertTriangle },
	error: { name: "fail", icon: XCircle },
	info: { name: "info", icon: Info },
};

function BootScreen() {
	return (
		<main aria-label="Opening Tracer" className="boot" role="status">
			<span className="boot__mark">
				<TracerMark size={40} title="Opening Tracer" />
			</span>
		</main>
	);
}

export default function App() {
	const [state, dispatch] = useReducer(workspaceReducer, undefined, createInitialState);
	const [theme, setTheme] = useState(readTheme);
	const railSlider = useSlidingIndicator('.rail__item[aria-current="true"]', { axis: "y" });
	const [bootstrapping, setBootstrapping] = useState(true);
	const [account, setAccount] = useState(null);
	const [profiles, setProfiles] = useState(null);
	const [profile, setProfile] = useState(null);
	const [authError, setAuthError] = useState("");
	const [loginBusy, setLoginBusy] = useState(false);
	const [collections, setCollections] = useState([]);
	const [environments, setEnvironments] = useState([]);
	const [loadingCollections, setLoadingCollections] = useState(false);
	const [sidebarTab, setSidebarTab] = useState("collections");
	const [sidebarOpen, setSidebarOpen] = useState(false);
	const [dialog, setDialog] = useState(null);
	const [docsCollectionId, setDocsCollectionId] = useState(null);
	const [busy, setBusy] = useState(false);
	const [dialogError, setDialogError] = useState("");
	const [toasts, setToasts] = useState([]);
	const [historyRefresh, setHistoryRefresh] = useState(0);
	const [variablesVersion, setVariablesVersion] = useState(0);
	const focusUrlAfterOpen = useRef(false);
	const [flightRecorder, setFlightRecorder] = useState(null);
	const [proofOpen, setProofOpen] = useState(false);
	const [proofSeed, setProofSeed] = useState(null);
	const [changeSafetyOpen, setChangeSafetyOpen] = useState(false);
	const [reviewPromotion, setReviewPromotion] = useState(null);
	const [productSurface, setProductSurface] = useState(null);
	const [investigation, setInvestigation] = useState(null);
	const [whyInspector, setWhyInspector] = useState(null);
	const [runner, setRunner] = useState(null);
	const [comparisonBaseId, setComparisonBaseId] = useState(null);
	const [examplesVersion, setExamplesVersion] = useState(0);
	const [exampleDialog, setExampleDialog] = useState(null);
	const [mockMeta, setMockMeta] = useState(null);
	const [mockBusy, setMockBusy] = useState(false);
	const [authOverrides, setAuthOverrides] = useState({});
	const [executionPolicy, setExecutionPolicy] = useState(null);
	const [localRuntime, setLocalRuntime] = useState(EMPTY_LOCAL_RUNTIME);
	const [localRuntimeBusy, setLocalRuntimeBusy] = useState(false);
	const [localRuntimeError, setLocalRuntimeError] = useState("");
	// Phase 24 — collaboration state. `workspaces` is the membership list for the
	// signed-in profile; `workspaceDetail` is the fully expanded active workspace
	// (members included) used by the Manage dialog.
	const [workspaces, setWorkspaces] = useState([]);
	const [activeWorkspaceId, setActiveWorkspace] = useState(readActiveWorkspaceId());
	const [workspaceDetail, setWorkspaceDetail] = useState(null);
	const [workspaceDialog, setWorkspaceDialog] = useState(null);
	const [workspaceError, setWorkspaceError] = useState("");
	const [workspaceActivityVersion, setWorkspaceActivityVersion] = useState(0);
	// Phase 24B — live collaboration state. `remoteNotices` keys dirty drafts whose
	// canonical resource moved remotely (`collection:<id>`); the draft is never
	// overwritten. `versionsDialog` opens history for one resource.
	const [remoteNotices, setRemoteNotices] = useState({});
	const [versionsDialog, setVersionsDialog] = useState(null);
	const tabs = useRovingTabs();
	const [navCollapsed, setNavCollapsed] = useState(false);
	const [tree, setTree] = useTreeState(activeWorkspaceId);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const isDrawer = useMediaQuery("(max-width: 1100px)");
	// One entry point for every "show this panel" request, on desktop and in the drawer.
	const showPanel = (panel) => {
		setSidebarTab(panel);
		setSidebarOpen(true);
		setNavCollapsed(false);
	};
	const splitContainer = useRef(null);
	// Room for the request while it is made, and for the answer when it is there.
	const hasResult = Boolean(state.tabs.find((tab) => tab.id === state.activeTabId)?.result);
	const split = useSplitPane(splitContainer, hasResult ? 0.4 : 0.6);
	const navigatorPanel = usePanelWidth("tracer:navigator-width", { min: 240, max: 520 });
	const toastTimers = useRef(new Set());
	const focusTabAfterClose = useRef(false);
	const maxTabs = executionPolicy?.maxOpenTabs ?? MAX_TABS;

	const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId) ?? null;
	const activeCollection = activeTab?.collectionId
		? (collections.find((collection) => collection._id === activeTab.collectionId) ?? null)
		: null;
	const activeLocalHost = activeTab
		? approvedHostForUrl(activeTab.request?.urlTemplate, localRuntime.targets.map((target) => target.host))
		: null;
	// Phase 24 — the active workspace, the caller's role in it, and the effective
	// capability set. Capabilities are fail-closed: before the membership list
	// arrives nothing is granted, so a write control can never enable optimistically.
	const activeWorkspace = workspaces.find((entry) => entry._id === activeWorkspaceId) ?? null;
	const workspaceRole = activeWorkspace?.role ?? null;
	const workspaceCapabilities = resolveCapabilities(activeWorkspace);

	const toast = useCallback((message, tone = "info") => {
		const id = crypto.randomUUID();
		// The same message again replaces the first one, and a burst never fills the screen.
		setToasts((current) => [...current.filter((item) => item.message !== message).slice(-3), { id, message, tone }]);
		const timer = setTimeout(() => {
			toastTimers.current.delete(timer);
			// Mark the toast as leaving first, so it can slide out before removal.
			setToasts((current) => current.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
			const removal = setTimeout(() => {
				toastTimers.current.delete(removal);
				setToasts((current) => current.filter((item) => item.id !== id));
			}, 240);
			toastTimers.current.add(removal);
		}, 5200);
		toastTimers.current.add(timer);
	}, []);

	useEffect(
		() => () => {
			toastTimers.current.forEach((timer) => clearTimeout(timer));
		},
		[],
	);

	const openDraftTab = useCallback(
		(tab) => {
			const existing = findOpenTab(state.tabs, tab);
			if (existing) {
				dispatch({ type: "draft/focus", tabId: existing.id });
				return true;
			}
			if (state.tabs.length >= maxTabs) {
				toast(`Close a request tab before opening another. This workspace allows ${maxTabs} open requests.`, "warning");
				return false;
			}
			dispatch({ type: "draft/open", tab });
			return true;
		},
		[maxTabs, state.tabs, toast],
	);

	useEffect(() => {
		applyTheme(theme);
	}, [theme]);

	useEffect(() => {
		const expire = (event) => {
			dispatch({ type: "session/clear" });
			clearSession();
			setAccount(null);
			setProfile(null);
			setProfiles(null);
			setAuthError(event.detail || "Your session has expired. Sign in again.");
		};
		window.addEventListener("request-desk-session-expired", expire);
		return () => window.removeEventListener("request-desk-session-expired", expire);
	}, []);

	const loadWorkspace = useCallback(async (requestedWorkspaceId = null) => {
		setLoadingCollections(true);
		try {
			// The workspace list is resolved first because every subsequent request
			// carries the chosen workspace in the `x-workspace-id` header. Switching
			// workspaces must therefore never leave a stale header behind.
			const membership = await workspaceApi.list();
			setWorkspaces(membership);
			const requested = requestedWorkspaceId || readActiveWorkspaceId();
			const resolved =
				(requested && membership.some((entry) => entry._id === requested) ? requested : null) ??
				membership.find((entry) => entry.isActive)?._id ??
				membership[0]?._id ??
				"";
			setActiveWorkspace(resolved);
			setActiveWorkspaceId(resolved);
			const [summaries, environmentSummaries, preferences, localRuntimeSettings] = await Promise.all([
				collectionApi.list(),
				environmentApi.list(),
				profileApi.preferences(),
				localRuntimeApi.get(),
			]);
			const aggregates = await Promise.all(summaries.map((summary) => collectionApi.get(summary._id)));
			setCollections(aggregates);
			setEnvironments(environmentSummaries);
			setLocalRuntime(localRuntimeSettings);
			setLocalRuntimeError("");
			if (preferences.preferences?.theme) setTheme(preferences.preferences.theme);
			dispatch({ type: "preferences/set", preferences: preferences.preferences });
			setExecutionPolicy(preferences.executionPolicy ?? null);
		} catch (error) {
			toast(error.message, "error");
		} finally {
			setLoadingCollections(false);
		}
	}, [toast]);

	useEffect(() => {
		if (!profile) {
			setMockMeta(null);
			return;
		}
		let active = true;
		mockApi
			.meta()
			.then((meta) => {
				if (active) setMockMeta(meta);
			})
			.catch(() => {
				if (active) setMockMeta(null);
			});
		return () => {
			active = false;
		};
	}, [profile, examplesVersion]);

	useEffect(() => {
		let active = true;
		const restore = async () => {
			if (!hasSessionToken()) {
				if (active) setBootstrapping(false);
				return;
			}
			let restoredAccount = null;
			try {
				restoredAccount = await authApi.session();
			} catch {
				if (active) {
					clearSession();
					setBootstrapping(false);
				}
				return;
			}
			if (!active) return;
			setAccount(restoredAccount.account);
			if (!hasProfileToken()) {
				const list = await profileApi.list();
				if (active) {
					setProfiles(list);
					setBootstrapping(false);
				}
				return;
			}
			const storedProfileId = readStoredProfileId();
			if (storedProfileId) {
				try {
					const list = await profileApi.list();
					const match = list.find((item) => item._id === storedProfileId);
					if (match) {
						setProfile(match);
						await loadWorkspace();
					}
				} catch (error) {
					if (active) setAuthError(error.message);
				}
			}
			if (active) setBootstrapping(false);
		};
		restore();
		return () => {
			active = false;
		};
	}, [loadWorkspace]);

	const login = async (email, password) => {
		setLoginBusy(true);
		setAuthError("");
		try {
			const result = await authApi.login(email, password);
			setSessionToken(result.token);
			crossFade(() => flushSync(() => setAccount(result.account)));
			setProfiles(await profileApi.list());
		} catch (error) {
			setAuthError(error.message);
		} finally {
			setLoginBusy(false);
		}
	};

	const chooseProfile = async (selected) => {
		setAuthError("");
		try {
			const result = await authApi.switchProfile(selected._id);
			setProfileToken(result.token);
			setStoredProfileId(result.profile._id);
			crossFade(() => flushSync(() => setProfile(result.profile)));
			await loadWorkspace();
		} catch (error) {
			setAuthError(error.message);
		}
	};

	const resetWorkspaceState = useCallback(() => {
		dispatch({ type: "session/clear" });
		setProfile(null);
		setCollections([]);
		setEnvironments([]);
		setAuthOverrides({});
		setExecutionPolicy(null);
		setLocalRuntime(EMPTY_LOCAL_RUNTIME);
		setLocalRuntimeBusy(false);
		setLocalRuntimeError("");
		setWorkspaces([]);
		setActiveWorkspace("");
		setWorkspaceDetail(null);
		setWorkspaceDialog(null);
		setWorkspaceError("");
		setReviewPromotion(null);
		setDialog(null);
		setDialogError("");
		setSidebarOpen(false);
		setHistoryRefresh(0);
		setExamplesVersion(0);
		setExampleDialog(null);
		setMockMeta(null);
	}, []);

	const performSignOut = async () => {
		try {
			await authApi.logout();
		} catch {
			// The stateless token is discarded locally regardless of the response.
		}
		releaseAllExecutions();
		clearSession();
		crossFade(() =>
			flushSync(() => {
				resetWorkspaceState();
				setAccount(null);
				setProfiles(null);
			}),
		);
	};

	// Signing out from the workspace discards open tabs, so unsaved drafts and
	// active sends ask first, the same way a profile switch does.
	const signOut = () => {
		if (workspaceHasUnsettledWork(state.tabs)) {
			openDialog({ kind: "sign-out" });
			return;
		}
		performSignOut();
	};

	const performProfileSwitch = () => {
		releaseAllExecutions();
		clearProfileSession();
		resetWorkspaceState();
	};

	const switchProfile = async () => {
		if (!account) return;
		try {
			setProfiles(await profileApi.list());
		} catch (error) {
			toast(error.message, "error");
			return;
		}
		if (workspaceHasUnsettledWork(state.tabs)) {
			openDialog({ kind: "switch-profile" });
			return;
		}
		performProfileSwitch();
	};

	const savePreferences = async (patch) => {
		try {
			const result = await profileApi.updatePreferences(patch);
			dispatch({ type: "preferences/set", preferences: result.preferences });
		} catch (error) {
			toast(error.message, "error");
		}
	};

	const saveLocalRuntime = async ({ enabled, targets }) => {
		setLocalRuntimeBusy(true);
		setLocalRuntimeError("");
		try {
			const updated = await localRuntimeApi.update({ expectedRevision: localRuntime.revision, enabled, targets });
			setLocalRuntime(updated);
		} catch (error) {
			setLocalRuntimeError(error.message);
			if (error.status === 409) {
				try {
					setLocalRuntime(await localRuntimeApi.get());
				} catch {
					// Keep the current view; the error message already explains the conflict.
				}
			}
		} finally {
			setLocalRuntimeBusy(false);
		}
	};

	// Phase 24 — workspace collaboration handlers. Every mutation refreshes the
	// workspace detail (so member/revision state stays truthful) and bumps the
	// activity feed. Nothing here resolves or displays a secret value.
	const reloadWorkspaceDetail = useCallback(async (workspaceId = activeWorkspaceId) => {
		if (!workspaceId) {
			setWorkspaceDetail(null);
			return null;
		}
		try {
			const detail = await workspaceApi.get(workspaceId);
			setWorkspaceDetail(detail);
			setWorkspaceError("");
			return detail;
		} catch (error) {
			setWorkspaceError(error.message);
			return null;
		}
	}, [activeWorkspaceId]);

	const openWorkspaceDialog = useCallback(
		async (mode) => {
			setWorkspaceError("");
			setWorkspaceDialog(mode);
			if (mode !== "create") await reloadWorkspaceDetail();
		},
		[reloadWorkspaceDetail],
	);

	// Not memoized: the body is only evaluated on user action, by which point
	// `releaseAllExecutions` (declared later in this component) is initialized.
	const performWorkspaceSwitch = async (workspaceId) => {
		releaseAllExecutions();
		dispatch({ type: "session/clear" });
		setCollections([]);
		setEnvironments([]);
		setWorkspaceDetail(null);
		setActiveWorkspace(workspaceId);
		setActiveWorkspaceId(workspaceId);
		await loadWorkspace(workspaceId);
		await savePreferences({ activeWorkspaceId: workspaceId });
	};

	const selectWorkspace = (workspaceId) => {
		if (!workspaceId || workspaceId === activeWorkspaceId) return;
		if (workspaceHasUnsettledWork(state.tabs)) {
			setDialogError("");
			setDialog({ kind: "switch-workspace", workspaceId });
			return;
		}
		performWorkspaceSwitch(workspaceId);
	};

	const createWorkspace = async (name) => {
		setBusy(true);
		try {
			const created = await workspaceApi.create(name);
			setWorkspaceDialog(null);
			setWorkspaceError("");
			toast(`Workspace “${created.name}” created.`);
			await performWorkspaceSwitch(created._id);
		} catch (error) {
			setWorkspaceError(error.message);
		} finally {
			setBusy(false);
		}
	};

	const runWorkspaceMutation = async (operation) => {
		setBusy(true);
		try {
			const updated = await operation();
			setWorkspaceDetail(updated);
			setWorkspaceError("");
			setWorkspaceActivityVersion((current) => current + 1);
			setWorkspaces((current) =>
				current.map((entry) =>
					entry._id === updated._id
						? { ...entry, name: updated.name, revision: updated.revision, memberCount: updated.members.length, role: updated.role, isPersonal: updated.isPersonal, capabilities: updated.capabilities }
						: entry,
				),
			);
			return true;
		} catch (error) {
			setWorkspaceError(error.message);
			if (error.status === 409) await reloadWorkspaceDetail();
			return false;
		} finally {
			setBusy(false);
		}
	};

	const addWorkspaceMember = (email, role) =>
		runWorkspaceMutation(() => workspaceApi.addMember(workspaceDetail._id, workspaceDetail.revision, email, role));

	const changeWorkspaceMemberRole = (profileId, role) => {
		runWorkspaceMutation(() => workspaceApi.changeRole(workspaceDetail._id, workspaceDetail.revision, profileId, role));
	};

	const removeWorkspaceMember = (profileId) => {
		runWorkspaceMutation(() => workspaceApi.removeMember(workspaceDetail._id, workspaceDetail.revision, profileId));
	};

	// Phase 24B — live workspace synchronization. Stream events are advisory
	// freshness signals: every handler reloads canonical server state and never
	// trusts the event as truth. Dirty local drafts are never overwritten; the
	// user picks Compare, Reload remote, or Keep editing from a banner.
	const refreshCollections = async () => {
		try {
			const summaries = await collectionApi.list();
			const aggregates = await Promise.all(summaries.map((summary) => collectionApi.get(summary._id)));
			setCollections(aggregates);
			return aggregates;
		} catch {
			return null;
		}
	};

	const refreshEnvironments = async () => {
		try {
			const summaries = await environmentApi.list();
			setEnvironments(summaries);
			return summaries;
		} catch {
			return null;
		}
	};

	const handleWorkspaceLoss = async () => {
		releaseAllExecutions();
		dispatch({ type: "session/clear" });
		setCollections([]);
		setEnvironments([]);
		setRemoteNotices({});
		setVersionsDialog(null);
		try {
			const membership = await workspaceApi.list();
			setWorkspaces(membership);
			const fallback = membership[0]?._id ?? "";
			setWorkspaceDetail(null);
			setActiveWorkspace(fallback);
			setActiveWorkspaceId(fallback);
			if (fallback) await loadWorkspace(fallback);
		} catch {
			setWorkspaceDetail(null);
		}
		toast("You no longer have access to this workspace.", "warning");
	};

	const handleWorkspaceEvent = async (event) => {
		if (!event?.action) return;
		const { action } = event;
		const ownClientOrigin = getClientOrigin();
		if (action === "stream.forbidden") {
			await handleWorkspaceLoss();
			return;
		}
		if (action.startsWith("collection.")) {
			setWorkspaceActivityVersion((current) => current + 1);
			if (action === "collection.deleted") {
				setCollections((current) => current.filter((item) => item._id !== event.resourceId));
				if (state.tabs.some((tab) => tab.collectionId === event.resourceId)) {
					toast(
						`This collection was deleted by ${event.actorName ?? "a collaborator"}. Your open drafts are preserved — use Save As to keep them.`,
						"warning",
					);
				}
				return;
			}
			const dirtyTabs = state.tabs.filter((tab) => tab.collectionId === event.resourceId && tab.dirty);
			// Before the first load there is nothing to update: the load brings the latest version.
			if (loadingCollections && collectionsNow.current.length === 0) return;
			const shown = collectionsNow.current.find((item) => item._id === event.resourceId)?.revision ?? 0;
			const decision = classifyResourceEvent(event, {
				clientOrigin: ownClientOrigin,
				dirty: dirtyTabs.length > 0,
				seen: Math.min(shown, ...dirtyTabs.map((tab) => tab.collectionRevision ?? 0)),
			});
			if (decision === RESOURCE_EVENT.IGNORE) return;
			// This session's own save response is already the source of truth for the
			// originating tab; treating its echo as a collaborator change falsely marks
			// the draft stale (event-before-response) or double-applies it.
			if (decision === RESOURCE_EVENT.SELF) return;
			const aggregates = await refreshCollections();
			const fresh = aggregates?.find((item) => item._id === event.resourceId) ?? null;
			if (!fresh) return;
			if (decision === RESOURCE_EVENT.NOTICE) {
				setRemoteNotices((current) => ({
					...current,
					[`collection:${fresh._id}`]: { actorName: event.actorName, revision: fresh.revision, resourceName: fresh.name },
				}));
				return;
			}
			dispatch({ type: "collection/remote-updated", collectionId: fresh._id, name: fresh.name, revision: fresh.revision });
			const news = remoteUpdateText(event, shown, fresh);
			if (news) toast(news, "info");
			return;
		}
		if (action.startsWith("environment.")) {
			setWorkspaceActivityVersion((current) => current + 1);
			if (action === "environment.deleted") {
				setEnvironments((current) => current.filter((item) => item._id !== event.resourceId));
				return;
			}
			// The mutation response already reconciled this session's own write; only
			// another session's change should reload and announce.
			const seen = environments.find((item) => item._id === event.resourceId)?.revision;
			if (classifyResourceEvent(event, { clientOrigin: ownClientOrigin, seen }) !== RESOURCE_EVENT.APPLY) return;
			const latest = await refreshEnvironments();
			const news = remoteUpdateText(event, seen, latest?.find((item) => item._id === event.resourceId));
			if (news) toast(news, "info");
			return;
		}
		if (action.startsWith("review.")) {
			// Phase 50 — review events are metadata-only freshness signals. Bump
			// the shared refresh token so the Reviews surface reloads canonical
			// server state with no manual reload; persistence stays authoritative.
			setWorkspaceActivityVersion((current) => current + 1);
			return;
		}
		if (action.startsWith("member.") || action.startsWith("workspace.")) {
			const detail = await reloadWorkspaceDetail();
			// Role and capabilities render from the membership list entry, not the
			// detail — merge the fresh detail so a remote role change (or rename)
			// takes effect immediately without a reload. The backend stays
			// authoritative regardless of UI timing.
			if (detail) {
				setWorkspaces((current) =>
					current.map((entry) =>
						entry._id === detail._id
							? {
									...entry,
									name: detail.name,
									revision: detail.revision,
									memberCount: detail.members?.length ?? entry.memberCount,
									role: detail.role ?? entry.role,
									isPersonal: detail.isPersonal ?? entry.isPersonal,
									// Capabilities re-derive from the fresh role: keeping the
									// previous entry's object would shadow a demotion.
									capabilities: detail.capabilities ?? undefined,
								}
							: entry,
					),
				);
			}
			setWorkspaceActivityVersion((current) => current + 1);
			const selfId = readStoredProfileId();
			if (action === "member.removed" && event.resourceId && event.resourceId === selfId) {
				await handleWorkspaceLoss();
				return;
			}
			if (action === "member.role_changed" && event.resourceId && event.resourceId === selfId) {
				toast("Your workspace role changed. Controls updated immediately.", "info");
			}
		}
	};

	useWorkspaceEvents({ workspaceId: activeWorkspaceId, enabled: Boolean(profile && activeWorkspaceId), onEvent: handleWorkspaceEvent });

	const renameWorkspace = (name) => {
		runWorkspaceMutation(() => workspaceApi.rename(workspaceDetail._id, workspaceDetail.revision, name));
	};

	const openCollection = useCallback(
		async (summary) => {
			try {
				// Moves that are not saved yet must not disappear from the tree.
				await moveQueue.current?.flush(summary._id).catch(() => null);
				const aggregate = await collectionApi.get(summary._id);
				setCollections((current) => current.map((item) => (item._id === aggregate._id ? aggregate : item)));
				// This can bring a collaborator's change, so a dirty draft keeps its own base revision.
				dispatch({ type: "collection/remote-updated", collectionId: aggregate._id, name: aggregate.name, revision: aggregate.revision });
				return aggregate;
			} catch (error) {
				toast(error.message, "error");
				return null;
			}
		},
		[toast],
	);

	const openRequest = (collection, request) => {
		openDraftTab(
			createDraftTab({
				collectionId: collection._id,
				collectionName: collection.name,
				collectionRevision: collection.revision,
				request,
			}),
		);
		setSidebarOpen(false);
	};

	/** From the command palette the focus goes to the request, not back to the old place. */
	const openRequestAndFocus = (collection, request) => {
		openRequest(collection, request);
		if (!window.matchMedia("(pointer: fine)").matches) return;
		requestAnimationFrame(() => document.querySelector('[data-testid="request-url"]')?.focus());
	};

	const updateDraft = (patch) => {
		if (!activeTab) return;
		dispatch({ type: "draft/update", tabId: activeTab.id, patch });
	};

	const openDialog = useCallback((next) => {
		setDialogError("");
		setDialog(next);
	}, []);

	const closeTab = (tabId) => {
		const tab = state.tabs.find((item) => item.id === tabId);
		if (!tab) return;
		const focusWasInTabList = Boolean(tabs.listRef.current?.contains(document.activeElement));
		if (tab.dirty) {
			focusTabAfterClose.current = focusWasInTabList;
			openDialog({
				kind: "close-tab",
				tabId,
				title: "Discard unsaved changes?",
				message: `${tab.name} has unsaved changes. Closing this tab discards them.`,
			});
			return;
		}
		focusTabAfterClose.current = focusWasInTabList;
		releaseTabExecution(tab);
		forgetTabOverride(tabId);
		dispatch({ type: "draft/close", tabId });
	};

	// Where a request resolves its variables. The send and the OAuth panel must use the same context.
	const contextFor = (tab) => ({
		...(tab.collectionId ? { collectionId: tab.collectionId, requestId: tab.request.id, collectionRevision: tab.collectionRevision } : {}),
		...(state.activeEnvironmentId ? { environmentId: state.activeEnvironmentId, environmentRevision: activeEnvironmentRevision } : {}),
		...(tab.replayHistoryId ? { replayHistoryId: tab.replayHistoryId } : {}),
	});

	const activeEnvironmentRevision = state.activeEnvironmentId
		? environments.find((environment) => environment._id === state.activeEnvironmentId)?.revision
		: undefined;

	const { scope, scopeFor } = useVariableScope({
		collection: activeCollection,
		enabled: Boolean(profile),
		environmentId: state.activeEnvironmentId,
		environmentRevision: activeEnvironmentRevision,
		refreshKey: `${historyRefresh}:${variablesVersion}`,
		workspaceId: activeWorkspaceId,
	});
	const variableContext = useMemo(
		() => ({ scope, scopeFor, onManage: () => openDialog({ kind: "environments" }) }),
		[scope, scopeFor, openDialog],
	);

	const {
		reconcile: startReconciliation,
		cancel: cancelExecution,
		clearTimer: clearExecutionTimer,
		clearAllTimers: clearExecutionTimers,
	} = useExecutionReconciliation({
		dispatch,
		onTerminal: useCallback(() => setHistoryRefresh((current) => current + 1), []),
		onStatus: useCallback(
			(tabId, status, executionId) => dispatch({ type: "draft/status", tabId, executionId, status, error: null }),
			[dispatch],
		),
	});

	const forgetTabOverride = useCallback((tabId) => {
		setAuthOverrides((current) => {
			if (!(tabId in current)) return current;
			const next = { ...current };
			delete next[tabId];
			return next;
		});
	}, []);

	// A closed tab must not leave an execution polling or a backend send running.
	const releaseTabExecution = useCallback(
		(tab) => {
			if (!tab) return;
			if (tab.executionId) clearExecutionTimer(tab.executionId);
			if (isExecutionActive(tab)) executionApi.cancel(tab.executionId).catch(() => {});
		},
		[clearExecutionTimer],
	);

	const releaseAllExecutions = useCallback(() => {
		state.tabs.forEach((tab) => {
			if (isExecutionActive(tab)) executionApi.cancel(tab.executionId).catch(() => {});
		});
		clearExecutionTimers();
	}, [clearExecutionTimers, state.tabs]);

	// Signing out, switching profiles, or expiring a session abandons every in-flight
	// reconciliation poll; the timers must not survive into the next profile.
	useEffect(() => {
		if (!profile) clearExecutionTimers();
	}, [profile, clearExecutionTimers]);

	// Restore keyboard focus to the selected tab after a keyboard close.
	useEffect(() => {
		if (!focusTabAfterClose.current) return;
		focusTabAfterClose.current = false;
		tabs.listRef.current?.querySelector('[role="tab"][aria-selected="true"]')?.focus();
	}, [state.tabs]);

	useEffect(() => {
		const warnAboutDrafts = (event) => {
			if (!state.tabs.some((tab) => tab.dirty)) return;
			event.preventDefault();
			event.returnValue = "";
		};
		window.addEventListener("beforeunload", warnAboutDrafts);
		return () => window.removeEventListener("beforeunload", warnAboutDrafts);
	}, [state.tabs]);

	const copyResolvedUrl = async (response) => {
		const location = response.headers.find((header) => header.name.toLowerCase() === "location")?.value;
		if (!location) return;
		const resolved = resolveRedirectUrl(location, response.executedUrl);
		if (!resolved.ok) {
			toast(resolved.reason === "scheme" ? "This redirect is not an HTTP(S) URL." : "This redirect URL is invalid.", "warning");
			return;
		}
		try {
			if (!navigator.clipboard) throw new Error("clipboard unavailable");
			await navigator.clipboard.writeText(resolved.url);
			toast("Resolved URL copied.");
		} catch {
			toast("The clipboard is not available in this browser.", "warning");
		}
	};

	const exampleActions = (
		<ExampleActions
			busy={mockBusy}
			canSave={Boolean(activeTab?.result?.response)}
			mockRoute={mockMeta?.route ?? ""}
			onCopyMockUrl={() => copyMockUrl()}
			onMockSend={() => mockSend()}
			onSaveExample={() => {
				setDialogError("");
				setExampleDialog({ mode: "from-response", example: null });
			}}
		/>
	);

	const responsePanel = (result) =>
		result ? (
			<ResponseViewer
				actions={exampleActions}
				result={result}
				onCopyUrl={copyResolvedUrl}
				onInvestigate={(executionId) => openInvestigation(executionId)}
				variableFix={{
					activeEnvironmentId: state.activeEnvironmentId,
					environments,
					onManage: () => openDialog({ kind: "environments" }),
					onSend: send,
					onUse: changeEnvironment,
				}}
			/>
		) : (
			<section aria-label="Response" className="awaiting" data-testid="response-awaiting">
				<p className="awaiting__title">No response yet</p>
				<p className="awaiting__body">Send the request to see its status, timing, headers and body. Each send goes to History with secrets redacted.</p>
				<p className="awaiting__keys">
					<span>
						<Kbd>{MOD_KEY}</Kbd>
						<Kbd>Enter</Kbd> send
					</span>
					<span>
						<Kbd>{MOD_KEY}</Kbd>
						<Kbd>S</Kbd> save
					</span>
				</p>
				{exampleActions}
			</section>
		);

	const send = async () => {
		if (!activeTab || ["running", "reconciling"].includes(activeTab.status)) return;
		const executionId = crypto.randomUUID();
		dispatch({ type: "draft/dispatched", tabId: activeTab.id, executionId });
		forgetTabOverride(activeTab.id);
		const input = {
			executionId,
			tabId: activeTab.id,
			draftVersion: activeTab.draftVersion,
			request: activeTab.request,
			context: contextFor(activeTab),
			...(authOverrides[activeTab.id] ? { authOverride: authOverrides[activeTab.id] } : {}),
		};
		try {
			const result = await executionApi.send(input);
			dispatch({ type: "draft/result", tabId: activeTab.id, executionId, result });
			setHistoryRefresh((current) => current + 1);
			// The response area explains it. Only where that area can be out of view, a message says it too.
			if (result.outcome === "validation_error" && window.matchMedia("(max-width: 767px), (max-height: 560px)").matches) toast(result.error?.message ?? "The request could not be sent.", "error");
		} catch (error) {
			if (error.status && error.status < 500) {
				dispatch({ type: "draft/status", tabId: activeTab.id, executionId, status: "error", error: error.message });
				toast(error.message, "error");
				return;
			}
			dispatch({
				type: "draft/status",
				tabId: activeTab.id,
				executionId,
				status: "reconciling",
				error: error.message,
			});
			startReconciliation(activeTab.id, executionId);
		}
	};

	const copyMockUrl = async () => {
		if (!mockMeta?.route) return;
		const url = `${window.location.origin}${mockMeta.route}`;
		try {
			if (!navigator.clipboard) throw new Error("clipboard unavailable");
			await navigator.clipboard.writeText(url);
			toast("Mock URL copied. Requests to it match saved examples for this profile.");
		} catch {
			toast("The clipboard is not available in this browser.", "warning");
		}
	};

	// Mock Send is a separate, explicit control. It resolves the current request against saved
	// examples on the server and never calls the execution pipeline.
	const mockSend = async () => {
		if (!activeTab || ["running", "reconciling"].includes(activeTab.status) || mockBusy) return;
		const executionId = crypto.randomUUID();
		dispatch({ type: "draft/dispatched", tabId: activeTab.id, executionId });
		setMockBusy(true);
		try {
			const data = await runMockSend({
				api: mockApi,
				request: activeTab.request,
				environmentId: state.activeEnvironmentId,
				executionId,
			});
			dispatch({ type: "draft/result", tabId: activeTab.id, executionId, result: data.result });
			toast(data.matched ? `Mock response served from "${data.example.name}".` : "Mock miss: no saved example matched.", data.matched ? "info" : "warning");
		} catch (error) {
			dispatch({ type: "draft/status", tabId: activeTab.id, executionId, status: "error", error: error.message });
			toast(error.message, "error");
		} finally {
			setMockBusy(false);
		}
	};

	const submitExample = async (payload) => {
		setBusy(true);
		setDialogError("");
		try {
			if (exampleDialog?.example) await exampleApi.update(exampleDialog.example._id, payload);
			else await exampleApi.create(payload);
			setExampleDialog(null);
			setExamplesVersion((current) => current + 1);
			toast(exampleDialog?.example ? "Example updated." : "Example saved.");
		} catch (error) {
			setDialogError(error.message);
		} finally {
			setBusy(false);
		}
	};

	const deleteExample = async (example) => {
		if (busy) return;
		setBusy(true);
		setDialogError("");
		try {
			await exampleApi.remove(example._id);
			setExamplesVersion((current) => current + 1);
			setDialog(null);
			toast("Example deleted.");
		} catch (error) {
			setDialogError(error.message);
		} finally {
			setBusy(false);
		}
	};

	const cancel = async () => {
		if (!activeTab?.executionId) return;
		await cancelExecution(activeTab.id, activeTab.executionId);
	};

	const addCollection = async (input) => {
		const created = await collectionApi.create(input);
		const aggregate = await collectionApi.get(created._id);
		setCollections((current) => [...current, aggregate]);
		savePreferences({ collectionOrder: [...orderCollections(collections, state.collectionOrder), aggregate].map((item) => item._id).slice(0, 100) });
		return aggregate;
	};

	const exportCollection = async (summary) => {
		try {
			// The tree can be behind: export what the server has now.
			const collection = await collectionApi.get(summary._id);
			const { file, secrets } = toPostmanCollection(collection);
			downloadFile(postmanFileName(collection.name), JSON.stringify(file, null, "\t"));
			toast(
				secrets.length > 0
					? `Exported ${collection.name}. These values stay in Tracer: ${secrets.slice(0, 4).join(", ")}${secrets.length > 4 ? ` and ${secrets.length - 4} more` : ""}.`
					: `Exported ${collection.name}.`,
				"success",
			);
		} catch (error) {
			toast(error.message, "error");
		}
	};

	const putAggregate = (aggregate, revision) =>
		collectionApi.update(aggregate._id, revision, {
			name: aggregate.name,
			description: aggregate.description ?? "",
			variables: aggregate.variables ?? [],
			auth: aggregate.auth ?? { mode: "none" },
			folders: aggregate.folders ?? [],
			requests: aggregate.requests ?? [],
		});

	// A move in the tree shows at once and is saved behind the screen.
	const collectionsNow = useRef(collections);
	useLayoutEffect(() => {
		collectionsNow.current = collections;
	}, [collections]);
	const moveQueue = useRef(null);
	moveQueue.current ??= createMoveQueue({
		save: putAggregate,
		onSaved: (saved, { from, pending }) => {
			setCollections((current) =>
				current.map((item) => (item._id === saved._id ? (pending ? { ...item, revision: saved.revision } : saved) : item)),
			);
			dispatch({ type: "collection/reconciled", collectionId: saved._id, name: saved.name, revision: saved.revision, from });
		},
		onFailed: async (collectionId, error) => {
			const conflict = error.code === "COLLECTION_REVISION_CONFLICT";
			toast(
				conflict ? "This collection changed elsewhere. Tracer loaded the latest version. Do the move again." : `The move was not saved. ${error.message}`,
				"error",
			);
			try {
				const fresh = await collectionApi.get(collectionId);
				setCollections((current) => current.map((item) => (item._id === fresh._id ? fresh : item)));
				dispatch({ type: "collection/remote-updated", collectionId: fresh._id, name: fresh.name, revision: fresh.revision });
			} catch {
				// The toast already tells that the move was not saved.
			}
		},
	});

	const arrangeTree = (collectionId, edit) => {
		const collection = collectionsNow.current.find((item) => item._id === collectionId);
		const next = collection ? edit(collection) : collection;
		if (!next || next === collection) return null;
		collectionsNow.current = collectionsNow.current.map((item) => (item._id === collectionId ? next : item));
		setCollections(collectionsNow.current);
		moveQueue.current.push(next);
		return next;
	};

	const arrangeCollections = async (order) => {
		const preferences = { activeEnvironmentId: state.activeEnvironmentId, collectionOrder: order };
		dispatch({ type: "preferences/set", preferences });
		try {
			await profileApi.updatePreferences({ collectionOrder: order.slice(0, 100) });
		} catch (error) {
			dispatch({ type: "preferences/set", preferences: { ...preferences, collectionOrder: state.collectionOrder } });
			toast(`The new order was not saved. ${error.message}`, "error");
		}
	};

	const applyAggregate = async (collection, aggregate, { keepDraft = false, successMessage } = {}) => {
		// The aggregate already has the moves that wait here; only its revision is behind.
		const moved = await moveQueue.current.flush(collection._id);
		const from = moved?.revision ?? collection.revision;
		const updated = await putAggregate({ ...aggregate, _id: collection._id }, from);
		setCollections((current) => current.map((item) => (item._id === updated._id ? updated : item)));
		dispatch({ type: "collection/reconciled", collectionId: updated._id, name: updated.name, revision: updated.revision, from });
		if (!keepDraft) setDialog(null);
		setDialogError("");
		if (successMessage) toast(successMessage);
		return updated;
	};

	const runAggregateEdit = async (collection, edit) => {
		try {
			setBusy(true);
			const aggregate = edit(collection);
			await applyAggregate(collection, aggregate);
			return true;
		} catch (error) {
			if (error.code === "COLLECTION_REVISION_CONFLICT") {
				setDialogError("This collection changed since it was loaded. Reload the latest revision before continuing.");
				toast("This collection changed elsewhere. Reload before continuing.", "error");
			} else {
				setDialogError(error.message);
				toast(error.message, "error");
			}
			return false;
		} finally {
			setBusy(false);
		}
	};

	const saveDraft = async () => {
		if (!activeTab) return;
		const saveTabId = activeTab.id;
		const saveDraftVersion = activeTab.draftVersion;
		const saveRequest = structuredClone(activeTab.request);
		if (!activeTab.collectionId) {
			openDialog({ kind: "save-request", tabId: saveTabId, request: saveRequest });
			return;
		}
		const collection = collections.find((item) => item._id === activeTab.collectionId);
		if (!collection) {
			openDialog({ kind: "save-request", tabId: saveTabId, request: saveRequest });
			return;
		}
		if (!hasRequest(collection, saveRequest.id)) {
			toast("This request no longer exists in the collection. Save it as a copy to keep your draft.", "warning");
			openDialog({ kind: "save-request", tabId: saveTabId, request: saveRequest });
			return;
		}
		setBusy(true);
		try {
			// The draft carries the revision it was based on. A clean tab tracks the
			// tip, so this equals the sidebar revision; a stale dirty draft sends its
			// older base and meets the server's attributed 409 — no silent merge.
			const moved = await moveQueue.current.flush(collection._id);
			let base = activeTab.collectionRevision ?? collection.revision;
			if (moved && moved.from === base) base = moved.revision;
			const result = await putAggregate(updateRequest(collection, saveRequest), base);
			setCollections((current) => current.map((item) => (item._id === result._id ? result : item)));
			dispatch({ type: "collection/reconciled", collectionId: result._id, name: result.name, revision: result.revision, from: base });
			dispatch({
				type: "draft/saved",
				tabId: saveTabId,
				request: saveRequest,
				savedDraftVersion: saveDraftVersion,
				collectionId: result._id,
				collectionName: result.name,
				collectionRevision: result.revision,
			});
			toast("Request saved.");
		} catch (error) {
			if (error.code === "COLLECTION_REVISION_CONFLICT") {
				setDialogError("");
				openDialog({ kind: "conflict", tabId: activeTab.id, collectionId: collection._id });
				return;
			}
			toast(error.message, "error");
		} finally {
			setBusy(false);
		}
	};

	const saveAsNewRequest = async (target, draftRequest = activeTab?.request, tabId = activeTab?.id ?? null) => {
		const { name } = target;
		if (!draftRequest) return;
		const savedDraftVersion = tabId ? state.tabs.find((tab) => tab.id === tabId)?.draftVersion : undefined;
		setBusy(true);
		try {
			let collection = collections.find((item) => target.collectionId ? item._id === target.collectionId : item.name === target.collectionName);
			// Collection names are unique, so a retry after a failed save finds the collection that the first try made.
			if (!collection && !target.collectionName) return;
			collection ??= await addCollection({ name: target.collectionName });
			let base = collection;
			let folderId = target.folderId ?? null;
			if (target.folderName) {
				const added = addFolder(collection, target.folderName);
				base = added.aggregate;
				folderId = added.folder.id;
			}
			const next = addRequest(base, { ...draftRequest, name }, folderId).aggregate;
			const updated = await applyAggregate(collection, next);
			if (tabId) {
				dispatch({
					type: "draft/saved",
					tabId,
					request: { ...draftRequest, name, id: next.requests[next.requests.length - 1].id, folderId },
					savedDraftVersion,
					collectionId: updated._id,
					collectionName: updated.name,
					collectionRevision: updated.revision,
				});
			}
			toast("Request saved.");
		} catch (error) {
			setDialogError(error.message);
		} finally {
			setBusy(false);
		}
	};

	const reloadCollection = async (collectionId, tabId) => {
		const summary = collections.find((item) => item._id === collectionId);
		if (!summary) return;
		const aggregate = await openCollection(summary);
		setDialog(null);
		if (!aggregate) return;
		const tab = state.tabs.find((item) => item.id === tabId);
		if (!tab) return;
		const fresh = aggregate.requests.find((item) => item.id === tab.request.id);
		if (!fresh) {
			toast("This request no longer exists in the collection. Your draft was kept; save it as a copy to keep it.", "warning");
			return;
		}
		dispatch({
			type: "draft/saved",
			tabId: tab.id,
			request: fresh,
			savedDraftVersion: tab.draftVersion,
			collectionId: aggregate._id,
			collectionName: aggregate.name,
			collectionRevision: aggregate.revision,
		});
	};

	// History results belong in a request tab: reuse the active tab, or open the
	// recorded request in a new one when the workspace is empty.
	const showInWorkspace = (result, request) => {
		if (activeTab) {
			// The active tab may hold another request: label where this result came from.
			const historySource = request ? `${request.method} ${request.urlTemplate}` : null;
			dispatch({ type: "draft/inspect", tabId: activeTab.id, result: { ...result, fromHistory: true, historySource } });
			return;
		}
		if (!request) {
			toast("This history entry was recorded before replayable request snapshots and cannot be shown.", "error");
			return;
		}
		const tab = createDraftTab({ request });
		if (!openDraftTab(tab)) return;
		dispatch({ type: "draft/inspect", tabId: tab.id, result });
	};

	const openHistoryEntry = async (executionId, { reopen = false } = {}) => {
		try {
			const record = await historyApi.get(executionId);
			if (reopen) {
				const request = materializeReplayRequest(record);
				if (!request) {
					toast("This history entry was recorded before replayable request snapshots and cannot be reopened.", "error");
					return;
				}
				const tab = createDraftTab({ request });
				if (!openDraftTab(tab)) return;
				dispatch({ type: "draft/replay", tabId: tab.id, replayHistoryId: executionId });
				toast("Opened a copy from history. Editing it does not change the saved request.");
				setSidebarOpen(false);
				return;
			}
			const inspected = {
				executionId,
				outcome: record.outcome,
				response: record.response,
				error: record.error,
				scriptResults: record.scriptResults ?? record.snapshot?.scriptResults ?? null,
				effectCertainty: record.effectCertainty,
				executedUrl: record.snapshot?.executedUrl ?? record.executedUrl ?? null,
				persistence: record.persistence,
				startedAt: record.startedAt,
				finishedAt: record.finishedAt,
				compileTrace: record.compileTrace ?? [],
				warnings: record.warnings ?? [],
				historyId: record.executionId,
				fromHistory: true,
			};
			showInWorkspace(inspected, materializeReplayRequest(record));
			setSidebarOpen(false);
		} catch (error) {
			toast(error.message, "error");
		}
	};

	const resendHistoryEntry = async (executionId) => {
		try {
			const record = await historyApi.get(executionId);
			const request = materializeReplayRequest(record);
			if (!request) {
				toast("This history entry was recorded before replayable request snapshots and cannot be resent.", "error");
				return;
			}
			const result = await executionApi.send({
				executionId: crypto.randomUUID(),
				tabId: "history",
				draftVersion: 1,
				request,
				context: replayContext(record, {
					environmentId: state.activeEnvironmentId,
					environmentRevision: activeEnvironmentRevision,
				}),
			});
			showInWorkspace(result, request);
			setHistoryRefresh((current) => current + 1);
			toast(`Resent as a new execution (${OUTCOME_LABELS[result.outcome] ?? result.outcome}).`);
		} catch (error) {
			toast(error.message, "error");
		}
	};

	const deleteHistoryEntry = async (executionId) => {
		try {
			await historyApi.remove(executionId);
			setHistoryRefresh((current) => current + 1);
			toast("History entry hidden.");
		} catch (error) {
			toast(error.message, "error");
		}
	};

	const clearHistory = async () => {
		openDialog({ kind: "clear-history" });
	};

	const analyzeHistoryEntry = (executionId) => {
		setFlightRecorder({ executionId, comparisonIds: null });
		setSidebarOpen(false);
	};

	const openInvestigation = (failingExecutionId, goodExecutionId = null) => {
		setInvestigation({ failingExecutionId, goodExecutionId });
		setSidebarOpen(false);
	};

	// Phase 49 — "Why?" Inspector. A read-model view only: it opens a dialog that
	// asks the backend to explain one execution. It never sends, saves, or mutates.
	const openWhyInspector = (executionId) => {
		setWhyInspector({ executionId });
		setSidebarOpen(false);
	};

	// Final Phase 50 polish — the proof dialog hands its exact validated/exported
	// artifact directly to Reviews. No clipboard or caller-authored technical
	// state crosses this seam; the backend validates the artifact again on create.
	const openReviewPromotion = (promotion) => {
		setReviewPromotion({ ...promotion, id: crypto.randomUUID() });
		setProofOpen(false);
		showPanel("reviews");
	};

	const compareHistoryEntry = (executionId) => {
		if (!comparisonBaseId) {
			setComparisonBaseId(executionId);
			toast("Comparison baseline selected. Choose Compare on a second execution.");
			return;
		}
		if (comparisonBaseId === executionId) {
			setComparisonBaseId(null);
			toast("Comparison selection cleared.");
			return;
		}
		setFlightRecorder({
			executionId,
			comparisonIds: { baseExecutionId: comparisonBaseId, candidateExecutionId: executionId },
		});
		setComparisonBaseId(null);
		setSidebarOpen(false);
	};

	const openCapsuleDraft = (imported) => {
		let tab = null;
		try {
			// Malformed or unsupported capsules fail closed here: nothing opens,
			// nothing sends, nothing saves.
			tab = capsuleDraftTab(imported);
		} catch {
			tab = null;
		}
		if (!tab) {
			toast("This capsule preview cannot be opened safely.", "error");
			return false;
		}
		if (!openDraftTab(tab)) return false;
		setFlightRecorder(null);
		setInvestigation(null);
		toast("Opened an unsent, unsaved reproduction draft.");
		return true;
	};

	const newTab = () => {
		if (!openDraftTab(createDraftTab())) return;
		// Typing or pasting replaces the sample address at once. A touch keyboard must not open by itself.
		if (window.matchMedia("(pointer: fine)").matches) focusUrlAfterOpen.current = true;
	};
	useEffect(() => {
		if (!focusUrlAfterOpen.current) return;
		focusUrlAfterOpen.current = false;
		const field = document.querySelector('[data-testid="request-url"]');
		field?.focus();
		field?.select();
	}, [state.activeTabId]);
	const shortcutHandlers = useRef({});
	shortcutHandlers.current = { send, saveDraft, newTab, closeActiveTab: () => activeTab && closeTab(activeTab.id), dialogOpen: Boolean(dialog || flightRecorder || investigation || whyInspector || runner || proofOpen || productSurface) };

	useEffect(() => {
		const onKeyDown = (event) => {
			// Every modal registers on the dialog stack, including the example, docs,
			// versions, and workspace dialogs that the flags above do not track.
			const dialogOpen = shortcutHandlers.current.dialogOpen || dialogStackSize() > 0;
			if ((event.ctrlKey || event.metaKey) && !event.altKey && typeof event.key === "string" && event.key.toLowerCase() === "k") {
				event.preventDefault();
				setPaletteOpen((open) => (open ? false : !dialogOpen));
				return;
			}
			const intent = workspaceShortcutIntent(event, { dialogOpen });
			if (intent) event.preventDefault();
			if (intent === "send") shortcutHandlers.current.send?.();
			if (intent === "save") shortcutHandlers.current.saveDraft?.();
			if (event.repeat) return;
			if (intent === "new-tab") shortcutHandlers.current.newTab?.();
			if (intent === "close-tab") shortcutHandlers.current.closeActiveTab?.();
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);

	const activeCollectionAuth = activeCollection?.auth ?? null;

	if (bootstrapping) return <BootScreen />;
	if (!account) return <WorkspaceLogin error={authError} loading={loginBusy} onLogin={login} />;
	if (!profile)
		return (
			<ProfilePicker
				error={authError}
				loading={!profiles}
				onLogout={performSignOut}
				onRetry={async () => setProfiles(await profileApi.list())}
				onSelect={chooseProfile}
				profiles={profiles ?? []}
				switchingFrom={null}
			/>
		);

	const dialogActions = {
		async importFiles(results) {
			const saved = await applyImport(results, {
				collectionNames: collections.map((collection) => collection.name),
				environmentNames: environments.map((environment) => environment.name),
				createCollection: addCollection,
				createEnvironment: environmentApi.create,
				async addGlobals(incoming) {
					const current = await variablesApi.globals();
					const merged = mergeGlobals(current.variables ?? [], incoming);
					await variablesApi.saveGlobals(current.revision, merged.variables);
					setVariablesVersion((version) => version + 1);
					return merged;
				},
			});
			if (saved.environments.length > 0) await refreshEnvironments();
			if (saved.error) return saved.error;
			const [first] = saved.collections;
			if (first) {
				setTree((current) => ({ ...current, open: { ...current.open, [first._id]: true } }));
				showPanel("collections");
			}
			setDialog(null);
			const count = countImport(results);
			const parts = [
				count.requests > 0 && `${count.requests} ${count.requests === 1 ? "request" : "requests"} into ${saved.collections.map((collection) => collection.name).join(", ")}`,
				count.environments > 0 && `environment ${saved.environments.map((environment) => environment.name).join(", ")}`,
				saved.globals && `${saved.globals.added} global ${saved.globals.added === 1 ? "variable" : "variables"}`,
			].filter(Boolean);
			toast(`Imported ${parts.join(" and ")}.`, "success");
			return null;
		},
		importCurl(parsed) {
			const imported = buildImportedTab(parsed);
			if (!imported) return;
			if (!openDraftTab(imported.tab)) return;
			if (imported.authOverride)
				setAuthOverrides((current) => ({ ...current, [imported.tab.id]: imported.authOverride }));
			setDialog(null);
			toast(`Imported ${imported.tab.request.method} ${imported.tab.request.name} as an unsaved draft.`, "success");
			setSidebarOpen(false);
		},
		async deleteCollection(collection) {
			if (busy) return;
			setBusy(true);
			setDialogError("");
			try {
				await collectionApi.remove(collection._id, collection.revision);
				setCollections((current) => current.filter((item) => item._id !== collection._id));
				setDialog(null);
				toast("Collection deleted.");
			} catch (error) {
				setDialogError(error.message);
			} finally {
				setBusy(false);
			}
		},
		async duplicateCollection(collection, name) {
			setBusy(true);
			try {
				await collectionApi.duplicate(collection._id, collection.revision, name);
				const summaries = await collectionApi.list();
				const aggregates = await Promise.all(summaries.map((summary) => collectionApi.get(summary._id)));
				setCollections(aggregates);
				setDialog(null);
				toast("Collection duplicated.");
			} catch (error) {
				setDialogError(error.message);
			} finally {
				setBusy(false);
			}
		},
		async createCollection({ name, description }) {
			setBusy(true);
			try {
				await addCollection({ name, description });
				setDialog(null);
				toast("Collection created.");
			} catch (error) {
				setDialogError(error.message);
			} finally {
				setBusy(false);
			}
		},
		async saveCollectionDefaults(collection, payload) {
			const ok = await runAggregateEdit(collection, (current) => ({
				...current,
				variables: payload.variables,
				auth: payload.auth,
			}));
			if (ok) {
				setDialog(null);
				toast("Collection defaults saved.");
			}
		},
		renameCollection(collection, name) {
			return runAggregateEdit(collection, (current) => ({ ...current, name })).then((ok) => {
				if (ok) toast("Collection renamed.");
			});
		},
		createFolder(collection, name) {
			return runAggregateEdit(collection, (current) => addFolder(current, name).aggregate).then((ok) => {
				if (ok) toast("Folder created.");
			});
		},
		renameFolder(collection, folder, name) {
			return runAggregateEdit(collection, (current) => renameFolder(current, folder.id, name));
		},
		saveAsCopy(tabId) {
			const tab = state.tabs.find((item) => item.id === tabId) ?? null;
			openDialog({ kind: "save-request", tabId, request: tab ? structuredClone(tab.request) : null });
		},
		discardTab(tabId) {
			releaseTabExecution(state.tabs.find((item) => item.id === tabId) ?? null);
			forgetTabOverride(tabId);
			dispatch({ type: "draft/close", tabId });
			setDialog(null);
		},
		confirmSignOut() {
			setDialog(null);
			performSignOut();
		},
		confirmProfileSwitch() {
			setDialog(null);
			performProfileSwitch();
		},
		confirmWorkspaceSwitch() {
			const pendingWorkspaceId = dialog?.workspaceId ?? null;
			setDialog(null);
			if (pendingWorkspaceId) performWorkspaceSwitch(pendingWorkspaceId);
		},
		async clearHistory() {
			if (busy) return;
			setBusy(true);
			setDialogError("");
			try {
				await historyApi.clear();
				setHistoryRefresh((current) => current + 1);
				setDialog(null);
				toast("History cleared.");
			} catch (error) {
				setDialogError(error.message);
			} finally {
				setBusy(false);
			}
		},
		async deleteFolder(collection, folderId) {
			const ok = await runAggregateEdit(collection, (item) => deleteFolder(item, folderId));
			if (ok) {
				setDialog(null);
				toast("Folder deleted.");
			}
		},
		deleteExample,
		reloadCollection,
		saveAsNewRequest,
	};

	const docsCollection = docsCollectionId ? collections.find((item) => item._id === docsCollectionId) ?? null : null;

	const dialogNode = (
		<WorkspaceDialogs
			actions={dialogActions}
			activeTab={activeTab}
			busy={busy}
			collectionAuth={activeCollectionAuth}
			collections={collections}
			variableNames={dialog?.kind === "import" ? scopeFor(null).names : undefined}
			dialog={dialog}
			dialogError={dialogError}
			onClose={() => setDialog(null)}
		/>
	);

	const exampleDialogNode = exampleDialog ? (
		<ExampleDialog
			busy={busy}
			collectionId={activeTab?.collectionId ?? null}
			environmentId={state.activeEnvironmentId}
			error={dialogError}
			example={exampleDialog.example}
			mode={exampleDialog.mode}
			request={activeTab?.request ?? null}
			result={activeTab?.result ?? null}
			onCancel={() => {
				setExampleDialog(null);
				setDialogError("");
			}}
			onSubmit={submitExample}
		/>
	) : null;

	const flightRecorderNode = flightRecorder ? (
		<FlightRecorderDialog
			comparisonIds={flightRecorder.comparisonIds}
			executionId={flightRecorder.executionId}
			onClose={() => setFlightRecorder(null)}
			onOpenDraft={openCapsuleDraft}
			onWhy={(executionId) => {
				setFlightRecorder(null);
				openWhyInspector(executionId);
			}}
		/>
	) : null;

	const proofNode = proofOpen ? (
		<VerificationProofDialog
			initialProof={proofSeed}
			onClose={() => {
				setProofOpen(false);
				setProofSeed(null);
			}}
			onOpenHelp={() => setProductSurface("help")}
			onPromoteToReview={workspaceRole === "VIEWER" ? null : openReviewPromotion}
		/>
	) : null;

	const changeSafetyNode = changeSafetyOpen ? (
		<ChangeSafetyDialog
			activeCollectionId={activeCollection?._id ?? collections[0]?._id ?? null}
			activeEnvironmentId={state.activeEnvironmentId}
			canExecute={workspaceCapabilities.execute === true}
			collections={collections}
			environments={environments}
			onClose={() => setChangeSafetyOpen(false)}
			onProofGenerated={(proof) => {
				setProofSeed(proof);
				setChangeSafetyOpen(false);
				setProofOpen(true);
				setHistoryRefresh((current) => current + 1);
			}}
		/>
	) : null;

	const productNode = productSurface ? (
		<ProductDialog initialSurface={productSurface} onClose={() => setProductSurface(null)} />
	) : null;

	const runnerNode = runner ? (
		<CollectionRunnerDialog
			activeEnvironmentId={state.activeEnvironmentId}
			collection={runner.collection}
			environments={environments}
			folderId={runner.folderId}
			onClose={() => setRunner(null)}
			onCompare={(baseExecutionId, candidateExecutionId) => {
				setFlightRecorder({ executionId: candidateExecutionId, comparisonIds: { baseExecutionId, candidateExecutionId } });
			}}
			onInvestigate={(executionId) => openInvestigation(executionId)}
			onOpenPassport={(executionId) => setFlightRecorder({ executionId, comparisonIds: null })}
		/>
	) : null;

	const investigationNode = investigation ? (
		<InvestigationDialog
			failingExecutionId={investigation.failingExecutionId}
			goodExecutionId={investigation.goodExecutionId}
			onClose={() => setInvestigation(null)}
			onOpenComparison={(baseExecutionId, candidateExecutionId) => {
				setFlightRecorder({ executionId: candidateExecutionId, comparisonIds: { baseExecutionId, candidateExecutionId } });
			}}
			onOpenDraft={openCapsuleDraft}
			onOpenPassport={(executionId) => setFlightRecorder({ executionId, comparisonIds: null })}
			onWhy={(executionId) => {
				setInvestigation(null);
				openWhyInspector(executionId);
			}}
		/>
	) : null;

	const whyInspectorNode = whyInspector ? (
		<WhyInspectorDialog
			executionId={whyInspector.executionId}
			onClose={() => setWhyInspector(null)}
			onInvestigate={(executionId) => {
				setWhyInspector(null);
				openInvestigation(executionId);
			}}
			onOpenPassport={(executionId) => {
				setWhyInspector(null);
				setFlightRecorder({ executionId, comparisonIds: null });
			}}
		/>
	) : null;

	const versionsDialogNode = versionsDialog ? (
		<VersionsDialog
			canRestore={
				versionsDialog.resourceType === "collection"
					? workspaceCapabilities.writeCollections === true
					: workspaceCapabilities.writeEnvironments === true
			}
			currentRevision={versionsDialog.currentRevision}
			resourceId={versionsDialog.resourceId}
			resourceName={versionsDialog.resourceName}
			resourceType={versionsDialog.resourceType}
			onClose={() => setVersionsDialog(null)}
			onRestored={async (result) => {
				if (versionsDialog.resourceType === "collection") {
					const aggregates = await refreshCollections();
					const fresh = aggregates?.find((item) => item._id === versionsDialog.resourceId) ?? result.resource;
					dispatch({ type: "collection/reconciled", collectionId: fresh._id, name: fresh.name, revision: fresh.revision });
					setRemoteNotices((current) => {
						const next = { ...current };
						delete next[`collection:${fresh._id}`];
						return next;
					});
				} else {
					await refreshEnvironments();
				}
				setWorkspaceActivityVersion((current) => current + 1);
				toast(`Restored as v${result.resource.revision}. History was not rewritten.`, "success");
			}}
		/>
	) : null;

	const workspaceDialogNode = workspaceDialog ? (
		<WorkspaceDialog
			activityRefreshToken={workspaceActivityVersion}
			busy={busy}
			capabilities={workspaceCapabilities}
			detail={workspaceDetail}
			error={workspaceError}
			mode={workspaceDialog}
			role={workspaceRole}
			onAddMember={addWorkspaceMember}
			onCancel={() => {
				setWorkspaceDialog(null);
				setWorkspaceError("");
			}}
			onChangeRole={changeWorkspaceMemberRole}
			onCreate={createWorkspace}
			onReload={() => reloadWorkspaceDetail()}
			onRemoveMember={removeWorkspaceMember}
			onRename={renameWorkspace}
			onOpenVersions={async ({ resourceType, resourceId }) => {
				try {
					const fresh =
						resourceType === "collection"
							? await collectionApi.get(resourceId)
							: await environmentApi.get(resourceId);
					setVersionsDialog({
						resourceType,
						resourceId,
						resourceName: fresh.name,
						currentRevision: fresh.revision,
					});
				} catch (error) {
					toast(error.message, "error");
				}
			}}
		/>
	) : null;

	const changeEnvironment = (environmentId) => {
		savePreferences({ activeEnvironmentId: environmentId || null });
		if (environmentId) dispatch({ type: "environment/select", environmentId });
	};
	const activeRemoteNotice = activeTab?.collectionId ? (remoteNotices[`collection:${activeTab.collectionId}`] ?? null) : null;
	const dismissRemoteNotice = (collectionId) =>
		setRemoteNotices((current) => {
			const next = { ...current };
			delete next[`collection:${collectionId}`];
			return next;
		});
	const navOpen = isDrawer ? sidebarOpen : !navCollapsed;
	const closeNavigator = () => {
		if (isDrawer) setSidebarOpen(false);
		else setNavCollapsed(true);
	};
	const selectPanel = (panel) => {
		if (panel === sidebarTab && navOpen) closeNavigator();
		else showPanel(panel);
	};
	// The new theme grows as a circle from the click point (or the toggle).
	const toggleTheme = (event) => {
		const next = theme === "dark" ? "light" : "dark";
		savePreferences({ theme: next });
		revealTheme(() => {
			applyTheme(next);
			flushSync(() => setTheme(next));
		}, themeOrigin(event));
	};
	const openProof = () => {
		setProofSeed(null);
		setProofOpen(true);
	};
	const paletteActions = [
		{ id: "new-request", group: "Requests", label: "New request", icon: Plus, hint: "Alt+N", run: newTab },
		{ id: "import", group: "Requests", label: "Import from Postman, OpenAPI or cURL", icon: FileInput, keywords: "paste file collection environment yaml json", run: () => openDialog({ kind: "import" }) },
		...(activeTab
			? [{ id: "code-snippet", group: "Requests", label: "Export request as code", icon: Code2, keywords: "snippet curl fetch", run: () => openDialog({ kind: "code-snippet" }) }]
			: []),
		...RAIL_PANELS.map((panel) => ({
			id: `panel-${panel.id}`,
			group: "Go to",
			label: `Show ${panel.label.toLowerCase()}`,
			icon: panel.icon,
			run: () => showPanel(panel.id),
		})),
		{ id: "environments", group: "Workspace", label: "Manage environments", icon: SlidersHorizontal, keywords: "variables", run: () => openDialog({ kind: "environments" }) },
		...environments.map((environment) => ({
			id: `env-${environment._id}`,
			group: "Workspace",
			label: `Use environment: ${environment.name}`,
			icon: Layers,
			hidden: environment._id === state.activeEnvironmentId,
			run: () => changeEnvironment(environment._id),
		})),
		// Phones hide the header environment select; this is the way back to none.
		{
			id: "env-none",
			group: "Workspace",
			label: "Use no environment",
			icon: Layers,
			hidden: !state.activeEnvironmentId,
			run: () => changeEnvironment(""),
		},
		{ id: "local-runtime", group: "Workspace", label: "Local runtime settings", icon: Server, keywords: "localhost", run: () => openDialog({ kind: "local-runtime" }) },
		{ id: "change-safety", group: "Verify", label: "Verify a change", icon: ShieldCheck, keywords: "change safety rehearsal", run: () => setChangeSafetyOpen(true) },
		{ id: "proof", group: "Verify", label: "Open verification proof", icon: FileCheck2, run: openProof },
		{ id: "theme", group: "Preferences", label: theme === "dark" ? "Use light theme" : "Use dark theme", icon: theme === "dark" ? Sun : Moon, run: toggleTheme },
		{ id: "help", group: "Preferences", label: "Getting started", icon: CircleHelp, keywords: "help docs keyboard shortcuts", run: () => setProductSurface(DEFAULT_PRODUCT_SURFACE) },
		{ id: "switch-profile", group: "Preferences", label: "Switch profile", icon: Users, run: switchProfile },
	];
	const responseState = (result) => {
		if (!result) return "idle";
		const status = result.response?.status;
		if (status) return statusTone(status);
		return result.error || result.outcome === "FAILED" ? "fail" : "idle";
	};

	const shell = (
		<div
			className="shell"
			data-nav={navOpen ? "open" : "closed"}
			data-testid="app-shell"
			style={navigatorPanel.width ? { "--navigator-w": `${navigatorPanel.width}px` } : undefined}
		>
			<a className="skip-link" href="#workbench">
				Skip to the request
			</a>
			{exampleDialogNode}
			{productNode}
			{changeSafetyNode}
			{proofNode}
			{flightRecorderNode}
			{runnerNode}
			{investigationNode}
			{whyInspectorNode}
			{workspaceDialogNode}
			{versionsDialogNode}
			<WorkspaceHeader
				account={account}
				activeEnvironmentId={state.activeEnvironmentId}
				environments={environments}
				profile={profile}
				theme={theme}
				workspaceCommand={
					<WorkspaceSwitcher
						activeWorkspaceId={activeWorkspaceId}
						capabilities={workspaceCapabilities}
						role={workspaceRole}
						workspaces={workspaces}
						onCreate={() => openWorkspaceDialog("create")}
						onManage={() => openWorkspaceDialog("manage")}
						onOpenActivity={() => {
							setWorkspaceActivityVersion((current) => current + 1);
							openWorkspaceDialog("activity");
						}}
						onOpenReviews={() => {
							setWorkspaceActivityVersion((current) => current + 1);
							showPanel("reviews");
						}}
						onSelectWorkspace={selectWorkspace}
					/>
				}
				onEnvironmentChange={changeEnvironment}
				onOpenChangeSafety={() => setChangeSafetyOpen(true)}
				onOpenCommand={() => setPaletteOpen(true)}
				onOpenEnvironments={() => openDialog({ kind: "environments" })}
				onOpenProduct={(surfaceId) => setProductSurface(surfaceId || DEFAULT_PRODUCT_SURFACE)}
				onOpenProof={openProof}
				onSignOut={signOut}
				onSwitchProfile={switchProfile}
				onToggleTheme={toggleTheme}
			/>
			<nav aria-label="Workspace panels" className="rail" data-testid="rail" onKeyDown={moveRailFocus}>
				<div className="rail__group" ref={railSlider.containerRef}>
					<span aria-hidden="true" className="rail__indicator" ref={railSlider.indicatorRef} />
					{RAIL_PANELS.map((panel) => {
						const Glyph = panel.icon;
						const current = navOpen && sidebarTab === panel.id;
						return (
							<button
								aria-controls="navigator"
								aria-current={current ? "true" : undefined}
								aria-expanded={current}
								className="rail__item"
								data-testid={`rail-${panel.id}`}
								key={panel.id}
								type="button"
								onClick={() => selectPanel(panel.id)}
							>
								<Glyph aria-hidden="true" size={19} strokeWidth={1.75} />
								<span>{panel.label}</span>
							</button>
						);
					})}
				</div>
				<div className="rail__group rail__group--end">
					<button
						aria-label={`Local runtime, ${localRuntime.enabled ? "on" : "off"}`}
						className="rail__item"
						data-testid="rail-local-runtime"
						type="button"
						onClick={() => openDialog({ kind: "local-runtime" })}
					>
						<Server aria-hidden="true" size={19} strokeWidth={1.75} />
						<span aria-hidden="true">Runtime</span>
						{localRuntime.enabled && <span aria-hidden="true" className="rail__dot" />}
					</button>
				</div>
			</nav>
			<div aria-hidden="true" className="navigator__scrim" onClick={() => setSidebarOpen(false)} />
			<aside
				aria-label="Workspace panel"
				className="navigator"
				data-testid="navigator"
				id="navigator"
				inert={!navOpen || undefined}
				onKeyDown={(event) => {
					if (event.key === "Escape" && isDrawer && sidebarOpen) setSidebarOpen(false);
				}}
			>
				{workspaceRole === "VIEWER" && (
					<Notice className="navigator__readonly" icon={Eye} tone="neutral">
						<span data-testid="workspace-readonly">
							You can view {activeWorkspace?.name ?? "this workspace"}, but you cannot change or run its requests.
						</span>
					</Notice>
				)}
				{sidebarTab === "collections" ? (
					<CollectionsSidebar
						activeCollectionId={activeTab?.collectionId ?? null}
						activeRequestId={activeTab?.request.id ?? null}
						can={workspaceCapabilities}
						collections={collections}
						collectionOrder={state.collectionOrder}
						tree={tree}
						onTreeChange={setTree}
						loading={loadingCollections}
						onDeleteCollection={(collection) => openDialog({ kind: "delete-collection", collection })}
						onDeleteFolder={(collection, folder) =>
							openDialog({
								kind: "delete-folder",
								collection,
								folder,
								message: "Requests inside it will move to the collection root.",
							})
						}
						onDeleteRequest={(collection, requestId) =>
							runAggregateEdit(collection, (item) => removeRequest(item, requestId))
						}
						onDuplicateCollection={(collection) => openDialog({ kind: "duplicate-collection", collection })}
						onEditCollection={(collection) => openDialog({ kind: "collection-settings", collection })}
						onExportCollection={exportCollection}
						onDuplicateFolder={(collection, folder) =>
							runAggregateEdit(collection, (item) => duplicateFolder(item, folder.id)).then((ok) => {
								if (ok) toast("Folder duplicated.");
							})
						}
						onDuplicateRequest={(collection, requestId) =>
							runAggregateEdit(collection, (item) => duplicateRequest(item, requestId)).then((ok) => {
								if (ok) toast("Request duplicated.");
							})
						}
						onArrange={arrangeTree}
						onArrangeCollections={arrangeCollections}
						onOpenVersions={(collection) =>
							setVersionsDialog({
								resourceType: "collection",
								resourceId: collection._id,
								resourceName: collection.name,
								currentRevision: collection.revision,
							})
						}
						onNewCollection={() => openDialog({ kind: "new-collection" })}
						onNewFolder={(collection) => openDialog({ kind: "new-folder", collection })}
						onOpenCollection={openCollection}
						onOpenDocs={(collection) => setDocsCollectionId(collection._id)}
						onOpenRequest={openRequest}
						onRenameCollection={(collection) => openDialog({ kind: "rename-collection", collection })}
						onRenameFolder={(collection, folder) => openDialog({ kind: "rename-folder", collection, folder })}
						onRunCollection={(collection) => {
							setRunner({ collection, folderId: null });
							setSidebarOpen(false);
						}}
						onRunFolder={(collection, folder) => {
							setRunner({ collection, folderId: folder.id });
							setSidebarOpen(false);
						}}
					/>
				) : sidebarTab === "history" ? (
					<HistoryPanel
						compareBaseId={comparisonBaseId}
						refreshToken={historyRefresh}
						onAnalyze={analyzeHistoryEntry}
						onClear={clearHistory}
						onCompare={compareHistoryEntry}
						onDelete={deleteHistoryEntry}
						onInvestigate={(executionId) => openInvestigation(executionId)}
						onWhy={openWhyInspector}
						onOpen={openHistoryEntry}
						onResend={resendHistoryEntry}
						onSaveAs={(executionId) =>
							historyApi
								.get(executionId)
								.then((record) => {
									const request = materializeReplayRequest(record);
									if (!request) {
										toast(
											"This history entry was recorded before replayable request snapshots and cannot be saved.",
											"error",
										);
										return;
									}
									openDialog({ kind: "save-request", tabId: null, request });
								})
								.catch((error) => toast(error.message, "error"))
						}
					/>
				) : sidebarTab === "cookies" ? (
					<CookiePanel refreshToken={historyRefresh} />
				) : sidebarTab === "reviews" ? (
					<ReviewsPanel
						liveTick={workspaceActivityVersion}
						profileId={profile?._id ?? null}
						role={workspaceRole}
						workspaceId={activeWorkspaceId}
						promotionSeed={reviewPromotion}
						onPromotionConsumed={() => setReviewPromotion(null)}
						onToast={toast}
					/>
				) : (
					<ExamplesPanel
						refreshToken={examplesVersion}
						onChanged={() => setExamplesVersion((current) => current + 1)}
						onCopyMockUrl={copyMockUrl}
						onCreate={() => setExampleDialog({ mode: "manual", example: null })}
						onDelete={(example) => openDialog({ kind: "delete-example", example })}
						onEdit={(example) => setExampleDialog({ mode: "edit", example })}
					/>
				)}
				<div
					aria-label="Resize the sidebar"
					aria-orientation="vertical"
					aria-valuemax={520}
					aria-valuemin={240}
					aria-valuenow={navigatorPanel.width ?? 296}
					className="navigator__resize"
					onDoubleClick={navigatorPanel.reset}
					onKeyDown={navigatorPanel.onKeyDown}
					onPointerDown={navigatorPanel.onPointerDown}
					role="separator"
					tabIndex={0}
					title="Drag to resize. Double-click resets."
				/>
			</aside>
			<main className="workbench" id="workbench" tabIndex={-1}>
				<div className="tabstrip">
					<div aria-label="Open requests" className="tabstrip__list" onKeyDown={tabs.onKeyDown} ref={tabs.listRef} role="tablist">
						{state.tabs.map((tab) => (
							<div
								aria-selected={tab.id === state.activeTabId}
								className="tabstrip__tab"
								data-testid="request-tab"
								key={tab.id}
								role="tab"
								tabIndex={tab.id === state.activeTabId ? 0 : -1}
								title={tab.name}
								onClick={() => dispatch({ type: "draft/focus", tabId: tab.id })}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										event.preventDefault();
										dispatch({ type: "draft/focus", tabId: tab.id });
										return;
									}
									if (tabKeyIntent(event.key) === "close") {
										event.preventDefault();
										closeTab(tab.id);
									}
								}}
							>
								<MethodTag method={tab.request.method} short />
								<span className="tabstrip__name">{tab.name}</span>
								{tab.dirty && <span aria-label="Unsaved changes" className="tabstrip__dirty" data-testid="dirty-dot" role="img" />}
								<button
									aria-label={`Close ${tab.name}`}
									title="Close tab (Alt+W)"
									className="tabstrip__close"
									tabIndex={-1}
									type="button"
									onClick={(event) => {
										event.stopPropagation();
										closeTab(tab.id);
									}}
								>
									<X aria-hidden="true" size={14} strokeWidth={1.75} />
								</button>
							</div>
						))}
					</div>
					<IconButton className="tabstrip__new" aria-keyshortcuts="Alt+N" data-testid="new-request" icon={Plus} label="New request (Alt+N)" size="sm" onClick={newTab} />
					<Button
						aria-label="Import from Postman, OpenAPI or cURL"
						className="tabstrip__import"
						icon={FileInput}
						size="sm"
						title="Import from Postman, OpenAPI or cURL"
						variant="ghost"
						onClick={() => openDialog({ kind: "import" })}
					>
						<span className="topbar__hide-md">Import</span>
					</Button>
				</div>
				{activeTab ? (
					<div
						className="trace"
						data-sending={["running", "reconciling"].includes(activeTab.status) ? "true" : undefined}
						data-resizing={split.dragging ? "true" : undefined}
						data-testid="trace"
						ref={splitContainer}
					>
						<section
							aria-label="Request"
							className="trace__stage trace__stage--request"
							data-state={activeTab.dirty ? "dirty" : "saved"}
							style={{ flexBasis: `${split.ratio * 100}%` }}
						>
							<div aria-hidden="true" className="trace__gutter">
								<span className="trace__node" />
							</div>
							<div className="trace__content">
								{activeRemoteNotice && (
									<RemoteChangeBanner
										actorName={activeRemoteNotice.actorName}
										resourceName={activeRemoteNotice.resourceName}
										revision={activeRemoteNotice.revision}
										onCompare={() => {
											const collection = collections.find((item) => item._id === activeTab.collectionId);
											setVersionsDialog({
												resourceType: "collection",
												resourceId: activeTab.collectionId,
												resourceName: collection?.name ?? "Collection",
												currentRevision: collection?.revision ?? activeTab.collectionRevision,
											});
										}}
										onKeepEditing={() => dismissRemoteNotice(activeTab.collectionId)}
										onReload={async () => {
											await reloadCollection(activeTab.collectionId, activeTab.id);
											dismissRemoteNotice(activeTab.collectionId);
										}}
									/>
								)}
								<RequestBuilder
									authOverride={authOverrides[activeTab.id] ?? null}
									canExecute={workspaceCapabilities.execute === true}
									canWrite={workspaceCapabilities.writeCollections === true}
									collectionAuth={activeCollectionAuth}
									dirty={activeTab.dirty}
									executionContext={contextFor(activeTab)}
									executionPolicy={executionPolicy}
									hasCollection={Boolean(activeTab.collectionId)}
									request={activeTab.request}
									running={["running", "reconciling"].includes(activeTab.status)}
									savedName={activeTab.collectionName}
									onCancel={newTab}
									onChange={updateDraft}
									onExport={() => openDialog({ kind: "code-snippet" })}
									onOverrideChange={(override) => setAuthOverrides((current) => ({ ...current, [activeTab.id]: override }))}
									onPasteCurl={(text) => openDialog({ kind: "import", text })}
									onSave={saveDraft}
									onSend={["running", "reconciling"].includes(activeTab.status) ? cancel : send}
								/>
								{(localRuntime.enabled || activeTab.status === "reconciling") && (
									<div className="trace__status">
										{localRuntime.enabled && (
											<Notice icon={Server} tone="warn">
												{activeLocalHost
													? `This request goes to ${activeLocalHost}, an approved local host. This server sends it.`
													: "Local runtime is on. Only requests to approved local hosts use local access."}
											</Notice>
										)}
										{activeTab.status === "reconciling" && (
											<Notice icon={null} tone="info">
												<span className="row">
													<Spinner size={14} />
													Checking whether History recorded this send before the connection dropped.
												</span>
											</Notice>
										)}
									</div>
								)}
							</div>
						</section>
						<div
							aria-label="Resize request and response"
							aria-orientation="horizontal"
							aria-valuemax={100}
							aria-valuemin={0}
							aria-valuenow={Math.round(split.ratio * 100)}
							className="splitter"
							onKeyDown={split.onKeyDown}
							onPointerDown={split.onPointerDown}
							role="separator"
							tabIndex={0}
							title="Drag to resize. Arrow keys adjust. Enter resets."
						/>
						<section
							aria-label="Response"
							className="trace__stage trace__stage--response"
							data-state={responseState(activeTab.result)}
							onWheel={passWheel}
						>
							<div aria-hidden="true" className="trace__gutter">
								<span className="trace__node" />
							</div>
							<div className="trace__content">
								<MockResultBanner mock={activeTab.result?.mock ?? null} onCopyMockUrl={copyMockUrl} />
								{responsePanel(activeTab.result)}
							</div>
						</section>
					</div>
				) : (
					<section aria-labelledby="start-title" className="start" data-testid="workspace-empty">
						<span className="start__mark">
							<TracerMark size={36} />
						</span>
						<h1 className="start__title" id="start-title">
							Start a request
						</h1>
						<p className="start__body">
							Open a saved request from a collection, or start a new one. The local demo API answers at{" "}
							<code>http://127.0.0.1:8000/demo/v1</code>.
						</p>
						<div className="start__actions">
							<Button data-testid="start-new-request" icon={Plus} variant="primary" onClick={newTab}>
								New request
							</Button>
							<Button icon={FileInput} onClick={() => openDialog({ kind: "import" })}>
								Import
							</Button>
						</div>
						<StartList
							saved={collections.flatMap((collection) => (collection.requests ?? []).map((request) => ({ collection, request }))).slice(0, 5)}
							onOpenRecent={(item) => {
								const matches = collections.flatMap((collection) =>
									(collection.requests ?? [])
										.filter((request) => request.name === item.name && request.method === item.method)
										.map((request) => ({ collection, request })),
								);
								// The saved request is better than a copy of the send, when it is clear which one it is.
								if (matches.length === 1) openRequest(matches[0].collection, matches[0].request);
								else openHistoryEntry(item.executionId, { reopen: true });
							}}
							onOpenSaved={openRequest}
						/>
						<dl className="start__keys">
							<dt>
								<Kbd>{MOD_KEY}</Kbd>
								<Kbd>K</Kbd>
							</dt>
							<dd>Search requests and commands</dd>
							<dt>
								<Kbd>Alt</Kbd>
								<Kbd>N</Kbd>
							</dt>
							<dd>New request tab (Alt W closes it)</dd>
							<dt>
								<Kbd>{MOD_KEY}</Kbd>
								<Kbd>Enter</Kbd>
							</dt>
							<dd>Send the request</dd>
							<dt>
								<Kbd>{MOD_KEY}</Kbd>
								<Kbd>S</Kbd>
							</dt>
							<dd>Save to the collection</dd>
							<dt>
								<Kbd>Alt</Kbd>
								<Kbd>↑</Kbd>
								<Kbd>↓</Kbd>
							</dt>
							<dd>Move the selected sidebar row</dd>
						</dl>
					</section>
				)}
			</main>
			{dialogNode}
			{docsCollection && <DocsView collection={docsCollection} onClose={() => setDocsCollectionId(null)} />}
			{dialog?.kind === "environments" && (
				<EnvironmentsDrawer
					activeEnvironmentId={state.activeEnvironmentId}
					canWrite={workspaceCapabilities.writeEnvironments === true}
					onClose={() => setDialog(null)}
					onDeleted={(environmentId) => {
						setEnvironments((current) => current.filter((item) => item._id !== environmentId));
						if (state.activeEnvironmentId === environmentId) savePreferences({ activeEnvironmentId: null });
					}}
					onOpenVersions={(environment) =>
						setVersionsDialog({
							resourceType: "environment",
							resourceId: environment._id,
							resourceName: environment.name,
							currentRevision: environment.revision,
						})
					}
					onSaved={(environment) => {
						setEnvironments((current) => {
							const summary = { _id: environment._id, name: environment.name, revision: environment.revision };
							return current.some((item) => item._id === environment._id)
								? current.map((item) => (item._id === environment._id ? { ...item, ...summary } : item))
								: [...current, summary];
						});
						toast("Environment saved.");
					}}
					onSelect={(environmentId) => savePreferences({ activeEnvironmentId: environmentId })}
					onVariablesChanged={() => setVariablesVersion((current) => current + 1)}
				/>
			)}
			{dialog?.kind === "local-runtime" && (
				<LocalRuntimeDialog
					busy={localRuntimeBusy}
					error={localRuntimeError}
					localRuntime={localRuntime}
					onClose={() => setDialog(null)}
					onSave={saveLocalRuntime}
				/>
			)}
			{paletteOpen && (
				<CommandPalette
					actions={paletteActions}
					collections={collections}
					onClose={() => setPaletteOpen(false)}
					onOpenRequest={openRequestAndFocus}
				/>
			)}
			<div aria-live="polite" className="toasts" data-testid="toasts">
				{toasts.map((item) => {
					const tone = TOAST_TONES[item.tone] ?? TOAST_TONES.info;
					const Glyph = tone.icon;
					return (
						<div className={`toast toast--${tone.name}`} data-leaving={item.leaving || undefined} data-testid="toast" data-tone={tone.name} key={item.id} role={tone.name === "fail" ? "alert" : undefined}>
							<Glyph aria-hidden="true" size={16} strokeWidth={1.75} />
							<span>{item.message}</span>
						</div>
					);
				})}
			</div>
		</div>
	);

	return <VariableProvider value={variableContext}>{shell}</VariableProvider>;
}
