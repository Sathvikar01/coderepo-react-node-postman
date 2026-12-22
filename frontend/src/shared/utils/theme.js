const STORAGE_KEY = "tracer-theme";
const LEGACY_KEY = "request-desk-theme";
const THEMES = ["dark", "light"];

function systemTheme() {
	if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
	return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function readTheme() {
	const stored = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
	return THEMES.includes(stored) ? stored : systemTheme();
}

export function applyTheme(theme) {
	const next = THEMES.includes(theme) ? theme : systemTheme();
	document.documentElement.dataset.theme = next;
	localStorage.setItem(STORAGE_KEY, next);
	localStorage.removeItem(LEGACY_KEY);
	return next;
}
