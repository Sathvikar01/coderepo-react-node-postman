import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { describeVariable, EMPTY_SCOPE, markParts, openReferenceAt, referencesAt, referencesIn, suggestNames } from "./variable-scope.js";

const cx = (...parts) => parts.filter(Boolean).join(" ");
const HOVER_DELAY_MS = 120;
const LEAVE_DELAY_MS = 160;
const EDGE = 8;

const VariableContext = createContext({ scope: EMPTY_SCOPE, scopeFor: () => EMPTY_SCOPE, onManage: null });
export const VariableProvider = VariableContext.Provider;
export const useVariables = () => useContext(VariableContext);

/** Amber is only for a secret that has no value. A secret that works looks like every other variable. */
const markState = (entry) => (entry.state === "secret" && entry.configured === false ? "unset-secret" : entry.state);

/**
 * A top-layer panel under an anchor rectangle. The Popover API keeps it above modal
 * dialogs and outside every scroll container.
 */
function FloatingPanel({ anchor, children, className, ...rest }) {
	const reference = useRef(null);
	useLayoutEffect(() => {
		const node = reference.current;
		if (!node) return;
		if (!node.matches(":popover-open")) node.showPopover?.();
		const { offsetWidth: width, offsetHeight: height } = node;
		const below = anchor.bottom + 6;
		const top = below + height > window.innerHeight - EDGE && anchor.top - 6 - height > EDGE ? anchor.top - 6 - height : below;
		node.style.top = `${top}px`;
		node.style.left = `${Math.max(EDGE, Math.min(anchor.left, window.innerWidth - width - EDGE))}px`;
	});
	return (
		<div className={cx("vpop", className)} popover="manual" ref={reference} {...rest}>
			{children}
		</div>
	);
}

function VariableDetails({ entries }) {
	return (
		<dl className="vpop__list">
			{entries.map((entry) => (
				<div className="vpop__item" data-state={entry.state} key={entry.name}>
					<dt className="vpop__name">{entry.name}</dt>
					<dd className="vpop__value">{describeVariable(entry)}</dd>
					{(entry.source || entry.off) && <dd className="vpop__source">{entry.source ?? entry.off}</dd>}
				</div>
			))}
		</dl>
	);
}

/**
 * Text input that marks `{{references}}` and explains them on hover and at the caret.
 * The marks are a layer behind a normal input, so typing, selection, undo and screen
 * readers work as before. Typing `{{` offers the known names.
 */
export function VariableInput({ className = "", wrapperClassName = "", onKeyDown, onChange, value, size = "md", type = "text", ...rest }) {
	const { scope, onManage } = useVariables();
	const inputReference = useRef(null);
	const layerReference = useRef(null);
	const timer = useRef(null);
	// A mouse user reads a value on hover. The caret opens the panel only for keyboard and touch, so a click does not cover the page.
	const mouse = useRef(false);
	const nextCaret = useRef(null);
	const [hover, setHover] = useState(null);
	const [caret, setCaret] = useState(null);
	const [active, setActive] = useState(0);
	const id = useId();
	const text = String(value ?? "");
	const plain = type === "text";
	const references = plain ? referencesIn(text) : [];
	const listId = `${id}-names`;
	const noteId = `${id}-variables`;

	const typing = plain && caret && !caret.dismissed ? openReferenceAt(text, caret.start) : null;
	const suggestions = typing && caret.start === caret.end ? suggestNames(scope.names, typing.typed) : [];
	// A finished reference needs no list: the popover explains it instead.
	const offers = suggestions.length === 1 && text.slice(typing.start, typing.end).replace(/\s/g, "") === `{{${suggestions[0]}}}` ? [] : suggestions;
	const atCaret = caret && !caret.dismissed && !caret.mouse && offers.length === 0 ? referencesAt(text, caret.start, caret.end) : [];
	const shownNames = hover ? [hover.name] : [...new Set(atCaret.map((reference) => reference.name))];
	const entries = plain ? shownNames.map((name) => scope.lookup(name)) : [];

	useLayoutEffect(() => {
		const input = inputReference.current;
		if (nextCaret.current !== null && input) {
			input.setSelectionRange(nextCaret.current, nextCaret.current);
			nextCaret.current = null;
		}
		if (layerReference.current && input) layerReference.current.scrollLeft = input.scrollLeft;
	});
	useEffect(() => () => clearTimeout(timer.current), []);
	const scrolled = hover != null || caret != null;
	useEffect(() => {
		if (!scrolled) return undefined;
		// The panel has a fixed place, so it closes when the page under it moves.
		const close = (event) => {
			if (event.target === inputReference.current || event.target === layerReference.current) return;
			setHover(null);
			setCaret((current) => (current ? { ...current, dismissed: true } : current));
		};
		window.addEventListener("scroll", close, true);
		window.addEventListener("resize", close);
		return () => {
			window.removeEventListener("scroll", close, true);
			window.removeEventListener("resize", close);
		};
	}, [scrolled]);

	const readCaret = () => {
		const input = inputReference.current;
		if (!input || document.activeElement !== input || !plain) return;
		const { selectionStart: start, selectionEnd: end } = input;
		setCaret((current) => (current && current.start === start && current.end === end && current.text === input.value ? current : { start, end, text: input.value, dismissed: false, mouse: mouse.current }));
	};
	const markRects = (name = null) =>
		[...(layerReference.current?.querySelectorAll("mark") ?? [])]
			.filter((mark) => name === null || mark.dataset.name === name)
			.map((mark) => ({ name: mark.dataset.name, rect: mark.getBoundingClientRect() }));
	const anchor = () => {
		const box = inputReference.current?.getBoundingClientRect();
		if (!box) return { top: 0, bottom: 0, left: 0 };
		const mark = hover ? hover.rect : shownNames[0] ? markRects(shownNames[0])[0]?.rect : null;
		return { top: box.top, bottom: box.bottom, left: Math.min(Math.max(mark?.left ?? box.left, box.left), box.right - 40) };
	};
	const onPointerMove = (event) => {
		if (!plain || references.length === 0 || event.pointerType === "touch") return;
		const hit = markRects().find(({ rect }) => event.clientX >= rect.left && event.clientX <= rect.right);
		clearTimeout(timer.current);
		if (!hit) {
			if (hover) timer.current = setTimeout(() => setHover(null), LEAVE_DELAY_MS);
			return;
		}
		if (hover?.name === hit.name) return;
		timer.current = setTimeout(() => setHover(hit), hover ? 0 : HOVER_DELAY_MS);
	};
	const leave = () => {
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setHover(null), LEAVE_DELAY_MS);
	};
	const accept = (name) => {
		const inserted = `{{${name}}}`;
		nextCaret.current = typing.start + inserted.length;
		onChange?.({ target: { value: text.slice(0, typing.start) + inserted + text.slice(typing.end) } });
		setCaret({ start: nextCaret.current, end: nextCaret.current, dismissed: true });
	};

	return (
		<span className={cx("vinput", rest.disabled && "vinput--disabled", wrapperClassName)}>
			<span aria-hidden="true" className={cx("input input--code vinput__layer", `input--${size}`, className)} ref={layerReference}>
				{plain &&
					references.length > 0 &&
					markParts(text).map((part, index) =>
						part.name ? (
							<mark className="vinput__mark" data-name={part.name} data-state={markState(scope.lookup(part.name))} key={index}>
								{part.text}
							</mark>
						) : (
							part.text
						),
					)}
			</span>
			<input
				autoComplete="off"
				spellCheck={false}
				{...rest}
				aria-activedescendant={offers.length > 0 ? `${listId}-${Math.min(active, offers.length - 1)}` : undefined}
				aria-autocomplete={plain ? "list" : undefined}
				aria-controls={offers.length > 0 ? listId : undefined}
				aria-describedby={cx(rest["aria-describedby"], references.length > 0 && noteId) || undefined}
				aria-expanded={plain ? offers.length > 0 : undefined}
				className={cx("input input--code vinput__field", `input--${size}`, className)}
				ref={inputReference}
				role={plain ? "combobox" : undefined}
				type={type}
				value={text}
				onPointerDown={(event) => {
					mouse.current = event.pointerType === "mouse";
					rest.onPointerDown?.(event);
				}}
				onBlur={(event) => {
					mouse.current = false;
					setCaret(null);
					rest.onBlur?.(event);
				}}
				onChange={(event) => {
					setActive(0);
					onChange?.(event);
					const input = event.target;
					setCaret({ start: input.selectionStart, end: input.selectionEnd, text: input.value, dismissed: false });
				}}
				onKeyDown={(event) => {
					mouse.current = false;
					if (offers.length > 0 && !event.ctrlKey && !event.metaKey && !event.altKey) {
						if (event.key === "ArrowDown" || event.key === "ArrowUp") {
							event.preventDefault();
							const step = event.key === "ArrowDown" ? 1 : -1;
							setActive((current) => (Math.min(current, offers.length - 1) + step + offers.length) % offers.length);
							return;
						}
						if (event.key === "Enter" || (event.key === "Tab" && !event.shiftKey)) {
							event.preventDefault();
							accept(offers[Math.min(active, offers.length - 1)]);
							return;
						}
					}
					if (event.key === "Escape" && (offers.length > 0 || entries.length > 0)) {
						// Escape closes this panel only, not the dialog around it.
						event.preventDefault();
						event.stopPropagation();
						setHover(null);
						setCaret((current) => (current ? { ...current, dismissed: true } : current));
						return;
					}
					onKeyDown?.(event);
				}}
				onPointerLeave={leave}
				onPointerMove={onPointerMove}
				onScroll={(event) => {
					if (layerReference.current) layerReference.current.scrollLeft = event.currentTarget.scrollLeft;
				}}
				onSelect={(event) => {
					readCaret();
					rest.onSelect?.(event);
				}}
			/>
			{references.length > 0 && (
				<span className="sr-only" id={noteId}>
					{[...new Set(references.map((reference) => reference.name))].map((name) => `${name}: ${describeVariable(scope.lookup(name))}. `)}
				</span>
			)}
			{offers.length > 0 ? (
				<FloatingPanel anchor={anchor()} className="vpop--names" id={listId} role="listbox" aria-label="Variables">
					{offers.map((name, index) => {
						const entry = scope.lookup(name);
						return (
							<div
								aria-selected={index === Math.min(active, offers.length - 1)}
								className="vpop__option"
								id={`${listId}-${index}`}
								key={name}
								role="option"
								onPointerDown={(event) => {
									event.preventDefault();
									accept(name);
								}}
								onPointerMove={() => setActive(index)}
							>
								<span className="vpop__name">{name}</span>
								<span className="vpop__hint">{describeVariable(entry)}</span>
							</div>
						);
					})}
				</FloatingPanel>
			) : (
				entries.length > 0 && (
					<FloatingPanel
						anchor={anchor()}
						data-testid="variable-popover"
						onPointerDown={(event) => event.preventDefault()}
						onPointerEnter={() => clearTimeout(timer.current)}
						onPointerLeave={leave}
					>
						<VariableDetails entries={entries} />
						{onManage && entries.some((entry) => entry.state === "missing") && (
							<button className="vpop__link" tabIndex={-1} type="button" onClick={onManage}>
								Set it in Environments
							</button>
						)}
					</FloatingPanel>
				)
			)}
		</span>
	);
}
