const CDP = process.env.CDP_URL ?? "http://127.0.0.1:9222";
const APP = "http://127.0.0.1:3000";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
	const expression = "(() => { const node = document.querySelector(" + JSON.stringify(selector) + "); if (!node || node.disabled || node.getClientRects().length === 0) return false; node.click(); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not click " + label);
}

async function clickButtonText(text) {
	const expression = "(() => { const target = " + JSON.stringify(text) + "; const node = [...document.querySelectorAll('button')].find((button) => !button.disabled && button.getClientRects().length > 0 && button.textContent.trim().includes(target)); if (!node) return false; node.click(); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not click button: " + text);
}

async function clickRail(id) {
	// Clicking the current rail item closes the side panel, so click only when it is not current.
	const selector = '[data-testid="rail-' + id + '"]';
	const expression = "(() => { const node = document.querySelector(" + JSON.stringify(selector) + "); if (!node || node.getClientRects().length === 0) return false; if (node.getAttribute('aria-current') !== 'true') node.click(); return true; })()";
	if (!(await evaluate(expression))) throw new Error("Could not click rail " + id);
	await retry(() => evaluate("document.querySelector(" + JSON.stringify(selector) + ")?.getAttribute('aria-current') === 'true'"), "rail " + id + " current");
}

async function clickMenuItem(triggerSelector, itemText) {
	await click(triggerSelector, "menu " + triggerSelector);
	const expression = "(() => { const target = " + JSON.stringify(itemText) + "; const node = [...document.querySelectorAll('[role=menu] [role=menuitem]')].find((item) => !item.disabled && item.textContent.trim().includes(target)); if (!node) return false; node.click(); return true; })()";
	await retry(() => evaluate(expression), "menu item " + itemText);
}

async function setInput(selector, value) {
	const expression = "(() => { const node = document.querySelector(" + JSON.stringify(selector) + "); if (!node) return false; const prototype = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : node instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set; if (!setter) return false; setter.call(node, " + JSON.stringify(value) + "); node.dispatchEvent(new Event('input', { bubbles: true })); node.dispatchEvent(new Event('change', { bubbles: true })); return true; })()";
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
// Start signed out even when the browser kept a session from an earlier run.
await call("Storage.clearDataForOrigin", { origin: new URL(APP).origin, storageTypes: "local_storage,session_storage" });
await call("Page.navigate", { url: APP });

await waitFor('document.querySelector("#workspace-email") !== null', "login screen");
await setInput("#workspace-email", "alex.morgan@example.test");
await setInput("#workspace-password", "password123");
await evaluate('document.querySelector("[data-testid=sign-in] form, form[data-testid=sign-in]").requestSubmit(); true');
await waitFor('[...document.querySelectorAll("button")].some((node) => node.getAttribute("aria-label")?.startsWith("Continue as"))', "profile picker");
await click('[aria-label^="Continue as"]', "profile");
await waitFor('document.querySelector("[data-testid=app-shell]") !== null', "workspace");
pass("login -> profile -> workspace");

for (const width of [375, 768, 1024, 1440]) {
	await viewport(width);
	const overflow = await evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
	if (overflow > 1) throw new Error("Horizontal overflow at " + width + "px: " + overflow + "px");
}
pass("375/768/1024/1440 no document overflow");

await viewport(375, 820);
const mobileCommands = await evaluate("(() => { const ids=['collections','history','examples','cookies','reviews']; const nodes=ids.map((id) => document.querySelector('[data-testid=rail-' + id + ']')); return nodes.every((node) => node && getComputedStyle(node).display !== 'none' && getComputedStyle(node).visibility !== 'hidden' && node.getClientRects().length > 0); })()");
if (!mobileCommands) throw new Error("Primary mobile rail commands are not all reachable");
pass("mobile rail keeps the five primary panel commands reachable");

await viewport(1440);
const oldTheme = await evaluate('document.documentElement.dataset.theme || "dark"');
await click('[data-testid="theme-toggle"]', "theme");
await retry(async () => (await evaluate('document.documentElement.dataset.theme || "dark"')) !== oldTheme, "theme change");
pass("theme button works");

// The history count shows only when there are sends, and a new database has none. Check the panel title.
await clickRail("history");
await retry(() => evaluate("document.querySelector('[data-testid=rail-history]')?.getAttribute('aria-current') === 'true' && document.querySelector('[data-testid=navigator] h2')?.textContent.trim() === 'History'"), "History tab");
await clickRail("collections");
await retry(() => evaluate("document.querySelector('[data-testid=rail-collections]')?.getAttribute('aria-current') === 'true' && document.querySelector('[data-testid=navigator] h2')?.textContent.trim() === 'Collections'"), "Collections tab");
pass("Collections rail command changes resource mode");

await click('[aria-label^="Import from"]', "Import");
await waitFor('document.querySelector("[data-testid=import-dialog]") !== null', "Import dialog");
await setInput('[data-testid=import-dialog] textarea', "curl http://127.0.0.1:8000/demo/v1/examples/text");
await waitFor('[...document.querySelectorAll("[data-testid=import-dialog] button")].some((node) => !node.disabled && node.textContent.includes("Open as draft"))', "import ready");
await clickButtonText("Open as draft");
await waitFor('document.querySelector("[data-testid=import-dialog]") === null && document.querySelector("[data-testid=request-builder]") !== null', "backend-validated import");
const importedUrl = await evaluate('document.querySelector("[data-testid=request-url]")?.value || ""');
if (!importedUrl.includes("/demo/v1/examples/text")) throw new Error("Imported draft did not contain backend-validated URL");
pass("Import validates through API and opens a draft");

await click('[aria-label="Manage environments"]', "Variables");
await waitFor('[...document.querySelectorAll("dialog[open]")].some((node) => node.textContent.includes("Environments"))', "Environments");
await pressEscape();
pass("Variables opens");

await click('[data-testid="rail-local-runtime"]', "Runtime");
await waitFor('[...document.querySelectorAll("dialog[open]")].some((node) => node.textContent.includes("Local Runtime"))', "Runtime dialog");
await pressEscape();
pass("Runtime opens");

await click("[data-testid=new-request]", "New request");
await waitFor('document.querySelector("[data-testid=request-builder]") !== null', "request builder");
await setInput("[data-testid=request-url]", "http://127.0.0.1:8000/demo/v1/examples/text");
pass("new request works");

await click('[data-testid=request-builder] [role=tab]:has([data-testid=request-tab-headers])', "Headers tab");
await retry(() => evaluate('document.querySelector("[data-testid=request-tab-headers]")?.closest("[role=tab]")?.getAttribute("aria-selected") === "true"'), "Headers tab");
await click('[data-testid=request-builder] [role=tab]:has([data-testid=request-tab-params])', "Params tab");
await retry(() => evaluate('document.querySelector("[data-testid=request-tab-params]")?.closest("[role=tab]")?.getAttribute("aria-selected") === "true"'), "Params tab");
pass("request editor tabs work");

await clickMenuItem('[data-testid=request-builder] [aria-label="Request actions"]', "Export code");
await waitFor('[...document.querySelectorAll("dialog[open]")].some((node) => node.textContent.includes("Export code"))', "Code dialog");
await waitFor('document.querySelector("[data-testid=code-snippet]")?.textContent.includes("curl --request")', "backend-generated code");
await pressEscape();
pass("Code generation returns through API");

await click("[data-testid=send-button]", "Send");
await waitFor('document.querySelector("[data-testid=response-toolbar]") !== null', "terminal send result", 20000);
const sendSummary = await evaluate("document.querySelector('[data-testid=response-summary]')?.textContent.trim() || document.querySelector('[data-testid=response-toolbar]')?.textContent.trim() || ''");
process.stdout.write("SEND_RESULT " + sendSummary.replace(/\\s+/g, " ").slice(0, 240) + "\\n");
pass("Send creates and renders a terminal execution result");

await clickRail("history");
await waitFor('document.querySelector("[data-testid=history-item]") !== null', "history entry");
await clickMenuItem('[data-testid=history-item] [aria-label^="Actions for"]', "Open passport");
await waitFor('document.querySelector("[data-testid=flight-recorder]") !== null', "Flight Recorder");
const recorderTabs = await evaluate("[...document.querySelectorAll('[data-testid=flight-recorder] [role=tab]')].map((node) => node.textContent.trim()).join('|')");
for (const expected of ["Passport", "Compare", "Minimize", "Capsule"]) {
	if (!recorderTabs.includes(expected)) throw new Error("Flight Recorder missing " + expected);
}
pass("History -> Flight Recorder exposes all four analysis modes");
await pressEscape();

if (runtimeErrors.length) throw new Error("Browser exceptions: " + runtimeErrors.join(" | "));
pass("no unhandled browser exceptions");
process.stdout.write("PHASE30_E2E_PASS " + checks.length + "/" + checks.length + "\n");
socket.close();
