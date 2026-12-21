import { useState } from "react";
import { Button, Field, TextInput } from "../../shared/ui/index.js";
import { PRODUCT_TAGLINE } from "../product/product-content.js";

// The seeded local-evaluation account. The previous sign-in screen showed these
// values; they exist only in the local seed data, never in a real deployment.
const DEMO_ACCOUNT = { name: "Alex Morgan", email: "alex.morgan@example.test", password: "password123" };

const TRACE_NODES = [
	{ id: "request", label: "Request", y: 24 },
	{ id: "response", label: "Response", y: 96 },
	{ id: "verdict", label: "Verdict", y: 168 },
];

/** The signature mark: one ink line through Request, Response and Verdict. */
function TraceMark() {
	return (
		<svg aria-hidden="true" className="auth__trace" focusable="false" height="192" viewBox="0 0 160 192" width="160">
			<line className="auth__trace-line" x1="12" x2="12" y1="24" y2="168" />
			{TRACE_NODES.map((node) => (
				<g key={node.id}>
					<circle className={node.id === "verdict" ? "auth__trace-node auth__trace-node--end" : "auth__trace-node"} cx="12" cy={node.y} r="5" />
					<text className="auth__trace-label" dominantBaseline="middle" x="32" y={node.y}>
						{node.label}
					</text>
				</g>
			))}
		</svg>
	);
}

export function WorkspaceLogin({ error = "", loading = false, onLogin = () => {} }) {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");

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
		<main className="auth">
			<section aria-label="About Tracer" className="auth__intro">
				<p className="auth__name">Tracer</p>
				<p className="auth__tagline">{PRODUCT_TAGLINE}</p>
				<TraceMark />
			</section>

			<section aria-labelledby="auth-title" className="auth__panel" data-testid="sign-in">
				<form className="auth__form" onSubmit={submit}>
					<h1 className="auth__title" id="auth-title">
						Sign in
					</h1>
					<Field id="workspace-email" label="Email">
						<TextInput
							autoComplete="username"
							disabled={loading}
							inputMode="email"
							name="email"
							required
							type="email"
							value={email}
							onChange={(event) => setEmail(event.target.value)}
						/>
					</Field>
					<Field id="workspace-password" label="Password">
						<TextInput
							autoComplete="current-password"
							disabled={loading}
							name="password"
							required
							type="password"
							value={password}
							onChange={(event) => setPassword(event.target.value)}
						/>
					</Field>
					<div className="auth__actions" data-testid="sign-in-actions">
						<Button className="auth__submit" pending={loading} size="lg" type="submit" variant="primary">
							{loading ? "Signing in" : "Sign in"}
						</Button>
					</div>
					{error && (
						<p className="auth__error" role="alert">
							{error}
						</p>
					)}
				</form>

				<div className="auth__demo">
					<p className="auth__demo-text">Local evaluation build with a seeded demo account.</p>
					<Button disabled={loading} size="sm" variant="ghost" onClick={signInWithDemo}>
						Sign in as {DEMO_ACCOUNT.name}
					</Button>
				</div>
			</section>
		</main>
	);
}
