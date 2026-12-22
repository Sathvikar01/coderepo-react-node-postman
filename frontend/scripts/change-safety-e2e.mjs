// Phase 54 — complete Change Safety browser acceptance.
//
// Proves the issue #71 path through the real Tracer UI:
// saved change -> Impact -> Drift -> Contract generation -> Rehearsal -> Proof.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const CDP = process.env.CDP_URL ?? process.env.TRACER_CDP_URL ?? "http://127.0.0.1:9222";
const APP = process.env.TRACER_APP_URL || "http://127.0.0.1:3000";
const OUTPUT = process.env.TRACER_CHANGE_SAFETY_OUTPUT || "output/change-safety-e2e";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

mkdirSync(OUTPUT, { recursive: true });
const screenshots = [];
const checks = [];

function pass(name) {
	checks.push(name);
	process.stdout.write("PASS " + name + "\n");
}

async function retry(fn, label, timeout = 30000) {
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
		runtimeErrors.push(message.params?.exceptionDetails?.exception?.description || message.params?.exceptionDetails?.text || "Unhandled browser exception");
	}
	if (message.method === "Log.entryAdded" && message.params?.entry?.level === "error") {
		runtimeErrors.push("console: " + (message.params.entry.text || "error"));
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

async function waitFor(expression, label, timeout = 30000) {
	return retry(() => evaluate(expression), label, timeout);
}

async function click(selector, label = selector) {
	const expression =
		"(() => { const node = document.querySelector(" +
		JSON.stringify(selector) +
		"); if (!node || node.disabled || node.getClientRects().length === 0) return false; node.focus(); node.click(); return true; })()";
	await retry(() => evaluate(expression), "click " + label, 10000);
}

async function clickText(selector, text, label = text) {
	const expression =
		"(() => { const target = " +
		JSON.stringify(text) +
		"; const node = [...document.querySelectorAll(" +
		JSON.stringify(selector) +
		")].find((n) => !n.disabled && n.getClientRects().length > 0 && n.textContent.replace(/\\s+/g, ' ').trim().includes(target)); if (!node) return false; node.focus(); node.click(); return true; })()";
	await retry(() => evaluate(expression), "click " + label, 10000);
}

// Change Safety pickers are native <select> elements labelled by their Field label.
// `optionPattern` is a RegExp source matched against the option text.
async function selectNative(fieldLabel, optionPattern, label = fieldLabel) {
	const expression =
		"(() => { const root = document.querySelector('[data-testid=change-safety]'); if (!root) return false; const field = [...root.querySelectorAll('label')].find((node) => node.textContent.replace(/\\s+/g, ' ').trim() === " +
		JSON.stringify(fieldLabel) +
		"); const select = field && document.getElementById(field.htmlFor); if (!(select instanceof HTMLSelectElement) || select.disabled) return false; const pattern = new RegExp(" +
		JSON.stringify(optionPattern) +
		"); const option = [...select.options].find((item) => !item.disabled && pattern.test(item.textContent.trim())); if (!option) return false; if (select.value !== option.value) { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, option.value); select.dispatchEvent(new Event('change', { bubbles: true })); } return true; })()";
	await retry(() => evaluate(expression), "select " + label, 10000);
	await waitFor(selectedMatches(fieldLabel, optionPattern), label + " selected");
}

function selectedMatches(fieldLabel, optionPattern) {
	return (
		"(() => { const root = document.querySelector('[data-testid=change-safety]'); const field = root && [...root.querySelectorAll('label')].find((node) => node.textContent.replace(/\\s+/g, ' ').trim() === " +
		JSON.stringify(fieldLabel) +
		"); const select = field && document.getElementById(field.htmlFor); return Boolean(select && select.selectedOptions[0] && new RegExp(" +
		JSON.stringify(optionPattern) +
		").test(select.selectedOptions[0].textContent.trim())); })()"
	);
}

// Steps are collapsible; open one when its panel is needed.
async function openStep(id) {
	const expression =
		"(() => { const head = document.querySelector('[data-testid=change-safety-step][data-step=" +
		id +
		"] .csafe__step-head, [data-testid=change-safety-step][data-step=" +
		id +
		"] button[aria-expanded]'); if (!head) return false; if (head.getAttribute('aria-expanded') !== 'true') head.click(); return true; })()";
	await retry(() => evaluate(expression), "open step " + id, 10000);
	await waitFor("document.querySelector('[data-testid=change-safety-step][data-step=" + id + "] button[aria-expanded]')?.getAttribute('aria-expanded') === 'true'", "step " + id + " open");
}

async function setInput(selector, value) {
	const expression =
		"(() => { const node = document.querySelector(" +
		JSON.stringify(selector) +
		"); if (!node) return false; const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set; if (!setter) return false; setter.call(node, " +
		JSON.stringify(value) +
		"); node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not set " + selector);
}

async function pressEscape() {
	await call("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	await call("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
	await sleep(120);
}

async function viewport(width, height = 900) {
	await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
	await sleep(150);
}

async function screenshot(name) {
	const captured = await call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
	const filename = name + ".png";
	writeFileSync(join(OUTPUT, filename), Buffer.from(captured.data, "base64"));
	screenshots.push(filename);
}

async function dialogOverflow(selector) {
	const expression =
		"(() => { const node = document.querySelector(" +
		JSON.stringify(selector) +
		"); if (!node) return null; const host = getComputedStyle(node).display === 'contents' ? (node.closest('dialog') ?? node.parentElement) : node; const box = host.getBoundingClientRect(); const offenders = [...host.querySelectorAll('*')].filter((el) => { const rect = el.getBoundingClientRect(); return rect.width > 0 && rect.right > box.right + 2; }).slice(0,5).map((el) => ({ tag: el.tagName, cls: typeof el.className === 'string' ? el.className : '', over: Math.round(el.getBoundingClientRect().right - box.right) })); return { scroll: host.scrollWidth - host.clientWidth, offenders }; })()";
	return evaluate(expression);
}

async function api(method, path, body) {
	const expression =
		"(async () => { const token = localStorage.getItem('request-desk-profile-token') || localStorage.getItem('request-desk-session-token'); const workspace = localStorage.getItem('request-desk-workspace-id'); const response = await fetch('/api/v1" +
		path +
		"', { method: " +
		JSON.stringify(method) +
		", headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token, 'x-workspace-id': workspace }" +
		(body === undefined ? "" : ", body: " + JSON.stringify(JSON.stringify(body))) +
		" }); const payload = response.status === 204 ? null : await response.json().catch(() => null); return { status: response.status, body: payload }; })()";
	return evaluate(expression);
}

await call("Page.enable");
await call("Runtime.enable");
await call("Log.enable");
await viewport(1440);
await call("Page.navigate", { url: APP });

await waitFor('document.querySelector("#workspace-email") !== null || document.querySelector("[data-testid=app-shell]") !== null', "app shell");
if (await evaluate('document.querySelector("[data-testid=app-shell]") !== null')) {
	await evaluate("localStorage.clear(); sessionStorage.clear(); true");
	await call("Page.navigate", { url: APP });
	await waitFor('document.querySelector("#workspace-email") !== null', "login screen");
}

await setInput("#workspace-email", "alex.morgan@example.test");
await setInput("#workspace-password", "password123");
await evaluate('document.querySelector("[data-testid=sign-in] form").requestSubmit(); true');
await waitFor('[...document.querySelectorAll("button")].some((node) => node.getAttribute("aria-label")?.startsWith("Continue as"))', "profile picker");
await click('[aria-label^="Continue as"]', "profile");
await waitFor('document.querySelector("[data-testid=app-shell]") !== null', "workspace");
pass("login -> profile -> workspace");

await evaluate("(() => { const node = document.querySelector('[data-testid=rail-collections]'); if (node && node.getAttribute('aria-current') !== 'true') node.click(); return true; })()");
await waitFor("document.querySelector('[data-testid=rail-collections]')?.getAttribute('aria-current') === 'true'", "Collections panel");
await clickText("[data-testid=tree-row] [data-testid=tree-label]", "Orders API", "Orders API collection");
await waitFor(
	'[...document.querySelectorAll("[data-testid=tree-row] [data-testid=tree-label]")].some((node)=>node.textContent.replace(/\\s+/g," ").trim().includes("Create order"))',
	"Create order visible",
);
await clickText("[data-testid=tree-request] [data-testid=tree-label]", "Create order", "Create order request");
await waitFor('document.querySelector("[data-testid=request-name]")?.value === "Create order"', "Create order request builder");

await clickText("[data-testid=request-builder] [role=tab]", "Headers", "Headers tab");
await waitFor('document.querySelector(\'[data-testid=kv-editor][aria-label="Headers"]\') !== null', "Headers editor");
const contentTypeValue = await evaluate(
	`(() => { const editor=document.querySelector('[data-testid=kv-editor][aria-label="Headers"]'); const keys=[...editor.querySelectorAll('input[placeholder="Key"]')].map((node)=>node.value); const values=[...editor.querySelectorAll('input[placeholder="Value"]')].map((node)=>node.value); const index=keys.indexOf("Content-Type"); return index >= 0 ? { index, value: values[index] } : null; })()`,
);
if (!contentTypeValue || contentTypeValue.value !== "application/json") {
	throw new Error("Expected seeded Content-Type=application/json header, got " + JSON.stringify(contentTypeValue));
}
const contentTypeValueSelector = '[data-testid=kv-editor][aria-label="Headers"] input[aria-label="Value ' + (contentTypeValue.index + 1) + '"]';
await setInput(contentTypeValueSelector, "application/json; charset=utf-8");
await waitFor(
	'document.querySelector(' + JSON.stringify(contentTypeValueSelector) + ')?.value === "application/json; charset=utf-8"',
	"tracked existing header changed",
);
await waitFor('document.querySelector("[data-testid=unsaved-hint]")?.textContent.includes("Unsaved changes")', "dirty saved request");

await clickText("[data-testid=request-identity] button", "Save", "Save request");
await waitFor(
	'[...document.querySelectorAll("[data-testid=toast]")].some((node)=>node.textContent.includes("Request saved."))',
	"request saved through browser UI",
);
await waitFor('!document.body.textContent.includes("Unsaved changes.")', "saved draft clean");
pass("saved existing-header change created through the request UI");

await call("Page.reload", { ignoreCache: true });
await waitFor(
	'document.readyState === "complete" && document.querySelector("[data-testid=app-shell]") !== null && document.querySelector("[data-testid=open-change-safety]")?.getClientRects().length > 0',
	"workspace and Verify rail command after saved change",
);
await click("[data-testid=open-change-safety]", "Verify a change command");
await waitFor('document.querySelector("[data-testid=change-safety]") !== null', "Change Safety dialog");
pass("Change Safety is reachable from the workbench header");

await pressEscape();
await waitFor('document.querySelector("[data-testid=change-safety]") === null', "Change Safety closes with Escape");
const focusReturned = await evaluate('document.activeElement?.getAttribute("data-testid") === "open-change-safety"');
if (!focusReturned) throw new Error("Focus did not return to Change Safety rail command");
pass("Escape closes dialog and returns focus");

await click("[data-testid=open-change-safety]", "Verify a change command");
await waitFor('document.querySelector("[data-testid=change-safety]") !== null', "Change Safety dialog reopened");
await selectNative("Collection", "^Orders API\\b", "Change Safety collection");
await selectNative("Baseline revision", "^v1(?!\\d)");
await selectNative("Source environment", "^Local$");
await selectNative("Target environment", "^Staging$");
await waitFor(selectedMatches("Baseline revision", "^v1(?!\\d)"), "v1 baseline selection remains stable");
pass("Change Safety collection, v1 baseline, source, and target selected through the browser");

await click('[data-testid=change-safety-mutation] input[type=checkbox]', "Allow mutating requests");
await waitFor('document.querySelector("[data-testid=change-safety-mutation] input[type=checkbox]")?.checked === true', "mutating rehearsal explicitly allowed");
pass("mutating rehearsal requires and receives explicit browser confirmation");

await clickText("[data-testid=change-safety] button", "Analyze change", "Analyze change");
const analysisState = await retry(async () => {
	const state = await evaluate(
		"(() => { const button=[...document.querySelectorAll('[data-testid=change-safety] button')].find((node)=>node.textContent.includes('Analyz')); const steps=[...document.querySelectorAll('[data-testid=change-safety-step]')]; return { dialog: Boolean(document.querySelector('[data-testid=change-safety]')), error: document.querySelector('[data-testid=change-safety] [data-testid=surface-error]')?.textContent.trim() || '', analyzeButton: button?.textContent.replace(/\\s+/g,' ').trim() || '', stages: steps.map((node) => node.textContent.replace(/\\s+/g,' ').trim()), stepIds: steps.map((node) => node.dataset.step), impact: (steps.find((node) => node.dataset.step === 'impact')?.textContent || '').replace(/\\s+/g,' ').trim(), blockers: [...document.querySelectorAll('[data-testid=change-safety] [aria-label=\"Rehearsal blockers\"] li')].map((node)=>node.textContent.replace(/\\s+/g,' ').trim()) }; })()"
	);
	if (state.error) throw new Error("Analysis failed: " + state.error);
	if (state.stages.length === 8 && state.impact.includes("Impact") && state.impact.includes("affected")) return state;
	throw new Error("Analysis not ready: " + JSON.stringify({ ...state, runtimeErrors: runtimeErrors.slice(-3) }));
}, "Change Safety analysis", 15000);

const expectedSteps = ["edit", "snapshot", "impact", "drift", "rehearse", "contract", "verify", "proof"];
if (analysisState.stepIds.join(",") !== expectedSteps.join(",")) throw new Error("Unexpected Change Safety steps: " + analysisState.stepIds.join(","));
for (const label of ["Impact", "Drift", "Rehearse", "Contract", "Proof"]) {
	if (!analysisState.stages.some((value) => value.includes(label))) throw new Error("Missing stage: " + label);
}
pass("backend analysis renders Impact -> Drift -> Rehearse -> Contract -> Verify -> Proof");

for (const width of [1440, 1024, 768, 375]) {
	await viewport(width, width === 375 ? 760 : 900);
	const overflow = await dialogOverflow("[data-testid=change-safety]");
	if (!overflow || overflow.scroll > 2 || overflow.offenders.length > 0) {
		throw new Error("Change Safety overflow at " + width + ": " + JSON.stringify(overflow));
	}
	await screenshot("change-safety-analysis-" + width);
}
await viewport(1440);
pass("Change Safety is overflow-free at 375/768/1024/1440");

// The Contract step is "done" only when no affected request has a missing or
// out-of-date (bound to an older snapshot) contract.
const contractBefore = await evaluate(
	"(() => { const step = document.querySelector('[data-testid=change-safety-step][data-step=contract]'); return { state: step?.dataset.state || '', text: (step?.textContent || '').replace(/\\s+/g,' ').trim() }; })()"
);
if (contractBefore.state !== "done") {
	await openStep("contract");
	await clickText("[data-testid=change-safety-step][data-step=contract] button", "Generate contracts", "Generate contracts from source");
	await retry(async () => {
		const state = await evaluate(
			"(() => { const step = document.querySelector('[data-testid=change-safety-step][data-step=contract]'); return { error: document.querySelector('[data-testid=change-safety] [data-testid=surface-error]')?.textContent.trim() || '', notice: step?.querySelector('.csafe__step-panel [role=status]')?.textContent.trim() || '', state: step?.dataset.state || '', contract: (step?.textContent || '').replace(/\\s+/g,' ').trim() }; })()"
		);
		if (state.error) throw new Error("Contract generation failed: " + state.error);
		return state.notice && state.state === "done" && !/[1-9][0-9]* missing/.test(state.contract) && !/[1-9][0-9]* out of date/.test(state.contract) ? state : null;
	}, "contract generation", 45000);
	pass("missing contract generated and published from source response");
} else {
	pass("affected request already has a current published contract");
}

await clickText("[data-testid=change-safety] button", "Run rehearsal", "Run rehearsal");
const complete = await retry(async () => {
	const state = await evaluate(
		"(() => { const step = (id) => document.querySelector('[data-testid=change-safety-step][data-step=' + id + ']'); return { error: document.querySelector('[data-testid=change-safety] [data-testid=surface-error]')?.textContent.trim() || '', proofReady: step('proof')?.dataset.state === 'done', proof: ((step('verify')?.textContent || '') + ' ' + (step('proof')?.textContent || '')).replace(/\\s+/g,' ').trim(), openProof: [...document.querySelectorAll('[data-testid=change-safety] button')].some((node)=>!node.disabled && node.textContent.includes('Open verification proof')) }; })()"
	);
	if (state.error) throw new Error("Rehearsal/proof failed: " + state.error);
	return state.openProof && state.proofReady ? state : null;
}, "rehearsal and proof", 60000);
if (!/VERIFIED|BLOCKED|NEEDS_REHEARSAL|UNKNOWN/.test(complete.proof)) {
	throw new Error("Proof stage has no canonical backend state: " + complete.proof);
}
await screenshot("change-safety-proof-ready-1440");
pass("target rehearsal -> compatibility -> verification -> proof completes");

await clickText("[data-testid=change-safety] button", "Open verification proof", "Open verification proof");
await waitFor('document.querySelector("[data-testid=verification-proof]") !== null', "Verification Proof dialog");
const proofState = await retry(async () => {
	const state = await evaluate(
		"(() => ({ error: document.querySelector('[data-testid=verification-proof] [data-testid=surface-error]')?.textContent.trim() || '', reported: Boolean(document.querySelector('[data-testid=verification-proof] [data-testid=proof-status]')), text: document.querySelector('[data-testid=verification-proof]')?.textContent.replace(/\\s+/g,' ').trim() || '' }))()"
	);
	if (state.error) throw new Error("Generated proof verification failed: " + state.error);
	// proof-status is the backend report status stamp; it renders only once a report exists.
	return state.text.includes("Verification state") && state.reported ? state : null;
}, "generated proof validation");
if (!/VERIFIED|BLOCKED|NEEDS REHEARSAL|UNKNOWN/.test(proofState.text)) throw new Error("Proof dialog did not show a canonical verification state");
await screenshot("verification-proof-generated-1440");
pass("generated proof opens in the canonical Verification Proof surface");

await viewport(375, 760);
const proofOverflow = await dialogOverflow("[data-testid=verification-proof]");
if (!proofOverflow || proofOverflow.scroll > 2 || proofOverflow.offenders.length > 0) {
	throw new Error("Verification Proof overflow at 375px: " + JSON.stringify(proofOverflow));
}
await screenshot("verification-proof-generated-375");
await viewport(1440);
pass("generated proof is usable at phone width");

if (runtimeErrors.length > 0) throw new Error("Browser runtime/console errors: " + runtimeErrors.join(" | "));

let index = "<!doctype html><html><head><meta charset='utf-8'><title>Tracer Change Safety E2E</title>";
index += "<style>body{font-family:system-ui;margin:24px;background:#111;color:#eee}figure{margin:0 0 24px}img{max-width:100%;border:1px solid #444}</style>";
index += "</head><body><h1>Tracer Change Safety browser evidence</h1><p>" + checks.length + " checks passed.</p>";
for (const file of screenshots) index += "<figure><figcaption>" + file + "</figcaption><img src='" + file + "' alt='" + file + "'></figure>";
index += "</body></html>";
writeFileSync(join(OUTPUT, "index.html"), index);

socket.close();
await fetch(CDP + "/json/close/" + target.id).catch(() => null);
process.stdout.write("\nDONE: " + checks.length + " Change Safety browser checks passed.\n");
