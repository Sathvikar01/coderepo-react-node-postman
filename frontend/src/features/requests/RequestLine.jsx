import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { IconButton, Select } from "../../shared/ui/index.js";
import { VariableInput } from "../variables/VariableInput.jsx";
import { isRequestMethod, METHODS, NO_BODY_METHODS } from "./request-model.js";
import { composeUrl, requestPatchFromUrl, urlTextMatches } from "./request-url.js";

const CUSTOM = "\u0000custom";

/** The method list, plus a small field for a method that is not in the list. */
export function MethodField({ onChange, request }) {
	const { method } = request;
	const [typed, setTyped] = useState(null);
	const inputReference = useRef(null);
	const known = METHODS.includes(method);
	useEffect(() => {
		if (typed !== null) inputReference.current?.focus();
	}, [typed !== null]);
	const commit = (next) => {
		setTyped(null);
		if (!isRequestMethod(next) || next === method) return;
		onChange({ method: next, ...(NO_BODY_METHODS.includes(next) && request.body.mode !== "none" ? { body: { mode: "none" } } : {}) });
	};

	if (typed !== null) {
		const invalid = typed !== "" && !isRequestMethod(typed);
		return (
			<span className="rb__method rb__method--custom">
				<input
					aria-invalid={invalid || undefined}
					aria-label="Custom HTTP method"
					autoComplete="off"
					className="input input--code"
					maxLength={32}
					placeholder="PROPFIND"
					ref={inputReference}
					spellCheck={false}
					title={invalid ? "Use letters, digits, - or _. CONNECT, TRACE and TRACK are blocked." : undefined}
					type="text"
					value={typed}
					onBlur={() => commit(typed)}
					onChange={(event) => setTyped(event.target.value.toUpperCase().replace(/\s/g, ""))}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
							event.preventDefault();
							commit(typed);
						} else if (event.key === "Escape") {
							event.preventDefault();
							setTyped(null);
						}
					}}
				/>
				<IconButton
					className="rb__method-cancel"
					icon={X}
					label="Back to the method list"
					size="sm"
					onPointerDown={(event) => event.preventDefault()}
					onClick={() => setTyped(null)}
				/>
			</span>
		);
	}
	return (
		<Select
			aria-label="HTTP method"
			className="rb__method"
			data-method={known ? method : "OTHER"}
			options={[
				...METHODS.map((value) => ({ value, label: value })),
				...(known ? [] : [{ value: method, label: method }]),
				{ value: CUSTOM, label: known ? "Custom method…" : "Other method…" },
			]}
			value={method}
			onChange={(event) => (event.target.value === CUSTOM ? setTyped(known ? "" : method) : commit(event.target.value))}
		/>
	);
}

/** One field for the address and its parameters. The Params table shows the same data as rows. */
export function UrlField({ onChange, onPasteCurl, request }) {
	const [typed, setTyped] = useState(null);
	// The typed text stays while it means the same as the request, so a half-typed "?" or "%2" does not jump.
	const shown = typed !== null && typed.id === request.id && urlTextMatches(typed.text, request) ? typed.text : composeUrl(request);
	return (
		<VariableInput
			aria-label="Request URL"
			className="rb__url-text"
			data-testid="request-url"
			placeholder="https://api.example.com/orders/:id, or paste a cURL command"
			value={shown}
			wrapperClassName="rb__url"
			onBlur={() => setTyped(null)}
			onChange={(event) => {
				const text = event.target.value;
				setTyped({ id: request.id, text });
				onChange(requestPatchFromUrl(text, request));
			}}
			onPaste={(event) => {
				const text = event.clipboardData?.getData("text") ?? "";
				if (!onPasteCurl || !/^\s*(\$\s*)?curl(\.exe)?\s/i.test(text)) return;
				event.preventDefault();
				onPasteCurl(text);
			}}
		/>
	);
}
