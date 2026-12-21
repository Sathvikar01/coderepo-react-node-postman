import { Children, cloneElement, isValidElement, useId } from "react";
import { ChevronDown, Search } from "lucide-react";
import { useSlidingIndicator } from "../motion/useSlidingIndicator.js";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/**
 * Labelled form field. The label is always visible.
 * The single child control receives id, aria-describedby and aria-invalid.
 */
export function Field({ label, hint = null, error = null, optional = false, className = "", children, id: forcedId }) {
	const autoId = useId();
	const id = forcedId ?? `field-${autoId}`;
	const hintId = hint ? `${id}-hint` : null;
	const errorId = error ? `${id}-error` : null;
	const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
	const control = Children.only(children);
	return (
		<div className={cx("field", error && "field--invalid", className)}>
			<label className="field__label" htmlFor={id}>
				{label}
				{optional && <span className="field__optional">Optional</span>}
			</label>
			{isValidElement(control)
				? cloneElement(control, {
						id,
						"aria-describedby": [control.props["aria-describedby"], describedBy].filter(Boolean).join(" ") || undefined,
						"aria-invalid": error ? true : control.props["aria-invalid"],
					})
				: control}
			{hint && (
				<p className="field__hint" id={hintId}>
					{hint}
				</p>
			)}
			{error && (
				<p className="field__error" id={errorId} role="alert">
					{error}
				</p>
			)}
		</div>
	);
}

export function TextInput({ className = "", size = "md", code = false, ...rest }) {
	return <input type="text" {...rest} className={cx("input", `input--${size}`, code && "input--code", className)} />;
}

export function TextArea({ className = "", code = false, rows = 4, ...rest }) {
	return <textarea rows={rows} {...rest} className={cx("input", "textarea", code && "input--code", className)} />;
}

/** Native select: best keyboard, screen reader and touch behavior. `options`: [{ value, label, disabled }]. */
export function Select({ options = null, className = "", size = "md", children, ...rest }) {
	return (
		<span className={cx("select", `select--${size}`, className)}>
			<select {...rest}>
				{options
					? options.map((option) => (
							<option disabled={option.disabled} key={String(option.value)} value={option.value}>
								{option.label}
							</option>
						))
					: children}
			</select>
			<ChevronDown aria-hidden="true" className="select__chevron" size={14} strokeWidth={1.75} />
		</span>
	);
}

export function SearchInput({ className = "", label, ...rest }) {
	return (
		<span className={cx("search", className)}>
			<Search aria-hidden="true" className="search__icon" size={14} strokeWidth={1.75} />
			<input aria-label={label} type="search" {...rest} className="input input--sm search__input" />
		</span>
	);
}

export function Checkbox({ label, className = "", description = null, ...rest }) {
	const id = useId();
	return (
		<label className={cx("check", className)} htmlFor={rest.id ?? id}>
			<input id={id} type="checkbox" {...rest} className="check__box" />
			<span className="check__text">
				<span>{label}</span>
				{description && <span className="check__description">{description}</span>}
			</span>
		</label>
	);
}

/** On/off control. Use when the change applies at once, without a Save step. */
export function Switch({ checked, onChange, label, description = null, disabled = false, className = "" }) {
	const id = useId();
	return (
		<div className={cx("switch-row", className)}>
			<span className="switch-row__text">
				<span className="switch-row__label" id={`${id}-label`}>
					{label}
				</span>
				{description && (
					<span className="switch-row__description" id={`${id}-description`}>
						{description}
					</span>
				)}
			</span>
			<button
				aria-checked={Boolean(checked)}
				aria-describedby={description ? `${id}-description` : undefined}
				aria-labelledby={`${id}-label`}
				className="switch"
				disabled={disabled}
				role="switch"
				type="button"
				onClick={() => onChange?.(!checked)}
			>
				<span className="switch__thumb" />
			</button>
		</div>
	);
}

/**
 * Small set of mutually exclusive options shown together (2 to 5).
 * `options`: [{ value, label, icon }].
 */
export function SegmentedControl({ label, value, onChange, options, size = "md", className = "" }) {
	const slider = useSlidingIndicator('[role="radio"][aria-checked="true"]');
	return (
		<div aria-label={label} className={cx("segmented", `segmented--${size}`, className)} ref={slider.containerRef} role="radiogroup">
			<span aria-hidden="true" className="segmented__thumb" ref={slider.indicatorRef} />
			{options.map((option) => {
				const Glyph = option.icon;
				const selected = option.value === value;
				return (
					<button
						aria-checked={selected}
						className="segmented__option"
						disabled={option.disabled}
						key={String(option.value)}
						role="radio"
						tabIndex={selected ? 0 : -1}
						type="button"
						onClick={() => onChange(option.value)}
						onKeyDown={(event) => {
							const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
							if (!(event.key in keys)) return;
							event.preventDefault();
							const enabled = options.filter((item) => !item.disabled);
							const index = enabled.findIndex((item) => item.value === value);
							const next = enabled[(index + keys[event.key] + enabled.length) % enabled.length];
							onChange(next.value);
							const group = event.currentTarget.parentElement;
							requestAnimationFrame(() => group?.querySelector('[aria-checked="true"]')?.focus());
						}}
					>
						{Glyph && <Glyph aria-hidden="true" size={14} strokeWidth={1.75} />}
						{option.label}
					</button>
				);
			})}
		</div>
	);
}
