/** Label of the primary modifier key: "⌘" on Apple platforms, "Ctrl" elsewhere. */
export const MOD_KEY =
	typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform ?? navigator.userAgent ?? "") ? "⌘" : "Ctrl";
