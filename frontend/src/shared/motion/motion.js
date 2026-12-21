/**
 * Motion helpers shared by the whole app.
 *
 * Every helper is progressive: with reduced motion, without the Web Animations
 * API (bun tests) or without View Transitions, the change happens at once.
 */

export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
export const EASE_DRAWER = "cubic-bezier(0.32, 0.72, 0, 1)";

export function reducedMotion() {
	return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function canAnimate() {
	return typeof document !== "undefined" && typeof Element !== "undefined" && typeof Element.prototype.animate === "function" && !reducedMotion();
}

/** Click point of a pointer event, else the centre of the theme toggle, else the top right corner. */
export function themeOrigin(event) {
	if (event && typeof event.clientX === "number" && event.detail > 0) return { x: event.clientX, y: event.clientY };
	const toggle = document.querySelector('[data-testid="theme-toggle"]');
	if (toggle) {
		const box = toggle.getBoundingClientRect();
		if (box.width) return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
	}
	return { x: window.innerWidth - 40, y: 24 };
}

/**
 * Change the theme with a circular reveal that grows from `origin`.
 * `commit` must apply the new theme to the DOM synchronously.
 */
export function revealTheme(commit, origin) {
	const root = document.documentElement;
	if (typeof document.startViewTransition !== "function" || !canAnimate()) {
		commit();
		return;
	}
	const { x, y } = origin;
	const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
	// Colour transitions would fight the snapshot, so they rest during the switch.
	root.classList.add("theme-switching");
	const transition = document.startViewTransition(commit);
	transition.ready
		.then(() => {
			root.animate(
				{ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
				{ duration: 640, easing: EASE_DRAWER, pseudoElement: "::view-transition-new(root)" },
			);
		})
		.catch(() => {});
	transition.finished.finally(() => root.classList.remove("theme-switching"));
}

/** Change a large part of the screen (sign in, sign out) with a soft cross-fade. */
export function crossFade(commit) {
	if (typeof document.startViewTransition !== "function" || !canAnimate()) {
		commit();
		return;
	}
	const root = document.documentElement;
	root.classList.add("view-fading");
	const transition = document.startViewTransition(commit);
	transition.finished.finally(() => root.classList.remove("view-fading"));
}

const STRIP = ["id", "data-testid", "name", "for", "role", "aria-labelledby", "aria-describedby", "aria-controls", "aria-live", "autofocus"];

/** Make a node a dead picture: no ids, no roles, no focus, no pointer. */
function neuter(node) {
	for (const element of [node, ...node.querySelectorAll("*")]) {
		for (const attribute of STRIP) element.removeAttribute(attribute);
	}
	node.setAttribute("aria-hidden", "true");
	node.inert = true;
	node.classList.add("ghost-exit");
	node.style.pointerEvents = "none";
	return node;
}

function play(node, container, keyframes, options) {
	container.append(node);
	const animation = node.animate(keyframes, { ...options, fill: "forwards" });
	const remove = () => node.remove();
	animation.finished.then(remove, remove);
}

function openDialogs(except) {
	return [...document.querySelectorAll("dialog[open]")].filter((dialog) => dialog !== except);
}

/**
 * Capture a closing <dialog> while it is still in the DOM, so a picture of it
 * can leave with an exit animation after React removes the real one.
 * Returns `play()`, or null when motion is off.
 */
export function captureDialogExit(dialog) {
	if (!dialog?.isConnected || !canAnimate()) return null;
	const className = dialog.className;
	// The command palette opens many times a day; it stays instant both ways.
	if (className.includes("overlay--palette")) return null;
	const rect = dialog.getBoundingClientRect();
	if (!rect.width || !rect.height) return null;
	const variant = className.includes("overlay--sheet")
		? "sheet"
		: className.includes("overlay--fullscreen")
			? "fullscreen"
			: window.matchMedia("(max-width: 640px)").matches
				? "bottom"
				: "dialog";
	const host = dialog.parentElement?.closest("dialog[open]") ?? null;
	const below = openDialogs(dialog);
	const ghost = document.createElement("div");
	ghost.className = className;
	for (const child of dialog.children) ghost.append(child.cloneNode(true));
	// A nested dialog closes on its own; it must not ride along in the picture.
	for (const nested of ghost.querySelectorAll("dialog")) nested.remove();
	Object.assign(ghost.style, {
		position: "fixed",
		inset: "auto",
		left: `${rect.left}px`,
		top: `${rect.top}px`,
		width: `${rect.width}px`,
		height: `${rect.height}px`,
		maxWidth: "none",
		maxHeight: "none",
		margin: "0",
		zIndex: "2147483000",
	});
	neuter(ghost);

	return () => {
		// Only dialogs that were already open below this one may host the picture.
		const container =
			(host?.isConnected && host.open ? host : null) ?? below.filter((entry) => entry.isConnected && entry.open).at(-1) ?? document.body;
		const scrim = neuter(document.createElement("div"));
		scrim.className = "ghost-exit ghost-scrim";
		play(scrim, container, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease" });
		const frames = {
			dialog: [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(4px) scale(0.97)" }],
			sheet: [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(28px)" }],
			bottom: [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(32px)" }],
			fullscreen: [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.992)" }],
		}[variant];
		play(ghost, container, frames, {
			duration: variant === "sheet" || variant === "bottom" ? 210 : 160,
			easing: variant === "sheet" || variant === "bottom" ? EASE_DRAWER : EASE_OUT,
		});
	};
}

/**
 * Animate out a node React has already removed (a menu). The node keeps its
 * inline position, so it can go back where it was for the exit only.
 */
export function exitDetached(node, container, keyframes, duration = 130) {
	if (!node || node.isConnected || !canAnimate()) return;
	play(neuter(node), container ?? document.body, keyframes, { duration, easing: EASE_OUT });
}
