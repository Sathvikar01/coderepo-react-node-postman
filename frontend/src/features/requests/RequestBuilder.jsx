import { useEffect, useRef, useState } from "react";
import { ChevronRight, Code2, FilePlus2, Save, Send, Square } from "lucide-react";
import { Button, Field, Menu, Notice, SegmentedControl, Tab, TabList, TabPanel, Tabs, TextInput } from "../../shared/ui/index.js";
import { AssertionEditor } from "../scripts/AssertionEditor.jsx";
import { ScriptEditor } from "../scripts/ScriptEditor.jsx";
import { assertionsOf, enabledAssertionCount } from "../scripts/assertions.js";
import { dialogStackSize } from "../../shared/components/dialog-stack.js";
import { workspaceShortcutIntent } from "../workspace/workspace-workflow.js";
import { AuthEditor } from "./AuthEditor.jsx";
import { BodyEditor } from "./BodyEditor.jsx";
import { KeyValueEditor, PathVariableRows } from "./KeyValueEditor.jsx";
import { sendProblems, timeoutBlur, timeoutEdit } from "./request-checks.js";
import { NO_BODY_METHODS } from "./request-model.js";
import { MethodField, UrlField } from "./RequestLine.jsx";

const SCRIPT_PHASES = [
	{ value: "preRequest", label: "Pre-request" },
	{ value: "test", label: "Post-response" },
];

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const MOD = isMac ? "⌘" : "Ctrl";
const countEnabled = (rows = []) => rows.filter((row) => row.enabled && row.key.trim()).length;
const SetMark = () => (
	<>
		<span aria-hidden="true" className="rb__tab-mark" />
		<span className="sr-only">(set)</span>
	</>
);

function TimeoutField({ bounds, value, onCommit }) {
	const [text, setText] = useState(String(value));
	const [seen, setSeen] = useState(value);
	if (seen !== value) {
		setSeen(value);
		setText(String(value));
	}
	return (
		<Field hint={`Between ${bounds.min.toLocaleString()} and ${bounds.max.toLocaleString()} ms.`} label="Timeout (ms)">
			<TextInput
				className="rb__number num"
				inputMode="numeric"
				max={bounds.max}
				min={bounds.min}
				step="100"
				type="number"
				value={text}
				onBlur={() => {
					const next = timeoutBlur(text, value, bounds);
					setText(String(next));
					if (next !== value) onCommit(next);
				}}
				onChange={(event) => {
					// Above the max commits the max and shows it, so a send never uses a value the field does not show.
					const edit = timeoutEdit(event.target.value, bounds);
					setText(edit.text);
					if (edit.commit != null && edit.commit !== value) onCommit(edit.commit);
				}}
			/>
		</Field>
	);
}

function readOnlyReason(canWrite, canExecute) {
	if (!canWrite && !canExecute) return "Your role can view this request but cannot send or save it. Ask a workspace owner for the editor role.";
	if (!canExecute) return "Your role cannot send requests. Ask a workspace owner for the editor role.";
	if (!canWrite) return "Your role cannot save to collections. You can still edit and send this draft.";
	return null;
}

export function RequestBuilder({
	authOverride,
	canExecute = false,
	canWrite = false,
	collectionAuth,
	dirty = false,
	executionContext,
	executionPolicy,
	hasCollection,
	onCancel,
	onChange,
	onExport,
	onOverrideChange,
	onPasteCurl,
	onSave,
	onSend,
	request,
	running,
	savedName,
}) {
	const [section, setSection] = useState("params");
	const [scriptPhase, setScriptPhase] = useState("preRequest");
	const noBody = NO_BODY_METHODS.includes(request.method);
	const timeoutBounds = { min: executionPolicy?.minTimeoutMs ?? 100, max: executionPolicy?.maxTimeoutMs ?? 30000 };
	const scripts = { preRequest: request.scripts?.preRequest ?? "", test: request.scripts?.test ?? "" };
	const scriptCount = (scripts.preRequest.trim() ? 1 : 0) + (scripts.test.trim() ? 1 : 0);
	const reason = readOnlyReason(canWrite, canExecute);
	const rootReference = useRef(null);
	const focusProblem = useRef(false);
	// Blank required fields show their error only after a send was blocked, per request.
	const [showEmpty, setShowEmpty] = useState(false);
	const [problemRequestId, setProblemRequestId] = useState(request.id);
	if (problemRequestId !== request.id) {
		setProblemRequestId(request.id);
		setShowEmpty(false);
	}
	// Inputs the backend rejects on every send; the send is held back until they are fixed.
	const problems = sendProblems({ request, authOverride });
	const blocked = canExecute && !running && problems.count > 0;
	const revealProblems = () => {
		setShowEmpty(true);
		setSection(problems.section);
		focusProblem.current = true;
	};
	const sendOrReveal = () => (blocked ? revealProblems() : onSend());

	useEffect(() => {
		if (!focusProblem.current) return;
		focusProblem.current = false;
		rootReference.current?.querySelector('.rb__panel [aria-invalid="true"]')?.focus();
	});

	// The workspace sends on Ctrl/Cmd+Enter from a window listener. A capture listener
	// runs first, so a blocked send shows its problem instead of reaching the backend.
	const shortcutGuard = useRef(null);
	shortcutGuard.current = blocked ? revealProblems : null;
	useEffect(() => {
		const onKeyDown = (event) => {
			if (!shortcutGuard.current) return;
			if (workspaceShortcutIntent(event, { dialogOpen: dialogStackSize() > 0 }) !== "send") return;
			event.preventDefault();
			event.stopPropagation();
			shortcutGuard.current();
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, []);

	// "No auth" counts as a setting only when it turns off the authentication of the collection.
	const authSet =
		authOverride != null || (request.auth.mode === "none" ? (collectionAuth?.mode ?? "none") !== "none" : request.auth.mode !== "inherit");
	const sections = [
		{ id: "params", label: "Params", count: countEnabled(request.query) + (request.pathVariables?.length ?? 0) },
		{ id: "headers", label: "Headers", count: countEnabled(request.headers) },
		{ id: "body", label: "Body", set: !noBody && request.body.mode !== "none" },
		{ id: "auth", label: "Auth", set: authSet },
		{ id: "scripts", label: "Scripts", count: scriptCount },
		{ id: "tests", label: "Tests", count: enabledAssertionCount(request) },
		{ id: "settings", label: "Settings" },
	];

	const sendTitle = running
		? "Cancel this send"
		: !canExecute
			? "Your role cannot send requests."
			: blocked
				? problems.summary
				: `Send request (${MOD}+Enter)`;

	return (
		<section aria-label="Request builder" className="rb" data-testid="request-builder" ref={rootReference}>
			<div className="rb__identity" data-testid="request-identity">
				<div className="rb__title">
					<p className="rb__where" title={hasCollection ? `Saved in ${savedName || "a collection"}` : undefined}>
						<span className="sr-only">{hasCollection ? "Saved in " : ""}</span>
						<span className="rb__where-name">{hasCollection ? savedName || "Collection" : "Draft"}</span>
						<ChevronRight aria-hidden="true" size={14} strokeWidth={1.75} />
					</p>
					<input
						aria-label="Request name"
						className="rb__name"
						data-testid="request-name"
						maxLength={200}
						placeholder="Untitled request"
						type="text"
						value={request.name}
						onChange={(event) => onChange({ name: event.target.value })}
					/>
				</div>
				<p className="rb__unsaved" data-testid="unsaved-hint" hidden={!dirty} role="status">
					{dirty && "Unsaved changes"}
				</p>
				<div className="rb__identity-actions">
					<Button
						aria-keyshortcuts={isMac ? "Meta+S" : "Control+S"}
						disabled={!canWrite}
						icon={Save}
						size="sm"
						title={canWrite ? `Save request (${MOD}+S)` : "Your role cannot save to collections."}
						onClick={onSave}
					>
						Save
					</Button>
					<Menu
						items={[
							{ label: "Export code", icon: Code2, onSelect: onExport },
							{ separator: true },
							{ label: "New request", icon: FilePlus2, onSelect: onCancel, hint: "Opens a blank draft" },
						]}
						label="Request actions"
						size="sm"
					/>
				</div>
			</div>

			<div className="rb__command">
				<MethodField request={request} onChange={onChange} />
				<UrlField request={request} onChange={onChange} onPasteCurl={onPasteCurl} />
				<Button
					aria-keyshortcuts={running ? undefined : isMac ? "Meta+Enter" : "Control+Enter"}
					className="rb__send"
					data-testid="send-button"
					disabled={!canExecute && !running}
					icon={running ? Square : Send}
					title={sendTitle}
					variant={running ? "secondary" : "primary"}
					onClick={sendOrReveal}
				>
					{running ? "Cancel" : "Send"}
				</Button>
			</div>

			{reason && (
				<Notice className="rb__notice" tone="neutral">
					{reason}
				</Notice>
			)}

			<Tabs className="rb__tabs" idPrefix="request-editor" value={section} onChange={setSection}>
				<TabList label="Request sections">
					{sections.map((item) => (
						<Tab count={item.count ?? null} indicator={item.set ? <SetMark /> : null} key={item.id} value={item.id}>
							<span data-testid={`request-tab-${item.id}`}>{item.label}</span>
						</Tab>
					))}
				</TabList>
				<div className="rb__panel">
					<TabPanel value="params">
						<div className="rb__params">
							<PathVariableRows
								problems={showEmpty ? problems.path : {}}
								rows={request.pathVariables ?? []}
								onChange={(pathVariables) => onChange({ pathVariables })}
							/>
							<KeyValueEditor
								heading={request.pathVariables?.length ? "Query parameters" : null}
								label="Query parameters"
								rows={request.query}
								onChange={(query) => onChange({ query })}
							/>
						</div>
					</TabPanel>
					<TabPanel value="headers">
						<KeyValueEditor label="Headers" rows={request.headers} onChange={(headers) => onChange({ headers })} />
					</TabPanel>
					<TabPanel value="body">
						<BodyEditor body={request.body} method={request.method} onRequestChange={onChange} />
					</TabPanel>
					<TabPanel value="auth">
						<AuthEditor
							auth={request.auth}
							authOverride={authOverride}
							canExecute={canExecute}
							collectionAuth={collectionAuth}
							context={executionContext}
							request={request}
							onAuthChange={(auth) => {
								if (auth.mode !== request.auth.mode) setShowEmpty(false);
								onChange({ auth });
							}}
							problems={problems}
							showEmpty={showEmpty}
							onOverrideChange={onOverrideChange}
						/>
					</TabPanel>
					<TabPanel value="scripts">
						<div className="rb__form">
							<SegmentedControl label="Script phase" options={SCRIPT_PHASES} size="sm" value={scriptPhase} onChange={setScriptPhase} />
							<ScriptEditor
								key={scriptPhase}
								kind={scriptPhase}
								value={scripts[scriptPhase]}
								onChange={(text) => onChange({ scripts: { ...scripts, [scriptPhase]: text } })}
							/>
						</div>
					</TabPanel>
					<TabPanel value="tests">
						<AssertionEditor assertions={assertionsOf(request)} onChange={(assertions) => onChange({ assertions })} />
					</TabPanel>
					<TabPanel value="settings">
						<div className="rb__form">
							<TimeoutField
								bounds={timeoutBounds}
								value={request.settings.timeoutMs}
								onCommit={(timeoutMs) => onChange({ settings: { ...request.settings, timeoutMs } })}
							/>
							<p className="rb__hint">
								A send that takes longer stops with a timeout error.
								{hasCollection ? " The timeout is saved with the request." : ""}
							</p>
						</div>
					</TabPanel>
				</div>
			</Tabs>
		</section>
	);
}
