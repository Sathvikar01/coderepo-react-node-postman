import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

const cx = (...parts) => parts.filter(Boolean).join(" ");

/** Tones shared by every status surface: neutral, info, ok, warn, fail. */
const TONE_ICON = { info: Info, ok: CheckCircle2, warn: AlertTriangle, fail: XCircle, neutral: Info };

export function Spinner({ size = 16, label = null }) {
	return (
		<span
			aria-hidden={label ? undefined : "true"}
			aria-label={label ?? undefined}
			className="spinner"
			role={label ? "status" : undefined}
			style={{ "--spinner-size": `${size}px` }}
		/>
	);
}

/** Placeholder lines while content loads. Reserves the final height to stop layout shift. */
export function Skeleton({ lines = 3, label = "Loading" }) {
	return (
		<div aria-busy="true" aria-label={label} className="skeleton" role="status">
			{Array.from({ length: lines }, (_, index) => (
				<span className="skeleton__line" key={index} style={{ "--w": `${92 - ((index * 23) % 40)}%` }} />
			))}
		</div>
	);
}

/**
 * Inline message tied to the surface it sits in.
 * `tone`: info | ok | warn | fail | neutral. `action` renders at the end of the row.
 */
export function Notice({ tone = "info", title = null, action = null, icon = undefined, role, className = "", children }) {
	const Glyph = icon === undefined ? TONE_ICON[tone] : icon;
	const liveRole = role ?? (tone === "fail" ? "alert" : "status");
	return (
		<div className={cx("notice", `notice--${tone}`, className)} role={liveRole}>
			{Glyph && <Glyph aria-hidden="true" className="notice__icon" size={16} strokeWidth={1.75} />}
			<div className="notice__text">
				{title && <p className="notice__title">{title}</p>}
				{children && <div className="notice__body">{children}</div>}
			</div>
			{action && <div className="notice__action">{action}</div>}
		</div>
	);
}

/** Empty or zero state. Always says what to do next. */
export function EmptyState({ icon: Glyph = null, title, action = null, children, size = "md" }) {
	return (
		<div className={cx("empty", `empty--${size}`)}>
			{Glyph && (
				<span aria-hidden="true" className="empty__mark">
					<Glyph size={size === "sm" ? 18 : 22} strokeWidth={1.5} />
				</span>
			)}
			<p className="empty__title">{title}</p>
			{children && <div className="empty__body">{children}</div>}
			{action && <div className="empty__action">{action}</div>}
		</div>
	);
}

/** Small label with a tone. Use for counts, roles and short states, not for actions. */
export function Badge({ tone = "neutral", className = "", children, ...rest }) {
	return (
		<span {...rest} className={cx("badge", `badge--${tone}`, className)}>
			{children}
		</span>
	);
}

const VERDICT_TONES = {
	VERIFIED: "ok",
	CURRENT: "ok",
	PASS: "ok",
	PASSED: "ok",
	APPROVED: "ok",
	BLOCKED: "fail",
	MISMATCH: "fail",
	INVALID: "fail",
	FAIL: "fail",
	FAILED: "fail",
	ERROR: "fail",
	REJECTED: "fail",
	NEEDS_REHEARSAL: "warn",
	STALE: "warn",
	CHANGES_REQUESTED: "warn",
	PENDING: "warn",
	UNKNOWN: "neutral",
};

export function verdictTone(state) {
	return VERDICT_TONES[String(state ?? "UNKNOWN").toUpperCase()] ?? "neutral";
}

/**
 * The Tracer verdict stamp: the one bold mark in the system.
 * Shows a backend-owned state word exactly as the backend states it.
 */
export function Verdict({ state, label = null, size = "md", className = "", ...rest }) {
	const value = String(state ?? "UNKNOWN");
	const text = label ?? value.replaceAll("_", " ");
	return (
		<span {...rest} className={cx("verdict", `verdict--${verdictTone(value)}`, `verdict--${size}`, className)} data-state={value}>
			{text}
		</span>
	);
}

/** HTTP method as colored code text. */
const SHORT_METHODS = { DELETE: "DEL", OPTIONS: "OPT" };

/** `short` is for narrow columns: long methods get an abbreviation, with the full name for screen readers. */
export function MethodTag({ method = "GET", className = "", short = false }) {
	const value = String(method || "GET").toUpperCase();
	const known = ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(value) ? value.toLowerCase() : "other";
	const shown = short ? (SHORT_METHODS[value] ?? (value.length > 5 ? `${value.slice(0, 4)}…` : value)) : value;
	return (
		<span className={cx("method", `method--${known}`, className)} title={shown === value ? undefined : value}>
			{shown === value ? (
				value
			) : (
				<>
					<span aria-hidden="true">{shown}</span>
					<span className="sr-only">{value}</span>
				</>
			)}
		</span>
	);
}

export function statusTone(status) {
	if (!status) return "neutral";
	if (status < 300) return "ok";
	if (status < 400) return "info";
	if (status < 500) return "warn";
	return "fail";
}

/** HTTP status code with its reason phrase. */
export function StatusCode({ status, text = "", className = "" }) {
	return (
		<span className={cx("status-code", `status-code--${statusTone(status)}`, className)}>
			<span className="num">{status ?? "—"}</span>
			{text && <span className="status-code__text">{text}</span>}
		</span>
	);
}
