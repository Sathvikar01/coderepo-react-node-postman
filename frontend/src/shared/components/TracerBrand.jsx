/**
 * The Tracer mark: a thread that leaves the request node, bends, and ends in
 * the verdict ring. Inherits `currentColor`; the ring uses the signal color.
 */
export function TracerMark({ size = 24, title = null }) {
	return (
		<svg
			aria-hidden={title ? undefined : "true"}
			aria-label={title ?? undefined}
			fill="none"
			height={size}
			role={title ? "img" : undefined}
			viewBox="0 0 24 24"
			width={size}
		>
			<path d="M7 5v7a5 5 0 0 0 5 5h4" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
			<circle cx="7" cy="5" fill="currentColor" r="2.1" />
			<circle cx="18.2" cy="17" r="2.4" stroke="var(--signal)" strokeWidth="1.9" />
		</svg>
	);
}
