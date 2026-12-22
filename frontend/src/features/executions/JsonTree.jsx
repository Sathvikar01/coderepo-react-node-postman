import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { IconButton } from "../../shared/ui/index.js";
import { parseJsonDocument } from "./json-format.js";

const NODE_BUDGET = 2000;
// A document opens as deep as this many rows allow, so a normal response needs
// no clicks. Two levels are always open: { error: { code, message } } must read at a glance.
const OPEN_ROWS = 400;
const MIN_OPEN_DEPTH = 2;

function isNumberLiteral(value) {
	return Boolean(value) && typeof value === "object" && typeof value.__number === "string";
}

function countNodes(value, budget = NODE_BUDGET) {
	const stack = [value];
	let count = 0;
	while (stack.length > 0 && count <= budget) {
		const node = stack.pop();
		count += 1;
		if (Array.isArray(node)) {
			for (const item of node) stack.push(item);
		} else if (node && typeof node === "object" && !isNumberLiteral(node)) {
			for (const item of Object.values(node)) stack.push(item);
		}
	}
	return count;
}

export function openDepthFor(value) {
	let level = [value];
	let rows = 1;
	for (let depth = 0; level.length > 0; depth += 1) {
		const next = [];
		for (const node of level) {
			if (!node || typeof node !== "object" || isNumberLiteral(node)) continue;
			for (const item of Array.isArray(node) ? node : Object.values(node)) next.push(item);
		}
		rows += next.length;
		if (rows > OPEN_ROWS && depth >= MIN_OPEN_DEPTH) return depth;
		level = next;
	}
	return Number.POSITIVE_INFINITY;
}

function JsonValue({ value }) {
	if (isNumberLiteral(value)) return <span className="jtree__number">{value.__number}</span>;
	if (value === null) return <span className="jtree__literal">null</span>;
	if (typeof value === "string") return <span className="jtree__string">&quot;{value}&quot;</span>;
	if (typeof value === "number") return <span className="jtree__number">{String(value)}</span>;
	if (typeof value === "boolean") return <span className="jtree__literal">{String(value)}</span>;
	return <span className="jtree__punct">{String(value)}</span>;
}

/** Arrow keys on a toggle: Right opens, Left closes, Up/Down move between toggles. */
function onToggleKeyDown(event, expanded, setExpanded) {
	const { key } = event;
	if (key === "ArrowRight" && !expanded) {
		event.preventDefault();
		setExpanded(true);
		return;
	}
	if (key === "ArrowLeft" && expanded) {
		event.preventDefault();
		setExpanded(false);
		return;
	}
	if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
	const tree = event.currentTarget.closest(".jtree__body");
	const toggles = [...(tree?.querySelectorAll(".jtree__toggle") ?? [])];
	const index = toggles.indexOf(event.currentTarget);
	const target =
		key === "Home" ? 0 : key === "End" ? toggles.length - 1 : Math.max(0, Math.min(toggles.length - 1, index + (key === "ArrowDown" ? 1 : -1)));
	event.preventDefault();
	toggles[target]?.focus();
}

function JsonNode({ name, index = null, label = null, value, depth, openDepth, last }) {
	const [expanded, setExpanded] = useState(depth < openDepth);
	const isArray = Array.isArray(value);
	const isObject = Boolean(value) && typeof value === "object" && !isArray && !isNumberLiteral(value);
	const comma = last ? null : <span className="jtree__punct">,</span>;
	// Object members show their key; array items show their index as a muted key.
	const keyLabel =
		name !== null ? (
			<>
				<span className="jtree__key">{name}</span>
				<span className="jtree__punct">: </span>
			</>
		) : (
			index !== null && (
				<>
					<span className="jtree__index">{index}</span>
					<span className="jtree__punct">: </span>
				</>
			)
		);
	if (!isArray && !isObject) {
		return (
			<div className="jtree__row" style={{ "--depth": depth }}>
				<span aria-hidden="true" className="jtree__spacer" />
				<span className="jtree__line">
					{keyLabel}
					<JsonValue value={value} />
					{comma}
				</span>
			</div>
		);
	}
	const entries = isArray ? value.map((item, index) => [index, item]) : Object.entries(value);
	const [open, close] = isArray ? ["[", "]"] : ["{", "}"];
	const Chevron = expanded ? ChevronDown : ChevronRight;
	const noun = isArray ? (entries.length === 1 ? "item" : "items") : entries.length === 1 ? "key" : "keys";
	return (
		<div className="jtree__node">
			<div className="jtree__row" style={{ "--depth": depth }}>
				{entries.length > 0 ? (
					<button
						aria-expanded={expanded}
						aria-label={`${expanded ? "Collapse" : "Expand"} ${label ?? name ?? "root"}`}
						className="jtree__toggle"
						type="button"
						onClick={() => setExpanded((current) => !current)}
						onKeyDown={(event) => onToggleKeyDown(event, expanded, setExpanded)}
					>
						<Chevron aria-hidden="true" size={14} strokeWidth={1.75} />
					</button>
				) : (
					<span aria-hidden="true" className="jtree__spacer" />
				)}
				<span className="jtree__line">
					{keyLabel}
					<span className="jtree__punct">{open}</span>
					{entries.length > 0 && (
						<span className="jtree__summary">
							{entries.length} {noun}
						</span>
					)}
					{(!expanded || entries.length === 0) && (
						<>
							<span className="jtree__punct">{close}</span>
							{comma}
						</>
					)}
				</span>
			</div>
			{expanded && entries.length > 0 && (
				<>
					{entries.map(([key, item], index) => (
						<JsonNode
							depth={depth + 1}
							index={isArray ? key : null}
							key={String(key)}
							label={isArray ? `item ${key}` : null}
							last={index === entries.length - 1}
							name={isArray ? null : key}
							openDepth={openDepth}
							value={item}
						/>
					))}
					<div className="jtree__row" style={{ "--depth": depth }}>
						<span aria-hidden="true" className="jtree__spacer" />
						<span className="jtree__line">
							<span className="jtree__punct">{close}</span>
							{comma}
						</span>
					</div>
				</>
			)}
		</div>
	);
}

/** Read-only JSON tree. Keyboard: Tab to a toggle, Enter/Space or Left/Right to fold, Up/Down to move. */
export function JsonTree({ text, wrap = true }) {
	const [view, setView] = useState({ generation: 0, openDepth: null });
	const parsed = useMemo(() => {
		const result = parseJsonDocument(text);
		if (!result.ok) return { error: `${result.reason} Use Raw view for the exact source.` };
		if (countNodes(result.value) > NODE_BUDGET)
			return { error: `This document has more than ${NODE_BUDGET} nodes. Use Raw view to inspect it.` };
		return { value: result.value, openDepth: openDepthFor(result.value) };
	}, [text]);
	if (parsed.error) return <p className="jtree__message">{parsed.error}</p>;
	const structured = parsed.value !== null && typeof parsed.value === "object" && !isNumberLiteral(parsed.value);
	return (
		<div className={`jtree${wrap ? " jtree--wrap" : ""}`}>
			{structured && (
				<div className="jtree__tools">
					<IconButton
						icon={ChevronsUpDown}
						label="Expand all"
						size="sm"
						onClick={() => setView((current) => ({ generation: current.generation + 1, openDepth: Number.POSITIVE_INFINITY }))}
					/>
					<IconButton
						icon={ChevronsDownUp}
						label="Collapse all"
						size="sm"
						onClick={() => setView((current) => ({ generation: current.generation + 1, openDepth: 1 }))}
					/>
				</div>
			)}
			<div className="jtree__body">
				<JsonNode depth={0} key={view.generation} last name={null} openDepth={view.openDepth ?? parsed.openDepth} value={parsed.value} />
			</div>
		</div>
	);
}
