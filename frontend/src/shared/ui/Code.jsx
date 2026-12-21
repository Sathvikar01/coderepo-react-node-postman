import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button, IconButton } from "./Button.jsx";
import { Dialog, DialogBody, DialogFooter, DialogHeader } from "./Dialog.jsx";

const cx = (...parts) => parts.filter(Boolean).join(" ");

async function writeClipboard(text) {
	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(text);
		return;
	}
	const area = document.createElement("textarea");
	area.value = text;
	area.setAttribute("readonly", "");
	area.style.position = "fixed";
	area.style.opacity = "0";
	document.body.append(area);
	area.select();
	document.execCommand("copy");
	area.remove();
}

/** Copies `text`; the icon turns into a check for 1.6 s to confirm. */
export function CopyButton({ text, label = "Copy", size = "md", onCopied = null, onError = null }) {
	const [copied, setCopied] = useState(false);
	const timer = useRef(null);
	useEffect(() => () => clearTimeout(timer.current), []);
	return (
		<IconButton
			className="copy-btn"
			data-copied={copied || undefined}
			icon={copied ? Check : Copy}
			label={copied ? "Copied" : label}
			size={size}
			onClick={async () => {
				try {
					await writeClipboard(typeof text === "function" ? text() : text);
					setCopied(true);
					onCopied?.();
					clearTimeout(timer.current);
					timer.current = setTimeout(() => setCopied(false), 1600);
				} catch (error) {
					onError?.(error);
				}
			}}
		/>
	);
}

/** Read-only code or payload. Wraps long lines unless `wrap` is false. */
export function CodeBlock({ children, label = null, copyText = null, wrap = true, maxHeight = null, className = "" }) {
	return (
		<div className={cx("codeblock", className)}>
			{(label || copyText != null) && (
				<div className="codeblock__bar">
					{label && <span className="codeblock__label">{label}</span>}
					{copyText != null && <CopyButton label={label ? `Copy ${label}` : "Copy"} size="sm" text={copyText} />}
				</div>
			)}
			<pre className={cx("codeblock__pre", wrap && "codeblock__pre--wrap")} style={maxHeight ? { maxHeight } : undefined} tabIndex={0}>
				<code>{children}</code>
			</pre>
		</div>
	);
}

/** Confirmation for destructive or irreversible actions. Names the object and the result. */
export function ConfirmDialog({
	title,
	children,
	confirmLabel,
	cancelLabel = "Cancel",
	tone = "danger",
	pending = false,
	error = null,
	onConfirm,
	onCancel,
}) {
	// While the action runs, Escape, the backdrop and the header close button do
	// nothing, so a failing action keeps the dialog open and shows its error.
	const close = () => {
		if (!pending) onCancel();
	};
	return (
		<Dialog size="sm" onClose={close}>
			<DialogHeader closeDisabled={pending} title={title} />
			<DialogBody>
				<div className="confirm__body">{children}</div>
				{error && (
					<p className="field__error" role="alert">
						{error}
					</p>
				)}
			</DialogBody>
			<DialogFooter>
				{/* Initial focus goes to Cancel, never to the destructive action. */}
				<Button data-autofocus disabled={pending} onClick={onCancel}>
					{cancelLabel}
				</Button>
				<Button pending={pending} variant={tone === "danger" ? "danger" : "primary"} onClick={onConfirm}>
					{confirmLabel}
				</Button>
			</DialogFooter>
		</Dialog>
	);
}
