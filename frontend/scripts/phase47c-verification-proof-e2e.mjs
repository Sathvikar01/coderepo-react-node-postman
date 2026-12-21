// Phase 47C — Verification Proof UX browser verification.
//
// Drives the real Tracer app through the Chrome DevTools Protocol and proves the
// properties this phase exists to guarantee:
//
//   * "Verification proof" is reachable from the workspace Help menu.
//   * The proof dialog exposes the full chain and all four sections.
//   * Import is inspection-only: an unverified artifact reports its own status,
//     and a malformed artifact is refused rather than repaired.
//   * Export produces a deterministic artifact and never fabricates a filename.
//   * Nothing auto-sends, auto-saves, or upgrades on import.
//   * Keyboard-only usage works and no unhandled exception occurs.
//   * The layout is usable at 375 / 768 / 1024 / 1440 in both themes.
//
// It talks only to a local, seeded instance and never contacts the network.

const CDP = process.env.CDP_URL ?? process.env.TRACER_CDP_URL ?? "http://127.0.0.1:9222";
const APP = process.env.TRACER_APP_URL || "http://127.0.0.1:3000";
const API = process.env.TRACER_API_URL || "http://127.0.0.1:8000";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- runtime proof minting ---------------------------------------------
// Proofs are HMAC-signed with EXECUTION_FINGERPRINT_KEY from backend/.env,
// which setup.sh generates randomly per checkout/CI. No committed artifact can
// verify everywhere, so mint a real proof live against the backend under test:
// fixture input -> build -> export. Everything downstream (dialog import,
// verify, round-trip) then runs key-consistently on any machine.
const repoRootUrl = process.env.TRACER_REPO_ROOT
	? new URL("file://" + process.env.TRACER_REPO_ROOT + "/")
	: new URL("../../", import.meta.url);
const backendEnvUrl = process.env.TRACER_BACKEND_ENV
	? new URL("file://" + process.env.TRACER_BACKEND_ENV)
	: new URL("backend/.env", repoRootUrl);
const backendEnvText = await Bun.file(backendEnvUrl).text();
function readBackendEnv(key) {
	const line = backendEnvText.split("\n").find((l) => l.startsWith(key + "="));
	if (!line) throw new Error("backend/.env has no " + key + "; run setup.sh --seed first");
	return line.slice(key.length + 1).trim();
}

process.env.MONGODB_URI ??= readBackendEnv("MONGODB_URI");
process.env.EXECUTION_FINGERPRINT_KEY ??= readBackendEnv("EXECUTION_FINGERPRINT_KEY");
process.env.JWT_SECRET ??= readBackendEnv("JWT_SECRET");
const { initConfig } = await import(new URL("backend/src/shared/config/index.js", repoRootUrl).href);
initConfig();
const { proofInput, executionEvidence, assertionEvidence } = await import(
	new URL("backend/src/features/verification-proof/proof-fixtures.js", repoRootUrl).href
);

async function mintProofArtifact() {
	const login = await (
		await fetch(API + "/api/v1/auth/login", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ email: "alex.morgan@example.test", password: "password123" }),
		})
	).json();
	const sessionToken = login.data?.token;
	if (!sessionToken) throw new Error("mint: login failed");
	const profiles = await (
		await fetch(API + "/api/v1/profiles", { headers: { authorization: "Bearer " + sessionToken } })
	).json();
	const profileId = profiles.data?.[0]?._id;
	const switched = await (
		await fetch(API + "/api/v1/auth/switch-profile", {
			method: "POST",
			headers: { "content-type": "application/json", authorization: "Bearer " + sessionToken },
			body: JSON.stringify({ profileId }),
		})
	).json();
	const token = switched.data?.token;
	if (!token) throw new Error("mint: switch-profile failed");
	const H = { "content-type": "application/json", authorization: "Bearer " + token };
	// No owner claim would also work, but naming the real profile exercises the
	// isolation boundary instead of sidestepping it.
	const input = proofInput({
		evidence: {
			executions: [executionEvidence({ ownerProfileId: profileId })],
			assertions: [assertionEvidence({ ownerProfileId: profileId })],
		},
	});
	const build = await (
		await fetch(API + "/api/v1/verification-proofs", { method: "POST", headers: H, body: JSON.stringify({ input }) })
	).json();
	if (!build.data?.proof) throw new Error("mint: build failed: " + JSON.stringify(build).slice(0, 300));
	const exported = await (
		await fetch(API + "/api/v1/verification-proofs/export", {
			method: "POST",
			headers: H,
			body: JSON.stringify({ proof: build.data.proof }),
		})
	).json();
	if (!exported.data?.text) throw new Error("mint: export failed: " + JSON.stringify(exported).slice(0, 300));
	return { proof: build.data.proof, artifactText: exported.data.text, filename: exported.data.filename };
}

const minted = await mintProofArtifact();
const VALID_ARTIFACT = minted.artifactText;
const MINTED_PROOF = minted.proof;

async function retry(fn, label, timeout = 15000) {
	const end = Date.now() + timeout;
	let last = null;
	while (Date.now() < end) {
		try {
			const value = await fn();
			if (value) return value;
		} catch (error) {
			last = error;
		}
		await sleep(120);
	}
	throw new Error(label + " timed out" + (last ? ": " + last.message : ""));
}

await retry(async () => (await fetch(CDP + "/json/version")).ok, "Chrome CDP");
const targetResponse = await fetch(CDP + "/json/new?" + encodeURIComponent(APP), { method: "PUT" });
if (!targetResponse.ok) throw new Error("Could not create Chrome target: " + targetResponse.status);
const target = await targetResponse.json();

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	socket.addEventListener("open", resolve, { once: true });
	socket.addEventListener("error", reject, { once: true });
});

let nextId = 1;
const pending = new Map();
const runtimeErrors = [];
socket.addEventListener("message", (event) => {
	const message = JSON.parse(event.data);
	if (message.id) {
		const waiter = pending.get(message.id);
		if (!waiter) return;
		pending.delete(message.id);
		if (message.error) waiter.reject(new Error(message.error.message));
		else waiter.resolve(message.result);
		return;
	}
	if (message.method === "Runtime.exceptionThrown") {
		runtimeErrors.push(message.params?.exceptionDetails?.text || "Unhandled browser exception");
	}
});

function call(method, params = {}) {
	const id = nextId++;
	return new Promise((resolve, reject) => {
		pending.set(id, { resolve, reject });
		socket.send(JSON.stringify({ id, method, params }));
	});
}

async function evaluate(expression) {
	const result = await call("Runtime.evaluate", {
		expression,
		awaitPromise: true,
		returnByValue: true,
		userGesture: true,
	});
	if (result.exceptionDetails) {
		throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Browser evaluation failed");
	}
	return result.result?.value;
}

async function waitFor(expression, label, timeout = 15000) {
	return retry(() => evaluate(expression), label, timeout);
}

async function click(selector, label = selector) {
	const expression =
		"(() => { const node = document.querySelector(" +
		JSON.stringify(selector) +
		"); if (!node || node.disabled || node.getClientRects().length === 0) return false; node.click(); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not click " + label);
}

async function clickText(selector, text, label) {
	const expression =
		"(() => { const target = " +
		JSON.stringify(text) +
		"; const node = [...document.querySelectorAll(" +
		JSON.stringify(selector) +
		")].find((n) => !n.disabled && n.getClientRects().length > 0 && n.textContent.trim().includes(target)); if (!node) return false; node.click(); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not click " + (label || text));
}

async function setInput(selector, value) {
	const expression =
		"(() => { const node = document.querySelector(" +
		JSON.stringify(selector) +
		"); if (!node) return false; const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set; if (!setter) return false; setter.call(node, " +
		JSON.stringify(value) +
		"); node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not set " + selector);
}

async function pressEscape() {
	await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	await sleep(150);
}

async function viewport(width, height = 900) {
	await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
	await sleep(150);
}

const checks = [];
function pass(name) {
	checks.push(name);
	process.stdout.write("PASS " + name + "\n");
}

await call("Page.enable");
await call("Runtime.enable");
await viewport(1440);
await call("Page.navigate", { url: APP });

// ---- login ----------------------------------------------------------------
// A previous run may have left a session behind. Resume it if present, otherwise
// sign in from a clean workspace.
await waitFor('document.querySelector("#workspace-email") !== null || document.querySelector("[data-testid=app-shell]") !== null', "app shell");
const alreadySignedIn = await evaluate('document.querySelector("[data-testid=app-shell]") !== null');
if (alreadySignedIn) {
	await evaluate('localStorage.clear(); sessionStorage.clear(); true');
	await call("Page.navigate", { url: APP });
	await waitFor('document.querySelector("#workspace-email") !== null', "login screen after reset");
}
await setInput("#workspace-email", "alex.morgan@example.test");
await setInput("#workspace-password", "password123");
await evaluate('document.querySelector("[data-testid=sign-in] form").requestSubmit(); true');
await waitFor('[...document.querySelectorAll("button")].some((node) => node.getAttribute("aria-label")?.startsWith("Continue as"))', "profile picker");
await click('[aria-label^="Continue as"]', "profile");
await waitFor('document.querySelector("[data-testid=app-shell]") !== null', "workspace");
pass("login -> profile -> workspace");

// ---- entry point ----------------------------------------------------------
// The workspace command rail is gone. The proof entry now lives in the Help
// menu of the top bar ("Verification proof" menu item).
const HELP_MENU = '[aria-label="Help and product information"]';
const PROOF_MENU_ITEM =
	"(() => { const node = [...document.querySelectorAll('[role=menu] [role=menuitem]')].find((item) => !item.disabled && item.textContent.trim().includes('Verification proof')); if (!node) return false; node.click(); return true; })()";
async function openProofDialog() {
	await click(HELP_MENU, "Help menu");
	await retry(() => evaluate(PROOF_MENU_ITEM), "Verification proof menu item");
}

await click(HELP_MENU, "Help menu");
const hasProofCommand = await retry(
	() => evaluate('[...document.querySelectorAll("[role=menu] [role=menuitem]")].some((node) => node.textContent.trim().includes("Verification proof"))'),
	"Verification proof menu item",
).catch(() => false);
if (!hasProofCommand) throw new Error('The Help menu has no "Verification proof" action');
pass('"Verification proof" is present in the workspace Help menu');

await retry(() => evaluate(PROOF_MENU_ITEM), "Verification proof menu item");
await waitFor('document.querySelector("[data-testid=verification-proof]") !== null', "proof dialog");
const tabs = await evaluate("[...document.querySelectorAll('[data-testid=verification-proof] [role=tab]')].map((n) => n.textContent.trim()).join('|')");
// "Evidence" is now labelled "Requests" and "Import & Verify" is "Import".
for (const expected of ["Proof", "Requests", "Integrity", "Import"]) {
	if (!tabs.includes(expected)) throw new Error("Proof dialog missing section: " + expected);
}
pass("Proof dialog exposes Proof / Requests / Integrity / Import");

// With no proof the dialog opens on the Import tab, which shows the empty state.
const emptyState = await evaluate("document.querySelector('[data-testid=verification-proof] [role=tabpanel]')?.textContent.trim() || ''");
if (!/no proof (is )?loaded|load or import a verification proof/i.test(emptyState)) throw new Error("Unloaded dialog does not present a clean empty state: " + emptyState.slice(0, 200));
// Green = a VALID backend stamp (old `.proof-headline.success`, from reportTone).
const GREEN_STAMP = "[data-testid=verification-proof] [data-testid=proof-status][data-state=VALID]";
const falseGreen = await evaluate("document.querySelectorAll(" + JSON.stringify(GREEN_STAMP) + ").length");
if (falseGreen !== 0) throw new Error("Unloaded dialog renders a green success headline");
pass("Empty state is explicit and shows no false green");

// ---- import is inspection-only -------------------------------------------
await clickText('[data-testid=verification-proof] [role=tab]', "Import", "Import tab");
await waitFor('document.querySelector("[data-testid=verification-proof] textarea") !== null', "import textarea");
await setInput("[data-testid=verification-proof] textarea", "this is definitely not a proof artifact");
await sleep(200);
const malformedWarned = await evaluate("document.body.textContent.includes('not a verification proof artifact')");
if (!malformedWarned) throw new Error("Malformed artifact is not flagged before Verify");
const verifyDisabled = await evaluate(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.trim().startsWith("Verify") && !b.textContent.includes("Import")); return node ? node.disabled : null; })()',
);
if (verifyDisabled !== true) throw new Error("Verify is enabled for an obviously malformed artifact");
pass("Malformed import text is refused, not repaired");

// A well-shaped but tampered artifact must be rejected by the backend.
const tampered = JSON.stringify({ proof: { kind: "tracer.verification-proof", schemaVersion: 1, state: "VERIFIED", fingerprint: "deadbeef" } });
await setInput("[data-testid=verification-proof] textarea", tampered);
await sleep(200);
const tamperedEnabled = await evaluate(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.trim().startsWith("Verify") && !b.textContent.includes("Import")); return node ? !node.disabled : false; })()',
);
if (!tamperedEnabled) throw new Error("A well-shaped artifact did not become verifiable");
await evaluate(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.trim().startsWith("Verify") && !b.textContent.includes("Import")); if (!node) return false; node.click(); return true; })()',
);
await sleep(2500);
const debugDump = await evaluate(
	"({ error: document.querySelector('[data-testid=verification-proof] [data-testid=surface-error]')?.textContent || null, notice: document.querySelector('[data-testid=verification-proof] [data-testid=proof-notice]')?.textContent || null, stamp: document.querySelector('[data-testid=verification-proof] [data-testid=proof-status]')?.dataset.state || null, hasProof: document.body.textContent.includes('Import result'), body: document.querySelector('[data-testid=verification-proof] [role=tabpanel]')?.textContent?.slice(0, 300) })",
);
process.stdout.write("DEBUG_AFTER_TAMPER " + JSON.stringify(debugDump) + "\n");
await retry(
	() => evaluate("Boolean(document.querySelector('[data-testid=verification-proof] [data-testid=surface-error]'))"),
	"tampered artifact error",
	15000,
);
const errorText = await evaluate("document.querySelector('[data-testid=verification-proof] [data-testid=surface-error]').textContent.trim()");
if (/verified|success|valid/i.test(errorText) && !/invalid|not |refus|tamper|cannot/i.test(errorText)) {
	throw new Error("Tampered artifact produced a green-sounding message: " + errorText);
}
const greenAfterTamper = await evaluate("document.querySelectorAll(" + JSON.stringify(GREEN_STAMP) + ").length");
if (greenAfterTamper !== 0) throw new Error("A rejected artifact produced a green proof headline");
pass("Tampered artifact is refused with a non-success message and no green state");

// ---- export ---------------------------------------------------------------
await setInput("[data-testid=verification-proof] textarea", "");
await sleep(150);
const exportDisabledWithoutProof = await evaluate(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.trim().includes("Export proof")); return node ? node.disabled : null; })()',
);
if (exportDisabledWithoutProof !== true) throw new Error("Export Proof is enabled with no proof loaded");
pass("Export Proof is disabled until a proof exists (no fabricated artifact)");

// ---- sections remain truthful ---------------------------------------------
// The new dialog disables the proof sections until a proof exists, so they
// cannot show invented content. Check that each tab is disabled, that a click
// does not leave the Import tab, and that the visible panel still says no proof
// is loaded.
for (const tabName of ["Requests", "Integrity"]) {
	const tabState = await evaluate(
		"(() => { const node = [...document.querySelectorAll('[data-testid=verification-proof] [role=tab]')].find((n) => n.textContent.trim().includes(" + JSON.stringify(tabName) + ")); return node ? { disabled: node.disabled || node.getAttribute('aria-disabled') === 'true' } : null; })()",
	);
	if (!tabState) throw new Error(tabName + " tab is missing");
	if (!tabState.disabled) throw new Error(tabName + " is reachable without a proof");
	await evaluate(
		"(() => { const node = [...document.querySelectorAll('[data-testid=verification-proof] [role=tab]')].find((n) => n.textContent.trim().includes(" + JSON.stringify(tabName) + ")); node?.click(); return true; })()",
	);
	await sleep(200);
	const text = await evaluate("document.querySelector('[data-testid=verification-proof] [role=tabpanel]')?.textContent || ''");
	if (!/no proof (is )?loaded/i.test(text)) throw new Error(tabName + " click left the clean empty state without a proof");
	pass(tabName + " section shows no content when nothing is loaded");
}

// ---- a real, valid proof renders as evidence -----------------------------
// VALID_ARTIFACT was minted live above against the backend under test.
await clickText('[data-testid=verification-proof] [role=tab]', "Import", "Import tab");
await waitFor('document.querySelector("[data-testid=verification-proof] textarea") !== null', "import textarea");
await setInput("[data-testid=verification-proof] textarea", VALID_ARTIFACT);
await sleep(250);
await evaluate(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.trim().startsWith("Verify") && !b.textContent.includes("Import")); if (!node) return false; node.click(); return true; })()',
);
// A successful import lands on the Proof tab (the dialog shows the proof, not
// the import form); a refusal stays on the Import tab with an error.
await retry(
	() => evaluate('document.querySelector("[data-testid=verification-proof] [data-testid=proof-headline]") !== null || document.querySelector("[data-testid=verification-proof] [data-testid=surface-error]") !== null'),
	"import settled",
	20000,
);
const importError = await evaluate('document.querySelector("[data-testid=verification-proof] [data-testid=surface-error]")?.textContent || ""');
if (importError) throw new Error("valid import was refused: " + importError.slice(0, 300));
await waitFor("document.querySelector('[data-testid=verification-proof] [data-testid=proof-status]') !== null", "imported proof status stamp");
const validHeadline = await evaluate("document.querySelector('[data-testid=verification-proof] [data-testid=proof-status]')?.dataset.state || ''");
process.stdout.write("VALID_HEADLINE " + validHeadline + "\n");
if (validHeadline === "VALID") {
	throw new Error("A proof with no current identity rendered as green success; staleness must be reported");
}
const validStateText = await evaluate("document.querySelector('[data-testid=verification-proof] [data-testid=proof-headline]')?.textContent || ''");
if (!/verified|unknown|stale/i.test(validStateText)) throw new Error("Valid proof headline is not truthful: " + validStateText);
pass("A real proof renders with a truthful, non-green-when-stale headline");

// Export the loaded proof: the backend produces a deterministic artifact.
await waitFor(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.includes("Export proof")); return Boolean(node && !node.disabled); })()',
	"export enabled",
);
pass("Export Proof becomes available once a real proof is loaded");

// ---- verdict semantics against the live backend ------------------------
// The dialog renders whatever the backend decides; these in-page checks prove
// the backend's verdicts truthfully, and the headline rendering for every one
// of these statuses is pinned by proof-view unit tests.
async function apiVerify(payload) {
	return evaluate(
		`(async () => {
			const token = localStorage.getItem("request-desk-profile-token") || localStorage.getItem("request-desk-session-token");
			const response = await fetch("/api/v1/verification-proofs/verify", {
				method: "POST",
				headers: { "content-type": "application/json", authorization: "Bearer " + token },
				body: ${JSON.stringify(JSON.stringify(payload))},
			});
			const text = await response.text();
			return response.status + " " + text.slice(0, 600);
		})()`,
	);
}

const snap = MINTED_PROOF.identity.snapshot;
const env = MINTED_PROOF.identity.targetEnvironment;
const matchingCurrent = {
	snapshot: { snapshotId: snap.snapshotId, snapshotFingerprint: snap.snapshotFingerprint },
	targetEnvironment: { environmentId: env.environmentId, environmentFingerprint: env.environmentFingerprint },
	verificationState: MINTED_PROOF.state,
};
const currentResult = await apiVerify({ proof: MINTED_PROOF, current: matchingCurrent });
if (!currentResult.includes('"status":"VALID"') || !currentResult.includes('"staleness":"CURRENT"'))
	throw new Error("matching identity did not verify VALID/CURRENT: " + currentResult);
pass("VALID/CURRENT when snapshot and environment match");

const staleResult = await apiVerify({
	proof: MINTED_PROOF,
	current: {
		snapshot: { snapshotId: "snap-changed", snapshotFingerprint: "fp-changed" },
		targetEnvironment: matchingCurrent.targetEnvironment,
	},
});
if (!staleResult.includes('"status":"STALE"') || !staleResult.includes("SNAPSHOT_STALE"))
	throw new Error("changed snapshot did not report STALE: " + staleResult);
pass("STALE with exact reason when the snapshot moved on");

const mismatchResult = await apiVerify({
	proof: MINTED_PROOF,
	current: { ...matchingCurrent, verificationState: "BLOCKED" },
});
if (!mismatchResult.includes('"status":"MISMATCH"'))
	throw new Error("contradicting verification state did not report MISMATCH: " + mismatchResult);
pass("MISMATCH when supplied evidence contradicts the proof");

const unknownResult = await apiVerify({ proof: MINTED_PROOF });
if (!unknownResult.includes('"staleness":"UNKNOWN"'))
	throw new Error("missing identity did not report UNKNOWN: " + unknownResult);
pass("UNKNOWN when no current identity is supplied");

// ---- export determinism + dialog round-trip ----------------------------
await clickText("[data-testid=verification-proof] button", "Export proof", "dialog Export proof");
await retry(() => evaluate('document.body.textContent.includes("Exported ")'), "export notice", 15000);
await clickText('[data-testid=verification-proof] [role=tab]', "Import", "Import tab again");
await waitFor('document.querySelector("[data-testid=verification-proof] textarea") !== null', "import textarea again");
const reexported = await evaluate('document.querySelector("[data-testid=verification-proof] textarea").value');
if (reexported !== VALID_ARTIFACT) throw new Error("export is not deterministic for the same proof");
pass("Export is deterministic for the same proof");
await evaluate(
	'(() => { const node = [...document.querySelectorAll("[data-testid=verification-proof] button")].find((b) => b.textContent.trim().startsWith("Verify") && !b.textContent.includes("Import")); if (!node) return false; node.click(); return true; })()',
);
// Success lands back on the Proof tab with the re-imported proof.
await retry(() => evaluate('document.querySelector("[data-testid=verification-proof] [data-testid=proof-headline]") !== null'), "re-import headline", 20000);
pass("export -> import -> verify round-trips through the dialog");
await clickText('[data-testid=verification-proof] [role=tab]', "Import", "Import tab for flags");
// The import flags are now an "Import result" fact list (term -> Yes/No).
const flags = await evaluate(
	"(() => { const panel = document.querySelector('[data-testid=verification-proof] [role=tabpanel]'); if (!panel) return null; const out = {}; for (const dt of panel.querySelectorAll('dl dt')) out[dt.textContent.trim()] = dt.nextElementSibling?.textContent.trim() ?? null; return out; })()",
);
const flagTerms = ["Executed", "Sent automatically", "Saved automatically", "Stored", "State upgraded"];
if (!flags || flagTerms.some((term) => flags[term] !== "No"))
	throw new Error("import is not inspection-only: " + JSON.stringify(flags).slice(0, 300));
pass("import stays inspection-only: no execute, send, save, persist, or upgrade");

// ---- keyboard accessibility ----------------------------------------------
await clickText("[data-testid=verification-proof] [role=tab]", "Proof", "Proof tab");
await evaluate("document.querySelector('[data-testid=verification-proof] [role=tab]')?.focus(); true");
await call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
await call("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
await sleep(200);
const focusedTab = await evaluate("document.activeElement?.textContent?.trim() || ''");
if (!focusedTab) throw new Error("Arrow-key navigation moved focus out of the tab list");
pass("Tab list is keyboard navigable");

await pressEscape();
await retry(() => evaluate('document.querySelector("[data-testid=verification-proof]") === null'), "dialog closes");
pass("Escape closes the proof dialog");

// ---- responsive + theme matrix -------------------------------------------
for (const width of [375, 768, 1024, 1440]) {
	await viewport(width);
	const overflow = await evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
	if (overflow > 1) throw new Error("Horizontal overflow at " + width + "px: " + overflow + "px");
}
pass("375/768/1024/1440 no document overflow");

for (const width of [375, 768, 1024, 1440]) {
	for (const theme of ["dark", "light"]) {
		await evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}; true`);
		await viewport(width, 900);
		await openProofDialog();
		await waitFor('document.querySelector("[data-testid=verification-proof]") !== null', `dialog at ${width}/${theme}`);
		// The sheet slides in (translateX 32px -> 0). Wait for its entry animation
		// to finish so the check measures the settled layout, not the transition.
		await evaluate(
			"(async () => { const sheet = document.querySelector('[data-testid=verification-proof]').closest('dialog'); if (sheet) await Promise.all(sheet.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))); return true; })()",
		);
		// Measure both the proof root and its enclosing <dialog> (the sheet).
		const dialogOverflow = await evaluate("(() => { const node = document.querySelector('[data-testid=verification-proof]'); const sheet = node.closest('dialog') ?? node; return Math.max(node.scrollWidth - node.clientWidth, sheet.scrollWidth - sheet.clientWidth); })()");
		if (dialogOverflow > 1) throw new Error(`Proof dialog overflows at ${width}px/${theme}: ${dialogOverflow}px`);
		const clippedFooter = await evaluate(
			"(() => { const footer = document.querySelector('[data-testid=verification-proof] footer'); if (!footer) return false; return footer.getBoundingClientRect().bottom > window.innerHeight + 2; })()",
		);
		if (clippedFooter) throw new Error(`Proof dialog footer is clipped at ${width}px/${theme}`);
		await pressEscape();
		await retry(() => evaluate('document.querySelector("[data-testid=verification-proof]") === null'), "close");
	}
}
pass("Proof dialog is usable at 375/768/1024/1440 in dark and light");

// ---- no side effects ------------------------------------------------------
const historyCount = await evaluate(
	'(() => { const node = document.querySelector("[data-testid=history-count]"); return node ? Number(node.textContent.trim()) || 0 : null; })()',
);
process.stdout.write("HISTORY_COUNT " + historyCount + "\n");

if (runtimeErrors.length) throw new Error("Browser exceptions: " + runtimeErrors.join(" | "));
pass("no unhandled browser exceptions");

process.stdout.write("PHASE47C_E2E_PASS " + checks.length + "/" + checks.length + "\n");
socket.close();
