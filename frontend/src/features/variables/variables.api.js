import { request } from "../../shared/api/client.js";

export const variablesApi = {
	globals: () => request("/variables/globals"),
	saveGlobals: (expectedRevision, variables) =>
		request("/variables/globals", { method: "PUT", body: JSON.stringify({ expectedRevision, variables }) }),
	session: () => request("/variables/session"),
	clearSession: (target = {}) => request("/variables/session/clear", { method: "POST", body: JSON.stringify(target) }),
};
