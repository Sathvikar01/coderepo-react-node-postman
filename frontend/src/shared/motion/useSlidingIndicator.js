import { useLayoutEffect, useRef, useState } from "react";

/**
 * One indicator that slides to the active item of a group (tabs, rail,
 * segmented control) instead of each item drawing its own.
 *
 * The container gets `data-indicator` once the indicator is placed, so CSS can
 * hide the per-item fallback. The indicator is moved with inline styles, so a
 * change never re-renders React.
 *
 * `containerRef` is a callback ref, so a group that mounts later still works.
 * axis "x" sets left and width; axis "y" sets top and height.
 * inset trims both ends (for an underline that matches the label).
 */
export function useSlidingIndicator(selector, { axis = "x", inset = 0 } = {}) {
	const [container, setContainer] = useState(null);
	const indicatorRef = useRef(null);

	useLayoutEffect(() => {
		const indicator = indicatorRef.current;
		if (!container || !indicator) return undefined;
		let frame = 0;
		let placed = false;
		let watched = null;
		const resize = typeof ResizeObserver === "function" ? new ResizeObserver(() => schedule()) : null;

		function place() {
			frame = 0;
			const active = container.querySelector(selector);
			if (active !== watched && resize) {
				if (watched) resize.unobserve(watched);
				if (active) resize.observe(active);
				watched = active;
			}
			if (!active || active.offsetParent === null) {
				indicator.dataset.empty = "";
				return;
			}
			delete indicator.dataset.empty;
			const start = axis === "x" ? active.offsetLeft : active.offsetTop;
			const size = axis === "x" ? active.offsetWidth : active.offsetHeight;
			const length = Math.max(0, size - inset * 2);
			if (axis === "x") {
				indicator.style.width = `${length}px`;
				indicator.style.transform = `translateX(${start + inset}px)`;
			} else {
				indicator.style.height = `${length}px`;
				indicator.style.transform = `translateY(${start + inset}px)`;
			}
			if (!placed) {
				placed = true;
				container.dataset.indicator = "";
				// The first placement must not slide in from zero.
				requestAnimationFrame(() => {
					indicator.dataset.ready = "";
				});
			}
		}
		function schedule() {
			if (!frame) frame = requestAnimationFrame(place);
		}

		place();
		const mutations = new MutationObserver(schedule);
		mutations.observe(container, {
			subtree: true,
			childList: true,
			attributes: true,
			attributeFilter: ["aria-selected", "aria-current", "aria-checked", "hidden"],
		});
		resize?.observe(container);
		return () => {
			if (frame) cancelAnimationFrame(frame);
			mutations.disconnect();
			resize?.disconnect();
		};
	}, [container, selector, axis, inset]);

	return { containerRef: setContainer, indicatorRef };
}
