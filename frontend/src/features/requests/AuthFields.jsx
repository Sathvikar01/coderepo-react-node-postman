import { Field, Select } from "../../shared/ui/index.js";
import { isOneReference } from "../variables/variable-scope.js";
import { VariableInput } from "../variables/VariableInput.jsx";
import { grantPatch } from "./request-checks.js";
import { OAUTH2_GRANTS } from "./request-model.js";

const PLACEMENTS = [
	{ value: "header", label: "Header" },
	{ value: "query", label: "Query parameter" },
];
const CLIENT_AUTH = [
	{ value: "header", label: "Basic auth header" },
	{ value: "body", label: "Request body" },
];

/** The credential fields of one auth type. The request editor and the collection defaults share them. */
export function AuthFields({ auth, errorFor = () => null, onChange, secretType = "text" }) {
	const update = (patch) => onChange({ ...auth, ...patch });
	const text = (field, label, { secret = false, optional = false, ...rest } = {}) => (
		<Field error={errorFor(field)} label={label} optional={optional}>
			<VariableInput
				type={secret && !isOneReference(auth[field]) ? secretType : "text"}
				value={auth[field] ?? ""}
				onChange={(event) => update({ [field]: event.target.value })}
				{...rest}
			/>
		</Field>
	);

	if (auth.mode === "bearer") return text("tokenTemplate", "Token", { secret: true, placeholder: "{{orders_token}}" });
	if (auth.mode === "basic" || auth.mode === "digest")
		return (
			<div className="rb__pair">
				{text("usernameTemplate", "Username", { placeholder: "{{username}}" })}
				{text("passwordTemplate", "Password", { secret: true, placeholder: "{{password}}" })}
			</div>
		);
	if (auth.mode === "apiKey")
		return (
			<>
				<div className="rb__pair">
					{text("key", "Key name", { maxLength: 256, placeholder: "X-API-Key" })}
					{text("valueTemplate", "Value", { secret: true, placeholder: "{{api_key}}" })}
				</div>
				<Field label="Add to">
					<Select options={PLACEMENTS} value={auth.in ?? "header"} onChange={(event) => update({ in: event.target.value })} />
				</Field>
			</>
		);
	if (auth.mode === "oauth2") {
		const signIn = auth.grant === "authorization_code";
		return (
			<>
				<Field label="Grant">
					<Select options={OAUTH2_GRANTS} value={auth.grant} onChange={(event) => update(grantPatch(auth, event.target.value))} />
				</Field>
				{signIn && text("authorizationUrlTemplate", "Sign-in URL", { placeholder: "https://login.example.com/authorize" })}
				{text("tokenUrlTemplate", "Token URL", { placeholder: "https://login.example.com/oauth/token" })}
				<div className="rb__pair">
					{text("clientIdTemplate", "Client ID")}
					{text("clientSecretTemplate", "Client secret", { secret: true, optional: auth.grant !== "client_credentials", placeholder: "{{client_secret}}" })}
				</div>
				{auth.grant === "password" && (
					<div className="rb__pair">
						{text("usernameTemplate", "Username")}
						{text("passwordTemplate", "Password", { secret: true, placeholder: "{{password}}" })}
					</div>
				)}
				<div className="rb__pair">
					{text("scopeTemplate", "Scope", { optional: true, placeholder: "orders:read orders:write" })}
					<Field label="Send client ID and secret in">
						<Select options={CLIENT_AUTH} value={auth.clientAuth ?? "header"} onChange={(event) => update({ clientAuth: event.target.value })} />
					</Field>
				</div>
			</>
		);
	}
	return null;
}
