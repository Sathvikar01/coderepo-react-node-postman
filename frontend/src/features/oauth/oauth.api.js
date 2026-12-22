import { apiUrl, request } from "../../shared/api/client.js";

const post = (action, input, options) => request(`/oauth2/${action}`, { method: "POST", body: JSON.stringify(input), ...options });

/** The address to register with the provider. The provider returns the browser to it after the sign-in. */
export const redirectUri = () => new URL(apiUrl("/oauth2/callback"), window.location.href).href;

export const oauthApi = {
	status: (source) => post("status", source),
	token: (source) => post("token", source),
	clear: (source) => post("clear", source),
	// The answer sets a cookie: only the browser that starts a sign-in can end it.
	authorize: (source) => post("authorize", { ...source, redirectUri: redirectUri() }, { credentials: "include" }),
};
