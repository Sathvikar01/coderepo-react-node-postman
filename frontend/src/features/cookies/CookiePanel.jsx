import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Cookie, Trash2 } from "lucide-react";
import { Badge, ConfirmDialog, CopyButton, EmptyState, IconButton, Notice, SearchInput, Skeleton } from "../../shared/ui/index.js";
import { cookieApi } from "./cookie.api.js";
import { cookieBadges, expiryLabel } from "./cookie-summary.js";

/** Domains in name order; cookies keep the order the jar returned. */
function groupByDomain(cookies) {
	const groups = new Map();
	for (const cookie of cookies) {
		const domain = cookie.domain || "(no domain)";
		if (!groups.has(domain)) groups.set(domain, []);
		groups.get(domain).push(cookie);
	}
	return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function CookieRow({ cookie, busy, onDelete }) {
	const [open, setOpen] = useState(false);
	const detailsId = `cookie-${cookie.id}-details`;
	const Chevron = open ? ChevronDown : ChevronRight;
	return (
		<li className="cookies__item">
			<div className="navrow cookies__row">
				<button aria-controls={detailsId} aria-expanded={open} className="navrow__main" type="button" onClick={() => setOpen((current) => !current)}>
					<Chevron aria-hidden="true" className="cookies__chevron" size={14} strokeWidth={1.75} />
					<span className="navrow__title cookies__name">{cookie.name}</span>
					<span className="navrow__meta cookies__path">{cookie.path}</span>
				</button>
				<span className="navrow__actions">
					<IconButton disabled={busy} icon={Trash2} label={`Delete cookie ${cookie.name}`} size="sm" onClick={() => onDelete(cookie.id)} />
				</span>
			</div>
			{open && (
				<div className="cookies__details" id={detailsId}>
					<div className="cookies__value-row">
						<code className="cookies__value">{cookie.value === "" ? "(empty)" : cookie.value}</code>
						<CopyButton label={`Copy value of ${cookie.name}`} size="sm" text={cookie.value} />
					</div>
					<dl className="facts cookies__facts">
						<dt>Path</dt>
						<dd className="cookies__mono">{cookie.path}</dd>
						<dt>Expires</dt>
						<dd>{expiryLabel(cookie)}</dd>
						<dt>Flags</dt>
						<dd className="cookies__flags">
							{cookieBadges(cookie).map((badge) => (
								<Badge key={badge}>{badge}</Badge>
							))}
						</dd>
					</dl>
				</div>
			)}
		</li>
	);
}

export function CookiePanel({ refreshToken = 0 }) {
	const [cookies, setCookies] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	const [busyId, setBusyId] = useState(null);
	const [confirmingClear, setConfirmingClear] = useState(false);
	const [clearing, setClearing] = useState(false);
	const [clearError, setClearError] = useState("");
	const [query, setQuery] = useState("");
	const requestId = useRef(0);

	useEffect(() => {
		const id = ++requestId.current;
		setLoading(true);
		cookieApi
			.list()
			.then((data) => {
				if (id !== requestId.current) return;
				setCookies(data.cookies ?? []);
				setError("");
			})
			.catch((loadError) => {
				if (id !== requestId.current) return;
				setError(loadError.message);
			})
			.finally(() => {
				if (id === requestId.current) setLoading(false);
			});
	}, [refreshToken]);

	const remove = async (cookieId) => {
		setBusyId(cookieId);
		try {
			await cookieApi.remove(cookieId);
			setCookies((current) => current.filter((cookie) => cookie.id !== cookieId));
			setError("");
		} catch (removeError) {
			setError(removeError.message);
		} finally {
			setBusyId(null);
		}
	};

	const clear = async () => {
		setClearing(true);
		setClearError("");
		try {
			await cookieApi.clear();
			setCookies([]);
			setConfirmingClear(false);
			setError("");
		} catch (failure) {
			setClearError(failure.message);
		} finally {
			setClearing(false);
		}
	};

	const needle = query.trim().toLowerCase();
	const groups = useMemo(() => {
		const visible = needle ? cookies.filter((cookie) => `${cookie.domain} ${cookie.name}`.toLowerCase().includes(needle)) : cookies;
		return groupByDomain(visible);
	}, [cookies, needle]);

	return (
		<div className="navpanel cookies">
			<div className="navpanel__header">
				<h2 className="navpanel__title">Cookies</h2>
				{cookies.length > 0 && <Badge className="num">{cookies.length}</Badge>}
				<div className="navpanel__actions">
					<IconButton
						disabled={cookies.length === 0 || clearing}
						icon={Trash2}
						label="Clear this profile's cookie jar"
						size="sm"
						onClick={() => {
							setClearError("");
							setConfirmingClear(true);
						}}
					/>
				</div>
			</div>
			{cookies.length > 0 && (
				<div className="navpanel__tools">
					<SearchInput label="Search cookies" placeholder="Search domain or name" value={query} onChange={(event) => setQuery(event.target.value)} />
				</div>
			)}
			<div className="navpanel__body">
				{error && (
					<Notice title="Cookie action failed" tone="fail">
						{error}
					</Notice>
				)}
				{loading && cookies.length === 0 ? (
					<Skeleton label="Loading cookies" lines={4} />
				) : cookies.length === 0 ? (
					!error && (
						<EmptyState icon={Cookie} size="sm" title="No stored cookies">
							Send a request whose response sets a cookie. Tracer stores it here for this profile.
						</EmptyState>
					)
				) : groups.length === 0 ? (
					<p className="cookies__none" role="status">
						No cookies match “{query.trim()}”.
					</p>
				) : (
					groups.map(([domain, entries]) => (
						<section aria-label={`Cookies for ${domain}`} className="cookies__group" key={domain}>
							<h3 className="cookies__domain">
								<span className="cookies__domain-name">{domain}</span>
								<span className="cookies__count num">{entries.length}</span>
							</h3>
							<ul className="cookies__list">
								{entries.map((cookie) => (
									<CookieRow busy={busyId === cookie.id} cookie={cookie} key={cookie.id} onDelete={remove} />
								))}
							</ul>
						</section>
					))
				)}
			</div>
			{confirmingClear && (
				<ConfirmDialog
					confirmLabel="Clear cookie jar"
					error={clearError || null}
					pending={clearing}
					title="Clear this cookie jar?"
					onCancel={() => !clearing && setConfirmingClear(false)}
					onConfirm={clear}
				>
					Delete all {cookies.length} stored cookies for this profile? Future sends go without them.
				</ConfirmDialog>
			)}
		</div>
	);
}
