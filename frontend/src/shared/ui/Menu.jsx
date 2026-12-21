import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { MENU_GAP, MENU_SIDE_GAP, menuPlacement } from "../components/menu-placement.js";
import { exitDetached } from "../motion/motion.js";

const cx = (...parts) => parts.filter(Boolean).join(" ");
const enabledItems = (menu) => [...(menu?.querySelectorAll('[role="menuitem"]:not(:disabled)') ?? [])];

/** Viewport-fixed coordinates, so menus never clip inside scrolling panes or dialogs. */
function fixedStyle(placement, rect) {
	if (!placement || !rect) return { visibility: "hidden", top: 0, left: 0 };
	const { side, align, maxHeight } = placement;
	const style = { maxHeight: `${maxHeight}px` };
	const vw = window.innerWidth;
	const vh = window.innerHeight;
	if (side === "bottom" || side === "top") {
		if (side === "bottom") style.top = `${rect.bottom + MENU_GAP}px`;
		else style.bottom = `${vh - rect.top + MENU_GAP}px`;
		if (align === "end") style.right = `${vw - rect.right}px`;
		else style.left = `${rect.left}px`;
	} else {
		if (side === "right") style.left = `${rect.right + MENU_SIDE_GAP}px`;
		else style.right = `${vw - rect.left + MENU_SIDE_GAP}px`;
		if (align === "start") style.top = `${rect.top}px`;
		else style.bottom = `${vh - rect.bottom}px`;
	}
	return style;
}

/**
 * Menu button (WAI-ARIA menu pattern).
 * items: [{ label, icon, onSelect, tone: "danger", disabled, hint }, { separator: true }]
 * Without children the trigger is an icon button; with children it is a text button.
 */
export function Menu({
	items,
	label = "More actions",
	icon: TriggerIcon = MoreHorizontal,
	side = "bottom",
	size = "md",
	variant = "ghost",
	className = "",
	children = null,
}) {
	const [open, setOpen] = useState(false);
	const [placement, setPlacement] = useState(null);
	const [rect, setRect] = useState(null);
	const anchorReference = useRef(null);
	const triggerReference = useRef(null);
	const menuReference = useRef(null);
	const pendingFocus = useRef(null);
	const lastMenu = useRef(null);
	const setMenu = (node) => {
		menuReference.current = node;
		if (node) lastMenu.current = node;
	};

	// React has removed the menu by now; play its exit on the detached node.
	useLayoutEffect(() => {
		const node = lastMenu.current;
		if (open || !node) return;
		lastMenu.current = null;
		const side = node.dataset.side ?? "bottom";
		const shift = { bottom: "translateY(-3px)", top: "translateY(3px)", right: "translateX(-3px)", left: "translateX(3px)" }[side];
		exitDetached(node, anchorReference.current?.closest("dialog[open]"), [
			{ opacity: 1, transform: "none" },
			{ opacity: 0, transform: `${shift} scale(0.98)` },
		]);
	}, [open]);

	const close = ({ restoreFocus = false } = {}) => {
		setOpen(false);
		if (restoreFocus) triggerReference.current?.focus();
	};
	const openMenu = (focusTarget = null) => {
		pendingFocus.current = focusTarget;
		setOpen(true);
	};

	useLayoutEffect(() => {
		if (!open) {
			setPlacement(null);
			return;
		}
		const menu = menuReference.current;
		const trigger = triggerReference.current;
		if (!menu || !trigger) return;
		const box = trigger.getBoundingClientRect();
		setRect(box);
		setPlacement(
			menuPlacement(box, { width: menu.offsetWidth, height: menu.scrollHeight }, { width: window.innerWidth, height: window.innerHeight }, side),
		);
	}, [open, side]);

	useEffect(() => {
		if (!open || !placement || !pendingFocus.current) return;
		const candidates = enabledItems(menuReference.current);
		(pendingFocus.current === "last" ? candidates.at(-1) : candidates[0])?.focus();
		pendingFocus.current = null;
	}, [open, placement]);

	useEffect(() => {
		if (!open) return undefined;
		const closeOutside = (event) => {
			if (!anchorReference.current?.contains(event.target)) setOpen(false);
		};
		const escape = (event) => {
			if (event.key !== "Escape") return;
			close({ restoreFocus: Boolean(menuReference.current?.contains(document.activeElement)) });
		};
		const dismiss = () => setOpen(false);
		document.addEventListener("pointerdown", closeOutside);
		document.addEventListener("keydown", escape);
		window.addEventListener("resize", dismiss);
		window.addEventListener("scroll", dismiss, true);
		return () => {
			document.removeEventListener("pointerdown", closeOutside);
			document.removeEventListener("keydown", escape);
			window.removeEventListener("resize", dismiss);
			window.removeEventListener("scroll", dismiss, true);
		};
	}, [open]);

	const moveFocus = (event) => {
		if (event.key === "Tab") {
			setOpen(false);
			return;
		}
		const candidates = enabledItems(menuReference.current);
		const index = candidates.indexOf(document.activeElement);
		const next = {
			ArrowDown: candidates[(index + 1) % candidates.length],
			ArrowUp: candidates[(index - 1 + candidates.length) % candidates.length],
			Home: candidates[0],
			End: candidates.at(-1),
		}[event.key];
		if (next) {
			event.preventDefault();
			next.focus();
		}
	};

	const textTrigger = children != null;
	return (
		<span className={cx("menu-anchor", className)} ref={anchorReference}>
			<button
				aria-expanded={open}
				aria-haspopup="menu"
				aria-label={textTrigger ? undefined : label}
				className={textTrigger ? cx("btn", `btn--${variant}`, `btn--${size}`) : cx("icon-btn", `btn--${variant}`, `icon-btn--${size}`)}
				ref={triggerReference}
				title={textTrigger ? undefined : label}
				type="button"
				onClick={(event) => {
					event.stopPropagation();
					if (open) close();
					else openMenu(event.detail === 0 ? "first" : null);
				}}
				onKeyDown={(event) => {
					if (event.key === "ArrowDown" || event.key === "ArrowUp") {
						event.preventDefault();
						openMenu(event.key === "ArrowDown" ? "first" : "last");
					}
				}}
			>
				{textTrigger ? (
					<>
						<span className="btn__label">{children}</span>
						<ChevronDown aria-hidden="true" size={14} strokeWidth={1.75} />
					</>
				) : (
					<TriggerIcon aria-hidden="true" size={size === "sm" ? 14 : 16} strokeWidth={1.75} />
				)}
			</button>
			{open && (
				<div
						aria-label={label}
						className="menu"
						data-side={placement?.side ?? side}
						ref={setMenu}
						role="menu"
						style={fixedStyle(placement, rect)}
						onKeyDown={moveFocus}
					>
					{items.filter(Boolean).map((item, index) =>
						item.separator ? (
							<div className="menu__separator" key={`separator-${index}`} role="separator" />
						) : (
							<button
								className={cx("menu__item", (item.tone === "danger" || item.danger) && "menu__item--danger")}
								disabled={item.disabled}
								key={item.label}
								role="menuitem"
								tabIndex={-1}
								type="button"
								onClick={(event) => {
									event.stopPropagation();
									close({ restoreFocus: true });
									item.onSelect?.();
								}}
							>
								{item.icon ? <item.icon aria-hidden="true" size={15} strokeWidth={1.75} /> : <span className="menu__icon-gap" />}
								<span className="menu__label">{item.label}</span>
								{item.hint && <span className="menu__hint">{item.hint}</span>}
							</button>
						),
					)}
				</div>
			)}
		</span>
	);
}
