import { Field, Select, Switch } from "../../shared/ui/index.js";
import { OAuthToken } from "../oauth/OAuthToken.jsx";
import { AuthFields } from "./AuthFields.jsx";
import { seedOverride } from "./request-checks.js";
import { AUTH_LABELS, authOptions, credentialFields, defaultAuth } from "./request-model.js";

const MODES = authOptions();

export function AuthEditor({ auth, authOverride, canExecute, collectionAuth, context, onAuthChange, onOverrideChange, problems, request, showEmpty }) {
	// A non-null override means "send-only" mode: it applies to the next send and is never saved.
	const sendOnly = authOverride != null;
	const saved = auth ?? { mode: "none" };
	const shownAuth = sendOnly ? authOverride : saved;
	const mode = shownAuth.mode ?? "none";
	const commit = (next) => (sendOnly ? onOverrideChange(next) : onAuthChange(next));
	const inheritSource = saved.mode === "inherit" ? collectionAuth : null;
	const shown = sendOnly ? problems.override : problems.saved;
	// Blank fields are flagged only after a blocked send; typed literal values at once.
	const errorFor = (field) => (shown[field] && (showEmpty || !shown[field].empty) ? shown[field].message : null);
	const savedBroken = sendOnly && Object.keys(problems.saved).length > 0;
	const effective = !sendOnly && mode === "inherit" ? inheritSource : shownAuth;

	return (
		<div className="rb__form">
			<Field label={sendOnly ? "Override type" : "Type"}>
				<Select aria-label="Authentication mode" options={MODES} value={mode} onChange={(event) => commit(defaultAuth(event.target.value))} />
			</Field>
			{!sendOnly && mode === "inherit" && (
				<p className="rb__hint">
					{inheritSource
						? `Inherited from the collection: ${inheritSource.mode === "none" ? "no authentication" : AUTH_LABELS[inheritSource.mode]}.`
						: "Save this request to a collection to inherit its authentication."}
				</p>
			)}
			{/* Send-only values can be real credentials, so they are masked on screen. */}
			<AuthFields auth={shownAuth} errorFor={errorFor} secretType={sendOnly ? "password" : "text"} onChange={commit} />
			{!sendOnly && credentialFields(saved).length > 0 && (
				<p className="rb__hint">
					A saved credential is a reference to a variable, such as <code className="code">{"{{orders_token}}"}</code>. To send a literal value once, turn
					on the send-only override.
				</p>
			)}
			{effective?.mode === "oauth2" && (
				<OAuthToken
					authOverride={authOverride}
					canExecute={canExecute}
					context={context}
					grant={effective.grant}
					ready={problems.count === 0}
					request={request}
				/>
			)}
			<Switch
				checked={sendOnly}
				description="Use other credentials for the next send only. They are never saved."
				label="Send-only override"
				onChange={(next) => onOverrideChange(next ? seedOverride(auth, collectionAuth) : null)}
			/>
			{savedBroken && (
				<p className="rb__hint rb__hint--warn" role="status">
					The saved authentication is not valid, and every send includes it. Turn off the override to fix it.
				</p>
			)}
		</div>
	);
}
