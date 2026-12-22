/**
 * The tree is one Tab stop. Arrow keys move inside it.
 * `nodes` are { id, current } in screen order; `kept` is the id of the last focused row.
 * Returns the id of the row that Tab goes to.
 */
export function treeStop(nodes, kept) {
	return (nodes.find((node) => node.id === kept) ?? nodes.find((node) => node.current) ?? nodes[0])?.id ?? null;
}

/** Puts the row name and its actions of one row in the Tab order, and takes all other rows out. */
export function applyTreeStop(tree, kept) {
	if (!tree) return;
	const nodes = [...tree.querySelectorAll("[data-kind]")];
	const rowOf = (node) => node.querySelector(":scope > .colnav__row");
	const stop = treeStop(
		nodes.map((node) => ({ id: node.dataset.id, current: rowOf(node)?.querySelector(".colnav__main")?.getAttribute("aria-current") === "true" })),
		kept,
	);
	for (const node of nodes) {
		const isStop = node.dataset.id === stop;
		const row = rowOf(node);
		// Left and Right do what the arrow button does, so it is never a Tab stop.
		for (const button of row?.querySelectorAll(".colnav__twisty") ?? []) button.tabIndex = -1;
		for (const button of row?.querySelectorAll(".colnav__main, .navrow__actions [aria-haspopup]") ?? []) button.tabIndex = isStop ? 0 : -1;
	}
}
