import { Eye, EyeOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { TracerMark } from "../../shared/components/TracerBrand.jsx";
import { Button, Field, TextInput } from "../../shared/ui/index.js";

// The seeded local-evaluation account. These values exist only in the local
// seed data, never in a real deployment.
const DEMO_ACCOUNT = { name: "Alex Morgan", email: "alex.morgan@example.test", password: "password123" };

const HERO_IMAGE = "/auth/sign-in-hero.webp";

/** Password input with a show/hide control. Field passes id and aria props through. */
function PasswordInput({ disabled, ...rest }) {
	const [visible, setVisible] = useState(false);
	return (
		<span className="auth__password">
			<TextInput {...rest} disabled={disabled} type={visible ? "text" : "password"} />
			<button
				aria-label={visible ? "Hide password" : "Show password"}
				aria-pressed={visible}
				className="auth__reveal"
				disabled={disabled}
				type="button"
				onClick={() => setVisible((value) => !value)}
			>
				{visible ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
			</button>
		</span>
	);
}

function Brand() {
	return (
		<span className="auth__brand" translate="no">
			<TracerMark size={28} />
			<span>Tracer</span>
		</span>
	);
}

export function WorkspaceLogin({ error = "", loading = false, onLogin = () => {} }) {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [imageReady, setImageReady] = useState(false);
	const formRef = useRef(null);

	// Start typing at once. On touch screens the keyboard would cover the page.
	useEffect(() => {
		if (globalThis.matchMedia?.("(pointer: fine)").matches) formRef.current?.elements.email?.focus();
	}, []);

	// The fields are disabled during sign-in, so the browser drops the focus. Give it back after an error.
	useEffect(() => {
		if (!error || loading) return;
		const password = formRef.current?.elements.password;
		password?.focus();
		password?.select();
	}, [error, loading]);

	const submit = (event) => {
		event.preventDefault();
		onLogin(email.trim(), password);
	};

	const signInWithDemo = () => {
		setEmail(DEMO_ACCOUNT.email);
		setPassword(DEMO_ACCOUNT.password);
		onLogin(DEMO_ACCOUNT.email, DEMO_ACCOUNT.password);
	};

	return (
		<main className="auth" data-theme="light">
			<section aria-label="About Tracer" className="auth__visual">
				<figure className="auth__frame" data-ready={imageReady}>
					<img
						alt=""
						className="auth__image"
						decoding="async"
						fetchPriority="high"
						height="2000"
						src={HERO_IMAGE}
						width="1600"
						onError={(event) => {
							event.currentTarget.hidden = true;
						}}
						onLoad={() => setImageReady(true)}
					/>
					<div className="auth__overlay">
						<Brand />
						<div className="auth__pitch">
							<p className="auth__headline">Know an API change is safe before it ships.</p>
							<p className="auth__lede">Send the request, compare the response, and keep the verdict as proof.</p>
						</div>
					</div>
				</figure>
			</section>

			<section aria-labelledby="auth-title" className="auth__panel" data-testid="sign-in">
				<div className="auth__column">
					<header className="auth__header">
						<h1 className="auth__title" id="auth-title">
							Sign in to Tracer
						</h1>
						<p className="auth__subtitle">Use the email and password for your workspace.</p>
					</header>

					<form className="auth__form" ref={formRef} onSubmit={submit}>
						<Field id="workspace-email" label="Email">
							<TextInput
								autoComplete="username"
								disabled={loading}
								inputMode="email"
								name="email"
								placeholder="you@company.com"
								required
								size="lg"
								spellCheck={false}
								type="email"
								value={email}
								onChange={(event) => setEmail(event.target.value)}
							/>
						</Field>
						<Field id="workspace-password" label="Password">
							<PasswordInput
								autoComplete="current-password"
								disabled={loading}
								name="password"
								required
								size="lg"
								value={password}
								onChange={(event) => setPassword(event.target.value)}
							/>
						</Field>
						{error && (
							<p className="auth__error" role="alert">
								{error}
							</p>
						)}
						<div className="auth__actions" data-testid="sign-in-actions">
							<Button className="auth__submit" pending={loading} size="lg" type="submit" variant="primary">
								{loading ? "Signing in" : "Sign in"}
							</Button>
						</div>
					</form>

					<div className="auth__divider" role="presentation">
						<span>or</span>
					</div>

					<div className="auth__demo">
						<Button className="auth__demo-button" disabled={loading} size="lg" variant="secondary" onClick={signInWithDemo}>
							Open the demo workspace
						</Button>
						<p className="auth__demo-text">
							Signs in as {DEMO_ACCOUNT.name} with seeded sample data. Nothing leaves this machine. Or type{" "}
							<code>{DEMO_ACCOUNT.email}</code> with <code>{DEMO_ACCOUNT.password}</code>.
						</p>
					</div>
				</div>
			</section>
		</main>
	);
}
