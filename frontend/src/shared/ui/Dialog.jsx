import { createContext, use, useId } from "react";
import { X } from "lucide-react";
import { Modal } from "../components/Modal.jsx";
import { IconButton } from "./Button.jsx";

const cx = (...parts) => parts.filter(Boolean).join(" ");
const DialogContext = createContext({ titleId: null, onClose: null });

/**
 * Centered modal for short, focused tasks (confirm, rename, small forms).
 * size: sm (400) | md (560) | lg (760).
 *
 *   <Dialog onClose={close} size="sm">
 *     <DialogHeader title="Rename folder" />
 *     <DialogBody>…</DialogBody>
 *     <DialogFooter>…</DialogFooter>
 *   </Dialog>
 */
export function Dialog({ onClose, size = "md", className = "", label = null, children }) {
	const titleId = `dialog-${useId().replaceAll(":", "")}-title`;
	return (
		<DialogContext value={{ titleId, onClose }}>
			<Modal
				className={cx("overlay", "overlay--dialog", `overlay--${size}`, className)}
				label={label ?? undefined}
				labelledBy={label ? undefined : titleId}
				onClose={onClose}
			>
				<div className="overlay__frame">{children}</div>
			</Modal>
		</DialogContext>
	);
}

/**
 * Side sheet for deep work that keeps the workbench in view
 * (evidence, runs, reviews, environments). size: md (640) | lg (880) | xl (1120).
 */
export function Sheet({ onClose, size = "lg", className = "", label = null, children }) {
	const titleId = `sheet-${useId().replaceAll(":", "")}-title`;
	return (
		<DialogContext value={{ titleId, onClose }}>
			<Modal
				className={cx("overlay", "overlay--sheet", `overlay--${size}`, className)}
				label={label ?? undefined}
				labelledBy={label ? undefined : titleId}
				onClose={onClose}
			>
				<div className="overlay__frame">{children}</div>
			</Modal>
		</DialogContext>
	);
}

/** Full-viewport reader for long documents (generated docs, the product guide). */
export function FullscreenView({ onClose, className = "", label = null, children }) {
	const titleId = `view-${useId().replaceAll(":", "")}-title`;
	return (
		<DialogContext value={{ titleId, onClose }}>
			<Modal
				className={cx("overlay", "overlay--fullscreen", className)}
				label={label ?? undefined}
				labelledBy={label ? undefined : titleId}
				onClose={onClose}
			>
				<div className="overlay__frame">{children}</div>
			</Modal>
		</DialogContext>
	);
}

/**
 * Title row. `meta` sits under the title (identifiers, revision, timestamps).
 * `actions` sit before the close button. `closeDisabled` locks the close button
 * while an action runs.
 */
export function DialogHeader({ title, description = null, meta = null, actions = null, icon: Glyph = null, closeDisabled = false }) {
	const { titleId, onClose } = use(DialogContext);
	return (
		<header className="overlay__header">
			{Glyph && (
				<span aria-hidden="true" className="overlay__glyph">
					<Glyph size={18} strokeWidth={1.75} />
				</span>
			)}
			<div className="overlay__heading">
				<h2 className="overlay__title" id={titleId}>
					{title}
				</h2>
				{description && <p className="overlay__description">{description}</p>}
				{meta && <div className="overlay__meta">{meta}</div>}
			</div>
			<div className="overlay__actions">
				{actions}
				{onClose && <IconButton disabled={closeDisabled} icon={X} label="Close" onClick={onClose} />}
			</div>
		</header>
	);
}

export function DialogBody({ className = "", children, flush = false }) {
	return <div className={cx("overlay__body", flush && "overlay__body--flush", className)}>{children}</div>;
}

/** Action row. Put the primary action last. `start` holds secondary content on the left. */
export function DialogFooter({ start = null, children }) {
	return (
		<footer className="overlay__footer">
			{start && <div className="overlay__footer-start">{start}</div>}
			<div className="overlay__footer-end">{children}</div>
		</footer>
	);
}
