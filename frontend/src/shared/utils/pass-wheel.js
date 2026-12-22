const LINE = 16;

/** The wheel distance in pixels. Firefox can report lines or pages. */
export function wheelPixels(event, pageHeight) {
	return event.deltaY * (event.deltaMode === 1 ? LINE : event.deltaMode === 2 ? pageHeight : 1);
}

/** True when the box scrolls and is not yet at its end in this direction. */
const canMove = (node, delta) =>
	(delta < 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1) && /auto|scroll/.test(getComputedStyle(node).overflowY);

/**
 * The status row and the tabs of the response stay in place, so a wheel over them would do nothing.
 * This sends that wheel to the content below, but only when nothing under the pointer can scroll.
 */
export function passWheel(event) {
	if (event.defaultPrevented || event.ctrlKey || event.shiftKey || !event.deltaY) return;
	const root = event.currentTarget;
	// The browser scrolls the box under the pointer, or on a short window the pane or the page around it.
	for (let node = event.target; node; node = node.parentElement) if (canMove(node, event.deltaY)) return;
	const target = [...root.querySelectorAll("*")].find((node) => node.clientHeight > 0 && canMove(node, event.deltaY));
	target?.scrollBy({ top: wheelPixels(event, target.clientHeight) });
}
