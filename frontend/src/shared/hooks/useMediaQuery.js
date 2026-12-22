import { useSyncExternalStore } from "react";

/** Subscribes to a CSS media query. Returns false where matchMedia is missing. */
export function useMediaQuery(query) {
	return useSyncExternalStore(
		(onChange) => {
			if (typeof window === "undefined" || !window.matchMedia) return () => {};
			const list = window.matchMedia(query);
			list.addEventListener("change", onChange);
			return () => list.removeEventListener("change", onChange);
		},
		() => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false),
		() => false,
	);
}
