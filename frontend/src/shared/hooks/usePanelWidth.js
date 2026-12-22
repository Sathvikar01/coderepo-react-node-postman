import { useCallback, useState } from "react";

const clamp = (value, min, max) => Math.min(max, Math.max(min, Math.round(value)));

/**
 * Width of a side panel that the user can drag. `null` means the default width
 * of the stylesheet. The value stays in this browser.
 */
export function usePanelWidth(storageKey, { min, max }) {
	const [width, setWidth] = useState(() => {
		const stored = Number(localStorage.getItem(storageKey));
		return stored >= min && stored <= max ? stored : null;
	});

	const save = useCallback(
		(value) => {
			setWidth(value);
			if (value === null) localStorage.removeItem(storageKey);
			else localStorage.setItem(storageKey, String(value));
		},
		[storageKey],
	);

	const onPointerDown = useCallback(
		(event) => {
			if (event.button !== 0) return;
			event.preventDefault();
			const handle = event.currentTarget;
			const start = { x: event.clientX, width: handle.parentElement.getBoundingClientRect().width };
			let value = null;
			handle.setPointerCapture(event.pointerId);
			const onMove = (move) => {
				value = clamp(start.width + move.clientX - start.x, min, max);
				setWidth(value);
			};
			const onEnd = () => {
				handle.removeEventListener("pointermove", onMove);
				handle.removeEventListener("pointerup", onEnd);
				handle.removeEventListener("pointercancel", onEnd);
				if (value !== null) save(value);
			};
			handle.addEventListener("pointermove", onMove);
			handle.addEventListener("pointerup", onEnd);
			handle.addEventListener("pointercancel", onEnd);
		},
		[max, min, save],
	);

	const onKeyDown = useCallback(
		(event) => {
			const now = event.currentTarget.parentElement.getBoundingClientRect().width;
			const step = event.shiftKey ? 48 : 16;
			if (event.key === "ArrowLeft") save(clamp(now - step, min, max));
			else if (event.key === "ArrowRight") save(clamp(now + step, min, max));
			else if (event.key === "Enter") save(null);
			else return;
			event.preventDefault();
		},
		[max, min, save],
	);

	return { width, onKeyDown, onPointerDown, reset: () => save(null) };
}
