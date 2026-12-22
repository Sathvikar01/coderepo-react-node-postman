import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Folder, Library } from "lucide-react";
import { MethodTag } from "../../shared/ui/index.js";
import { dropTarget } from "./tree-drag.js";

const START_DISTANCE = 5;
const OPEN_DELAY = 550;
const EDGE = 40;

const nodeOf = (element) =>
	element ? { kind: element.dataset.kind, id: element.dataset.id, collectionId: element.dataset.collection } : null;

/** The tree node that a dragged `kind` can land on, and the half that the pointer is over. */
function nodeAt(kind, x, y, tree) {
	const hit = document.elementFromPoint(x, y);
	if (!hit || !tree?.contains(hit)) return { element: null, node: null };
	const element = (kind === "request" ? null : hit.closest(`[data-kind="${kind}"]`)) ?? hit.closest("[data-kind]");
	if (!element) return { element: null, node: null };
	const box = element.getBoundingClientRect();
	return { element, node: nodeOf(element), half: y < box.top + box.height / 2 ? "before" : "after" };
}

/**
 * Drag a tree row with a mouse or a pen. Touch keeps its scroll: there the row
 * menu moves things. Pointer events and not HTML drag and drop, because Firefox
 * does not start a drag on a button.
 */
export function useTreeDrag({ collections, enabled, onDrop, onHoverClosed, treeRef }) {
	const [drag, setDrag] = useState(null);
	const ghost = useRef(null);
	const stop = useRef(null);
	const latest = useRef(null);
	useEffect(() => {
		latest.current = { collections, onDrop, onHoverClosed };
	});
	useEffect(() => () => stop.current?.(), []);

	const onPointerDown = useCallback(
		(event) => {
			if (!enabled || event.button !== 0 || event.pointerType === "touch") return;
			if (!event.target.closest(".colnav__main")) return;
			const row = event.target.closest("[data-kind]");
			const source = nodeOf(row);
			const origin = { x: event.clientX, y: event.clientY };
			const scroller = treeRef.current.closest(".navpanel__body");
			const point = { ...origin };
			let active = false;
			let target = null;
			let hover = { id: null, timer: null };
			let frame = 0;

			const follow = () => {
				if (ghost.current) ghost.current.style.transform = `translate(${point.x + 14}px, ${point.y + 6}px)`;
			};
			const aim = () => {
				const { element, node, half } = nodeAt(source.kind, point.x, point.y, treeRef.current);
				const next = dropTarget(source, node, half, latest.current.collections);
				if (next?.mark.id !== target?.mark.id || next?.mark.place !== target?.mark.place) {
					setDrag((current) => current && { ...current, mark: next?.mark ?? null });
				}
				target = next;
				// Stay over a closed folder for a moment to open it.
				const closed = source.kind === "request" && node?.kind === "folder" && element.dataset.open === "false" ? node.id : null;
				if (closed !== hover.id) {
					clearTimeout(hover.timer);
					hover = { id: closed, timer: closed && setTimeout(() => latest.current.onHoverClosed(closed), OPEN_DELAY) };
				}
			};
			const tick = () => {
				const box = scroller.getBoundingClientRect();
				const above = box.top + EDGE - point.y;
				const below = point.y - (box.bottom - EDGE);
				const inside = point.x >= box.left && point.x <= box.right;
				if (inside && (above > 0 || below > 0)) {
					const before = scroller.scrollTop;
					scroller.scrollTop += above > 0 ? -Math.min(above, EDGE) / 4 : Math.min(below, EDGE) / 4;
					if (scroller.scrollTop !== before) aim();
				}
				frame = requestAnimationFrame(tick);
			};
			const finish = () => {
				window.removeEventListener("pointermove", onMove);
				window.removeEventListener("pointerup", onUp);
				window.removeEventListener("pointercancel", cancel);
				window.removeEventListener("keydown", onKey, true);
				window.removeEventListener("blur", cancel);
				clearTimeout(hover.timer);
				cancelAnimationFrame(frame);
				delete document.documentElement.dataset.dragging;
				stop.current = null;
				if (!active) return;
				// The pointer comes up on a row: that must not open it.
				const swallow = (click) => {
					click.preventDefault();
					click.stopPropagation();
				};
				window.addEventListener("click", swallow, { capture: true, once: true });
				setTimeout(() => window.removeEventListener("click", swallow, true), 0);
			};
			const cancel = () => {
				finish();
				if (!active) return;
				const back = ghost.current?.animate?.(
					[{ transform: ghost.current.style.transform }, { opacity: 0, transform: `translate(${origin.x + 14}px, ${origin.y + 6}px)` }],
					{ duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 160, easing: "ease-out", fill: "forwards" },
				);
				setDrag((current) => current && { ...current, mark: null });
				if (back) back.finished.then(() => setDrag(null), () => setDrag(null));
				else setDrag(null);
			};
			const onMove = (move) => {
				point.x = move.clientX;
				point.y = move.clientY;
				if (!active) {
					if (Math.hypot(point.x - origin.x, point.y - origin.y) < START_DISTANCE) return;
					active = true;
					document.documentElement.dataset.dragging = "tree";
					setDrag({ source, mark: null, method: row.dataset.method, name: row.dataset.name, origin: { ...point } });
					frame = requestAnimationFrame(tick);
				}
				follow();
				aim();
			};
			const onUp = () => {
				finish();
				if (!active) return;
				setDrag(null);
				if (target) latest.current.onDrop(source, target);
			};
			const onKey = (key) => {
				if (key.key !== "Escape" || !active) return;
				key.preventDefault();
				key.stopPropagation();
				cancel();
			};
			window.addEventListener("pointermove", onMove);
			window.addEventListener("pointerup", onUp);
			window.addEventListener("pointercancel", cancel);
			window.addEventListener("keydown", onKey, true);
			window.addEventListener("blur", cancel);
			stop.current = finish;
		},
		[enabled, treeRef],
	);

	const Icon = drag?.source.kind === "folder" ? Folder : Library;
	const ghostNode =
		drag &&
		createPortal(
			<div
				aria-hidden="true"
				className="treeghost"
				ref={ghost}
				style={{ transform: `translate(${drag.origin.x + 14}px, ${drag.origin.y + 6}px)` }}
			>
				{drag.method ? <MethodTag method={drag.method} short /> : <Icon size={14} strokeWidth={1.75} />}
				<span>{drag.name}</span>
			</div>,
			document.body,
		);

	return { ghostNode, mark: drag?.mark ?? null, onPointerDown, sourceId: drag?.source.id ?? null };
}
