import { useCallback, useEffect, useRef, useState } from "react";

const STORAGE_KEY = "tracer-split-ratio";
const MIN = 0.22;
const MAX = 0.78;

/** The ratio that the user chose, or null while the layout follows the content. */
function readStoredRatio() {
	const stored = Number(localStorage.getItem(STORAGE_KEY));
	return stored >= MIN && stored <= MAX ? stored : null;
}

/** `autoRatio` is used until the user drags the handle; Enter goes back to it. */
export function useSplitPane(containerRef, autoRatio) {
	const [chosen, setRatio] = useState(readStoredRatio);
	const ratio = chosen ?? autoRatio;
	const ratioRef = useRef(ratio);
	useEffect(() => {
		ratioRef.current = ratio;
	}, [ratio]);
	const dragging = useRef(false);
	const moved = useRef(false);
	const [drag, setDrag] = useState(false);

	const onPointerDown = useCallback((event) => {
		event.preventDefault();
		dragging.current = true;
		moved.current = false;
		setDrag(true);
		event.currentTarget.setPointerCapture?.(event.pointerId);
	}, []);

	useEffect(() => {
		const onMove = (event) => {
			if (!dragging.current || !containerRef.current) return;
			const bounds = containerRef.current.getBoundingClientRect();
			if (bounds.height < 80) return;
			const next = Math.min(MAX, Math.max(MIN, (event.clientY - bounds.top) / bounds.height));
			moved.current = true;
			ratioRef.current = next;
			setRatio(next);
		};
		const onUp = () => {
			if (!dragging.current) return;
			dragging.current = false;
			setDrag(false);
			if (moved.current) localStorage.setItem(STORAGE_KEY, String(ratioRef.current));
		};
		window.addEventListener("pointermove", onMove);
		window.addEventListener("pointerup", onUp);
		window.addEventListener("pointercancel", onUp);
		return () => {
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onUp);
		};
	}, [containerRef]);

	const onKeyDown = useCallback((event) => {
		const step = event.shiftKey ? 0.08 : 0.02;
		let next = null;
		if (event.key === "ArrowUp") next = Math.max(MIN, ratioRef.current - step);
		else if (event.key === "ArrowDown") next = Math.min(MAX, ratioRef.current + step);
		else if (event.key === "Enter") {
			event.preventDefault();
			localStorage.removeItem(STORAGE_KEY);
			setRatio(null);
			return;
		}
		if (next === null) return;
		event.preventDefault();
		ratioRef.current = next;
		setRatio(next);
		localStorage.setItem(STORAGE_KEY, String(next));
	}, []);

	return { dragging: drag, ratio, onPointerDown, onKeyDown };
}
