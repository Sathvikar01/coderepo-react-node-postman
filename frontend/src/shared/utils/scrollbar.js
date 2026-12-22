/** Puts the width of a thin scroll bar in `--scrollbar-w`. It is 0 where scroll bars lie over the content. */
export function measureScrollbar() {
	const probe = document.createElement("div");
	probe.style.cssText = "position:absolute;visibility:hidden;width:60px;height:60px;overflow-y:scroll;scrollbar-width:thin";
	document.body.append(probe);
	document.documentElement.style.setProperty("--scrollbar-w", `${probe.offsetWidth - probe.clientWidth}px`);
	probe.remove();
}
