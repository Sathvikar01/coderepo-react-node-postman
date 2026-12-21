import { createContext, use, useCallback, useId } from "react";
import { useRovingTabs } from "../hooks/useRovingTabs.js";
import { useSlidingIndicator } from "../motion/useSlidingIndicator.js";

const cx = (...parts) => parts.filter(Boolean).join(" ");
const TabsContext = createContext(null);

/**
 * Accessible tabs (WAI-ARIA tabs pattern, manual activation by click or Enter,
 * arrow keys move focus). Compose:
 *
 *   <Tabs value={tab} onChange={setTab}>
 *     <TabList label="Request sections">
 *       <Tab value="params" count={2}>Params</Tab>
 *     </TabList>
 *     <TabPanel value="params">…</TabPanel>
 *   </Tabs>
 */
export function Tabs({ value, onChange, idPrefix = null, className = "", children }) {
	const autoId = useId();
	const prefix = idPrefix ?? `tabs-${autoId.replaceAll(":", "")}`;
	return (
		<TabsContext value={{ value, onChange, prefix }}>
			<div className={cx("tabs", className)}>{children}</div>
		</TabsContext>
	);
}

export function TabList({ label, className = "", end = null, children }) {
	const roving = useRovingTabs();
	const slider = useSlidingIndicator('[role="tab"][aria-selected="true"]', { inset: 8 });
	const { listRef } = roving;
	const { containerRef } = slider;
	const setList = useCallback(
		(node) => {
			listRef.current = node;
			containerRef(node);
		},
		[listRef, containerRef],
	);
	return (
		<div className={cx("tabs__bar", className)}>
			<div aria-label={label} className="tabs__list" ref={setList} role="tablist" onKeyDown={roving.onKeyDown}>
				{children}
				<span aria-hidden="true" className="tabs__indicator" ref={slider.indicatorRef} />
			</div>
			{end && <div className="tabs__end">{end}</div>}
		</div>
	);
}

export function Tab({ value, count = null, indicator = null, disabled = false, className = "", children }) {
	const context = use(TabsContext);
	const selected = context.value === value;
	return (
		<button
			aria-controls={`${context.prefix}-panel-${value}`}
			aria-selected={selected}
			className={cx("tabs__tab", className)}
			disabled={disabled}
			id={`${context.prefix}-tab-${value}`}
			role="tab"
			tabIndex={selected ? 0 : -1}
			type="button"
			onClick={() => context.onChange(value)}
		>
			<span>{children}</span>
			{count != null && count !== 0 && <span className="tabs__count num">{count}</span>}
			{indicator}
		</button>
	);
}

/** Renders only when selected, so hidden panels do no work. */
export function TabPanel({ value, className = "", children }) {
	const context = use(TabsContext);
	if (context.value !== value) return null;
	return (
		<div
			aria-labelledby={`${context.prefix}-tab-${value}`}
			className={cx("tabs__panel", className)}
			id={`${context.prefix}-panel-${value}`}
			role="tabpanel"
			tabIndex={0}
		>
			{children}
		</div>
	);
}
