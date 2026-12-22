import { useEffect, useRef, useState } from "react";
import { KeyRound, LogIn, RefreshCw } from "lucide-react";
import { Badge, Button, CopyButton } from "../../shared/ui/index.js";
import { oauthApi, redirectUri } from "./oauth.api.js";

const POLL_MS = 1500;
const POLL_LIMIT_MS = 5 * 60 * 1000;

function expiryText(expiresAt, now) {
	const minutes = Math.round((new Date(expiresAt).getTime() - now) / 60000);
	if (minutes < 1) return "Expires in less than a minute.";
	if (minutes < 90) return `Expires in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
	return `Expires in ${Math.round(minutes / 60)} hours.`;
}

const STATES = {
	valid: { tone: "ok", label: "Token ready" },
	renewable: { tone: "warn", label: "Token expired" },
	expired: { tone: "warn", label: "Token expired" },
	none: { tone: "neutral", label: "No token yet" },
};

/**
 * Shows the state of the OAuth token and gets a new one. The token itself stays on
 * the server and never reaches the browser.
 */
export function OAuthToken({ authOverride, canExecute, context, grant, ready, request }) {
	const [status, setStatus] = useState(null);
	const [busy, setBusy] = useState(false);
	const [waiting, setWaiting] = useState(null);
	const [error, setError] = useState("");
	const source = { request, context, ...(authOverride ? { authOverride } : {}) };
	const latest = useRef(source);
	latest.current = source;
	const signIn = grant === "authorization_code";
	const watched = JSON.stringify([authOverride ?? request.auth, context]);

	useEffect(() => {
		setStatus(null);
		setError("");
		setWaiting(null);
		if (!ready || !canExecute) return undefined;
		let active = true;
		// The fields change with every key press, so the check waits for a pause.
		const timer = setTimeout(() => {
			oauthApi
				.status(latest.current)
				.then((next) => active && setStatus(next))
				.catch(() => active && setStatus({ state: "none" }));
		}, 400);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [watched, ready, canExecute]);

	useEffect(() => {
		if (!waiting) return undefined;
		let active = true;
		let timer = null;
		const check = async () => {
			try {
				const next = await oauthApi.status(latest.current);
				if (!active) return;
				if (next.state === "valid" && next.expiresAt !== waiting.previous) {
					setStatus(next);
					setWaiting(null);
					return;
				}
			} catch {
				// The next check tries again.
			}
			if (active && Date.now() < waiting.until) timer = setTimeout(check, POLL_MS);
			else if (active) setWaiting(null);
		};
		timer = setTimeout(check, POLL_MS);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [waiting]);

	const run = async (operation) => {
		setBusy(true);
		setError("");
		try {
			await operation();
		} catch (caught) {
			setError(caught.message);
		} finally {
			setBusy(false);
		}
	};
	const getToken = () => run(async () => setStatus(await oauthApi.token(latest.current)));
	const openSignIn = () => {
		// The window opens inside the click, because browsers block a later one.
		const popup = window.open("", "tracer-oauth", "popup,width=520,height=700");
		return run(async () => {
			try {
				const { authorizationUrl } = await oauthApi.authorize(latest.current);
				setWaiting({ url: authorizationUrl, until: Date.now() + POLL_LIMIT_MS, previous: status?.expiresAt });
				if (popup) {
					popup.opener = null;
					popup.location.replace(authorizationUrl);
				}
			} catch (caught) {
				popup?.close();
				throw caught;
			}
		});
	};
	const view = STATES[status?.state] ?? null;
	const has = ["valid", "renewable", "expired"].includes(status?.state);

	return (
		<section aria-label="OAuth token" className="oauth" data-testid="oauth-token">
			<div className="oauth__row">
				<KeyRound aria-hidden="true" className="oauth__icon" size={16} strokeWidth={1.75} />
				<div className="oauth__text" role="status">
					{view ? <Badge tone={view.tone}>{view.label}</Badge> : <span className="rb__hint">{ready ? "Checking the token" : "Fill in the fields to get a token."}</span>}
					{status?.state === "valid" && <span className="rb__hint">{expiryText(status.expiresAt, Date.now())}</span>}
					{status?.state === "renewable" && <span className="rb__hint">The next send renews it.</span>}
				</div>
				<div className="oauth__actions">
					{has && (
						<Button
							disabled={busy}
							size="sm"
							variant="ghost"
							onClick={() => run(async () => setStatus(await oauthApi.clear(latest.current)))}
						>
							Forget token
						</Button>
					)}
					<Button
						disabled={!ready || !canExecute}
						icon={signIn ? LogIn : RefreshCw}
						pending={busy}
						size="sm"
						title={canExecute ? undefined : "Your role cannot send requests."}
						onClick={signIn ? openSignIn : getToken}
					>
						{signIn ? (has ? "Sign in again" : "Sign in") : has ? "Get a new token" : "Get token"}
					</Button>
				</div>
			</div>
			{waiting && (
				<p className="rb__hint" role="status">
					Finish the sign-in in the new window. No window?{" "}
					<a href={waiting.url} rel="noopener noreferrer" target="_blank">
						Open the sign-in page
					</a>
					.
				</p>
			)}
			{error && (
				<p className="field__error" role="alert">
					{error}
				</p>
			)}
			{signIn ? (
				<div className="oauth__redirect">
					<span className="rb__hint">Allow this redirect address at your provider:</span>
					<code className="code oauth__address">{redirectUri()}</code>
					<CopyButton label="Copy redirect address" text={redirectUri()} />
				</div>
			) : (
				<p className="rb__hint">A send gets a token by itself when there is none. Tokens stay in the memory of the server and are never saved.</p>
			)}
		</section>
	);
}
