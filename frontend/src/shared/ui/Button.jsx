import { Spinner } from "./Feedback.jsx";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/**
 * Text button. Variants:
 *  - primary: the one main action of a surface (Send, Save, Create).
 *  - secondary: other actions.
 *  - ghost: quiet actions inside toolbars and rows.
 *  - danger: destructive confirmation only.
 * `icon` and `iconEnd` take a lucide-react component.
 */
export function Button({
	variant = "secondary",
	size = "md",
	icon: LeadingIcon = null,
	iconEnd: TrailingIcon = null,
	pending = false,
	className = "",
	children,
	type = "button",
	disabled,
	...rest
}) {
	const iconSize = size === "sm" ? 14 : 16;
	return (
		<button
			{...rest}
			aria-busy={pending || undefined}
			className={cx("btn", `btn--${variant}`, `btn--${size}`, className)}
			disabled={disabled || pending}
			type={type}
		>
			{pending ? <Spinner size={iconSize} /> : LeadingIcon && <LeadingIcon aria-hidden="true" size={iconSize} strokeWidth={1.75} />}
			{children != null && <span className="btn__label">{children}</span>}
			{TrailingIcon && <TrailingIcon aria-hidden="true" size={iconSize} strokeWidth={1.75} />}
		</button>
	);
}

/** Square button with only an icon. `label` is required: it is the accessible name and the tooltip. */
export function IconButton({
	icon: GlyphIcon,
	label,
	variant = "ghost",
	size = "md",
	className = "",
	type = "button",
	...rest
}) {
	const iconSize = size === "sm" ? 14 : size === "lg" ? 20 : 16;
	return (
		<button
			{...rest}
			aria-label={label}
			className={cx("icon-btn", `btn--${variant}`, `icon-btn--${size}`, className)}
			title={label}
			type={type}
		>
			<GlyphIcon aria-hidden="true" size={iconSize} strokeWidth={1.75} />
		</button>
	);
}

/** Keyboard shortcut hint. */
export function Kbd({ children }) {
	return <kbd className="kbd">{children}</kbd>;
}
