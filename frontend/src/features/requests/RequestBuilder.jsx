import { useEffect, useRef, useState } from "react";
import { Code2, FilePlus2, Save, Send, Square } from "lucide-react";
import {
	Button,
	Field,
	Menu,
	Notice,
	SegmentedControl,
	Select,
	Switch,
	Tab,
	TabList,
	TabPanel,
	Tabs,
	TextArea,
	TextInput,
} from "../../shared/ui/index.js";
import { AssertionEditor } from "../scripts/AssertionEditor.jsx";
import { ScriptEditor } from "../scripts/ScriptEditor.jsx";
import { assertionsOf, enabledAssertionCount } from "../scripts/assertions.js";
import { dialogStackSize } from "../../shared/components/dialog-stack.js";
import { workspaceShortcutIntent } from "../workspace/workspace-workflow.js";
import { KeyValueEditor } from "./KeyValueEditor.jsx";
import { seedOverride, sendProblems, timeoutBlur, timeoutEdit } from "./request-checks.js";

const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"];
const NO_BODY_METHODS = ["GET", "HEAD"];
const BODY_MODES = [
	{ value: "none", label: "None" },
	{ value: "json", label: "JSON" },
	{ value: "text", label: "Text" },
	{ value: "urlencoded", label: "Form" },
];
const AUTH_MODES = [
	{ value: "inherit", label: "Inherit from collection" },
	{ value: "none", label: "No auth" },
	{ value: "bearer", label: "Bearer token" },
	{ value: "basic", label: "Basic auth" },
	{ value: "apiKey", label: "API key" },
];
const API_KEY_PLACEMENT = [
	{ value: "header", label: "Header" },
	{ value: "query", label: "Query parameter" },
];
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

function defaultAuth(mode) {
	if (mode === "bearer") return { mode: "bearer", tokenTemplate: "" };
	if (mode === "basic") return { mode: "basic", usernameTemplate: "", passwordTemplate: "" };
	if (mode === "apiKey") return { mode: "apiKey", key: "", valueTemplate: "", in: "header" };
	if (mode === "inherit") return { mode: "inherit" };
	return { mode: "none" };
}

function AuthEditor({ auth, authOverride, collectionAuth, onAuthChange, onOverrideChange, problems, showEmpty }) {
	// A non-null override means "send-only" mode: it applies to the next send and is never saved.
	const sendOnly = authOverride != null;
	const saved = auth ?? { mode: "none" };
	const effective = sendOnly ? authOverride : saved;
	const mode = effective.mode ?? "none";
	const commit = (next) => (sendOnly ? onOverrideChange(next) : onAuthChange(next));
	const update = (patch) => commit({ ...effective, ...patch });
	// Send-only values can be real credentials, so they are masked on screen.
	const secretType = sendOnly ? "password" : "text";
	const inheritSource = saved.mode === "inherit" ? collectionAuth : null;
	const shown = sendOnly ? problems.override : problems.saved;
	// Blank fields are flagged only after a blocked send; typed literal values at once.
	const errorFor = (field) => (shown[field] && (showEmpty || !shown[field].empty) ? shown[field].message : null);
	const savedBroken = sendOnly && Object.keys(problems.saved).length > 0;

	return (
		<div className="rb__form">
			<Switch
				checked={sendOnly}
				description="Use credentials for the next send only. They are never saved."
				label="Send-only override"
				onChange={(next) => onOverrideChange(next ? seedOverride(auth, collectionAuth) : null)}
			/>
			<Field label={sendOnly ? "Override type" : "Type"}>
				<Select aria-label="Authentication mode" options={AUTH_MODES} value={mode} onChange={(event) => commit(defaultAuth(event.target.value))} />
			</Field>
			{!sendOnly && mode === "inherit" && (
				<p className="rb__hint">
					{inheritSource
						? `Inherited from the collection: ${inheritSource.mode === "none" ? "no authentication" : inheritSource.mode}.`
						: "Save this request to a collection to inherit its authentication."}
				</p>
			)}
			{mode === "bearer" && (
				<Field error={errorFor("tokenTemplate")} label="Token">
					<TextInput
						autoComplete="off"
						code
						placeholder="{{orders_token}}"
						spellCheck={false}
						type={secretType}
						value={effective.tokenTemplate ?? ""}
						onChange={(event) => update({ tokenTemplate: event.target.value })}
					/>
				</Field>
			)}
			{mode === "basic" && (
				<div className="rb__pair">
					<Field error={errorFor("usernameTemplate")} label="Username">
						<TextInput
							autoComplete="off"
							code
							spellCheck={false}
							value={effective.usernameTemplate ?? ""}
							onChange={(event) => update({ usernameTemplate: event.target.value })}
						/>
					</Field>
					<Field error={errorFor("passwordTemplate")} label="Password">
						<TextInput
							autoComplete="off"
							code
							spellCheck={false}
							type={secretType}
							value={effective.passwordTemplate ?? ""}
							onChange={(event) => update({ passwordTemplate: event.target.value })}
						/>
					</Field>
				</div>
			)}
			{mode === "apiKey" && (
				<>
					<div className="rb__pair">
						<Field error={errorFor("key")} label="Key name">
							<TextInput
								autoComplete="off"
								code
								maxLength={256}
								placeholder="X-API-Key"
								spellCheck={false}
								value={effective.key ?? ""}
								onChange={(event) => update({ key: event.target.value })}
							/>
						</Field>
						<Field error={errorFor("valueTemplate")} label="Value">
							<TextInput
								autoComplete="off"
								code
								spellCheck={false}
								type={secretType}
								value={effective.valueTemplate ?? ""}
								onChange={(event) => update({ valueTemplate: event.target.value })}
							/>
						</Field>
					</div>
					<Field label="Add to">
						<Select options={API_KEY_PLACEMENT} value={effective.in ?? "header"} onChange={(event) => update({ in: event.target.value })} />
					</Field>
				</>
			)}
			{!sendOnly && ["bearer", "basic", "apiKey"].includes(mode) && (
				<p className="rb__hint">
					Every send and save needs credential fields as variable references, such as <code className="code">{"{{orders_token}}"}</code>.
					To send a literal value once, use a send-only override.
				</p>
			)}
			{savedBroken && (
				<p className="rb__hint rb__hint--warn" role="status">
					The saved authentication is not valid, and every send includes it. Turn off the override to fix it.
				</p>
			)}
		</div>
	);
}

function jsonProblem(text) {
	if (!text.trim() || text.includes("{{")) return null;
	try {
		JSON.parse(text);
		return null;
	} catch (error) {
		return error.message;
	}
}

function BodyEditor({ body, method, onChange }) {
	if (NO_BODY_METHODS.includes(method)) {
		return <p className="rb__hint">{method} requests do not send a body. Change the method to add one.</p>;
	}
	const update = (patch) => onChange({ ...body, ...patch });
	const changeMode = (mode) => {
		if (mode === "none") return onChange({ mode: "none" });
		if (mode === "json") return onChange({ mode: "json", text: body.mode === "json" ? (body.text ?? "") : "{\n  \n}" });
		if (mode === "text") return onChange({ mode: "text", text: body.mode === "text" ? (body.text ?? "") : "", contentType: "text/plain" });
		return onChange({ mode: "urlencoded", rows: body.mode === "urlencoded" ? (body.rows ?? []) : [] });
	};
	const problem = body.mode === "json" ? jsonProblem(body.text ?? "") : null;
	const canFormat = body.mode === "json" && !problem && (body.text ?? "").trim() && !(body.text ?? "").includes("{{");

	return (
		<div className="rb__form">
			<div className="rb__toolbar">
				<SegmentedControl label="Body type" options={BODY_MODES} size="sm" value={body.mode} onChange={changeMode} />
				{canFormat && (
					<Button size="sm" variant="ghost" onClick={() => update({ text: JSON.stringify(JSON.parse(body.text), null, 2) })}>
						Format JSON
					</Button>
				)}
			</div>
			{body.mode === "none" && <p className="rb__hint">This request has no body.</p>}
			{(body.mode === "json" || body.mode === "text") && (
				<TextArea
					aria-label={body.mode === "json" ? "JSON body" : "Text body"}
					className="rb__code"
					code
					rows={12}
					spellCheck={false}
					value={body.text ?? ""}
					onChange={(event) => update({ text: event.target.value })}
				/>
			)}
			{body.mode === "json" && (
				<p className={problem ? "rb__hint rb__hint--warn" : "rb__hint"} role={problem ? "status" : undefined}>
					{problem
						? `Not valid JSON yet: ${problem}`
						: "Variables are inserted as written, then the JSON is checked. Escape quotes and line breaks in string values yourself."}
				</p>
			)}
			{body.mode === "text" && (
				<Field label="Content type">
					<TextInput code spellCheck={false} value={body.contentType ?? "text/plain"} onChange={(event) => update({ contentType: event.target.value })} />
				</Field>
			)}
			{body.mode === "urlencoded" && (
				<KeyValueEditor keyPlaceholder="Field" label="Form fields" rows={body.rows ?? []} onChange={(rows) => update({ rows })} />
			)}
		</div>
	);
}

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
	draftVersion,
	environments,
	executionPolicy,
	hasCollection,
	onCancel,
	onChange,
	onExport,
	onOverrideChange,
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
	const environmentCount = environments?.length ?? 0;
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
	const problems = sendProblems({ auth: request.auth, authOverride });
	const blocked = canExecute && !running && problems.count > 0;
	const revealProblems = () => {
		setShowEmpty(true);
		setSection("auth");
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

	const sections = [
		{ id: "params", label: "Params", count: countEnabled(request.query) },
		{ id: "headers", label: "Headers", count: countEnabled(request.headers) },
		{ id: "body", label: "Body", set: !noBody && request.body.mode !== "none" },
		{ id: "auth", label: "Auth", set: request.auth.mode !== "inherit" || authOverride != null },
		{ id: "scripts", label: "Scripts", count: scriptCount },
		{ id: "tests", label: "Tests", count: enabledAssertionCount(request) },
		{ id: "settings", label: "Settings" },
	];

	const sendTitle = running
		? "Cancel this send"
		: !canExecute
			? "Your role cannot send requests."
			: blocked
				? "Fix the authentication problem before sending."
				: `Send request (${MOD}+Enter)`;

	return (
		<section aria-label="Request builder" className="rb" data-testid="request-builder" ref={rootReference}>
			<div className="rb__identity" data-testid="request-identity">
				<div className="rb__title">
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
					<p className="rb__where">
						{hasCollection ? (
							<>
								Saved in <span className="rb__where-name">{savedName || "a collection"}</span>
							</>
						) : (
							"Unsaved draft"
						)}
					</p>
				</div>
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
				<Select
					aria-label="HTTP method"
					className="rb__method"
					data-method={METHODS.includes(request.method) ? request.method : "OTHER"}
					options={METHODS.map((method) => ({ value: method, label: method }))}
					value={request.method}
					onChange={(event) => {
						const method = event.target.value;
						onChange({ method, ...(NO_BODY_METHODS.includes(method) && request.body.mode !== "none" ? { body: { mode: "none" } } : {}) });
					}}
				/>
				<input
					aria-label="Request URL"
					autoComplete="off"
					className="input input--code rb__url"
					data-testid="request-url"
					placeholder="https://api.example.com/orders/{{order_id}}"
					spellCheck={false}
					type="text"
					value={request.urlTemplate}
					onChange={(event) => onChange({ urlTemplate: event.target.value })}
				/>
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
						<KeyValueEditor label="Query parameters" rows={request.query} onChange={(query) => onChange({ query })} />
					</TabPanel>
					<TabPanel value="headers">
						<KeyValueEditor label="Headers" rows={request.headers} onChange={(headers) => onChange({ headers })} />
					</TabPanel>
					<TabPanel value="body">
						<BodyEditor body={request.body} method={request.method} onChange={(body) => onChange({ body })} />
					</TabPanel>
					<TabPanel value="auth">
						<AuthEditor
							auth={request.auth}
							authOverride={authOverride}
							collectionAuth={collectionAuth}
							onAuthChange={(auth) => onChange({ auth })}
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
							<dl className="facts rb__facts">
								<dt>Draft version</dt>
								<dd className="num">{draftVersion}</dd>
								<dt>Collection</dt>
								<dd>{hasCollection ? "Saved sends freeze the collection revision." : "Not saved to a collection yet."}</dd>
								<dt>Variables</dt>
								<dd>
									Resolve at send time from the active environment and collection defaults. {environmentCount}{" "}
									{environmentCount === 1 ? "environment is" : "environments are"} available.
								</dd>
							</dl>
						</div>
					</TabPanel>
				</div>
			</Tabs>
		</section>
	);
}
